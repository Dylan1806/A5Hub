'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../js/opord-model.js');
const C = require('../js/cold-weather.js');
const { build, docXml, textOf, unesc, tablesOf } = require('./_helpers');

function weekWith(feels, extra) {
  const w = M.createEmptyWeek();
  w.meta.trainingWeek = '2';
  w.meta.mondayDate = '2027-01-25';
  const ev = w.events.mon_pt;
  ev.location = 'Sample Gym';
  ev.start = '0605';
  ev.end = '0725';
  ev.conducted = 'Indoors';
  ev.weather.low = '10';
  ev.weather.high = '28';
  ev.weather.feelsLike = feels;
  ev.weather.tempAtStart = extra && extra.temp !== undefined ? extra.temp : '25';
  ev.weather.windAtStart = extra && extra.wind !== undefined ? extra.wind : 'S 4 mph';
  if (extra && extra.conducted) ev.conducted = extra.conducted;
  C.syncWeek(w);
  return w;
}

test('feels-like 20 and a cold daily low do not add the cold treatment', () => {
  const w = weekWith('20');
  const ev = w.events.mon_pt;
  assert.strictEqual(ev.weather.low, '10');
  assert.strictEqual(ev.uod, 'PTG');
  assert.strictEqual(ev.impactPlan, M.STANDARD_IMPACT);
  assert.strictEqual(ev.risk[6].hazard, 'Cold or freezing weather');
  assert.strictEqual(ev.risk[6].prob, 'E');
});

test('feels-like 19 applies the indoor below-20 treatment', () => {
  const ev = weekWith('19').events.mon_pt;
  assert.strictEqual(ev.uod, 'PTG; Cold weather gear mandatory for travel (see 3.b)');
  assert.match(ev.impactPlan, /Cold Weather Gear \(travel to\/from PT\):/);
  assert.match(ev.impactPlan, /Forecast at report time is 25°F with a S 4 mph wind \("feels like" approx\. 19°F, below the 20°F Cadet Policy Packet threshold\)/);
  assert.match(ev.impactPlan, /an OCP fleece or other approved jacket, hat, and gloves for travel to and from Sample Gym/);
  assert.strictEqual(ev.risk[6].hazard, 'Cold/Freezing weather (feels like ~19°F)');
  assert.strictEqual(ev.risk[6].severity, 'III');
  assert.strictEqual(ev.risk[6].prob, 'C');
  assert.strictEqual(M.riskAssess('III', 'C'), 'Medium');
  assert.strictEqual(ev.risk[6].residual, 'Low');
  assert.strictEqual(ev.risk[6].bold, true);
  assert.strictEqual(ev.risk.length, 7);
});

test('feels-like 0 stays on the below-20 tier; -1 replaces it with the below-0 tier', () => {
  const zero = weekWith('0').events.mon_pt;
  assert.match(zero.uod, /Cold weather gear mandatory for travel/);
  assert.match(zero.impactPlan, /OCP fleece or other approved jacket/);
  assert.ok(!/Parka|Extreme Cold/.test(zero.uod + zero.impactPlan));
  const w = weekWith('19');
  w.events.mon_pt.weather.feelsLike = '-1';
  C.syncWeek(w);
  const below = w.events.mon_pt;
  assert.strictEqual(below.uod, 'PTG; Parka or approved coat mandatory for travel (see 3.b)');
  assert.match(below.impactPlan, /Extreme Cold Weather Gear \(travel to\/from PT\):/);
  assert.match(below.impactPlan, /below the 0°F Cadet Policy Packet threshold/);
  assert.match(below.impactPlan, /parka or other approved coat, hat, and gloves for travel to and from Sample Gym/);
  assert.match(below.impactPlan, /including parkas, fleeces, watch caps, and gloves/);
  assert.ok(!/OCP fleece|Cold weather gear mandatory|Cold\/Freezing weather/.test(below.uod + below.impactPlan + below.risk[6].hazard));
  assert.strictEqual(below.risk[6].hazard, 'Extreme cold weather (feels like ~-1°F)');
  assert.strictEqual(below.risk[6].control, 'Parka or other approved coat, hat, and gloves required for travel (see 3.b)');
  assert.strictEqual(M.riskAssess(below.risk[6].severity, below.risk[6].prob), 'Medium');
  assert.strictEqual(below.risk[6].residual, 'Low');
  assert.strictEqual(below.risk.filter((r) => /cold weather/i.test(r.hazard)).length, 1);
  assert.ok(!/Below 0°F cold weather plan needed/.test(below.impactPlan));
});

