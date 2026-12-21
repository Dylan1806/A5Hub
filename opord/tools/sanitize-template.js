#!/usr/bin/env node
/*
 * tools/sanitize-template.js
 * One-time tool used to create assets/opord-template.docx from a filled-in Det 250 OPORD.
 * Every highlighted (week-specific) field - names, dates, Week-specific text - is replaced by a generic
 * bracketed placeholder using the same code path the app uses for blank fields. Tables, borders, shading,
 * fonts, logos, footer and the Risk Assessment Matrix are untouched.
 *
 *   node tools/sanitize-template.js <source.docx> <output.docx>
 */
const fs = require('fs');
const path = require('path');
const JSZip = require('../js/vendor/jszip.min.js');
const M = require('../js/opord-model.js');
const B = require('../js/docx-builder.js');

(async () => {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) { console.error('usage: node tools/sanitize-template.js <source.docx> <output.docx>'); process.exit(2); }
  const zip = await JSZip.loadAsync(fs.readFileSync(src));
  const xml = await zip.file('word/document.xml').async('string');
  const doc = B.splitDocument(xml);
  const tables = doc.items.filter(i => i.t === 'tbl').map(i => B.parseTable(i.xml));
  // A blank week whose Execution / Risk row counts equal the source template's counts.
  const week = M.createEmptyWeek({ defaults: false });
  M.EVENT_IDS.forEach((id, k) => {
    const base = 2 + k * 4;
    week.events[id].conducted = '';
    week.events[id].exec = Array.from({ length: tables[base + 1].rows.length - 1 }, () => M.execRow());
    week.events[id].risk = Array.from({ length: tables[base + 3].rows.length - 5 }, () => M.riskRow('', '', '', '', '', ''));
  });
  zip.file('word/document.xml', B.buildDocumentXml(xml, week, { placeholders: true }), { createFolders: false });
  // neutral document properties
  zip.file('docProps/core.xml', (await zip.file('docProps/core.xml').async('string'))
    .replace(/<dc:title>[\s\S]*?<\/dc:title>/, '<dc:title>Det 250 SPMT OPORD Template</dc:title>')
    .replace(/<dc:creator>[\s\S]*?<\/dc:creator>/, '<dc:creator>AFROTC Detachment 250</dc:creator>')
    // neutral template dates (the source file's real creation date is not carried over)
    .replace(/(<dcterms:created[^>]*>)[\s\S]*?(<\/dcterms:created>)/, '$12027-01-01T00:00:00.000Z$2')
    .replace(/(<dcterms:modified[^>]*>)[\s\S]*?(<\/dcterms:modified>)/, '$12027-01-01T00:00:00.000Z$2'), { createFolders: false });
  const data = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, data);
  const after = await (await JSZip.loadAsync(data)).file('word/document.xml').async('string');
  console.log('wrote', out, data.length, 'bytes; highlighted placeholder runs:', B.countHighlights(after));
})();
