'use strict';
// Loads index.html + every script in jsdom and clicks through the real UI. Skipped when jsdom is not installed
// (it is an optional devDependency: npm i -D jsdom).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let JSDOM = null;
try { JSDOM = require('jsdom').JSDOM; } catch (e) {
  try { JSDOM = require(require.resolve('jsdom', { paths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean) })).JSDOM; } catch (e2) { /* not installed */ }
}
const root = path.join(__dirname, '..');

test('UI smoke test (jsdom): tabs render, demo loads, download builds a .docx', { skip: !JSDOM && 'jsdom not installed' }, async () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', (e) => errors.push(e.message));
  w.confirm = () => true;
  w.scrollTo = () => {};
  let downloaded = null;
  w.URL.createObjectURL = (blob) => { downloaded = blob; return 'blob:test'; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {};
  // JSZip runs in the Node realm (jsdom has no setImmediate/MessageChannel scheduling for it); the page code is unchanged.
  w.JSZip = require('../js/vendor/jszip.min.js');
  const tpl = fs.readFileSync(path.join(root, 'assets', 'opord-template.docx'));
  w.fetch = async () => ({ ok: true, arrayBuffer: async () => tpl.buffer.slice(tpl.byteOffset, tpl.byteOffset + tpl.byteLength) });
  for (const f of ['js/template-embedded.js', 'js/opord-model.js', 'js/docx-builder.js', 'js/weather.js', 'js/cold-weather.js', 'js/importers.js', 'js/source-import.js', 'js/preview.js', 'js/app.js']) {
    w.eval(fs.readFileSync(path.join(root, f), 'utf8'));
  }
  const doc = w.document;
  const tabs = () => [...doc.querySelectorAll('#tabs .tab')];
  assert.strictEqual(tabs().length, 7, 'seven tabs');
  // blank week: every tab renders
  for (let i = 0; i < 7; i++) { tabs()[i].click(); assert.ok(doc.querySelector('#panel').children.length > 0, 'tab ' + i + ' has content'); }
  // load demo
  doc.getElementById('btn-sample').click();
  assert.match(doc.getElementById('side').textContent, /100%/);
  for (let i = 0; i < 7; i++) { tabs()[i].click(); assert.ok(doc.querySelector('#panel').textContent.length > 20); }
  // edit a field through the DOM and confirm the model changed
  tabs()[1].click();
  const loc = [...doc.querySelectorAll('#panel input[type=text]')].find((el) => el.value === 'Main Gym');
  assert.ok(loc, 'main location input present');
  loc.value = 'Alt Gym'; loc.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.strictEqual(w.OPORD_APP.getWeek().events.mon_pt.location, 'Alt Gym');
  // add a preset risk group
  const before = w.OPORD_APP.getWeek().events.mon_pt.risk.length;
  const btn = [...doc.querySelectorAll('#panel button')].find((b) => b.textContent === '+ Blank row');
  btn.click();
  assert.strictEqual(w.OPORD_APP.getWeek().events.mon_pt.risk.length, before + 1);
  // download
  doc.getElementById('btn-download').click();
  for (let i = 0; i < 100 && !downloaded; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(downloaded && downloaded.size > 50000, 'a .docx blob was produced; toast: ' + doc.getElementById('toast').textContent);
  assert.deepStrictEqual(errors, []);
});
