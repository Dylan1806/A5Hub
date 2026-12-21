'use strict';
const fs = require('fs');
const path = require('path');
const JSZip = require('../js/vendor/jszip.min.js');
const M = require('../js/opord-model.js');
const B = require('../js/docx-builder.js');
const root = path.join(__dirname, '..');
const templateBytes = fs.readFileSync(path.join(root, 'assets', 'opord-template.docx'));

async function build(week) { return B.buildDocx(week, { JSZip, templateBytes }); }
async function docXml(data) { return (await JSZip.loadAsync(data)).file('word/document.xml').async('string'); }
function textOf(xml) { return (xml.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('\n'); }
function unesc(t) { return t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); }
function tablesOf(xml) { return xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) || []; }
function rowsOf(tbl) { return tbl.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g) || []; }
function walk(dir, out) {
  out = out || [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
module.exports = { fs, path, JSZip, M, B, root, templateBytes, build, docXml, textOf, unesc, tablesOf, rowsOf, walk };
