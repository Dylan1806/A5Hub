'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const os = require('os');
const { fs, path, JSZip, M, B, root, templateBytes, build, docXml, textOf, unesc, tablesOf, rowsOf } = require('./_helpers');

// Template row counts (Execution = header + rows; Risk = 4 header rows + rows + overall row)
const EVENT_TABLE_BASE = { mon_pt: 2, tue_llab: 6, wed_pt: 10, thu_bc_llab: 14, thu_bcl_llab: 18 };

test('template is intact: 25 tables, 2 logos, footer page number, relationships, risk matrix, checkboxes', async () => {
  const z = await JSZip.loadAsync(templateBytes);
  const xml = await z.file('word/document.xml').async('string');
  assert.strictEqual(tablesOf(xml).length, 25);
  assert.deepStrictEqual(Object.keys(z.files).filter((n) => n.startsWith('word/media/')).length, 2);
  assert.match(await z.file('word/footer1.xml').async('string'), /instrText[^>]*>PAGE</);
  const rels = await z.file('word/_rels/document.xml.rels').async('string');
  assert.strictEqual((rels.match(/relationships\/image/g) || []).length, 2);
  assert.strictEqual((xml.match(/<w:drawing/g) || []).length, 2);
  assert.strictEqual((xml.match(/<w:sdt>/g) || []).length, 4);
  const matrix = textOf(tablesOf(xml)[24]);
  for (const s of ['Risk Assessment Matrix (DAFI 90-802)', 'Extremely High', 'Catastrophic (I)', 'Negligible (IV)', 'Unlikely (E)']) assert.ok(matrix.includes(s), s);
  assert.strictEqual(B.TABLE_COUNT, 25);
});

