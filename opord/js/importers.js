/*!
 * Det 250 SPMT OPORD Generator - importers, drafts and autosave.
 *
 * Reads .docx / .xlsx locally (nothing is uploaded). Built-in S27 CONOPS and PT Plan
 * mapping lives in js/source-import.js and registers itself with registerImporter().
 * Extra importers can still be added with:
 *
 *   OPORD.importers.registerImporter({
 *     id: 'custom', kind: 'conops', label: 'Custom CONOPS',
 *     detect: function (parsed) { return parsed.type === 'docx' && parsed.tables.length > 0; },
 *     map: function (parsed, week) { return { patch: { events: { tue_llab: { topic: '...' } } }, notes: ['...'] }; }
 *   });
 *
 * "patch" is deep-merged into the current week (arrays replace).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.importers = factory(root.OPORD.model); }
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  var STATUS_TEXT = 'Upload CONOPS and PT Plan .docx files. You can select several at once or add them one after another; files stay in this browser.';
  var STORAGE_KEY = 'det250-opord-generator:draft:v1';

  /* ---------------- tiny XML text helpers ---------------- */
  function unesc(t) { return String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); }).replace(/&amp;/g, '&'); }
  function paraText(p) {
    var out = '';
    p.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>/g, function (m, t) { out += t !== undefined ? unesc(t) : (m.indexOf('<w:tab') === 0 ? '\t' : '\n'); return m; });
    return out;
  }
  function findOpen(xml, tag, from) {
    var re = new RegExp('<w:' + tag + '(?:\\s[^>]*)?/?>', 'g');
    re.lastIndex = from || 0;
    var m;
    while ((m = re.exec(xml))) {
      if (/\/>$/.test(m[0])) continue; // self-closing empty element
      return { index: m.index, length: m[0].length, raw: m[0] };
    }
    return null;
  }
  function findSelfClose(xml, tag, from) {
    var re = new RegExp('<w:' + tag + '(?:\\s[^>]*)?/>', 'g');
    re.lastIndex = from || 0;
    var m = re.exec(xml);
    return m ? { index: m.index, length: m[0].length } : null;
  }
  /** Extract top-level (non-nested) elements named w:tag, including tags that carry attributes. */
  function extractElements(xml, tag) {
    var out = [], i = 0, openNeedle = '<w:' + tag, close = '</w:' + tag + '>';
    while (i < xml.length) {
      var open = findOpen(xml, tag, i);
      if (!open) break;
      var depth = 1, pos = open.index + open.length;
      while (depth > 0 && pos < xml.length) {
        var nextOpen = findOpen(xml, tag, pos);
        var nextClose = xml.indexOf(close, pos);
        if (nextClose < 0) { pos = xml.length; break; }
        if (nextOpen && nextOpen.index < nextClose) { depth++; pos = nextOpen.index + nextOpen.length; }
        else { depth--; pos = nextClose + close.length; }
      }
      out.push(xml.slice(open.index, pos));
      i = pos;
    }
    return out;
  }
  function innerXml(el, tag) {
    var open = findOpen(el, tag, 0);
    if (!open) return '';
    var close = '</w:' + tag + '>';
    var end = el.lastIndexOf(close);
    return end > open.index ? el.slice(open.index + open.length, end) : '';
  }
  function cellPlainText(tc) {
    var nested = extractElements(tc, 'tbl');
    var body = tc;
    nested.forEach(function (t) { body = body.replace(t, ''); });
    var paras = extractElements(body, 'p').map(paraText).map(function (t) { return t.replace(/\s+$/g, ''); }).filter(function (t) { return t.trim(); });
    nested.forEach(function (tbl) {
      extractElements(innerXml(tbl, 'tbl') || tbl, 'tr').forEach(function (tr) {
        extractElements(innerXml(tr, 'tr') || tr, 'tc').forEach(function (c) {
          var t = cellPlainText(c);
          if (t) paras.push(t);
        });
      });
    });
    return paras.join('\n').trim();
  }
  function vMergeState(tc) {
    var m = /<w:vMerge\b([^>]*)\/?>/.exec(tc);
    if (!m) return '';
    var val = /w:val="([^"]+)"/.exec(m[1] || '');
    return val ? val[1] : 'continue';
  }
  function gridSpan(tc) {
    var m = /<w:gridSpan\b[^>]*w:val="(\d+)"/.exec(tc);
    return m ? Math.max(1, +m[1]) : 1;
  }
  function parseTableXml(tblXml) {
    var rowsXml = extractElements(innerXml(tblXml, 'tbl') || tblXml, 'tr');
    var rows = [], prev = [];
    rowsXml.forEach(function (tr) {
      var cells = [], col = 0;
      extractElements(innerXml(tr, 'tr') || tr, 'tc').forEach(function (tc) {
        var text = cellPlainText(tc);
        var merge = vMergeState(tc);
        if ((merge === 'continue' || (merge && merge !== 'restart')) && !text && prev[col]) text = prev[col];
        var span = gridSpan(tc);
        cells.push(text);
        for (var s = 1; s < span; s++) cells.push('');
        col += span;
      });
      prev = cells.slice();
      rows.push(cells);
    });
    return rows;
  }

  /** .docx bytes -> { type:'docx', paragraphs:[text], tables:[ [ [cellText,...], ... ] ], text } */
  async function parseDocx(bytes, JSZip) {
    JSZip = JSZip || (typeof self !== 'undefined' ? self.JSZip : globalThis.JSZip);
    var zip = await JSZip.loadAsync(bytes);
    var f = zip.file('word/document.xml');
    if (!f) throw new Error('Not a Word .docx file (no word/document.xml).');
    var xml = await f.async('string');
    var a = xml.indexOf('<w:body>'), b = xml.lastIndexOf('</w:body>');
    if (a < 0 || b < 0) throw new Error('Word file has no document body.');
    var inner = xml.slice(a + 8, b), paragraphs = [], tables = [];
    var i = 0;
    while (i < inner.length) {
      var nextTbl = findOpen(inner, 'tbl', i);
      var nextP = findOpen(inner, 'p', i);
      var emptyP = findSelfClose(inner, 'p', i);
      if (emptyP && (!nextP || emptyP.index < nextP.index) && (!nextTbl || emptyP.index < nextTbl.index)) { i = emptyP.index + emptyP.length; continue; }
      if (!nextTbl && !nextP) break;
      var useTbl = nextTbl && (!nextP || nextTbl.index < nextP.index);
      if (useTbl) {
        var tbls = extractElements(inner.slice(nextTbl.index), 'tbl');
        if (!tbls.length) break;
        tables.push(parseTableXml(tbls[0]));
        i = nextTbl.index + tbls[0].length;
      } else {
        var ps = extractElements(inner.slice(nextP.index), 'p');
        if (!ps.length) break;
        // skip paragraphs that belong to a later table only if a table starts first; here paragraph is first
        var t = paraText(ps[0]).trim();
        if (t) paragraphs.push(t);
        i = nextP.index + ps[0].length;
      }
    }
    var text = paragraphs.concat(tables.map(function (rows) { return rows.map(function (r) { return r.join(' | '); }).join('\n'); })).join('\n');
    return { type: 'docx', paragraphs: paragraphs, tables: tables, text: text };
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
    if (!cands.length) return { matched: false, applied: false, message: 'No ' + kind.toUpperCase() + ' importer is registered.', notes: [] };
    for (var i = 0; i < cands.length; i++) {
      var imp = cands[i], ok = false;
      try { ok = imp.detect(parsed); } catch (e) { ok = false; }
      if (!ok) continue;
      var r = imp.map(parsed, week) || {};
      var merged = r.patch ? M.normalizeWeek(M.deepMerge(week, r.patch)) : week;
      return { matched: true, applied: !!r.patch, importer: imp.id, week: merged, notes: r.notes || [], message: 'Applied "' + (imp.label || imp.id) + '".' };
    }
    return { matched: false, applied: false, message: 'This file did not match any registered ' + kind.toUpperCase() + ' format.', notes: [] };
  }

  /* ---------------- sample week / drafts / autosave ---------------- */
  function loadSampleWeek() { return M.createDemoWeek(); }
  function saveDraftText(week) { return M.exportJSON(week); }
  function loadDraftText(text) { return M.importJSON(text); }
  function createAutosave(storage, key) {
    key = key || STORAGE_KEY;
    return {
      save: function (week, extra) { try { storage.setItem(key, JSON.stringify({ savedAt: new Date().toISOString(), week: week, imports: extra && extra.imports ? extra.imports : undefined })); return true; } catch (e) { return false; } },
      load: function () { try { var raw = storage.getItem(key); if (!raw) return null; var o = JSON.parse(raw); return { savedAt: o.savedAt, week: M.normalizeWeek(o.week), imports: Array.isArray(o.imports) ? o.imports : [] }; } catch (e) { return null; } },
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
