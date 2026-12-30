'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { M } = require('./_helpers');

test('date derivation: week dates, CAO and OPORD defaults follow the template pattern', () => {
  const d = M.deriveDates('2027-01-25');
  assert.strictEqual(d.isMonday, true);
  assert.deepStrictEqual([d.mon, d.tue, d.wed, d.thu, d.sun], ['2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28', '2027-01-31']);
  assert.strictEqual(d.caoDefault, '2027-01-19');   // Tuesday before the week
  assert.strictEqual(d.opordDefault, '2027-01-20'); // Wednesday before the week
  assert.strictEqual(M.formatDate('2027-01-25'), '25 Jan 2027');
  assert.strictEqual(M.addDays('2027-02-27', 2), '2027-03-01');
  assert.strictEqual(M.addDays('2027-12-30', 3), '2028-01-02');
  assert.strictEqual(M.deriveDates('not a date'), null);
  assert.strictEqual(M.deriveDates('2027-02-30'), null);
  const w = M.createEmptyWeek();
  w.meta.mondayDate = '2027-01-25';
  assert.strictEqual(M.caoDate(w), '2027-01-19');
  assert.strictEqual(M.opordDate(w), '2027-01-20');
  w.meta.caoDateAuto = false; w.meta.caoDate = '2027-01-21';
  assert.strictEqual(M.caoDate(w), '2027-01-21');
  assert.strictEqual(M.eventDate(w, 'thu_bc_llab'), '2027-01-28');
  assert.strictEqual(M.eventDate(w, 'tue_llab'), '2027-01-26');
});

test('time ranges parse in every common form and reject nonsense', () => {
  assert.deepStrictEqual(M.parseRange('0605-0725'), { start: '0605', end: '0725', startMin: 365, endMin: 445, minutes: 80 });
  assert.strictEqual(M.parseRange('06:05 - 07:25').minutes, 80);
  assert.strictEqual(M.parseRange('0605\u20130725').minutes, 80);
  assert.strictEqual(M.parseRange('605-725').minutes, 80);
  assert.strictEqual(M.parseRange('0605 to 0725').minutes, 80);
  assert.strictEqual(M.parseRange('0725-0605'), null);
  assert.strictEqual(M.parseRange('soon'), null);
  assert.strictEqual(M.parseRange('2560-2600'), null);
  assert.strictEqual(M.normTime('6:05'), '0605');
});

test('SPMT hours reproduce the prior OPORD arithmetic (1.3 + 1.9 + 1.3 + 1.4 = 6.0)', () => {
  const w = M.createEmptyWeek({ defaults: false });
  const set = (id, a, b) => { w.events[id].start = a; w.events[id].end = b; };
  set('mon_pt', '0605', '0725'); set('tue_llab', '0605', '0800'); set('wed_pt', '0605', '0725'); set('thu_bc_llab', '0605', '0730'); set('thu_bcl_llab', '0605', '0730');
  w.events.tue_llab.topic = 'Sample Topic';
  const h = M.computeHours(w);
  assert.deepStrictEqual(h.rows.map((r) => [r.day, r.time, r.hours]), [
    ['Monday', '0605-0725', '1.3'], ['Tuesday', '0605-0800', '1.9'], ['Wednesday', '0605-0725', '1.3'], ['Thursday', '0605-0730', '1.4']]);
  assert.strictEqual(h.rows[1].event, 'LLAB: Sample Topic');
  assert.strictEqual(h.rows[3].event, 'BC LLAB or BCL LLAB (a cadet attends one)');
  assert.strictEqual(h.totalMinutes, 360);
  assert.strictEqual(h.totalHours, '6.0');
  assert.strictEqual(h.over6, false);
  assert.strictEqual(h.over8, false);
});

