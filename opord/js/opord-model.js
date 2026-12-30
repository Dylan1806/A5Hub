/*!
 * Det 250 SPMT OPORD Generator - data model (no dependencies, no network, no AI).
 * Works in the browser (window.OPORD.model) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.OPORD = root.OPORD || {}; root.OPORD.model = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SCHEMA = 1;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  /* ------------------------------------------------------------------ */
  /* Event definitions: the five events in one weekly SPMT OPORD          */
  /* ------------------------------------------------------------------ */
  var EVENT_DEFS = [
    { id: 'mon_pt', day: 'Monday', dayOffset: 0, tab: 'Mon PT', kind: 'PT', name: 'PT', hasTopic: false, topicInRisk: false, objectivesInline: true, defaultCadets: 'ALL' },
    { id: 'tue_llab', day: 'Tuesday', dayOffset: 1, tab: 'Tue LLAB', kind: 'LLAB', name: 'LLAB', hasTopic: true, topicInRisk: true, objectivesInline: false, defaultCadets: 'ALL' },
    { id: 'wed_pt', day: 'Wednesday', dayOffset: 2, tab: 'Wed PT', kind: 'PT', name: 'PT', hasTopic: false, topicInRisk: false, objectivesInline: true, defaultCadets: 'ALL' },
    { id: 'thu_bc_llab', day: 'Thursday', dayOffset: 3, tab: 'Thu BC LLAB', kind: 'LLAB', name: 'BC LLAB', hasTopic: true, topicInRisk: false, objectivesInline: false, defaultCadets: 'BC, Trainers' },
    { id: 'thu_bcl_llab', day: 'Thursday', dayOffset: 3, tab: 'Thu BCL LLAB', kind: 'LLAB', name: 'BCL LLAB', hasTopic: true, topicInRisk: false, objectivesInline: false, defaultCadets: 'BCL, Trainers' }
  ];
  var EVENT_IDS = EVENT_DEFS.map(function (e) { return e.id; });
  var DEF_CACHE = {};
  var DAY_OFFSET = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4, Saturday: 5, Sunday: 6 };
  function rememberDef(def) { if (def && def.id) DEF_CACHE[def.id] = def; return def; }
  function eventDef(id) {
    for (var i = 0; i < EVENT_DEFS.length; i++) if (EVENT_DEFS[i].id === id) return EVENT_DEFS[i];
    if (DEF_CACHE[id]) return DEF_CACHE[id];
    throw new Error('Unknown event id: ' + id);
  }
  function eventIds(week) {
    if (week && Array.isArray(week.eventOrder) && week.eventOrder.length) return week.eventOrder.slice();
    return EVENT_IDS.slice();
  }
  function dayOffset(day) { return DAY_OFFSET[day] !== undefined ? DAY_OFFSET[day] : 0; }
  function makeEventDef(opts) {
    var day = opts.day, kind = opts.kind || 'LLAB', audience = opts.audience || '';
    var short = day.slice(0, 3);
    var name = kind === 'PT' ? 'PT' : (audience === 'bc' ? 'BC LLAB' : (audience === 'bcl' ? 'BCL LLAB' : 'LLAB'));
    var id = opts.id || (short.toLowerCase() + '_' + (kind === 'PT' ? 'pt' : (audience ? audience + '_llab' : 'llab')));
    return rememberDef({
      id: id, day: day, dayOffset: dayOffset(day), tab: short + ' ' + name, kind: kind, name: name,
      hasTopic: kind !== 'PT', topicInRisk: kind !== 'PT' && audience !== 'bc' && audience !== 'bcl',
      objectivesInline: kind === 'PT',
      defaultCadets: audience === 'bc' ? 'BC, Trainers' : (audience === 'bcl' ? 'BCL, Trainers' : 'ALL'),
      audience: audience
    });
  }
  function ensureEvent(week, def, withDefaults) {
    rememberDef(def);
    week.eventDefs = week.eventDefs || {};
    week.eventDefs[def.id] = def;
    if (!week.events[def.id]) week.events[def.id] = newEvent(def, withDefaults !== false);
    week.eventOrder = week.eventOrder && week.eventOrder.length ? week.eventOrder : EVENT_IDS.slice();
    if (week.eventOrder.indexOf(def.id) < 0) week.eventOrder.push(def.id);
    return week.events[def.id];
  }

  /* ------------------------------------------------------------------ */
  /* Small utilities                                                      */
  /* ------------------------------------------------------------------ */
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
  function deepMerge(base, over) {
    if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = clone(base[k]); });
    Object.keys(over).forEach(function (k) {
      if (isObj(base[k]) && isObj(over[k])) out[k] = deepMerge(base[k], over[k]);
      else if (over[k] !== undefined) out[k] = clone(over[k]);
    });
    return out;
  }
  function s(v) { return v === undefined || v === null ? '' : String(v).trim(); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ------------------------------------------------------------------ */
  /* Dates (UTC math on YYYY-MM-DD strings so time zones never interfere) */
  /* ------------------------------------------------------------------ */
  function parseISO(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s(iso));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }
  function toISO(dt) { return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate()); }
  function addDays(iso, n) { var dt = parseISO(iso); if (!dt) return ''; dt.setUTCDate(dt.getUTCDate() + n); return toISO(dt); }
  function weekdayIndex(iso) { var dt = parseISO(iso); return dt ? dt.getUTCDay() : -1; }
  /** "2027-01-25" -> "25 Jan 2027" (the OPORD's date style) */
  function formatDate(iso) { var dt = parseISO(iso); if (!dt) return ''; return dt.getUTCDate() + ' ' + MONTHS[dt.getUTCMonth()] + ' ' + dt.getUTCFullYear(); }
  function formatShortDate(iso) { var dt = parseISO(iso); if (!dt) return ''; return dt.getUTCDate() + ' ' + MONTHS[dt.getUTCMonth()]; }

  /** Derive every date in the week from the Monday date. CAO / OPORD dates follow the prior template's pattern (CAO = Tuesday before the week, OPORD dated the Wednesday before). */
  function deriveDates(mondayISO) {
    if (!parseISO(mondayISO)) return null;
    return {
      mon: mondayISO, tue: addDays(mondayISO, 1), wed: addDays(mondayISO, 2), thu: addDays(mondayISO, 3),
      sun: addDays(mondayISO, 6),
      caoDefault: addDays(mondayISO, -6),
      opordDefault: addDays(mondayISO, -5),
      isMonday: weekdayIndex(mondayISO) === 1
    };
  }
  function eventDate(week, id) { return addDays(week.meta.mondayDate, eventDef(id).dayOffset); }
  function caoDate(week) { var m = week.meta; return m.caoDateAuto ? addDays(m.mondayDate, -6) : m.caoDate; }
  function opordDate(week) { var m = week.meta; return m.opordDateAuto ? addDays(m.mondayDate, -5) : m.opordDate; }
  function weekRangeLabel(week) {
    var d = deriveDates(week.meta.mondayDate);
    return d ? formatDate(d.mon) + ' - ' + formatDate(d.sun) : '';
  }

  /* ------------------------------------------------------------------ */
  /* Times                                                                */
  /* ------------------------------------------------------------------ */
  function normTime(t) {
    var m = /^\s*(\d{1,2}):?(\d{2})\s*$/.exec(String(t === undefined || t === null ? '' : t));
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return pad2(h) + pad2(mi);
  }
  function timeToMin(hhmm) { return +hhmm.slice(0, 2) * 60 + +hhmm.slice(2); }
  /** "0605-0725" (also "06:05 - 07:25", en dash, "to") -> {start:'0605', end:'0725', startMin, endMin, minutes} or null */
  function parseRange(str) {
    var m = /^\s*(\d{1,2}:?\d{2})\s*(?:-|\u2013|\u2014|to)\s*(\d{1,2}:?\d{2})\s*$/i.exec(String(str === undefined || str === null ? '' : str));
    if (!m) return null;
    var a = normTime(m[1]), b = normTime(m[2]);
    if (!a || !b) return null;
    var am = timeToMin(a), bm = timeToMin(b);
    if (bm <= am) return null;
    return { start: a, end: b, startMin: am, endMin: bm, minutes: bm - am };
  }
  function formatRange(a, b) { return a + '-' + b; }
  /** Event start/end: explicit fields win; otherwise earliest start / latest end of the Execution rows. */
  function effectiveTimes(ev) {
    var a = normTime(ev.start), b = normTime(ev.end);
    if (a && b && timeToMin(b) > timeToMin(a)) return { start: a, end: b, source: 'manual', minutes: timeToMin(b) - timeToMin(a) };
    var lo = null, hi = null;
    (ev.exec || []).forEach(function (r) {
      var p = parseRange(r.time);
      if (!p) return;
      if (lo === null || p.startMin < lo) lo = p.startMin;
      if (hi === null || p.endMin > hi) hi = p.endMin;
    });
    if (lo === null) return null;
    var f = function (m) { return pad2(Math.floor(m / 60)) + pad2(m % 60); };
    var start = a || f(lo), end = b || f(hi);
    if (timeToMin(end) <= timeToMin(start)) return null;
    return { start: start, end: end, source: 'rows', minutes: timeToMin(end) - timeToMin(start) };
  }
  /** minutes -> one-decimal hours string, e.g. 80 -> "1.3" */
  function hoursStr(minutes) { return (Math.round(minutes / 60 * 10 + 1e-9) / 10).toFixed(1); }

  /* ------------------------------------------------------------------ */
  /* Risk management (DAFI 90-802 matrix copied from the OPORD template) */
  /* ------------------------------------------------------------------ */
  var RISK_LEVELS = ['Low', 'Medium', 'High', 'Extremely High'];
  var SEVERITIES = ['I', 'II', 'III', 'IV'];
  var PROBABILITIES = ['A', 'B', 'C', 'D', 'E'];
  var MATRIX = {
    I: { A: 'Extremely High', B: 'Extremely High', C: 'High', D: 'High', E: 'Medium' },
    II: { A: 'Extremely High', B: 'High', C: 'High', D: 'Medium', E: 'Low' },
    III: { A: 'High', B: 'Medium', C: 'Medium', D: 'Low', E: 'Low' },
    IV: { A: 'Medium', B: 'Low', C: 'Low', D: 'Low', E: 'Low' }
  };
  function riskAssess(sev, prob) {
    var row = MATRIX[s(sev).toUpperCase()];
    return row ? (row[s(prob).toUpperCase()] || '') : '';
  }
  function maxRisk(list) {
    var best = -1;
    list.forEach(function (x) { var i = RISK_LEVELS.indexOf(x); if (i > best) best = i; });
    return best < 0 ? '' : RISK_LEVELS[best];
  }
  function riskRow(hazard, severity, prob, control, residual, method) {
    return { hazard: hazard, severity: severity, prob: prob, control: control, residual: residual, method: method };
  }
  /** Overall risk before / after controls; Det/CC initials needed when anything is Medium or higher after controls. */
  function overallRisk(ev) {
    var rows = (ev.risk || []).filter(function (r) { return s(r.hazard); });
    var o = ev.riskOverride || {};
    var before = s(o.overall) || maxRisk(rows.map(function (r) { return riskAssess(r.severity, r.prob); }));
    var after = s(o.after) || maxRisk(rows.map(function (r) { return s(r.residual); }));
    var needsDetCc = RISK_LEVELS.indexOf(after) >= 1;
    var initials = s(o.detCcInitials) || (after ? (needsDetCc ? '________' : 'N/A') : '');
    return { before: before, after: after, needsDetCc: needsDetCc, detCcInitials: initials };
  }

  var STANDARD_IMPACT = 'In case of weather-related impacts or cancellations, determined by Wing Staff or Cadre, the WG/CC will ensure all cadets are notified ASAP of the mitigation plan or cancellation of SPMT.';
  var COLD_ROW = riskRow('Cold or freezing weather', 'III', 'E', 'Cadets bring cold weather gear; event is inside', 'Low', 'Cadets told to bring cold weather gear or be sent home; location changes sent on Teams');
  var PT_CORE = [
    riskRow('Dehydration', 'III', 'D', 'Cadets will have water bottles to participate', 'Low', 'Cadets have been issued detachment water bottles or bring their own'),
    riskRow('Minor injuries: shoulders, knees, muscles, joints from exercises', 'IV', 'C', 'Short breaks let cadets keep or adjust proper form', 'Low', 'The PFO team puts short rest periods in the PT plan'),
    riskRow('Minor injuries: slipping, tripping, falling', 'IV', 'D', 'Cadets warn others and clean up a dangerous spot when found', 'Low', 'The POCIC and participating cadets announce observed issues'),
    riskRow('Inclement weather (travel to and from event)', 'III', 'D', 'Cadets who need rides to the event get one', 'Low', 'FLT/CCs communicate with their cadets to set up ride shares'),
    riskRow('Cardiac issues', 'I', 'E', 'AED is on the first floor across from the front desk', 'Low', 'AED will be obtained if needed'),
    riskRow('Severe weather (tornado, blizzard)', 'I', 'E', 'PT will be cancelled', 'Low', 'Cancellation sent through Teams, then a phone call from each FLT/CC; WG/CC notifies cadre')
  ];
  function llabCore(def) {
    var slip = 'Marching involves inherent tripping risk; trainers make cadets aware of it during instruction';
    var method = 'FLT/CCs set up ride shares; LLAB is indoors';
    var aed = 'AED is in the wingroom next to the cadet mailboxes';
    if (def && def.id === 'thu_bc_llab') {
      method = 'FLT/CCs set up ride shares; LLAB moves inside if needed';
      aed = 'AED is in the 1st floor hallway';
    } else if (def && (def.id === 'thu_bcl_llab' || def.audience === 'bcl')) {
      method = 'FLT/CCs set up ride shares; outdoor portion moves inside if needed';
      aed = 'AED is in the Armory';
    }
    return [
      riskRow('Minor injuries: slipping, tripping, falling', 'IV', 'D', slip, 'Low', 'Evaluators and POC outside the activity announce issues seen'),
      riskRow('Inclement weather (travel to and from event)', 'III', 'D', 'Cadets who need rides to the event get one', 'Low', method),
      riskRow('Cardiac issues', 'I', 'E', aed, 'Low', 'AED will be obtained if needed'),
      riskRow('Severe weather (tornado, blizzard)', 'I', 'E', 'LLAB will be cancelled', 'Low', 'Cancellation sent through Teams, then a phone call from each FLT/CC; WG/CC notifies cadre')
    ];
  }
  function standardRows(def) {
    var rows = (def && def.kind === 'PT' ? PT_CORE : llabCore(def)).map(function (r) { var c = clone(r); c.origin = 'default'; c.group = def && def.kind === 'PT' ? 'pt_core' : 'llab_core'; return c; });
    var cold = clone(COLD_ROW); cold.origin = 'default'; cold.group = 'cold'; cold.coldRole = 'standard';
    rows.push(cold);
    return rows;
  }

  /** Reusable one-click Risk Management presets. Every event starts with its core rows plus the standard cold row. */
  var RISK_PRESETS = [
    { id: 'pt_core', name: 'Standard PT (core hazards)', rows: PT_CORE },
    { id: 'llab_core', name: 'Standard LLAB (core hazards)', rows: llabCore({ id: 'tue_llab' }) },
    { id: 'cold', name: 'Cold or freezing weather', rows: [COLD_ROW] }
  ];
  function getPreset(id) { for (var i = 0; i < RISK_PRESETS.length; i++) if (RISK_PRESETS[i].id === id) return RISK_PRESETS[i]; return null; }
  /** Returns fresh copies of a preset's rows. */
  function presetRows(id) { var p = getPreset(id); return p ? clone(p.rows) : []; }
  /** Every individual hazard from every preset (deduplicated by hazard text) for one-click single-row adds. */
  function allPresetHazards() {
    var seen = {}, out = [];
    RISK_PRESETS.forEach(function (p) { p.rows.forEach(function (r) { if (!seen[r.hazard]) { seen[r.hazard] = 1; out.push({ preset: p.id, presetName: p.name, row: clone(r) }); } }); });
    return out;
  }
  /** Add a preset's rows to an event's risk list without duplicating hazards that are already present. Returns number added. */
  function addPresetToEvent(ev, presetId, origin) {
    var have = {};
    ev.risk.forEach(function (r) { have[s(r.hazard).toLowerCase()] = 1; });
    var n = 0;
    presetRows(presetId).forEach(function (r) {
      if (have[r.hazard.toLowerCase()]) return;
      r.origin = origin || 'user';
      r.group = presetId;
      ev.risk.push(r);
      n++;
    });
    return n;
  }
  function presetRowMatches(row, presetId) {
    var preset = getPreset(presetId);
    if (!preset) return false;
    return preset.rows.some(function (p) {
      return s(row.hazard) === p.hazard && s(row.severity) === p.severity && s(row.prob) === p.prob && s(row.control) === p.control && s(row.residual) === p.residual && s(row.method) === p.method;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Event defaults ("standard week skeleton") - generic, no names/dates  */
  /* ------------------------------------------------------------------ */
  function execRow(cadets, activity, location, time, opr) { return { cadets: cadets || '', activity: activity || '', location: location || '', time: time || '', opr: opr || '' }; }
  function skeletonRows(def) {
    var c = def.defaultCadets;
    if (def.kind === 'PT') return [
      execRow(c, 'Check-In', '', '', 'FLT/CCs'), execRow(c, 'Warm-Ups', '', '', 'A53/PFO'), execRow(c, 'Workout Brief', '', '', 'A53/PFO'),
      execRow(c, 'Workout', '', '', 'A53/PFO'), execRow(c, 'Stretching & Announcements', '', '', 'A53/PFO'), execRow(c, 'Flight Dismissal', '', '', 'FLT/CCs')
    ];
    return [
      execRow(c, 'Check-In', '', '', 'FLT/CCs'), execRow(c, 'Opening Ceremonies', '', '', 'FLT/CCs'), execRow(c, 'Brief of LLAB', '', '', 'POCIC'),
      execRow(c, 'Execution', '', '', 'Trainers'), execRow(c, 'Hotwash in Groups', '', '', 'FLT/CCs'), execRow(c, 'Wing Hotwash and Announcements', '', '', 'POCIC')
    ];
  }
  var PT_OBJ_NOTE = [
    "Increase every cadet's physical fitness through calisthenic and aerobic workouts, to prepare cadets for a lifestyle of fitness and to perform well on the Physical Fitness Assessment.",
    '4.2 is assessed with Performance Measure Example 2 (successfully instruct a flight-sized element through a structured physical training session); cadets assigned to lead warm-ups or the workout are evaluated against it.'
  ].join('\n');
  function newEvent(def, withDefaults) {
    var ev = {
      enabled: true, topic: '', uod: '', location: '', start: '', end: '',
      objectives: { gmc: '', poc: '', evaluator: '', notes: '' },
      exec: [], conducted: 'Indoors',
      weather: { conditions: '', high: '', low: '', precip: '', winds: '', tempAtStart: '', windAtStart: '', feelsLike: '', feelsManual: false, tempManual: false, windManual: false, startWxSource: '', startWxHour: '' },
      impactPlan: STANDARD_IMPACT,
      coldApplied: null,
      risk: [], riskOverride: { overall: '', after: '', detCcInitials: '' }
    };
    if (withDefaults) {
      ev.uod = def.kind === 'PT' ? 'PTG' : 'Warrior';
      ev.exec = skeletonRows(def);
      if (def.kind === 'PT') { ev.objectives.gmc = '4.2'; ev.objectives.poc = '4.2'; ev.objectives.notes = PT_OBJ_NOTE; }
      ev.risk = standardRows(def);
    }
    return ev;
  }

  /** A brand-new, nearly empty week with the standard skeleton rows/presets pre-loaded. */
  function createEmptyWeek(opts) {
    opts = opts || {};
    var withDefaults = opts.defaults !== false;
    var w = {
      app: 'det250-opord-generator', schema: SCHEMA,
      meta: { semester: 'S27', trainingWeek: '', weekPrefix: 'Week', mondayDate: '', opordDate: '', opordDateAuto: true, caoDate: '', caoDateAuto: true, weatherSource: 'AccuWeather' },
      routing: { detCcJustification: 'N/A', a5dtReviewer: '', ofcReviewer: '', notes: '', checklist: { a5dt: false, ofc: false, detCc: false } },
      events: {},
      eventOrder: EVENT_IDS.slice(),
      eventDefs: {}
    };
    EVENT_DEFS.forEach(function (d) { w.events[d.id] = newEvent(d, withDefaults); });
    return w;
  }

  /* ------------------------------------------------------------------ */
  /* Computed per-event values                                            */
  /* ------------------------------------------------------------------ */
  function weekLabel(week) {
    var n = s(week.meta.trainingWeek);
    return n ? (s(week.meta.weekPrefix) || 'Week') + ' ' + n : '';
  }
  function eventTitle(week, id, forRisk) {
    var def = eventDef(id), ev = week.events[id];
    var label = weekLabel(week) || '[Training Week]';
    var t = label + ' - ' + def.day + ' ' + def.name;
    var topic = s(ev.topic);
    if (def.hasTopic && (!forRisk || def.topicInRisk)) t += ': ' + (topic || '[LLAB Topic]');
    else if (def.kind === 'PT' && topic && !forRisk) t += ': ' + topic;
    return t;
  }
  /** {text, complete}: complete is false while the week number (or LLAB topic) is still a [placeholder]. */
  function eventTitleParts(week, id, forRisk) {
    var def = eventDef(id), ev = week.events[id];
    var complete = !!weekLabel(week) && (!def.hasTopic || (forRisk && !def.topicInRisk) || !!s(ev.topic));
    return { text: eventTitle(week, id, forRisk), complete: complete };
  }
  function eventDateTime(week, id) {
    var ev = week.events[id], t = effectiveTimes(ev), d = eventDate(week, id);
    if (!d || !t) return '';
    return formatDate(d) + ' at ' + t.start;
  }

  /* ------------------------------------------------------------------ */
  /* Weekly SPMT hours (Mon-Sun; 6 h standard, Det/CC approves over 6, never over 8) */
  /* ------------------------------------------------------------------ */
  function computeHours(week) {
    var rows = [], totalMin = 0;
    function enabled(id) { return week.events[id] && week.events[id].enabled; }
    function timesOf(id) { return effectiveTimes(week.events[id]); }
    function addRow(id, day, label, t) {
      rows.push({ id: id, day: day, event: label, time: t ? formatRange(t.start, t.end) : '', minutes: t ? t.minutes : 0, hours: t ? hoursStr(t.minutes) : '' });
      if (t) totalMin += t.minutes;
    }
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].forEach(function (day) {
      var ids = eventIds(week).filter(function (id) { return enabled(id) && eventDef(id).day === day; });
      var pts = ids.filter(function (id) { return eventDef(id).kind === 'PT'; });
      var llabs = ids.filter(function (id) { return eventDef(id).kind === 'LLAB'; });
      pts.forEach(function (id) {
        var ev = week.events[id], topic = s(ev.topic);
        addRow(id, day, 'PT' + (topic ? ': ' + topic : ''), timesOf(id));
      });
      if (!llabs.length) return;
      var split = llabs.length > 1 && llabs.every(function (id) { var a = eventDef(id).audience; return a === 'bc' || a === 'bcl' || /bc/.test(id); });
      if (split) {
        var timed = llabs.map(function (id) { return { id: id, t: timesOf(id), def: eventDef(id) }; });
        var mins = 0, time = '';
        timed.forEach(function (x) { if (x.t && x.t.minutes > mins) mins = x.t.minutes; });
        var parts = timed.filter(function (x) { return x.t; }).map(function (x) {
          var tag = (x.def.audience === 'bcl' || /bcl/.test(x.id)) ? 'BCL' : 'BC';
          return { tag: tag, range: formatRange(x.t.start, x.t.end) };
        });
        if (parts.length === 2 && parts[0].range === parts[1].range) time = parts[0].range;
        else time = parts.map(function (p) { return p.tag + ' ' + p.range; }).join('; ');
        rows.push({ id: day.toLowerCase() + '_llab', day: day, event: 'BC LLAB or BCL LLAB (a cadet attends one)', time: time, minutes: mins, hours: mins ? hoursStr(mins) : '' });
        totalMin += mins;
      } else {
        llabs.forEach(function (id) {
          var ev = week.events[id], def = eventDef(id);
          var label = def.name + (s(ev.topic) ? ': ' + s(ev.topic) : '');
          if (def.name === 'LLAB') label = 'LLAB' + (s(ev.topic) ? ': ' + s(ev.topic) : '');
          addRow(id, day, label, timesOf(id));
        });
      }
    });
    var total = hoursStr(totalMin);
    var totalNum = Math.round(totalMin / 60 * 10 + 1e-9) / 10;
    return { rows: rows, totalMinutes: totalMin, totalHours: total, totalNum: totalNum, over6: totalMin > 360, over8: totalMin > 480 };
  }

  /* ------------------------------------------------------------------ */
  /* Value formatting helpers shared with the .docx builder              */
  /* ------------------------------------------------------------------ */
  function normTemp(v) { var t = s(v); if (!t) return ''; if (/^-?\d+(\.\d+)?$/.test(t)) return t + '\u00B0'; if (/^-?\d+(\.\d+)?\s*\u00B0?\s*F$/i.test(t)) return t.replace(/\s*\u00B0?\s*F$/i, '') + '\u00B0'; return t; }
  function normPct(v) { var t = s(v); if (!t) return ''; if (/^\d+(\.\d+)?$/.test(t)) return t + '%'; return t; }
  function objectivesLines(def, ev) {
    var o = ev.objectives || {}, lines = [];
    var gmc = s(o.gmc), poc = s(o.poc);
    if (def.objectivesInline) { if (gmc || poc) lines.push('GMC: ' + (gmc || 'N/A') + '     POC: ' + (poc || 'N/A')); }
    else { if (gmc) lines.push('GMC: ' + gmc); if (poc) lines.push('POC: ' + poc); }
    if (s(o.evaluator)) lines.push('Evaluator: ' + s(o.evaluator));
    String(o.notes || '').split(/\r?\n/).forEach(function (l) { if (s(l)) lines.push(s(l)); });
    return lines;
  }

  /* ------------------------------------------------------------------ */
  /* Validation / fill status                                             */
  /* ------------------------------------------------------------------ */
  function validate(week) {
    var missing = [], warnings = [], errors = [], total = 0, filled = 0;
    function need(tab, label, value) {
      total++;
      if (s(value)) filled++; else missing.push({ tab: tab, label: label });
    }
    var m = week.meta;
    need('overview', 'Training Week number', m.trainingWeek);
    need('overview', 'Monday date', m.mondayDate);
    if (m.mondayDate && !parseISO(m.mondayDate)) errors.push('Monday date is not a valid date.');
    else if (m.mondayDate && weekdayIndex(m.mondayDate) !== 1) warnings.push('The date you entered as Monday is a ' + WEEKDAYS[weekdayIndex(m.mondayDate)] + '. Event dates are counted from it.');
    need('overview', 'CAO date', caoDate(week));
    need('overview', 'OPORD date', opordDate(week));
    var unknownFeels = [];
    eventIds(week).forEach(function (id) {
      var def = eventDef(id), ev = week.events[id];
      if (!ev || !ev.enabled) return;
      var tab = def.id, p = def.tab + ': ';
      if (def.hasTopic) need(tab, p + 'LLAB topic', ev.topic);
      need(tab, p + 'UOD', ev.uod);
      need(tab, p + 'Main location', ev.location);
      need(tab, p + 'Start/stop time (or timed Execution rows)', effectiveTimes(ev) ? 'ok' : '');
      need(tab, p + 'Objectives (GMC)', ev.objectives.gmc);
      need(tab, p + 'Objectives (POC)', ev.objectives.poc);
      if (!ev.exec.length) need(tab, p + 'At least one Execution row', '');
      ev.exec.forEach(function (r, i) {
        ['cadets', 'activity', 'location', 'time', 'opr'].forEach(function (k) { need(tab, p + 'Execution row ' + (i + 1) + ' ' + k, r[k]); });
        if (s(r.time) && !parseRange(r.time)) warnings.push(p + 'Execution row ' + (i + 1) + ' time "' + r.time + '" is not in 0605-0610 form, so it is ignored for hour math.');
      });
      need(tab, p + 'Indoors / Outdoors', ev.conducted);
      ['conditions', 'high', 'low', 'precip', 'winds'].forEach(function (k) { need(tab, p + 'Weather ' + k, ev.weather[k]); });
      if (!s(ev.weather && ev.weather.feelsLike)) unknownFeels.push(def.tab);
      if (!ev.risk.length) need(tab, p + 'At least one Risk Management row', '');
      ev.risk.forEach(function (r, i) {
        ['hazard', 'severity', 'prob', 'control', 'residual', 'method'].forEach(function (k) { need(tab, p + 'Risk row ' + (i + 1) + ' ' + k, r[k]); });
      });
      var o = overallRisk(ev);
      if (o.needsDetCc) warnings.push(p + 'Overall risk after controls is ' + o.after + ' - the Det/CC must approve this event.');
    });
    if (unknownFeels.length) warnings.push('Feels like at start is unknown for ' + unknownFeels.join(', ') + '.');
    var h = computeHours(week);
    if (!h.rows.length) errors.push('No events are enabled.');
    if (h.over8) errors.push('Weekly SPMT hours are ' + h.totalHours + ' - this can never be over 8.0 (AFROTCI 36-2011 Vol 3, para 10.3.1.1.1).');
    else if (h.over6 && (!s(week.routing.detCcJustification) || /^n\/?a$/i.test(s(week.routing.detCcJustification)))) warnings.push('Weekly SPMT hours are ' + h.totalHours + ' (over 6.0): the Det/CC must approve before the first event and a justification is required.');
    return { missing: missing, warnings: warnings, errors: errors, total: total, filled: filled, complete: total > 0 && filled === total, hours: h };
  }

  /* ------------------------------------------------------------------ */
  /* Save / load (JSON drafts)                                            */
  /* ------------------------------------------------------------------ */
  function normalizeWeek(obj) {
    var base = createEmptyWeek({ defaults: false });
    var w = deepMerge(base, obj || {});
    if (w.eventDefs) Object.keys(w.eventDefs).forEach(function (id) { rememberDef(w.eventDefs[id]); });
    if (!Array.isArray(w.eventOrder) || !w.eventOrder.length) w.eventOrder = EVENT_IDS.slice();
    EVENT_IDS.forEach(function (id) { if (w.eventOrder.indexOf(id) < 0) w.eventOrder.push(id); });
    w.eventOrder.forEach(function (id) {
      var def;
      try { def = eventDef(id); } catch (e) { def = (w.eventDefs && w.eventDefs[id]) || null; }
      if (!def) return;
      rememberDef(def);
      var ev = w.events[id];
      var fresh = newEvent(def, false);
      w.events[id] = deepMerge(fresh, ev || {});
      ['exec', 'risk'].forEach(function (k) { if (!Array.isArray(w.events[id][k])) w.events[id][k] = []; });
      migrateEventRisk(w.events[id], def);
      if (!s(w.events[id].impactPlan)) w.events[id].impactPlan = STANDARD_IMPACT;
    });
    w.schema = SCHEMA;
    return w;
  }

  var INVENTED_HAZARDS = {
    'Ice and snow on walkways and parking lots (travel and movement)': 1,
    'Frostbite / cold-weather injuries (outdoor portions)': 1,
    'Slippery gym floor from sweat or moisture': 1,
    'Collisions with other cadets or equipment in a tight space': 1,
    'Overexertion / exercise-related illness': 1,
    'Minor injuries: tripping or falling while marching': 1,
    'Vehicle traffic when crossing roads or parking lots': 1,
    'Uneven or wet ground (grass, snow, ice) in the drill area': 1,
    'Cold or freezing weather (outdoor portions)': 1,
    'Minor injuries during team movement or physical tasks': 1,
    'Collisions / crowding in hallways and rooms': 1,
    'Stairs and doorways during movement between rooms': 1,
    'Heat illness (heat cramps, exhaustion)': 1
  };
  var INVENTED_ROWS = [
    riskRow('Ice and snow on walkways and parking lots (travel and movement)', 'III', 'C', 'Cadets wear appropriate footwear, use cleared walkways, and take extra time to move', 'Low', 'FLT/CCs remind cadets on Teams; cadre check the main entrance before check-in'),
    riskRow('Frostbite / cold-weather injuries (outdoor portions)', 'II', 'D', 'Outdoor time is limited and cadets wear the cold-weather uniform items allowed by the UOD', 'Low', 'Trainers and FLT/CCs watch for cold stress and move cadets inside if needed'),
    riskRow('Slippery gym floor from sweat or moisture', 'IV', 'C', 'Cadets wipe up sweat and spills; wet areas are marked', 'Low', 'PFO team and cadets announce and clean up wet spots'),
    riskRow('Collisions with other cadets or equipment in a tight space', 'III', 'D', 'Cadets keep spacing and the workout stations are set with clear lanes', 'Low', 'PFO team briefs spacing and watches transitions between stations'),
    riskRow('Overexertion / exercise-related illness', 'II', 'D', 'Cadets may scale or stop an exercise and drink water as needed', 'Low', 'FLT/CCs and PFO team watch for cadets in distress; AED and first aid kit identified at the start'),
    riskRow('Minor injuries: tripping or falling while marching', 'IV', 'D', 'Trainers brief the marching area and cadets keep proper intervals', 'Low', 'Evaluators and POC outside the activity announce issues seen'),
    riskRow('Vehicle traffic when crossing roads or parking lots', 'I', 'E', 'Road guards are posted and the route avoids active traffic where possible', 'Low', 'Trainers confirm road guards and crossing procedures before movement'),
    riskRow('Uneven or wet ground (grass, snow, ice) in the drill area', 'III', 'D', 'Drill area is checked before use; the activity moves to a dry or cleared surface if needed', 'Low', 'Trainers walk the area before cadets arrive and relocate if unsafe'),
    riskRow('Cold or freezing weather (outdoor portions)', 'III', 'D', 'Cadets bring cold weather gear; outdoor time is limited', 'Low', 'Trainers watch for cold stress and move cadets inside if needed'),
    riskRow('Minor injuries during team movement or physical tasks', 'IV', 'D', 'Trainers brief safe movement and set clear boundaries before each scenario', 'Low', 'Trainers and evaluators monitor teams and stop unsafe actions'),
    riskRow('Collisions / crowding in hallways and rooms', 'IV', 'C', 'Cadets move at a walk and keep clear lanes during transitions', 'Low', 'FLT/CCs and trainers control transitions between rooms'),
    riskRow('Stairs and doorways during movement between rooms', 'IV', 'D', 'Cadets use handrails and move at a walk', 'Low', 'Trainers brief the route and posted cadre watch stairwells'),
    riskRow('Heat illness (heat cramps, exhaustion)', 'II', 'D', 'Water breaks, shade, and scaled activity; cadets are briefed on symptoms', 'Low', 'FLT/CCs and trainers watch cadets for heat illness and use the heat category guidance')
  ];
  function rowSame(a, b) {
    return s(a.hazard) === b.hazard && s(a.severity) === b.severity && s(a.prob) === b.prob && s(a.control) === b.control && s(a.residual) === b.residual && s(a.method) === b.method;
  }
  /** Drop unedited invented hazard rows from older drafts and restore drifted reference wording. */
  function migrateEventRisk(ev, def) {
    delete ev.riskAuto;
    ev.risk = (ev.risk || []).filter(function (r) {
      if (!INVENTED_HAZARDS[s(r.hazard)]) return true;
      if (r.origin === 'user') return true;
      return !INVENTED_ROWS.some(function (inv) { return rowSame(r, inv); });
    });
    var std = standardRows(def);
    ev.risk.forEach(function (r) {
      if (s(r.hazard) === 'Cardiac issues' && s(r.control) === 'AED location briefed at check-in') {
        var cardiac = std.filter(function (x) { return x.hazard === 'Cardiac issues'; })[0];
        if (cardiac) r.control = cardiac.control;
      }
      if (def.kind === 'LLAB' && s(r.hazard) === 'Minor injuries: slipping, tripping, falling' && s(r.control) === 'Trainers make cadets aware of inherent tripping risk during instruction') {
        r.control = 'Marching involves inherent tripping risk; trainers make cadets aware of it during instruction';
      }
      if (s(r.hazard) === 'Inclement weather (travel to and from event)') {
        var inc = std.filter(function (x) { return x.hazard.indexOf('Inclement weather') === 0; })[0];
        if (inc && s(r.method) === 'FLT/CCs set up ride shares; LLAB moves inside if needed' && inc.method !== r.method) r.method = inc.method;
      }
      if (s(r.hazard) === 'Cold or freezing weather' && !r.coldRole) r.coldRole = 'standard';
    });
    var dismissed = ev.riskDismissed || [];
    var hasCold = ev.risk.some(function (r) { return /^Cold or freezing weather/i.test(s(r.hazard)) || /^Cold\/Freezing weather/i.test(s(r.hazard)); });
    if (!hasCold && ev.risk.length && dismissed.indexOf('Cold or freezing weather') < 0) {
      var cold = clone(COLD_ROW); cold.origin = 'default'; cold.group = 'cold'; cold.coldRole = 'standard';
      ev.risk.push(cold);
    }
  }
  function exportJSON(week) { return JSON.stringify({ app: 'det250-opord-generator', schema: SCHEMA, savedAt: new Date().toISOString(), week: week }, null, 2); }
  function importJSON(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { throw new Error('That file is not valid JSON.'); }
    var w = o && o.week ? o.week : o;
    if (!w || !w.events || !w.meta) throw new Error('That JSON file does not look like an OPORD draft.');
    return normalizeWeek(w);
  }
  function fileName(week) {
    var sem = s(week.meta.semester).replace(/[^A-Za-z0-9]+/g, '') || 'S27';
    var tw = s(week.meta.trainingWeek).replace(/[^A-Za-z0-9]+/g, '');
    return sem + '_TW' + (tw || 'X') + '_SPMT_OPORD.docx';
  }

  /* ------------------------------------------------------------------ */
  /* Synthetic demo week (placeholder names only - safe for a public repo) */
  /* ------------------------------------------------------------------ */
  function createDemoWeek() {
    function MDEF(id) { return eventDef(id); }
    var w = createEmptyWeek({ defaults: false });
    w.meta.trainingWeek = '2';
    w.meta.mondayDate = '2027-01-25';
    w.meta.weatherSource = 'AccuWeather';
    var E = w.events;
    function wx(c, h, l, p, wi) { return { conditions: c, high: h, low: l, precip: p, winds: wi }; }

    var mon = E.mon_pt;
    mon.uod = 'PTG'; mon.location = 'Main Gym'; mon.conducted = 'Indoors';
    mon.objectives = { gmc: '4.2', poc: '4.2', evaluator: '', notes: PT_OBJ_NOTE };
    mon.exec = [
      execRow('ALL', 'Check-In', 'Main Gym', '0605-0610', 'FLT/CCs'),
      execRow('ALL', 'Warm-Ups, Workout, and Stretching', 'Main Gym', '0610-0720', 'PFO team')
    ];
    mon.weather = wx('Mostly Sunny', '31\u00B0', '18\u00B0', '5%', 'NW 8 mph');
    mon.risk = standardRows(MDEF('mon_pt'));

    var tue = E.tue_llab;
    tue.topic = 'Sample Drill and Ceremonies Practice';
    tue.uod = 'Warrior'; tue.location = 'Sample Hall Rm 100'; tue.conducted = 'Indoors';
    tue.objectives = { gmc: '1.3, 3.1', poc: '1.3, 1.4, 3.1', evaluator: 'Sample Evaluator A', notes: '' };
    tue.exec = [
      execRow('ALL', 'Check-In', 'Sample Hall Hallway', '0605-0615', 'FLT/CCs'),
      execRow('ALL', 'Opening Ceremonies', 'Sample Hall 100', '0615-0618', 'FLT/CCs'),
      execRow('ALL', 'Brief of LLAB', 'Sample Hall 100', '0618-0625', 'POCIC'),
      execRow('ALL', 'Split into Flights & Practice', 'Sample Hall Rooms', '0625-0740', 'Primary Trainers'),
      execRow('ALL', 'Wing Hotwash and Announcements', 'Sample Hall 100', '0740-0800', 'POCIC')
    ];
    tue.weather = wx('Light Snow', '27\u00B0', '14\u00B0', '60%', 'N 12 mph');
    tue.risk = standardRows(MDEF('tue_llab'));

    var wed = E.wed_pt;
    wed.uod = 'PTG'; wed.location = 'Outdoor Track and Field House'; wed.conducted = 'Indoors/Outdoors';
    wed.objectives = { gmc: '4.2', poc: '4.2', evaluator: '', notes: PT_OBJ_NOTE };
    wed.exec = [
      execRow('ALL', 'Check-In', 'Field House', '0605-0610', 'FLT/CCs'),
      execRow('ALL', 'Warm-Ups', 'Field House', '0610-0620', 'PFO team'),
      execRow('ALL', 'Workout Brief', 'Field House', '0620-0625', 'PFO team'),
      execRow('ALL', 'Workout', 'Field House / Track', '0625-0710', 'PFO team'),
      execRow('ALL', 'Stretching & Announcements', 'Field House', '0710-0720', 'PFO team')
    ];
    wed.weather = wx('Partly Cloudy', '35\u00B0', '22\u00B0', '10%', 'W 6 mph');
    wed.risk = standardRows(MDEF('wed_pt'));

    var bc = E.thu_bc_llab;
    bc.topic = 'Sample Debrief Practice';
    bc.uod = 'Warrior'; bc.location = 'Sample Hall Rm 100'; bc.conducted = 'Indoors';
    bc.objectives = { gmc: '1.3, 3.1', poc: '1.3, 1.4', evaluator: 'Sample Evaluator B', notes: '' };
    bc.exec = [
      execRow('BC, Trainers', 'Check-In', 'Sample Hall Hallway', '0605-0615', 'FLT/CCs'),
      execRow('BC, Trainers', 'Brief of LLAB', 'Sample Hall 100', '0615-0625', 'POCIC'),
      execRow('BC, Trainers', 'Execution', 'Sample Hall Rooms', '0625-0720', 'Trainers'),
      execRow('BC, Trainers', 'Wing Debrief and Announcements', 'Sample Hall 100', '0720-0730', 'POCIC')
    ];
    bc.weather = wx('Cloudy', '29\u00B0', '17\u00B0', '20%', 'NW 10 mph');
    bc.risk = standardRows(MDEF('thu_bc_llab'));

    var bcl = E.thu_bcl_llab;
    bcl.topic = 'Sample Field Training Prep';
    bcl.uod = 'Warrior'; bcl.location = 'Sample Armory'; bcl.conducted = 'Indoors/Outdoors';
    bcl.objectives = { gmc: 'N/A', poc: '1.4', evaluator: 'Sample Evaluator C', notes: '' };
    bcl.exec = [
      execRow('BCL, Trainers', 'Check-In', 'Sample Armory', '0605-0615', 'Secondary Trainers'),
      execRow('BCL, Trainers', 'Brief of LLAB', 'Sample Armory', '0615-0618', 'POCIC'),
      execRow('BCL, Trainers', 'Transition to Location', 'Sample Armory', '0618-0620', 'Secondary Trainers'),
      execRow('BCL, Trainers', 'Execution', 'Sample Armory + Campus', '0620-0700', 'Trainers'),
      execRow('BCL, Trainers', 'Execution Part 2', 'Sample Armory + Campus', '0700-0715', 'Trainers'),
      execRow('BCL, Trainers', 'Hotwash in Groups', 'Sample Armory', '0715-0725', 'FLT/CCs'),
      execRow('BCL, Trainers', 'Wing Hotwash and Announcements', 'Sample Armory', '0725-0730', 'POCIC'),
      execRow('BCL, Trainers', 'Dismissal', 'Sample Armory', '0730-0735', 'FLT/CCs')
    ];
    bcl.weather = wx('Cloudy', '29\u00B0', '17\u00B0', '20%', 'NW 10 mph');
    bcl.risk = standardRows(MDEF('thu_bcl_llab'));
    // Make the demo's Thursday BCL event end a little later than BC to exercise the combined Thursday row.
    bcl.end = '0735'; bcl.start = '0605';
    return w;
  }

  return {
    SCHEMA: SCHEMA, EVENT_DEFS: EVENT_DEFS, EVENT_IDS: EVENT_IDS, eventDef: eventDef, eventIds: eventIds, makeEventDef: makeEventDef, ensureEvent: ensureEvent, rememberDef: rememberDef,
    RISK_LEVELS: RISK_LEVELS, SEVERITIES: SEVERITIES, PROBABILITIES: PROBABILITIES, MATRIX: MATRIX,
    RISK_PRESETS: RISK_PRESETS, getPreset: getPreset, presetRows: presetRows, allPresetHazards: allPresetHazards, addPresetToEvent: addPresetToEvent, presetRowMatches: presetRowMatches,
    STANDARD_IMPACT: STANDARD_IMPACT, COLD_ROW: COLD_ROW, standardRows: standardRows, migrateEventRisk: migrateEventRisk,
    riskAssess: riskAssess, maxRisk: maxRisk, overallRisk: overallRisk,
    parseISO: parseISO, addDays: addDays, weekdayIndex: weekdayIndex, formatDate: formatDate, formatShortDate: formatShortDate,
    deriveDates: deriveDates, eventDate: eventDate, caoDate: caoDate, opordDate: opordDate, weekRangeLabel: weekRangeLabel,
    normTime: normTime, parseRange: parseRange, effectiveTimes: effectiveTimes, hoursStr: hoursStr,
    computeHours: computeHours, eventTitle: eventTitle, eventTitleParts: eventTitleParts, eventDateTime: eventDateTime, weekLabel: weekLabel,
    normTemp: normTemp, normPct: normPct, objectivesLines: objectivesLines,
    createEmptyWeek: createEmptyWeek, createDemoWeek: createDemoWeek, newEvent: newEvent, skeletonRows: skeletonRows, execRow: execRow, riskRow: riskRow,
    validate: validate, normalizeWeek: normalizeWeek, exportJSON: exportJSON, importJSON: importJSON, fileName: fileName,
    clone: clone, deepMerge: deepMerge
  };
});
