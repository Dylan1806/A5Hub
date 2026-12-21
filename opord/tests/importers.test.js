'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { JSZip, M, build } = require('./_helpers');
const I = require('../js/importers.js');

test('upload slots: status text, docx table reader (real OPORD), xlsx reader (synthetic workbook)', async () => {
  assert.strictEqual(I.STATUS_TEXT, 'Ready for S27 template \u2014 upload slots wired up; automatic field mapping will activate once S27 CONOPS & PT Plan templates are added');
  const docx = (await build(M.createDemoWeek())).data;
  const p = await I.parseDocx(docx, JSZip);
  assert.strictEqual(p.tables.length, 25);
  assert.ok(p.tables[2][0].join(' ').includes('Week 2 - Monday PT'));
  assert.ok(p.tables[3].length === 3 && p.tables[3][1].includes('Check-In'));
  assert.match(I.describeParsed(p), /25 tables/);

  const z = new JSZip();
  z.file('[Content_Types].xml', '<Types/>');
  z.file('xl/workbook.xml', '<workbook xmlns:r="r"><sheets><sheet name="Week 2 &amp; 3" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>');
  z.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>');
  z.file('xl/sharedStrings.xml', '<sst><si><t>Activity</t></si><si><r><t>Check</t></r><r><t>-In</t></r></si><si><t>R&amp;R</t></si></sst>');
  z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>0605</v></c></row><row r="2"><c r="B2" t="s"><v>1</v></c><c r="C2" t="inlineStr"><is><t>inline</t></is></c><c r="D2" t="s"><v>2</v></c></row></sheetData></worksheet>');
  z.file('xl/worksheets/sheet2.xml', '<worksheet><sheetData/></worksheet>');
  const x = await I.parseXlsx(await z.generateAsync({ type: 'uint8array' }), JSZip);
  assert.deepStrictEqual(x.sheets.map((s) => s.name), ['Week 2 & 3', 'Notes']);
  assert.deepStrictEqual(x.sheets[0].rows, [['Activity', '', '0605'], ['', 'Check-In', 'inline', 'R&R']]);
  assert.match(I.describeParsed(x), /2 sheet/);
  await assert.rejects(() => I.parseUpload('notes.txt', new Uint8Array(3), JSZip), /\.docx or \.xlsx/);
  await assert.rejects(() => I.parseDocx(new Uint8Array([1, 2, 3]), JSZip));
});

test('importer registry: no importers yet -> status message; a registered importer patches the week', () => {
  const week = M.createDemoWeek();
  const parsed = { type: 'docx', paragraphs: [], tables: [[['Tue topic', 'Brand New Topic']]] };
  let r = I.runImporters('conops', parsed, week);
  assert.strictEqual(r.matched, false);
  assert.strictEqual(r.message, I.STATUS_TEXT);
  assert.deepStrictEqual(I.listImporters(), []);
  I.registerImporter({ id: 'test-conops', kind: 'conops', label: 'Test CONOPS',
    detect: (p) => p.type === 'docx' && p.tables.length === 1,
    map: (p) => ({ patch: { events: { tue_llab: { topic: p.tables[0][0][1] } } }, notes: ['Set the Tuesday topic.'] }) });
  r = I.runImporters('conops', parsed, week);
  assert.strictEqual(r.matched, true);
  assert.strictEqual(r.week.events.tue_llab.topic, 'Brand New Topic');
  assert.strictEqual(r.week.events.tue_llab.exec.length, 5, 'rest of the week untouched');
  assert.strictEqual(I.runImporters('ptplan', parsed, week).matched, false, 'kinds are separate');
  assert.strictEqual(I.runImporters('conops', { type: 'xlsx', sheets: [] }, week).matched, false);
  assert.throws(() => I.registerImporter({ id: 'x' }), /needs id, kind/);
});

test('drafts and autosave: JSON round trip and localStorage-style store survive bad data', () => {
  const week = M.createDemoWeek();
  assert.deepStrictEqual(I.loadDraftText(I.saveDraftText(week)), M.normalizeWeek(week));
  const mem = {};
  const store = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } };
  const a = I.createAutosave(store);
  assert.strictEqual(a.load(), null);
  assert.strictEqual(a.save(week), true);
  assert.deepStrictEqual(a.load().week, M.normalizeWeek(week));
  mem[I.STORAGE_KEY] = '{broken';
  assert.strictEqual(a.load(), null);
  a.clear();
  assert.strictEqual(a.load(), null);
  assert.strictEqual(I.createAutosave({ setItem() { throw new Error('quota'); } }).save(week), false);
  assert.deepStrictEqual(I.loadSampleWeek(), M.createDemoWeek());
});