test('SPMT hours: over 6 and over 8 flags, Thursday uses the longer LLAB, disabled events drop out', () => {
  const w = M.createEmptyWeek({ defaults: false });
  const set = (id, a, b) => { w.events[id].start = a; w.events[id].end = b; };
  set('mon_pt', '0600', '0730'); set('tue_llab', '0600', '0800'); set('wed_pt', '0600', '0730'); set('thu_bc_llab', '0600', '0700'); set('thu_bcl_llab', '0600', '0730');
  let h = M.computeHours(w);
  assert.strictEqual(h.rows[3].minutes, 90, 'Thursday = longer of BC / BCL');
  assert.strictEqual(h.rows[3].time, 'BC 0600-0700; BCL 0600-0730');
  assert.strictEqual(h.totalHours, '6.5');
  assert.strictEqual(h.over6, true);
  assert.strictEqual(h.over8, false);
  w.events.thu_bcl_llab.enabled = false;
  h = M.computeHours(w);
  assert.strictEqual(h.rows[3].event, 'BC LLAB');
  assert.strictEqual(h.rows[3].minutes, 60);
  w.events.mon_pt.enabled = false;
  assert.strictEqual(M.computeHours(w).rows.length, 3);
  set('thu_bc_llab', '0600', '1100'); w.events.mon_pt.enabled = true;
  h = M.computeHours(w);
  assert.strictEqual(h.over8, true);
  assert.ok(M.validate(w).errors.some((e) => /never be over 8/.test(e)));
});

test('event times come from Execution rows when start/stop are blank', () => {
  const ev = M.newEvent(M.eventDef('mon_pt'), false);
  ev.exec = [M.execRow('ALL', 'a', 'x', '0610-0620', 'o'), M.execRow('ALL', 'b', 'x', '0605-0610', 'o'), M.execRow('ALL', 'c', 'x', '0620-0725', 'o'), M.execRow('ALL', 'd', 'x', 'later', 'o')];
  const t = M.effectiveTimes(ev);
  assert.deepStrictEqual([t.start, t.end, t.minutes, t.source], ['0605', '0725', 80, 'rows']);
  ev.end = '0730';
  assert.strictEqual(M.effectiveTimes(ev).end, '0730');
  ev.start = '0600'; ev.end = '0700';
  assert.strictEqual(M.effectiveTimes(ev).source, 'manual');
  assert.strictEqual(M.hoursStr(75), '1.3');
  assert.strictEqual(M.hoursStr(85), '1.4');
  assert.strictEqual(M.hoursStr(115), '1.9');
});

test('DAFI 90-802 risk matrix matches the template table cell for cell', () => {
  const expected = {
    I: ['Extremely High', 'Extremely High', 'High', 'High', 'Medium'],
    II: ['Extremely High', 'High', 'High', 'Medium', 'Low'],
    III: ['High', 'Medium', 'Medium', 'Low', 'Low'],
    IV: ['Medium', 'Low', 'Low', 'Low', 'Low']
  };
  for (const sev of Object.keys(expected)) M.PROBABILITIES.forEach((p, i) => assert.strictEqual(M.riskAssess(sev, p), expected[sev][i], sev + p));
  assert.strictEqual(M.riskAssess('x', 'y'), '');
  assert.strictEqual(M.maxRisk(['Low', 'High', 'Medium']), 'High');
  assert.strictEqual(M.maxRisk([]), '');
});

