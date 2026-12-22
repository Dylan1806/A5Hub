'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'sheets', 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'sheets', 'trainer.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'sheets', 'trainer.css'), 'utf8');

test('trainer sheet keeps per-box A and NCG and drops whole-row absent', () => {
  assert.ok(html.includes('data-level="A"'));
  assert.ok(html.includes('data-level="NCG"'));
  assert.ok(!html.includes('rowAbsentBtn'));
  assert.ok(!html.includes('A for whole row'));
  assert.ok(!js.includes('A row'));
  assert.ok(!js.includes('toggleRowAbsent'));
  assert.ok(!js.includes('data-row-absent'));
  assert.ok(!css.includes('.row-absent'));
});

test('cadet name cells stay table cells so rows line up', () => {
  assert.ok(!/table\.grid td\.name\s*\{[^}]*display:\s*flex/.test(css));
  assert.ok(js.includes('<td class="name">${esc(c.name)}</td>'));
});

test('submit is blocked while any open box is blank', () => {
  assert.ok(!js.includes('Submit anyway?'));
  assert.ok(js.includes('still blank'));
  assert.ok(js.includes('if (blank > 0)'));
});

test('objective header still uses the exact Objective Proficiencies wording', () => {
  assert.ok(html.includes('Objective Proficiencies'));
});
