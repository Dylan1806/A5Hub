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
  assert.strictEqual(ex.objectives.notes, '');
  assert.match(ex.extras.description, /practice drill/);
  assert.ok(ex.extras.materials.length);
  assert.match(ex.extras.contingency, /Sample Hall/);
  assert.strictEqual(ex.location, 'Sample Hall Rm 100');
  assert.strictEqual(ex.exec[0].location, 'Sample Hall Hallway');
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
  let next = S.reapplyAll(week, docs);
  assert.deepStrictEqual(docs.map((d) => d.assignedTo), ['mon_pt', 'wed_pt', 'tue_llab', 'thu_bc_llab', 'thu_bcl_llab']);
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

  extra.assignedTo = 'wed_pt'; extra.manualAssign = true;
  docs[1].assignedTo = ''; docs[1].manualAssign = true;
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
  assert.ok(!xml.includes('Cadets practice drill movements'), 'LLAB description stays out of the OPORD');
  assert.ok(!xml.includes('Materials:'), 'materials stay out of the OPORD');
});

test('combined Thursday LLAB, stale Monday date, PT-only week lookup, and unused LLAB events', async () => {
  const docs = [];
  docs.push(S.makeDoc(await parse(await F.conopsDocx({ week: '2', day: 'TUESDAY', topic: 'Sample Drill Review', date: '26 January 2027 at 0605 hours' })), 'tue.docx', 'conops', docs));
  docs.push(S.makeDoc(await parse(await F.conopsDocx({ week: '2', day: 'THURSDAY', topic: 'Sample Marching Practice', date: '28 January 2027 at 0605 hours', cadets: 'ALL' })), 'thu.docx', 'conops', docs));
  docs.push(S.makeDoc(await parse(await F.ptDocx({ week: '2', day: 'MONDAY' })), 'mon.docx', 'ptplan', docs));
  docs.push(S.makeDoc(await parse(await F.ptDocx({ week: '2', day: 'WEDNESDAY', workout: 'Sample Wednesday Run' })), 'wed.docx', 'ptplan', docs));
  const stale = M.createEmptyWeek();
  stale.meta.trainingWeek = '1';
  stale.meta.mondayDate = '2027-01-18';
  stale.events.mon_pt.start = '0605';
  stale.events.mon_pt.end = '0725';
  stale.events.mon_pt.weather.feelsLike = '8';
  stale.events.mon_pt.weather.tempAtStart = '12';
  stale.events.mon_pt.weather.windAtStart = 'N 6 mph';
  stale.events.mon_pt.weather.startWxSource = 'NWS';
  stale.events.mon_pt.weather.startWxHour = '2027-01-18T06:00';
  stale.meta.hourly = { source: 'NWS', byHour: { '2027-01-18T06:00': { temp: '12', feels: '8', wind: 'N 6 mph', source: 'NWS' } } };
  const week = S.reapplyAll(stale, docs);
  assert.strictEqual(week.meta.trainingWeek, '2');
  assert.strictEqual(week.meta.mondayDate, '2027-01-25');
  assert.strictEqual(week.events.mon_pt.weather.feelsLike, '', 'moving the week clears auto start-hour weather that is not in the cached forecast');
  assert.strictEqual(docs[1].assignedTo, 'thu_llab');
  assert.strictEqual(week.events.thu_llab.enabled, true);
  assert.strictEqual(week.events.thu_bc_llab.enabled, false);
  assert.strictEqual(week.events.thu_bcl_llab.enabled, false);
  assert.strictEqual(M.eventTitle(week, 'thu_llab'), 'Week 2 - Thursday LLAB: Sample Marching Practice');
  assert.strictEqual(week.events.tue_llab.objectives.notes, '');
  const hours = M.computeHours(week);
  assert.ok(hours.rows.some((r) => r.day === 'Thursday' && /Sample Marching Practice/.test(r.event)));
  assert.ok(!hours.rows.some((r) => /BC LLAB or BCL/.test(r.event)));

  const ptDocs = [S.makeDoc(await parse(await F.ptDocx({ week: '9', day: 'WEDNESDAY' })), 'tw9-wed.docx', 'ptplan', [])];
  const ptWeek = S.reapplyAll(M.createEmptyWeek(), ptDocs);
  assert.strictEqual(ptWeek.meta.trainingWeek, '9');
  assert.strictEqual(ptWeek.meta.mondayDate, '2027-03-22', 'TW 9 Monday follows spring break after TW 8');
});

test('Wednesday and Saturday LLABs and split Tuesday BC/BCL events get their own dated slots', async () => {
  const wedDocs = [S.makeDoc(await parse(await F.conopsDocx({ week: '3', day: 'WEDNESDAY', topic: 'Sample Midweek Lab', date: '3 February 2027 at 0605 hours' })), 'wed-llab.docx', 'conops', [])];
  const wedWeek = S.reapplyAll(M.createEmptyWeek(), wedDocs);
  assert.strictEqual(wedWeek.events.wed_llab.topic, 'Sample Midweek Lab');
  assert.strictEqual(M.eventDate(wedWeek, 'wed_llab'), '2027-02-03');

  const satDocs = [S.makeDoc(await parse(await F.conopsDocx({ week: '11', day: 'SATURDAY', audience: 'BCL', topic: 'Sample Saturday Lab', date: '10 April 2027 at 0800 hours', cadets: 'BCL, Trainers' })), 'sat-bcl.docx', 'conops', [])];
  const satWeek = S.reapplyAll(M.createEmptyWeek(), satDocs);
  assert.strictEqual(satWeek.events.sat_bcl_llab.topic, 'Sample Saturday Lab');
  assert.strictEqual(M.eventDate(satWeek, 'sat_bcl_llab'), '2027-04-10');
  assert.ok(M.computeHours(satWeek).rows.some((r) => r.day === 'Saturday'));

  const tueDocs = [];
  tueDocs.push(S.makeDoc(await parse(await F.conopsDocx({ week: '4', day: 'TUESDAY', audience: 'BC', topic: 'Sample Tuesday BC Lab', date: '9 February 2027 at 0605 hours', cadets: 'BC, Trainers' })), 'tue-bc.docx', 'conops', tueDocs));
  tueDocs.push(S.makeDoc(await parse(await F.conopsDocx({ week: '4', day: 'TUESDAY', audience: 'BCL', topic: 'Sample Tuesday BCL Lab', date: '9 February 2027 at 0605 hours', cadets: 'BCL, Trainers' })), 'tue-bcl.docx', 'conops', tueDocs));
  const tueWeek = S.reapplyAll(M.createEmptyWeek(), tueDocs);
  assert.strictEqual(tueWeek.events.tue_bc_llab.topic, 'Sample Tuesday BC Lab');
  assert.strictEqual(tueWeek.events.tue_bcl_llab.topic, 'Sample Tuesday BCL Lab');
  assert.ok(M.computeHours(tueWeek).rows.some((r) => r.day === 'Tuesday' && /cadet attends one/.test(r.event)));
});
