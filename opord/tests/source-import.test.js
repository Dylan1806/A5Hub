'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { JSZip, M, build, docXml, textOf, unesc } = require('./_helpers');
const I = require('../js/importers.js');
const S = require('../js/source-import.js');
const F = require('./fixtures/make-source-docx.js');

async function parse(bytes) { return I.parseDocx(bytes, JSZip); }

test('docx reader joins split runs, attributed paragraphs, self-closing empties, and merged PT locations', async () => {
  const pt = await parse(await F.ptDocx());
  assert.ok(pt.paragraphs[0].includes('WEEK 3 MONDAY WORKOUT'));
  assert.strictEqual(pt.tables.length, 2);
  assert.strictEqual(pt.tables[0][1][2], 'Sample Gym');
  assert.strictEqual(pt.tables[0][4][2], 'Sample Gym', 'vMerge continuation copies the first location');
  const conops = await parse(await F.conopsDocx());
  assert.ok(conops.paragraphs.some((l) => /WEEK 3 TUESDAY LLAB/.test(l)));
  assert.strictEqual(conops.tables[0][1][1], 'Check-In');
});

test('blank CONOPS template: placeholders and boilerplate are not copied; missing fields are flagged', async () => {
  const parsed = await parse(await F.templateConopsDocx());
  const ex = S.extract(parsed, 'blank-conops.docx', 'conops');
  assert.strictEqual(ex.kind, 'conops');
  assert.strictEqual(ex.topic, '');
  assert.strictEqual(ex.uod, '');
  assert.strictEqual(ex.objectives.evaluator, '');
  assert.strictEqual(ex.objectives.gmc, '');
  assert.ok(ex.flags.some((f) => /placeholder|weekday|template/i.test(f)));
  assert.ok(!/Rank First Last|DD Month/.test([ex.topic, ex.uod, ex.objectives.evaluator, ex.objectives.gmc, ex.objectives.notes].join(' ')));
});

test('filled CONOPS maps mission, objectives, schedule, materials, contingency, and evaluator', async () => {
  const parsed = await parse(await F.conopsDocx());
  const ex = S.extract(parsed, 'tw3-tuesday-conops.docx', 'conops');
  assert.strictEqual(ex.week, '3');
  assert.strictEqual(ex.weekday, 'Tuesday');
  assert.strictEqual(ex.topic, 'Sample Drill Practice');
  assert.strictEqual(ex.uod, 'Warrior');
  assert.strictEqual(ex.location, 'Sample Hall Rm 100');
  assert.strictEqual(ex.dateIso, '2027-02-02');
  assert.strictEqual(ex.objectives.evaluator, 'Sample Evaluator A');
  assert.strictEqual(ex.objectives.gmc, '1.3, 3.1');
  assert.ok(ex.exec.length >= 6);
  assert.strictEqual(ex.exec[1].time, '0615-0618');
  assert.match(ex.objectives.notes, /practice drill/);
  assert.match(ex.objectives.notes, /Materials:/);
  assert.match(ex.objectives.notes, /Contingency:/);
  assert.ok(!/should list all the materials/.test(ex.objectives.notes));
});

test('PT plan derives merged location, default OPR, workout topic, and Wednesday assignment', async () => {
  const parsed = await parse(await F.ptDocx({ day: 'WEDNESDAY', workout: 'Sample Indian Run' }));
  const ex = S.extract(parsed, 'week3-wednesday-pt.docx', 'ptplan');
  assert.strictEqual(ex.kind, 'ptplan');
  assert.strictEqual(ex.weekday, 'Wednesday');
  assert.strictEqual(ex.topic, 'Sample Indian Run');
  assert.strictEqual(ex.location, 'Sample Gym');
  assert.strictEqual(ex.exec[0].location, 'Sample Gym');
  assert.strictEqual(ex.exec[0].opr, 'FLT/CCs');
  assert.strictEqual(ex.exec[3].opr, 'A53/PFO');
  assert.strictEqual(ex.uod, 'PTG');
  assert.strictEqual(ex.conducted, 'Indoors');
  const house = S.extract(await parse(await F.ptDocx({ day: 'WEDNESDAY', location: 'Sample Field House' })), 'wed.docx', 'ptplan');
  assert.strictEqual(house.conducted, 'Indoors');
  assert.ok(ex.flags.some((f) => /no calendar date/i.test(f)));
  assert.strictEqual(S.eventIdFor(ex, {}), 'wed_pt');
});