test('demo week -> real .docx: all 25 tables valid, every field populated, no yellow left', async () => {
  const week = M.createDemoWeek();
  const res = await build(week);
  assert.strictEqual(res.filename, 'S27_TW2_SPMT_OPORD.docx');
  assert.strictEqual(res.unfilled, 0);
  const z = await JSZip.loadAsync(res.data);
  const xml = await z.file('word/document.xml').async('string');
  const tables = tablesOf(xml);
  assert.strictEqual(tables.length, 25);
  assert.strictEqual(B.countHighlights(xml), 0, 'no yellow highlight remains');
  assert.ok(!/<w:highlight/.test(xml));
  const text = unesc(textOf(xml));
  assert.strictEqual((text.match(/\[[A-Z][A-Za-z\/ :,-]*\]/g) || []).length, 0, 'no bracketed placeholders remain');
  // balanced structure
  for (const tag of ['w:tbl', 'w:tr', 'w:tc', 'w:p']) {
    const open = (xml.match(new RegExp('<' + tag + '[ >]', 'g')) || []).length, close = (xml.match(new RegExp('</' + tag + '>', 'g')) || []).length;
    assert.strictEqual(open, close, tag + ' balanced');
  }
  // header + dates
  assert.ok(text.includes('20 Jan 2027'), 'OPORD date');
  assert.ok(text.includes('19 Jan 2027'), 'CAO date');
  for (const [id, expect] of Object.entries({ mon_pt: '25 Jan 2027 at 0605', tue_llab: '26 Jan 2027 at 0605', wed_pt: '27 Jan 2027 at 0605', thu_bc_llab: '28 Jan 2027 at 0605', thu_bcl_llab: '28 Jan 2027 at 0605' })) {
    const base = EVENT_TABLE_BASE[id] - 2 + 2; // mission table index = 2 + 4k
    assert.ok(textOf(tables[base]).includes(expect), id + ' date/time');
  }
  // every demo value is present in the right event's tables
  for (const id of M.EVENT_IDS) {
    const ev = week.events[id], k = M.EVENT_IDS.indexOf(id), b = 2 + k * 4;
    const mission = unesc(textOf(tables[b])), exec = unesc(textOf(tables[b + 1])), admin = unesc(textOf(tables[b + 2])), risk = unesc(textOf(tables[b + 3]));
    assert.ok(mission.includes(M.eventTitle(week, id)), id + ' mission title');
    assert.ok(mission.includes(ev.uod) && mission.includes(ev.location), id + ' uod/location');
    ev.exec.forEach((r) => { for (const f of ['cadets', 'activity', 'location', 'time', 'opr']) assert.ok(exec.includes(r[f]), id + ' exec ' + f + ' ' + r[f]); });
    M.objectivesLines(M.eventDef(id), ev).forEach((l) => assert.ok(admin.includes(l), id + ' objective line'));
    assert.ok(admin.includes(ev.conducted), id + ' conducted');
    assert.ok(admin.includes(ev.weather.conditions) && admin.includes(M.normTemp(ev.weather.high)) && admin.includes(M.normTemp(ev.weather.low)) && admin.includes(M.normPct(ev.weather.precip)) && admin.includes(ev.weather.winds), id + ' weather');
    assert.ok(admin.includes('19 Jan 2027'), id + ' CAO');
    assert.ok(risk.includes(M.eventTitle(week, id, true)), id + ' risk title');
    ev.risk.forEach((r) => {
      for (const f of ['hazard', 'control', 'method']) assert.ok(risk.includes(r[f]), id + ' risk ' + f);
      assert.ok(risk.includes(M.riskAssess(r.severity, r.prob)));
    });
    const o = M.overallRisk(ev);
    assert.ok(risk.includes('Overall Risk Assessment') && risk.includes(o.before) && risk.includes(o.after));
  }
  // weekly hours table
  const hours = unesc(textOf(tables[22]));
  for (const s of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', '0605-0720', '0605-0800', 'BC 0605-0730; BCL 0605-0735', '1.3', '1.9', '1.5', 'Total for a cadet this week', '5.9', 'Justification:']) assert.ok(hours.includes(s), 'hours: ' + s);
  assert.match(hours, /Justification:\s*\nN\/A/);
  // approval + matrix are untouched (byte for byte)
  const tplXml = await (await JSZip.loadAsync(templateBytes)).file('word/document.xml').async('string');
  const tplTables = tablesOf(tplXml);
  assert.strictEqual(tables[23], tplTables[23], 'approval table unchanged');
  assert.strictEqual(tables[24], tplTables[24], 'risk matrix unchanged');
  assert.strictEqual(tables[1], tplTables[1], 'situation table unchanged');
});

test('execution and risk row counts match exactly (shrinks and grows from the template)', async () => {
  const week = M.createDemoWeek();
  const res = await build(week);
  const tables = tablesOf(await docXml(res.data));
  const expectExec = { mon_pt: 2, tue_llab: 5, wed_pt: 5, thu_bc_llab: 4, thu_bcl_llab: 8 };
  M.EVENT_IDS.forEach((id, k) => {
    const b = 2 + k * 4;
    assert.strictEqual(week.events[id].exec.length, expectExec[id]);
    assert.strictEqual(rowsOf(tables[b + 1]).length, 1 + expectExec[id], id + ' execution rows');
    assert.strictEqual(rowsOf(tables[b + 3]).length, 4 + week.events[id].risk.length + 1, id + ' risk rows');
  });
  // grow beyond anything in the template, shrink to the minimum
  const w2 = M.createDemoWeek();
  w2.events.tue_llab.exec = Array.from({ length: 14 }, (_, i) => M.execRow('ALL', 'Activity ' + i, 'Room ' + i, '06' + String(10 + i).padStart(2, '0') + '-06' + String(11 + i).padStart(2, '0'), 'OPR'));
  w2.events.mon_pt.exec = [w2.events.mon_pt.exec[0]];
  w2.events.wed_pt.risk = [w2.events.wed_pt.risk[0]];
  w2.events.thu_bc_llab.risk = Array.from({ length: 15 }, (_, i) => M.riskRow('Hazard ' + i, 'IV', 'D', 'Control ' + i, 'Low', 'Method ' + i));
  const t2 = tablesOf(await docXml((await build(w2)).data));
  assert.strictEqual(rowsOf(t2[7]).length, 15);
  assert.strictEqual(rowsOf(t2[3]).length, 2);
  assert.strictEqual(rowsOf(t2[11 + 0 + 0]).length >= 1, true);
  assert.strictEqual(rowsOf(t2[2 + 4 * 2 + 3]).length, 4 + 1 + 1);
  assert.strictEqual(rowsOf(t2[2 + 4 * 3 + 3]).length, 4 + 15 + 1);
  assert.strictEqual(t2.length, 25);
});

test('filled fields lose the yellow highlight but unfilled fields keep placeholder + highlight', async () => {
  const week = M.createDemoWeek();
  week.events.tue_llab.location = '';
  week.events.mon_pt.weather.winds = '';
  week.events.wed_pt.exec[1].opr = '';
  const res = await build(week);
  assert.strictEqual(res.unfilled, 3);
  const xml = await docXml(res.data);
  assert.strictEqual(B.countHighlights(xml), 3);
  assert.ok(/<w:highlight[^>]*\/>[^]*?<w:t[^>]*>\[Main Location\]/.test(xml));
  const text = textOf(xml);
  for (const p of ['[Main Location]', '[Winds]', '[OPR]']) assert.ok(text.includes(p), p);
  const blank = await build(M.createEmptyWeek({ defaults: false }));
  assert.ok(blank.unfilled > 100);
  const bx = await docXml(blank.data);
  assert.strictEqual(tablesOf(bx).length, 25);
  assert.ok(textOf(bx).includes('[Training Week] - Tuesday LLAB: [LLAB Topic]'));
});

test('disabled events are removed together with their pages and hours row', async () => {
  const week = M.createDemoWeek();
  week.events.thu_bcl_llab.enabled = false;
  week.events.mon_pt.enabled = false;
  const xml = await docXml((await build(week)).data);
  const tables = tablesOf(xml);
  assert.strictEqual(tables.length, 25 - 8);
  const text = unesc(textOf(xml));
  assert.ok(!text.includes('Monday PT') && !text.includes('BCL LLAB: Sample'));
  assert.ok(text.includes('Thursday BC LLAB'));
  const hrows = rowsOf(tables[tables.length - 3]).map((r) => unesc(textOf(r)));
  assert.strictEqual(hrows.length, 2 + 3 + 2, 'Tue, Wed, Thu rows + title/header/total/justification');
  assert.ok(hrows[4].includes('Thursday') && hrows[4].includes('BC LLAB') && !hrows[4].includes('BC LLAB or BCL'));
  assert.ok(!hrows.some((r) => r.startsWith('Monday')));
  assert.strictEqual(B.countHighlights(xml), 0);
});

test('forecast source label, XML escaping and Det/CC rules are applied', async () => {
  const week = M.createDemoWeek();
  week.meta.weatherSource = 'NWS';
  week.events.mon_pt.risk.push(M.riskRow('Slips & falls <on ice> "quoted"', 'II', 'C', 'Use salt & sand', 'Medium', 'Spotters > 2'));
  week.events.mon_pt.exec[0].activity = 'Check-In & Warm <up>';
  week.routing.detCcJustification = 'Extra hour approved for a make-up event';
  const xml = await docXml((await build(week)).data);
  const text = unesc(textOf(xml));
  assert.ok(!text.includes('AccuWeather') && text.includes('NWS'));
  assert.ok(text.includes('Slips & falls <on ice> "quoted"') && text.includes('Use salt & sand'));
  assert.ok(text.includes('Check-In & Warm <up>'));
  assert.ok(text.includes('Det/CC Initials:'));
  const risk = unesc(textOf(tablesOf(xml)[5]));
  assert.ok(risk.includes('________'), 'Medium after controls leaves the Det/CC initials line blank');
  assert.ok(text.includes('Extra hour approved for a make-up event'));
  assert.strictEqual(B.countHighlights(xml), 0);
});

test('package parts survive: logos, footer, relationships, content types, styles are byte-identical', async () => {
  const a = await JSZip.loadAsync(templateBytes), b = await JSZip.loadAsync((await build(M.createDemoWeek())).data);
  assert.deepStrictEqual(Object.keys(b.files).sort(), Object.keys(a.files).sort());
  for (const name of Object.keys(a.files)) {
    if (name === 'word/document.xml' || name === 'docProps/core.xml' || a.files[name].dir) continue;
    const x = await a.file(name).async('uint8array'), y = await b.file(name).async('uint8array');
    assert.ok(Buffer.compare(Buffer.from(x), Buffer.from(y)) === 0, name + ' unchanged');
  }
  const out = await b.file('word/document.xml').async('string');
  assert.strictEqual((out.match(/<w:drawing/g) || []).length, 2, 'both logos still referenced');
  assert.ok(out.includes('<w:footerReference') && out.includes('<w:sectPr'), 'footer reference + section kept');
  assert.strictEqual((out.match(/<w:sdt>/g) || []).length, 4, 'approval checkboxes kept');
  assert.strictEqual((out.match(/<w:pageBreakBefore\/>/g) || []).length, 10, 'all 10 page breaks kept (as zero-height page-break-before paragraphs, so a full page never leaves a blank page)');
  assert.ok(!/w:type="page"/.test(out));
  assert.match(await b.file('docProps/core.xml').async('string'), /SPMT OPORD S27 TW2/);
});

test('output opens in python-docx / lxml and passes the independent checks', { skip: !(spawnSync('python3', ['-c', 'import docx, lxml']).status === 0) && 'python-docx/lxml not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opord-'));
  const file = path.join(dir, 'demo.docx');
  fs.writeFileSync(file, (await build(M.createDemoWeek())).data);
  const r = spawnSync('python3', [path.join(__dirname, 'verify_docx.py'), file], { encoding: 'utf8', cwd: dir });
  assert.strictEqual(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.strictEqual(o.zip_ok, true);
  assert.strictEqual(o.xml_well_formed, true);
  assert.strictEqual(o.tables, 25);
  assert.strictEqual(o.images, 2);
  assert.strictEqual(o.drawings, 2);
  assert.strictEqual(o.highlights, 0);
  assert.strictEqual(o.unfilled_placeholders, 0);
  assert.strictEqual(o.footer_has_page_field, true);
  assert.ok(o.text_chars > 5000);
  // row counts as python-docx sees them
  const execRows = [1 + 2, 1 + 5, 1 + 5, 1 + 4, 1 + 8];
  M.EVENT_IDS.forEach((id, k) => assert.strictEqual(o.table_rows[3 + k * 4], execRows[k], id));
  // blank week still produces a valid, openable document
  const f2 = path.join(dir, 'blank.docx');
  fs.writeFileSync(f2, (await build(M.createEmptyWeek({ defaults: false }))).data);
  const r2 = spawnSync('python3', [path.join(__dirname, 'verify_docx.py'), f2], { encoding: 'utf8', cwd: dir });
  assert.strictEqual(r2.status, 0, r2.stderr);
  const o2 = JSON.parse(r2.stdout);
  assert.strictEqual(o2.tables, 25);
  assert.ok(o2.highlights > 100 && o2.unfilled_placeholders > 50);
  fs.rmSync(dir, { recursive: true, force: true });
});