test('risk presets are well-formed, dedupe on add, and drive the overall risk', () => {
  assert.strictEqual(M.RISK_PRESETS.length, 3);
  const names = M.RISK_PRESETS.map((p) => p.name).join('|');
  for (const need of ['Standard PT', 'Standard LLAB', 'Cold or freezing weather']) assert.ok(names.includes(need), need);
  assert.ok(!/Indoor Gym|Outdoor Drill|GLP|Hot Weather|Ice/.test(names));
  const fresh = M.createEmptyWeek();
  assert.strictEqual(fresh.events.mon_pt.risk.length, 7);
  assert.strictEqual(fresh.events.tue_llab.risk.length, 5);
  assert.strictEqual(fresh.events.mon_pt.risk[4].control, 'AED is on the first floor across from the front desk');
  assert.strictEqual(fresh.events.tue_llab.risk[1].method, 'FLT/CCs set up ride shares; LLAB is indoors');
  assert.strictEqual(fresh.events.mon_pt.risk[6].hazard, 'Cold or freezing weather');
  assert.strictEqual(fresh.events.mon_pt.risk[6].severity, 'III');
  assert.strictEqual(fresh.events.mon_pt.risk[6].prob, 'E');
  for (const p of M.RISK_PRESETS) for (const r of p.rows) {
    assert.ok(r.hazard && r.control && r.method, p.id + ' row text');
    assert.ok(M.SEVERITIES.includes(r.severity) && M.PROBABILITIES.includes(r.prob), p.id + ' sev/prob');
    assert.ok(M.RISK_LEVELS.includes(r.residual), p.id + ' residual');
    assert.ok(M.RISK_LEVELS.indexOf(r.residual) <= M.RISK_LEVELS.indexOf(M.riskAssess(r.severity, r.prob)), p.id + ': residual never above initial: ' + r.hazard);
  }
  const ev = M.newEvent(M.eventDef('mon_pt'), false);
  assert.strictEqual(M.addPresetToEvent(ev, 'pt_core'), 6);
  assert.strictEqual(M.addPresetToEvent(ev, 'cold'), 1);
  assert.strictEqual(M.addPresetToEvent(ev, 'cold'), 0, 'no duplicates');
  const o = M.overallRisk(ev);
  assert.strictEqual(o.before, 'Medium');
  assert.strictEqual(o.after, 'Low');
  assert.strictEqual(o.needsDetCc, false);
  assert.strictEqual(o.detCcInitials, 'N/A');
  ev.risk[0].residual = 'Medium';
  const o2 = M.overallRisk(ev);
  assert.strictEqual(o2.after, 'Medium');
  assert.strictEqual(o2.needsDetCc, true);
  assert.strictEqual(o2.detCcInitials, '________');
  assert.ok(M.allPresetHazards().length >= 7);
  const old = M.createEmptyWeek();
  old.events.mon_pt.risk.push(M.riskRow('Slippery gym floor from sweat or moisture', 'IV', 'C', 'Cadets wipe up sweat and spills; wet areas are marked', 'Low', 'PFO team and cadets announce and clean up wet spots'));
  old.events.mon_pt.risk[4].control = 'AED location briefed at check-in';
  old.events.tue_llab.risk[1].method = 'FLT/CCs set up ride shares; LLAB moves inside if needed';
  const migrated = M.normalizeWeek(old);
  assert.ok(!migrated.events.mon_pt.risk.some((r) => /Slippery gym floor/.test(r.hazard)));
  assert.strictEqual(migrated.events.mon_pt.risk[4].control, 'AED is on the first floor across from the front desk');
  assert.strictEqual(migrated.events.tue_llab.risk[1].method, 'FLT/CCs set up ride shares; LLAB is indoors');
});

test('titles: week label, topic rules (Thursday risk page omits the topic, Tuesday keeps it)', () => {
  const w = M.createDemoWeek();
  assert.strictEqual(M.eventTitle(w, 'mon_pt'), 'Week 2 - Monday PT');
  assert.strictEqual(M.eventTitle(w, 'tue_llab'), 'Week 2 - Tuesday LLAB: Sample Drill and Ceremonies Practice');
  assert.strictEqual(M.eventTitle(w, 'tue_llab', true), 'Week 2 - Tuesday LLAB: Sample Drill and Ceremonies Practice');
  assert.strictEqual(M.eventTitle(w, 'thu_bc_llab'), 'Week 2 - Thursday BC LLAB: Sample Debrief Practice');
  assert.strictEqual(M.eventTitle(w, 'thu_bc_llab', true), 'Week 2 - Thursday BC LLAB');
  assert.strictEqual(M.eventDateTime(w, 'wed_pt'), '27 Jan 2027 at 0605');
  const e = M.createEmptyWeek();
  assert.strictEqual(M.eventTitleParts(e, 'tue_llab').complete, false);
  assert.strictEqual(M.eventTitle(e, 'tue_llab'), '[Training Week] - Tuesday LLAB: [LLAB Topic]');
});