test('multi-file import fills all five events, keeps earlier files, and supports reassignment/removal', async () => {
  const week = M.createEmptyWeek();
  const files = [
    ['mon-pt.docx', await F.ptDocx({ day: 'MONDAY', workout: 'Sample Monday Circuit' }), 'ptplan'],
    ['wed-pt.docx', await F.ptDocx({ day: 'WEDNESDAY', workout: 'Sample Wednesday Run' }), 'ptplan'],
    ['tue-conops.docx', await F.conopsDocx({ day: 'TUESDAY', topic: 'Sample Drill Practice', date: '2 February 2027 at 0605 hours' }), 'conops'],
    ['thu-bc.docx', await F.conopsDocx({ day: 'THURSDAY', audience: 'BC', topic: 'Sample Debrief Practice', date: '4 February 2027 at 0605 hours', cadets: 'BC, Trainers', location: 'Sample Hall Rm 105', evaluator: 'Sample Evaluator B' }), 'conops'],
    ['thu-bcl.docx', await F.conopsDocx({ day: 'THURSDAY', audience: 'BCL', topic: 'Sample Field Prep', date: '4 February 2027 at 0605 hours', cadets: 'BCL, Trainers', location: 'Sample Armory', evaluator: 'Sample Evaluator C' }), 'conops']
  ];
  const docs = [];
  for (const [name, bytes, hint] of files) docs.push(S.makeDoc(await parse(bytes), name, hint, docs));
  assert.deepStrictEqual(docs.map((d) => d.assignedTo), ['mon_pt', 'wed_pt', 'tue_llab', 'thu_bc_llab', 'thu_bcl_llab']);
  let next = S.reapplyAll(week, docs);
  assert.strictEqual(next.meta.trainingWeek, '3');
  assert.strictEqual(next.meta.mondayDate, '2027-02-01');
  assert.strictEqual(next.events.mon_pt.location, 'Sample Gym');
  assert.strictEqual(next.events.wed_pt.topic, 'Sample Wednesday Run');
  assert.strictEqual(next.events.tue_llab.topic, 'Sample Drill Practice');
  assert.strictEqual(next.events.thu_bc_llab.topic, 'Sample Debrief Practice');
  assert.strictEqual(next.events.thu_bcl_llab.location, 'Sample Armory');
  assert.ok(next.events.tue_llab.exec.length >= 6);
  const hours = M.computeHours(next);
  assert.ok(hours.totalMinutes > 0, 'imported execution times drive SPMT hours');

  const keptTuesday = next.events.tue_llab.topic;
  const extra = S.makeDoc(await parse(await F.ptDocx({ day: 'MONDAY', workout: 'Replacement Monday' })), 'mon-pt-2.docx', 'ptplan', docs);
  assert.strictEqual(extra.assignedTo, '', 'second Monday PT stays unassigned until the user reassigns');
  docs.push(extra);
  next = S.reapplyAll(next, docs);
  assert.strictEqual(next.events.tue_llab.topic, keptTuesday, 'adding a file does not wipe earlier imports');

  extra.assignedTo = 'wed_pt';
  docs[1].assignedTo = '';
  next = S.reapplyAll(next, docs);
  assert.strictEqual(next.events.wed_pt.topic, 'Replacement Monday');

  const removed = docs.filter((d) => d.name !== 'tue-conops.docx');
  next = S.reapplyAll(next, removed, ['tue_llab']);
  assert.notStrictEqual(next.events.tue_llab.topic, 'Sample Drill Practice');
  assert.strictEqual(next.events.thu_bc_llab.topic, 'Sample Debrief Practice');
});

test('imported week builds a .docx that contains the CONOPS and PT content', async () => {
  const docs = [];
  docs.push(S.makeDoc(await parse(await F.ptDocx({ day: 'MONDAY' })), 'mon.docx', 'ptplan', docs));
  docs.push(S.makeDoc(await parse(await F.conopsDocx()), 'tue.docx', 'conops', docs));
  docs.push(S.makeDoc(await parse(await F.ptDocx({ day: 'WEDNESDAY', workout: 'Sample Wednesday Run' })), 'wed.docx', 'ptplan', docs));
  docs.push(S.makeDoc(await parse(await F.conopsDocx({ day: 'THURSDAY', audience: 'BC', topic: 'Sample Debrief Practice', date: '4 February 2027 at 0605 hours', cadets: 'BC, Trainers' })), 'bc.docx', 'conops', docs));
  docs.push(S.makeDoc(await parse(await F.conopsDocx({ day: 'THURSDAY', audience: 'BCL', topic: 'Sample Field Prep', date: '4 February 2027 at 0605 hours', cadets: 'BCL, Trainers', location: 'Sample Armory' })), 'bcl.docx', 'conops', docs));
  const week = S.reapplyAll(M.createEmptyWeek(), docs);
  week.events.mon_pt.weather = { conditions: 'Clear', high: '30', low: '18', precip: '5', winds: 'NW 8 mph' };
  week.events.tue_llab.weather = week.events.mon_pt.weather;
  week.events.wed_pt.weather = week.events.mon_pt.weather;
  week.events.thu_bc_llab.weather = week.events.mon_pt.weather;
  week.events.thu_bcl_llab.weather = week.events.mon_pt.weather;
  const xml = unesc(textOf(await docXml((await build(week)).data)));
  for (const s of ['Sample Drill Practice', 'Sample Debrief Practice', 'Sample Field Prep', 'Sample Gym', 'Sample Circuit', 'Sample Wednesday Run', 'Sample Hall Rm 100', 'Sample Armory', 'Sample Evaluator A', 'Check-In', 'A53/PFO']) {
    assert.ok(xml.includes(s), s);
  }
  assert.match(M.eventTitle(week, 'wed_pt'), /Sample Wednesday Run/);
});