test('missing feels-like adds nothing, and a manual feels-like omits unknown temp and wind', () => {
  const missing = weekWith('').events.mon_pt;
  assert.strictEqual(missing.uod, 'PTG');
  assert.strictEqual(missing.impactPlan, M.STANDARD_IMPACT);
  assert.strictEqual(missing.coldStatus.unknown, true);
  const manual = weekWith('18', { temp: '', wind: '' }).events.mon_pt;
  assert.match(manual.impactPlan, /Forecast at report time feels like approx\. 18°F, below the 20°F Cadet Policy Packet threshold/);
  assert.ok(!/25°F/.test(manual.impactPlan));
  assert.ok(!/mph/.test(manual.impactPlan));
});

test('outdoor events use the CWG wording, and user edits are not overwritten or duplicated', () => {
  const w = weekWith('18', { conducted: 'Indoors/Outdoors' });
  const ev = w.events.mon_pt;
  assert.strictEqual(ev.uod, 'PTG; cold weather gear mandatory (see 3.b)');
  assert.match(ev.impactPlan, /Cold Weather Gear \(CWG\):/);
  assert.match(ev.impactPlan, /an OCP fleece or other approved jacket, hat, and gloves/);
  assert.match(ev.impactPlan, /Trainers verify gear at the 0605 regs check/);
  const extreme = weekWith('-1', { conducted: 'Outdoors' }).events.mon_pt;
  assert.strictEqual(extreme.uod, 'PTG; Parka or approved coat mandatory (see 3.b)');
  assert.match(extreme.impactPlan, /Extreme Cold Weather Gear \(CWG\):/);
  assert.strictEqual(extreme.risk[6].control, 'Parka or other approved coat, hat, and gloves required (see 3.b)');
  const outdoorFleece = weekWith('18', { conducted: 'Outdoors' }).events.mon_pt;
  assert.strictEqual(outdoorFleece.risk[6].control, 'Jacket, hat, and gloves required (see 3.b)');
  ev.uod = 'PTG; my own cold note';
  ev.impactPlan = 'Custom impact plan.';
  ev.risk[6].method = 'Custom method';
  C.syncWeek(w);
  assert.strictEqual(ev.uod, 'PTG; my own cold note');
  assert.strictEqual(ev.impactPlan, 'Custom impact plan.');
  assert.strictEqual(ev.risk[6].method, 'Custom method');
  assert.strictEqual(ev.risk.filter((r) => /Cold/.test(r.hazard)).length, 1);
  ev.weather.feelsLike = '30';
  C.syncWeek(w);
  assert.strictEqual(ev.uod, 'PTG; my own cold note', 'edited UOD stays after the cold tier ends');
});

test('treatment is removed cleanly when feels-like rises to 20 or above', () => {
  const w = weekWith('19');
  w.events.mon_pt.weather.feelsLike = '20';
  C.syncWeek(w);
  const ev = w.events.mon_pt;
  assert.strictEqual(ev.uod, 'PTG');
  assert.strictEqual(ev.impactPlan, M.STANDARD_IMPACT);
  assert.strictEqual(ev.risk[6].hazard, 'Cold or freezing weather');
  assert.strictEqual(ev.risk[6].bold, false);
});

test('generated below-0 text is bold in the docx and does not include the below-20 wording', async () => {
  const w = weekWith('-1');
  w.events.tue_llab.enabled = false;
  w.events.wed_pt.enabled = false;
  w.events.thu_bc_llab.enabled = false;
  w.events.thu_bcl_llab.enabled = false;
  const xml = await docXml((await build(w)).data);
  const text = unesc(textOf(xml));
  assert.ok(text.includes('PTG; Parka or approved coat mandatory for travel (see 3.b)'));
  assert.ok(text.includes('Extreme Cold Weather Gear (travel to/from PT):'));
  assert.ok(text.includes('Extreme cold weather (feels like ~-1°F)'));
  assert.ok(!text.includes('OCP fleece'));
  assert.ok(!text.includes('[Below 0°F cold weather plan needed]'));
  assert.match(xml, /<w:b\/>[\s\S]*Extreme Cold Weather Gear \(travel to\/from PT\):/);
  const risk = unesc(textOf(tablesOf(xml)[5]));
  assert.ok(risk.includes('Parka or other approved coat, hat, and gloves required for travel (see 3.b)'));
  const admin = unesc(textOf(tablesOf(xml)[4]));
  assert.ok(admin.includes('Impact Plan:'));
  assert.ok(admin.includes('Extreme Cold Weather Gear (travel to/from PT):'));
  assert.strictEqual((admin.match(/In case of weather-related impacts/g) || []).length, 1);
});
