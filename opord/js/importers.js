/*!
 * Det 250 SPMT OPORD Generator - importers, drafts and autosave.
 *
 * PLUG-IN POINT for the Weekly CONOPS and Weekly PT Plan. Today both upload slots only READ the file
 * (tables / sheets are parsed in the browser so nothing is uploaded anywhere) and show what was found.
 * Automatic field mapping activates when an importer is registered with registerImporter(), e.g.:
 *
 *   OPORD.importers.registerImporter({
 *     id: 's27-conops', kind: 'conops', label: 'S27 CONOPS template',
 *     detect: function (parsed) { return parsed.type === 'docx' && parsed.tables.length > 0 && ... },
 *     map: function (parsed, week) { return { patch: { events: { tue_llab: { topic: '...', exec: [...] } } }, notes: ['...'] }; }
 *   });
 *
 * "patch" is deep-merged into the current week (arrays replace). Nothing else in the app needs to change.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.importers = factory(root.OPORD.model); }
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  var STATUS_TEXT = 'Ready for S27 template \u2014 upload slots wired up; automatic field mapping will activate once S27 CONOPS & PT Plan templates are added';
  var STORAGE_KEY = 'det250-opord-generator:draft:v1';

  /* ---------------- tiny XML text helpers ---------------- */
  function unesc(t) { return String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/&amp;/g, '&'); }
  function paraText(p) {
    var out = '';
    p.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g, function (m, t) { out += t !== undefined ? unesc(t) : (m === '<w:tab/>' ? '\t' : '\n'); return m; });
    return out;
  }

  /** .docx bytes -> { type:'docx', paragraphs:[text], tables:[ [ [cellText,...], ... ] ] } (top-level body content only) */
  async function parseDocx(bytes, JSZip) {
    JSZip = JSZip || (typeof self !== 'undefined' ? self.JSZip : globalThis.JSZip);
    var zip = await JSZip.loadAsync(bytes);
    var f = zip.file('word/document.xml');
    if (!f) throw new Error('Not a Word .docx file (no word/document.xml).');
    var xml = await f.async('string');
    var a = xml.indexOf('<w:body>'), b = xml.lastIndexOf('</w:body>');
    var inner = xml.slice(a + 8, b), paragraphs = [], tables = [], m;
    var re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p>[\s\S]*?<\/w:p>/g;
    while ((m = re.exec(inner))) {
      if (m[0].indexOf('<w:tbl>') === 0) {
        var rows = [], rr = /<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g, r;
        while ((r = rr.exec(m[0]))) {
          var cells = [], cr = /<w:tc>[\s\S]*?<\/w:tc>/g, c;
          while ((c = cr.exec(r[0]))) cells.push((c[0].match(/<w:p>[\s\S]*?<\/w:p>/g) || []).map(paraText).join('\n').trim());
          rows.push(cells);
        }
        tables.push(rows);
      } else { var t = paraText(m[0]).trim(); if (t) paragraphs.push(t); }
    }
    return { type: 'docx', paragraphs: paragraphs, tables: tables };
  }

  function colIndex(ref) { var letters = /^[A-Z]+/i.exec(ref)[0].toUpperCase(), n = 0; for (var i = 0; i < letters.length; i++) n = n * 26 + letters.charCodeAt(i) - 64; return n - 1; }

  /** .xlsx bytes -> { type:'xlsx', sheets:[{name, rows:[[text,...]]}] } */
  async function parseXlsx(bytes, JSZip) {
    JSZip = JSZip || (typeof self !== 'undefined' ? self.JSZip : globalThis.JSZip);
    var zip = await JSZip.loadAsync(bytes);
    var wbF = zip.file('xl/workbook.xml');
    if (!wbF) throw new Error('Not an Excel .xlsx file (no xl/workbook.xml).');
    var wb = await wbF.async('string');
    var relsF = zip.file('xl/_rels/workbook.xml.rels'), rels = relsF ? await relsF.async('string') : '';
    var relMap = {};
    (rels.match(/<Relationship\s[^>]*>/g) || []).forEach(function (t) {
      var id = /Id="([^"]+)"/.exec(t), tg = /Target="([^"]+)"/.exec(t);
      if (id && tg) relMap[id[1]] = tg[1].replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/');
    });
    var shared = [];
    var ssF = zip.file('xl/sharedStrings.xml');
    if (ssF) {
      var ss = await ssF.async('string');
      (ss.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).forEach(function (si) {
        var txt = ''; si.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, function (m, t) { txt += unesc(t); return m; });
        shared.push(txt);
      });
    }
    var sheets = [];
    var sheetTags = wb.match(/<sheet\s[^>]*>/g) || [];
    for (var i = 0; i < sheetTags.length; i++) {
      var name = unesc((/name="([^"]*)"/.exec(sheetTags[i]) || [])[1] || 'Sheet' + (i + 1));
      var rid = (/r:id="([^"]+)"/.exec(sheetTags[i]) || [])[1];
      var path = relMap[rid] || ('xl/worksheets/sheet' + (i + 1) + '.xml');
      var sf = zip.file(path);
      var rows = [];
      if (sf) {
        var sx = await sf.async('string'), rm, rre = /<row\s[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
        while ((rm = rre.exec(sx))) {
          var row = [], cre = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
          while ((cm = cre.exec(rm[0]))) {
            var attrs = cm[1], body = cm[2] || '';
            var ref = (/r="([A-Z]+\d+)"/.exec(attrs) || [])[1], type = (/t="([^"]+)"/.exec(attrs) || [])[1];
            var v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1], val = '';
            if (type === 's' && v !== undefined) val = shared[+v] || '';
            else if (type === 'inlineStr') { body.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, function (m, t) { val += unesc(t); return m; }); }
            else if (v !== undefined) val = unesc(v);
            var ci = ref ? colIndex(ref) : row.length;
            while (row.length < ci) row.push('');
            row[ci] = val;
          }
          rows.push(row);
        }
      }
      sheets.push({ name: name, rows: rows });
    }
    return { type: 'xlsx', sheets: sheets };
  }

  async function parseUpload(name, bytes, JSZip) {
    if (/\.docx$/i.test(name)) return parseDocx(bytes, JSZip);
    if (/\.xlsx$/i.test(name)) return parseXlsx(bytes, JSZip);
    throw new Error('Please choose a .docx or .xlsx file.');
  }
  function describeParsed(p) {
    if (p.type === 'docx') return 'Word file: ' + p.paragraphs.length + ' paragraphs, ' + p.tables.length + ' tables' + (p.tables.length ? ' (first table has ' + p.tables[0].length + ' rows)' : '') + '.';
    return 'Excel file: ' + p.sheets.length + ' sheet(s): ' + p.sheets.map(function (s) { return s.name + ' (' + s.rows.length + ' rows)'; }).join(', ') + '.';
  }

  /* ---------------- importer registry (plug-in point) ---------------- */
  var registry = [];
  function registerImporter(imp) {
    if (!imp || !imp.id || !imp.kind || typeof imp.detect !== 'function' || typeof imp.map !== 'function') throw new Error('Importer needs id, kind, detect() and map().');
    registry = registry.filter(function (x) { return x.id !== imp.id; });
    registry.push(imp);
  }
  function listImporters(kind) { return registry.filter(function (x) { return !kind || x.kind === kind; }).map(function (x) { return { id: x.id, kind: x.kind, label: x.label || x.id }; }); }
  /** Try registered importers for this kind; apply the first match's patch to the week. */
  function runImporters(kind, parsed, week) {
    var cands = registry.filter(function (x) { return x.kind === kind; });
    if (!cands.length) return { matched: false, applied: false, message: STATUS_TEXT, notes: [] };
    for (var i = 0; i < cands.length; i++) {
      var imp = cands[i], ok = false;
      try { ok = imp.detect(parsed); } catch (e) { ok = false; }
      if (!ok) continue;
      var r = imp.map(parsed, week) || {};
      var merged = r.patch ? M.normalizeWeek(M.deepMerge(week, r.patch)) : week;
      return { matched: true, applied: !!r.patch, importer: imp.id, week: merged, notes: r.notes || [], message: 'Applied "' + (imp.label || imp.id) + '".' };
    }
    return { matched: false, applied: false, message: 'This file did not match any registered ' + kind.toUpperCase() + ' format. ' + STATUS_TEXT, notes: [] };
  }

  /* ---------------- sample week / drafts / autosave ---------------- */
  function loadSampleWeek() { return M.createDemoWeek(); }
  function saveDraftText(week) { return M.exportJSON(week); }
  function loadDraftText(text) { return M.importJSON(text); }
  function createAutosave(storage, key) {
    key = key || STORAGE_KEY;
    return {
      save: function (week) { try { storage.setItem(key, JSON.stringify({ savedAt: new Date().toISOString(), week: week })); return true; } catch (e) { return false; } },
      load: function () { try { var raw = storage.getItem(key); if (!raw) return null; var o = JSON.parse(raw); return { savedAt: o.savedAt, week: M.normalizeWeek(o.week) }; } catch (e) { return null; } },
      clear: function () { try { storage.removeItem(key); } catch (e) { /* ignore */ } }
    };
  }

  return {
    STATUS_TEXT: STATUS_TEXT, STORAGE_KEY: STORAGE_KEY,
    parseDocx: parseDocx, parseXlsx: parseXlsx, parseUpload: parseUpload, describeParsed: describeParsed,
    registerImporter: registerImporter, listImporters: listImporters, runImporters: runImporters,
    loadSampleWeek: loadSampleWeek, saveDraftText: saveDraftText, loadDraftText: loadDraftText, createAutosave: createAutosave
  };
});