test('validation: the demo week is complete; a blank week lists what is missing', () => {
  const demo = M.validate(M.createDemoWeek());
  assert.strictEqual(demo.missing.length, 0);
  assert.strictEqual(demo.complete, true);
  assert.strictEqual(demo.warnings.filter((x) => /Feels like at start is unknown/.test(x)).length, 1);
  assert.match(demo.warnings.find((x) => /Feels like at start is unknown/.test(x)), /Mon PT, Tue LLAB, Wed PT, Thu BC LLAB, Thu BCL LLAB/);
  assert.deepStrictEqual(demo.errors, []);
  const blank = M.validate(M.createEmptyWeek());
  assert.ok(blank.missing.length > 40);
  assert.ok(blank.missing.some((m) => /Training Week number/.test(m.label)));
  assert.strictEqual(blank.complete, false);
  const w = M.createDemoWeek();
  w.meta.mondayDate = '2027-01-26';
  assert.ok(M.validate(w).warnings.some((x) => /Tuesday/.test(x)));
  w.events.mon_pt.exec[0].time = 'soon';
  assert.ok(M.validate(w).warnings.some((x) => /not in 0605-0610 form/.test(x)));
});

test('drafts: JSON export/import round trip, defaults merge, bad files rejected, file name', () => {
  const w = M.createDemoWeek();
  const back = M.importJSON(M.exportJSON(w));
  assert.deepStrictEqual(back, M.normalizeWeek(w));
  assert.strictEqual(M.importJSON(JSON.stringify({ meta: { trainingWeek: '5' }, events: {} })).meta.trainingWeek, '5');
  assert.strictEqual(M.importJSON(JSON.stringify({ meta: {}, events: {} })).events.mon_pt.conducted, 'Indoors');
  assert.throws(() => M.importJSON('{nope'), /not valid JSON/);
  assert.throws(() => M.importJSON('{"hello":1}'), /does not look like/);
  assert.strictEqual(M.fileName(w), 'S27_TW2_SPMT_OPORD.docx');
  const x = M.createEmptyWeek();
  assert.strictEqual(M.fileName(x), 'S27_TWX_SPMT_OPORD.docx');
  x.meta.trainingWeek = 'TW 10/B'; x.meta.semester = 'F 27';
  assert.strictEqual(M.fileName(x), 'F27_TWTW10B_SPMT_OPORD.docx');
});

test('value formatting: temperatures, percentages, objectives', () => {
  assert.strictEqual(M.normTemp('48'), '48\u00B0');
  assert.strictEqual(M.normTemp('48\u00B0'), '48\u00B0');
  assert.strictEqual(M.normTemp('48 F'), '48\u00B0');
  assert.strictEqual(M.normTemp('-3'), '-3\u00B0');
  assert.strictEqual(M.normTemp(''), '');
  assert.strictEqual(M.normPct('11'), '11%');
  assert.strictEqual(M.normPct('11%'), '11%');
  const pt = M.eventDef('mon_pt'), llab = M.eventDef('tue_llab');
  assert.deepStrictEqual(M.objectivesLines(pt, { objectives: { gmc: '4.2', poc: '4.2', evaluator: '', notes: 'a\n\nb' } }), ['GMC: 4.2     POC: 4.2', 'a', 'b']);
  assert.deepStrictEqual(M.objectivesLines(llab, { objectives: { gmc: '1.3', poc: '1.4', evaluator: 'E. Valuator', notes: '' } }), ['GMC: 1.3', 'POC: 1.4', 'Evaluator: E. Valuator']);
});
