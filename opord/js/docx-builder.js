/*!
 * Det 250 SPMT OPORD Generator - .docx builder.
 * Opens assets/opord-template.docx (a sanitized copy of the Det 250 SPMT OPORD template) with JSZip,
 * fills every dynamic field across all 25 tables, adds/removes Execution and Risk rows, rebuilds the
 * Weekly SPMT Hours table, clears the yellow highlight on every field that was filled, and returns a
 * valid .docx. Pure string/regex edits of word/document.xml, so it runs identically in browsers and Node.
 * Fields left blank keep a bracketed placeholder AND their yellow highlight so nothing is missed.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.docx = factory(root.OPORD.model); }
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  var TABLE_COUNT = 25;
  // Table layout of the template (0-based table index)
  var T_HEADER = 0, T_SITUATION = 1, T_FIRST_EVENT = 2, T_PER_EVENT = 4, T_HOURS = 22, T_APPROVAL = 23, T_MATRIX = 24;
  var HL_RE = /<w:highlight\s/;
  var SOFT_PAGE_BREAK = '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr></w:p>';

  function esc(t) {
    return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function nonEmpty(x) { return x !== undefined && x !== null && String(x).trim() !== ''; }

  /* ---------------- low-level XML helpers ---------------- */
  var RUN_RE = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;
  var PARA_RE = /<w:p>[\s\S]*?<\/w:p>/g;
  var CELL_RE = /<w:tc>[\s\S]*?<\/w:tc>/g;
  var ROW_RE = /<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g;
  var BODY_ITEM_RE = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p>[\s\S]*?<\/w:p>|<w:p\/>|<w:sectPr[\s\S]*?<\/w:sectPr>/g;

  function stripHighlight(x) { return x.replace(/<w:highlight\s[^>]*\/>/g, '').replace(/<w:highlightCs\s[^>]*\/>/g, ''); }
  function setRunText(run, text) { return run.replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/, '<w:t xml:space="preserve">' + esc(text) + '</w:t>'); }
  function runHasText(run) { return /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/.test(run); }

  /** Replace the first highlighted run's text; drop other highlighted runs of the paragraph. */
  function setParaText(p, text, filled) {
    var first = true;
    return p.replace(RUN_RE, function (run) {
      if (!HL_RE.test(run)) return run;
      if (!first) return '';
      first = false;
      var r = setRunText(run, text);
      return filled ? stripHighlight(r) : r;
    });
  }
  function paraIsInline(p) {
    var inline = false;
    p.replace(RUN_RE, function (run) { if (!HL_RE.test(run) && runHasText(run) && /<w:t(?:\s[^>]*)?>[^<]+<\/w:t>/.test(run)) inline = true; return run; });
    return inline;
  }

  /**
   * Fill the highlighted (fillable) text of one table cell.
   * lines: array of strings (one paragraph each). Empty -> placeholder text kept highlighted.
   * opts.optional: when empty, write opts.emptyText (default '') un-highlighted instead of a placeholder.
   */
  function fillCell(cell, lines, ph, opts) {
    opts = opts || {};
    if (typeof lines === 'string') lines = [lines];
    lines = (lines || []).filter(nonEmpty);
    var filled = lines.length > 0, out = lines, keepHl = false;
    if (!filled) {
      if (opts.optional) { out = [opts.emptyText || '']; filled = true; }
      else { out = [ph]; keepHl = true; }
    }
    var done = false;
    var res = cell.replace(PARA_RE, function (p) {
      if (!HL_RE.test(p)) return p;
      if (done) return '';
      done = true;
      if (paraIsInline(p)) return setParaText(p, out.join(' '), !keepHl);
      return out.map(function (l) { return setParaText(p, l, !keepHl); }).join('');
    });
    if (!done) throw new Error('Template cell has no fillable (highlighted) text.');
    return res;
  }

  function parseTable(xml) {
    var rows = [], first = -1, last = -1, m;
    ROW_RE.lastIndex = 0;
    while ((m = ROW_RE.exec(xml))) { if (first < 0) first = m.index; last = m.index + m[0].length; rows.push(m[0]); }
    if (first < 0) throw new Error('Table has no rows');
    return { head: xml.slice(0, first), rows: rows, tail: xml.slice(last) };
  }
  function joinTable(t) { return t.head + t.rows.join('') + t.tail; }
  function cellsOf(row) { var out = [], m; CELL_RE.lastIndex = 0; while ((m = CELL_RE.exec(row))) out.push(m[0]); return out; }
  /** edits: { cellIndex: function(cellXml) -> cellXml } */
  function editRow(row, edits) {
    var i = -1;
    return row.replace(CELL_RE, function (c) { i++; return edits[i] ? edits[i](c) : c; });
  }
  var forcePlaceholders = false; // sanitizer mode: every field becomes its highlighted [placeholder]
  function filler(lines, ph, opts) { return function (c) { return fillCell(c, forcePlaceholders ? [] : lines, ph, forcePlaceholders ? {} : opts); }; }

  /* ---------------- per-table processors ---------------- */
  function fillHeader(xml, week) {
    var t = parseTable(xml);
    t.rows[0] = editRow(t.rows[0], { 1: filler(M.formatDate(M.opordDate(week)), '[Date]') });
    return joinTable(t);
  }

  function fillMission(xml, week, id) {
    var ev = week.events[id], t = parseTable(xml);
    var tp = M.eventTitleParts(week, id, false);
    t.rows[0] = editRow(t.rows[0], { 1: filler(tp.complete ? tp.text : '', tp.text) });
    t.rows[1] = editRow(t.rows[1], { 3: filler(M.eventDateTime(week, id), '[Date] at [Start Time]') });
    t.rows[2] = editRow(t.rows[2], { 1: filler(ev.uod, '[UOD]'), 3: filler(ev.location, '[Main Location]') });
    return joinTable(t);
  }

  function fillExec(xml, week, id) {
    var ev = week.events[id], t = parseTable(xml);
    if (t.rows.length < 2) throw new Error('Execution table needs a prototype row');
    var proto = t.rows[1], rows = ev.exec.length ? ev.exec : [{}];
    var out = [t.rows[0]];
    rows.forEach(function (r) {
      out.push(editRow(proto, {
        1: filler(r.cadets, '[Cadets]'), 2: filler(r.activity, '[Activity]'), 3: filler(r.location, '[Location]'),
        4: filler(r.time, '[Time]'), 5: filler(r.opr, '[OPR]')
      }));
    });
    t.rows = out;
    return joinTable(t);
  }

  function fillAdmin(xml, week, id) {
    var def = M.eventDef(id), ev = week.events[id], t = parseTable(xml), wx = ev.weather || {};
    var source = week.meta.weatherSource || 'AccuWeather';
    t.rows[1] = editRow(t.rows[1], { 1: filler(M.objectivesLines(def, ev), '[Objectives: GMC / POC]') });
    t.rows[3] = editRow(t.rows[3], { 2: filler(ev.conducted, '[Indoors/Outdoors]') });
    t.rows[4] = editRow(t.rows[4], {
      1: function (c) { return c.replace(/AccuWeather/g, esc(source)); },
      2: filler(wx.conditions, '[Conditions]'), 4: filler(M.normTemp(wx.high), '[High]'), 6: filler(M.normTemp(wx.low), '[Low]'),
      8: filler(M.normPct(wx.precip), '[Precip]'), 10: filler(wx.winds, '[Winds]')
    });
    t.rows[5] = editRow(t.rows[5], { 2: filler(M.formatDate(M.caoDate(week)), '[CAO Date]') });
    t.rows[6] = editRow(t.rows[6], { 2: function (c) { return fillImpact(c, ev.impactPlan || M.STANDARD_IMPACT); } });
    return joinTable(t);
  }

  var IMPACT_RPR = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>';
  function impactRun(text, bold, highlight) {
    var rpr = IMPACT_RPR;
    if (bold || highlight) {
      rpr = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman" w:hAnsi="Times New Roman"/>' +
        (bold ? '<w:b/><w:bCs/>' : '') + '<w:sz w:val="20"/><w:szCs w:val="20"/>' +
        (highlight ? '<w:highlight w:val="yellow"/><w:highlightCs w:val="yellow"/>' : '') + '</w:rPr>';
    }
    return '<w:r>' + rpr + '<w:t xml:space="preserve">' + esc(text) + '</w:t></w:r>';
  }
  function impactPara(runs) {
    return '<w:p><w:pPr><w:spacing w:after="0" w:before="0"/><w:jc w:val="left"/></w:pPr>' + runs + '</w:p>';
  }
  /** Replace the Impact Plan cell. A leading cold-weather lead-in is bold. */
  function fillImpact(cell, text) {
    var blocks = String(text || M.STANDARD_IMPACT).split(/\n\s*\n/).map(function (b) { return b.trim(); }).filter(Boolean);
    if (!blocks.length) blocks = [M.STANDARD_IMPACT];
    var paras = blocks.map(function (block) {
      var m = /^((?:Extreme )?Cold Weather Gear \([^)]+\):)\s*([\s\S]*)$/.exec(block);
      if (m) return impactPara(impactRun(m[1], true, false) + impactRun(m[2] ? ' ' + m[2] : '', false, false));
      return impactPara(impactRun(block, false, false));
    }).join('');
    var first = cell.indexOf('<w:p>');
    var last = cell.lastIndexOf('</w:p>');
    if (first < 0 || last < 0) throw new Error('Impact Plan cell has no paragraph.');
    return cell.slice(0, first) + paras + cell.slice(last + '</w:p>'.length);
  }
  function boldRowXml(row) {
    return row.replace(/<w:rPr>/g, '<w:rPr><w:b/><w:bCs/>');
  }

  function fillRisk(xml, week, id) {
    var ev = week.events[id], t = parseTable(xml);
    if (t.rows.length < 6) throw new Error('Risk table has unexpected shape');
    var proto = t.rows[4], overallRow = t.rows[t.rows.length - 1];
    var out = t.rows.slice(0, 4);
    var tp = M.eventTitleParts(week, id, true);
    out[0] = editRow(out[0], { 0: filler(tp.complete ? tp.text : '', tp.text) });
    var rows = ev.risk.length ? ev.risk : [{}];
    rows.forEach(function (r) {
      var assess = (r.severity && r.prob) ? M.riskAssess(r.severity, r.prob) : '';
      var rowXml = editRow(proto, {
        0: filler(r.hazard, '[Hazard / Causes]'), 1: filler(r.severity, '[Severity]'), 2: filler(r.prob, '[Prob]'), 3: filler(assess, '[Assessment]'),
        4: filler(r.control, '[Mitigation Measure]'), 5: filler(r.residual, '[New Assessment]'), 6: filler(r.method, '[Method]')
      });
      out.push(r.bold ? boldRowXml(rowXml) : rowXml);
    });
    var o = M.overallRisk(ev);
    out.push(editRow(overallRow, {
      1: filler(o.before, '[Overall Risk]'), 3: filler(o.after, '[Risk After Controls]'),
      5: filler(o.detCcInitials, '[Det/CC Initials or N/A]')
    }));
    t.rows = out;
    return joinTable(t);
  }

  function fillHours(xml, week) {
    var t = parseTable(xml), h = M.computeHours(week);
    if (t.rows.length < 8) throw new Error('Hours table has unexpected shape');
    var proto = t.rows[2], total = t.rows[6], just = t.rows[7];
    var out = t.rows.slice(0, 2);
    h.rows.forEach(function (r) {
      out.push(editRow(proto, {
        0: filler(r.day, r.day || '[Day]'), 1: filler(r.event, r.event || '[Event]'), 2: filler(r.time, '[Time]'), 3: filler(r.hours, '[Hours]')
      }));
    });
    out.push(editRow(total, { 1: filler(h.totalMinutes > 0 ? h.totalHours : '', '[Total]') }));
    var j = String(week.routing.detCcJustification || '').trim();
    out.push(editRow(just, { 0: filler(j || (h.over6 ? '' : 'N/A'), '[Justification or N/A]') }));
    t.rows = out;
    return joinTable(t);
  }

  /* ---------------- document assembly ---------------- */
  function splitDocument(xml) {
    var a = xml.indexOf('<w:body>') + '<w:body>'.length, b = xml.lastIndexOf('</w:body>');
    if (a < 8 || b < 0) throw new Error('word/document.xml has no body');
    var inner = xml.slice(a, b), items = [], m, consumed = 0;
    BODY_ITEM_RE.lastIndex = 0;
    while ((m = BODY_ITEM_RE.exec(inner))) {
      if (m.index !== consumed) throw new Error('Unexpected content in document body');
      var x = m[0];
      items.push({ t: x.indexOf('<w:tbl>') === 0 ? 'tbl' : (x.indexOf('<w:sectPr') === 0 ? 'sect' : 'p'), xml: x });
      consumed = m.index + x.length;
    }
    if (consumed !== inner.length) throw new Error('Unparsed content at end of document body');
    return { head: xml.slice(0, a), tail: xml.slice(b), items: items };
  }

  function buildDocumentXml(xml, week, o) {
    forcePlaceholders = !!(o && o.placeholders);
    try { return buildDocumentXmlInner(xml, week); } finally { forcePlaceholders = false; }
  }
  function buildDocumentXmlInner(xml, week) {
    var doc = splitDocument(xml);
    var tblIdx = [];
    doc.items.forEach(function (it, i) { if (it.t === 'tbl') tblIdx.push(i); });
    if (tblIdx.length !== TABLE_COUNT) throw new Error('Template must contain ' + TABLE_COUNT + ' tables (found ' + tblIdx.length + ').');
    function tbl(n) { return doc.items[tblIdx[n]]; }

    tbl(T_HEADER).xml = fillHeader(tbl(T_HEADER).xml, week);
    function blockFor(kind) {
      var startTable = kind === 'PT' ? T_FIRST_EVENT : T_FIRST_EVENT + T_PER_EVENT;
      var start = tblIdx[startTable], end = tblIdx[startTable + 3] + 1;
      return doc.items.slice(start, end + 1).map(function (it) { return { t: it.t, xml: it.xml }; });
    }
    var ptProto = blockFor('PT'), llabProto = blockFor('LLAB');
    var builtEvents = [];
    M.eventIds(week).forEach(function (id) {
      var ev = week.events[id];
      if (!ev || !ev.enabled) return;
      var def = M.eventDef(id);
      var block = (def.kind === 'PT' ? ptProto : llabProto).map(function (it) { return { t: it.t, xml: it.xml }; });
      var tables = [];
      block.forEach(function (it, i) { if (it.t === 'tbl') tables.push(i); });
      block[tables[0]].xml = fillMission(block[tables[0]].xml, week, id);
      block[tables[1]].xml = fillExec(block[tables[1]].xml, week, id);
      block[tables[2]].xml = fillAdmin(block[tables[2]].xml, week, id);
      block[tables[3]].xml = fillRisk(block[tables[3]].xml, week, id);
      builtEvents = builtEvents.concat(block);
    });
    var hoursStart = tblIdx[T_HOURS];
    var tailItems = doc.items.slice(hoursStart).map(function (it) { return { t: it.t, xml: it.xml }; });
    var hoursTables = [];
    tailItems.forEach(function (it, i) { if (it.t === 'tbl') hoursTables.push(i); });
    tailItems[hoursTables[0]].xml = fillHours(tailItems[hoursTables[0]].xml, week);
    var keep = doc.items.slice(0, tblIdx[T_FIRST_EVENT]).concat(builtEvents, tailItems);
    // Page breaks: the template separates pages with an empty paragraph holding a hard page break. When a table fills a whole
    // page (long Execution / Risk lists) that paragraph lands on the next page and its break leaves a blank page. A zero-height
    // "page break before" paragraph starts the next page just the same but can never create an empty one.
    keep.forEach(function (it) {
      if (it.t === 'p' && /<w:br w:type="page"\/>/.test(it.xml)) it.xml = SOFT_PAGE_BREAK;
    });
    var out = doc.head + keep.map(function (it) { return it.xml; }).join('') + doc.tail;
    return out;
  }

  function countHighlights(xml) { var m = xml.match(/<w:highlight\s/g); return m ? m.length : 0; }

  function updateCoreProps(xml, week) {
    var title = 'Det 250 SPMT OPORD ' + (week.meta.semester || '') + ' TW' + (week.meta.trainingWeek || '');
    var now = new Date().toISOString();
    return xml.replace(/<dc:title>[\s\S]*?<\/dc:title>/, '<dc:title>' + esc(title.trim()) + '</dc:title>')
      .replace(/(<dcterms:modified[^>]*>)[\s\S]*?(<\/dcterms:modified>)/, '$1' + now + '$2');
  }

  /** Build the .docx. opts: { JSZip, templateBytes } (browser passes nothing - uses globals / loadTemplate()). */
  async function buildDocx(week, opts) {
    opts = opts || {};
    var JSZip = opts.JSZip || (typeof self !== 'undefined' ? self.JSZip : undefined) || (typeof globalThis !== 'undefined' ? globalThis.JSZip : undefined);
    if (!JSZip) throw new Error('JSZip is not loaded.');
    var bytes = opts.templateBytes || await loadTemplate();
    var zip = await JSZip.loadAsync(bytes);
    var docFile = zip.file('word/document.xml');
    if (!docFile) throw new Error('Template is missing word/document.xml');
    var xml = await docFile.async('string');
    var outXml = buildDocumentXml(xml, week);
    zip.file('word/document.xml', outXml, { createFolders: false });
    var core = zip.file('docProps/core.xml');
    if (core) zip.file('docProps/core.xml', updateCoreProps(await core.async('string'), week), { createFolders: false });
    var data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    return { data: data, filename: M.fileName(week), unfilled: countHighlights(outXml) };
  }

  /** Browser template loader: fetch the bundled file, fall back to the embedded copy (works from file://). */
  async function loadTemplate() {
    var g = (typeof self !== 'undefined') ? self : globalThis;
    try {
      var version = '';
      try {
        var meta = g.document && g.document.querySelector && g.document.querySelector('meta[name="asset-version"]');
        version = meta && (meta.getAttribute('content') || meta.content) ? String(meta.getAttribute('content') || meta.content).trim() : '';
      } catch (e) { version = ''; }
      var templateUrl = 'assets/opord-template.docx' + (version ? ('?v=' + encodeURIComponent(version)) : '');
      var res = await g.fetch(templateUrl, { cache: 'no-cache' });
      if (res.ok) return await res.arrayBuffer();
    } catch (e) { /* fall through to embedded copy */ }
    if (g.OPORD_TEMPLATE_B64) {
      var bin = g.atob(g.OPORD_TEMPLATE_B64), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    throw new Error('Could not load assets/opord-template.docx');
  }

  return {
    TABLE_COUNT: TABLE_COUNT, buildDocx: buildDocx, buildDocumentXml: buildDocumentXml, loadTemplate: loadTemplate,
    countHighlights: countHighlights, splitDocument: splitDocument, parseTable: parseTable, fillCell: fillCell, esc: esc
  };
});
