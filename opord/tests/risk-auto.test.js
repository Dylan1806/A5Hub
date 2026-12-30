'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { JSZip, M } = require('./_helpers');
const I = require('../js/importers.js');
const S = require('../js/source-import.js');
const R = require('../js/risk-auto.js');
const F = require('./fixtures/make-source-docx.js');

async function parse(bytes) { return I.parseDocx(bytes, JSZip); }
function hazards(ev) { return ev.risk.map((r) => r.hazard); }

test('indoor PT import adds Indoor Gym PT and drops frostbite; classroom marching does not add outdoor drill', async () => {
  const docs = [];
  docs.push(S.makeDoc(await parse(await F.ptDocx({ week: '2', day: 'MONDAY', location: 'Sample Gym' })), 'mon.docx', 'ptplan', docs));
  docs.push(S.makeDoc(await parse(await F.conopsDocx({
    week: '2', day: 'TUESDAY', topic: 'Sample Classroom Brief', date: '26 January 2027 at 0605 hours',
    location: 'Sample Hall Rm 100', description: 'The instructor may mention marching once while cadets stay in the classroom for field training notes.'
  })), 'tue.docx', 'conops', docs));
  const week = S.reapplyAll(M.createEmptyWeek(), docs);
  assert.ok(hazards(week.events.mon_pt).some((h) => /Slippery gym floor/.test(h)));
  assert.ok(!hazards(week.events.mon_pt).some((h) => /Frostbite/.test(h)), 'indoor PT should not keep the frostbite row');
  assert.ok(week.events.mon_pt.riskAuto.some((r) => r.group === 'indoor_gym'));
  assert.ok(!hazards(week.events.tue_llab).some((h) => /while marching/.test(h)));
  assert.ok(!week.events.tue_llab.riskAuto.some((r) => r.group === 'outdoor_drill'));
});

test('GLP title and outdoor drill title add the matching existing presets; user-edited rows survive reimport and removal', async () => {
  const docs = [];
  docs.push(S.makeDoc(await parse(await F.conopsDocx({
    week: '2', day: 'TUESDAY', topic: 'Sample GLP Scenario', date: '26 January 2027 at 0605 hours', location: 'Sample Hall Rm 100'
  })), 'tue.docx', 'conops', docs));
  docs.push(S.makeDoc(await parse(await F.conopsDocx({
    week: '2', day: 'THURSDAY', topic: 'Sample Drill and Marching', date: '28 January 2027 at 0605 hours',
    location: 'Sample Drill Pad', cadets: 'ALL'
  })), 'thu.docx', 'conops', docs));
  let week = S.reapplyAll(M.createEmptyWeek(), docs);
  week.events.thu_llab.conducted = 'Outdoors';
  week = R.syncWeek(week, docs);
  assert.ok(hazards(week.events.tue_llab).some((h) => /team movement or physical tasks/.test(h)));
  assert.ok(hazards(week.events.thu_llab).some((h) => /while marching/.test(h)));

  const edited = week.events.tue_llab.risk.find((r) => /team movement or physical tasks/.test(r.hazard));
  edited.control = 'User edited this control';
  edited.origin = 'user';
  week = S.reapplyAll(week, docs);
  assert.strictEqual(week.events.tue_llab.risk.find((r) => /team movement or physical tasks/.test(r.hazard)).control, 'User edited this control');

  const kept = week.events.tue_llab.risk.filter((r) => r.origin === 'user').length;
  const removed = docs.filter((d) => d.name !== 'tue.docx');
  week = S.reapplyAll(week, removed, ['tue_llab']);
  assert.ok(week.events.tue_llab.risk.some((r) => r.control === 'User edited this control'));
  assert.ok(kept >= 1);
});

test('hot weather group applies only for outdoor heat, and late spring drops unedited cold-ice rows', () => {
  const week = M.createEmptyWeek();
  week.meta.mondayDate = '2027-05-03';
  week.meta.trainingWeek = '15';
  const ev = week.events.tue_llab;
  ev.topic = 'Sample Outdoor Lab';
  ev.conducted = 'Outdoors';
  ev.location = 'Sample Drill Pad';
  ev.weather.high = '84';
  ev.weather.conditions = 'Hot';
  R.syncEvent(week, 'tue_llab', { extras: { description: '' } });
  assert.ok(hazards(ev).some((h) => /Heat illness/.test(h)));
  assert.ok(!hazards(ev).some((h) => /Frostbite/.test(h)));

  const indoor = week.events.wed_pt;
  indoor.conducted = 'Indoors';
  indoor.location = 'Sample Gym';
  indoor.weather.high = '84';
  R.syncEvent(week, 'wed_pt', { extras: {} });
  assert.ok(!hazards(indoor).some((h) => /Heat illness/.test(h)), 'indoor event does not get hot weather from the forecast alone');
});

test('campus marching locations count as outdoor, field house does not, and deleted rows stay deleted after weather changes', async () => {
  const docs = [S.makeDoc(await parse(await F.conopsDocx({
    week: '2', day: 'TUESDAY', topic: 'Campus Marching', date: '26 January 2027 at 0605 hours',
    location: 'Central Campus', checkInLocation: 'Armory',
    contingency: 'If weather is bad the outdoor portion moves inside.'
  })), 'march.docx', 'conops', [])];
  let week = S.reapplyAll(M.createEmptyWeek(), docs);
  assert.match(week.events.tue_llab.conducted, /Outdoor/);
  assert.ok(hazards(week.events.tue_llab).some((h) => /while marching/.test(h)));

  const indoor = S.extract(await parse(await F.conopsDocx({
    week: '2', day: 'TUESDAY', topic: 'Sample Field Training Notes', date: '26 January 2027 at 0605 hours',
    location: 'Field House', contingency: 'Move outdoors only if the contingency plan says so.'
  })), 'indoor.docx', 'conops');
  assert.strictEqual(indoor.conducted, 'Indoors');

  week.events.tue_llab.weather.high = '84';
  week.events.tue_llab.weather.conditions = 'Hot';
  week.events.tue_llab.conducted = 'Outdoors';
  R.syncWeek(week, docs);
  assert.ok(hazards(week.events.tue_llab).some((h) => /Heat illness/.test(h)));
  const heat = week.events.tue_llab.risk.find((r) => /Heat illness/.test(r.hazard));
  R.dismissRow(week.events.tue_llab, heat);
  week.events.tue_llab.risk = week.events.tue_llab.risk.filter((r) => r !== heat);
  week.events.tue_llab.weather.high = '86';
  R.syncWeek(week, docs);
  assert.ok(!hazards(week.events.tue_llab).some((h) => /Heat illness/.test(h)), 'a deleted heat row does not come back');
});
