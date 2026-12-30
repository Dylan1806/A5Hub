/*!
 * Det 250 SPMT OPORD Generator - CONOPS and PT Plan field mapping.
 * Deterministic, client-side only. Reads parsed Word tables/paragraphs and fills OPORD events.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'), require('./importers.js'), require('./cold-weather.js'), require('./weather.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.sources = factory(root.OPORD.model, root.OPORD.importers, root.OPORD.cold, root.OPORD.weather); }
})(typeof self !== 'undefined' ? self : this, function (M, I, C, W) {
  'use strict';

  var MONTHS = {
    january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
    june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
    october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12
  };
  var WEEKDAY_ALIASES = {
    sunday: 'Sunday', sun: 'Sunday', monday: 'Monday', mon: 'Monday',
    tuesday: 'Tuesday', tue: 'Tuesday', tues: 'Tuesday', wednesday: 'Wednesday', wed: 'Wednesday',
    thursday: 'Thursday', thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday',
    friday: 'Friday', fri: 'Friday', saturday: 'Saturday', sat: 'Saturday'
  };
  var PT_OBJ_NOTE = [
    "Increase every cadet's physical fitness through calisthenic and aerobic workouts, to prepare cadets for a lifestyle of fitness and to perform well on the Physical Fitness Assessment.",
    '4.2 is assessed with Performance Measure Example 2 (successfully instruct a flight-sized element through a structured physical training session); cadets assigned to lead warm-ups or the workout are evaluated against it.'
  ].join('\n');

  function s(v) { return v === undefined || v === null ? '' : String(v).replace(/\u00a0/g, ' ').trim(); }
  function lower(v) { return s(v).toLowerCase(); }
  function collapse(v) { return s(v).replace(/\s+/g, ' '); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function isPlaceholder(text) {
    var t = collapse(text);
    if (!t) return true;
    if (/^\[.+\]$/.test(t)) return true;
    if (/week\s*#/i.test(t)) return true;
    if (/tuesday\s*\/\s*thursday/i.test(t)) return true;
    if (/name of llab/i.test(t)) return true;
    if (/rank\s+first\s+last/i.test(t)) return true;
    if (/\bdd\s+month\b/i.test(t)) return true;
    if (/^i+\s*,\s*ii+\s*,\s*iii+\s*,\s*iv+$/i.test(t.replace(/\s+/g, ''))) return true;
    if (/1\.0\s*,\s*1\.1\s*,\s*\.\.\./i.test(t) || /1\.0,\s*1\.1,\s*…/.test(t)) return true;
    if (/^cadet\s+[xyz]$/i.test(t)) return true;
    if (/specified location/i.test(t)) return true;
    if (/warrior\s*\/\s*service dress/i.test(t)) return true;
    if (/first draft,\s*second draft/i.test(t)) return true;
    if (/^#+$/.test(t) || /at\s+#+\s*hours/i.test(t)) return true;
    if (/^x,\s*y,\s*and\s*z/i.test(t)) return true;
    if (/^station\s+\d+\s*[.…]+$/i.test(t)) return true;
    if (/^\d+\s*-\s*\d+$/.test(t)) return true;
    return false;
  }
  function isBoilerplate(text) {
    var t = lower(text);
    if (!t) return true;
    return /should list all the materials/.test(t)
      || /solely the pocic/.test(t)
      || /this section should contain/.test(t)
      || /every role will be listed/.test(t)
      || /this section will provide all necessary/.test(t)
      || /instructions should be detailed enough/.test(t)
      || /include any necessary tables/.test(t)
      || /clearly identify the expectations of bc/.test(t)
      || /the trainer responsibilities section identifies/.test(t)
      || /talk to coto/.test(t)
      || /any specific preparation for before/.test(t)
      || /make sure to list any roles/.test(t)
      || /this will be done with x, y, and z/.test(t)
      || /learn x, y, and z/.test(t);
  }
  function usable(text) { return !!s(text) && !isPlaceholder(text) && !isBoilerplate(text); }

  function allText(parsed) {
    if (!parsed) return '';
    if (parsed.text) return parsed.text;
    var bits = (parsed.paragraphs || []).slice();
    (parsed.tables || []).forEach(function (rows) { rows.forEach(function (r) { bits.push((r || []).join(' | ')); }); });
    return bits.join('\n');
  }
  function paragraphsOf(parsed) { return (parsed && parsed.paragraphs) || []; }
  function tablesOf(parsed) { return (parsed && parsed.tables) || []; }

  function parseWeekNumber(text) {
    var m = /\b(?:training\s*week|week|tw)\s*#?\s*(\d{1,2})\b/i.exec(text || '');
    return m ? String(+m[1]) : '';
  }
  function parseWeekdays(text) {
    var found = [], re = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)\b/gi, m;
    while ((m = re.exec(text || ''))) {
      var d = WEEKDAY_ALIASES[m[1].toLowerCase()];
      if (d && found.indexOf(d) < 0) found.push(d);
    }
    return found;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(y, mo, d) {
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }
  function parseLooseDate(text) {
    var t = collapse(text);
    if (!t || isPlaceholder(t)) return '';
    var m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
    if (m) return isoDate(+m[1], +m[2], +m[3]);
    m = /\b(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\b/.exec(t);
    if (m && MONTHS[m[2].toLowerCase()]) return isoDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    m = /\b([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(t);
    if (m && MONTHS[m[1].toLowerCase()]) return isoDate(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    m = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/.exec(t);
    if (m) {
      var a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
      if (a > 12) return isoDate(y, b, a);
      return isoDate(y, a, b);
    }
    return '';
  }
  function mondayOf(iso) {
    var idx = M.weekdayIndex(iso);
    if (idx < 0) return '';
    var back = idx === 0 ? 6 : idx - 1;
    return M.addDays(iso, -back);
  }
  function weekdayOfIso(iso) {
    var i = M.weekdayIndex(iso);
    return i < 0 ? '' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][i];
  }

  function normalizeTimeToken(tok) {
    var n = M.normTime(String(tok || '').replace(/[^\d:]/g, ''));
    if (n) return n;
    var m = /^(\d{3,4})$/.exec(String(tok || '').replace(/\D/g, ''));
    if (!m) return '';
    var raw = m[1].length === 3 ? '0' + m[1] : m[1];
    return M.normTime(raw) || '';
  }
  function normalizeRange(text) {
    var t = collapse(text).replace(/[\u2013\u2014]/g, '-');
    var parsed = M.parseRange(t);
    if (parsed) return parsed.start + '-' + parsed.end;
    var m = /(\d{1,2}:?\d{2}|\d{3,4})\s*(?:-|to)\s*(\d{1,2}:?\d{2}|\d{3,4})/i.exec(t);
    if (!m) return '';
    var a = normalizeTimeToken(m[1]), b = normalizeTimeToken(m[2]);
    return a && b ? a + '-' + b : '';
  }

  function headerIndex(row, names) {
    var idx = {};
    (row || []).forEach(function (cell, i) {
      var t = lower(cell).replace(/^[a-z]\.\s*/, '');
      names.forEach(function (n) { if (idx[n] === undefined && t.indexOf(n) >= 0) idx[n] = i; });
    });
    return idx;
  }
  function looksLikeHeader(row, words) {
    var t = lower((row || []).join(' '));
    return words.every(function (w) { return t.indexOf(w) >= 0; });
  }

  function findScheduleTable(parsed, kind) {
    var tables = tablesOf(parsed);
    for (var i = 0; i < tables.length; i++) {
      var rows = tables[i] || [];
      if (!rows.length) continue;
      if (kind === 'conops' && (looksLikeHeader(rows[0], ['cadet', 'activity']) || looksLikeHeader(rows[0], ['activity', 'opr']))) return rows;
      if (kind === 'ptplan' && looksLikeHeader(rows[0], ['time', 'activity'])) return rows;
      if (looksLikeHeader(rows[0], ['activity', 'location', 'time'])) return rows;
    }
    return null;
  }

  function labeledValue(paragraphs, labels) {
    for (var i = 0; i < paragraphs.length; i++) {
      var line = collapse(paragraphs[i]);
      for (var j = 0; j < labels.length; j++) {
        var re = new RegExp('^' + labels[j] + '\\s*[:\\-]\\s*(.*)$', 'i');
        var m = re.exec(line);
        if (m) return s(m[1]);
        if (new RegExp('^' + labels[j] + '\\s*:?\\s*$', 'i').test(line) && paragraphs[i + 1]) return s(paragraphs[i + 1]);
      }
    }
    return '';
  }
  function sectionLines(paragraphs, startRe, stopRes) {
    var out = [], on = false;
    for (var i = 0; i < paragraphs.length; i++) {
      var line = s(paragraphs[i]);
      if (!on) { if (startRe.test(line)) { on = true; var rest = line.replace(startRe, '').replace(/^[:\-\s]+/, ''); if (usable(rest)) out.push(rest); } continue; }
      if (stopRes.some(function (re) { return re.test(line); })) break;
      out.push(line);
    }
    return out;
  }

  function detectKind(parsed, hint) {
    var text = allText(parsed);
    var t = lower(text);
    var conopsScore = 0, ptScore = 0;
    if (/concept of operations|\bconops\b/.test(t)) conopsScore += 4;
    if (/llab description/.test(t)) conopsScore += 3;
    if (/trainer manning|trainer leads/.test(t)) conopsScore += 2;
    if (findScheduleTable(parsed, 'conops')) conopsScore += 3;
    if (/\bllab\b/.test(t)) conopsScore += 1;
    if (/\bpt plan\b|\bworkout\b/.test(t)) ptScore += 3;
    if (/warm-?ups?/.test(t) && /cool-?down|stretch/.test(t)) ptScore += 2;
    if (findScheduleTable(parsed, 'ptplan') && !findScheduleTable(parsed, 'conops')) ptScore += 3;
    if (/\b(monday|wednesday)\b/.test(t) && /\b(pt|workout)\b/.test(t)) ptScore += 2;
    if (conopsScore === 0 && ptScore === 0) return '';
    if (conopsScore === ptScore) return hint === 'ptplan' ? 'ptplan' : (hint === 'conops' ? 'conops' : 'conops');
    return ptScore > conopsScore ? 'ptplan' : 'conops';
  }

  function isSectionHeader(line) {
    return /^(objectives|llab description|schedule|description of activities|materials required|trainer manning|trainer responsibilities|instructions|contingency plan|description|warm-?ups?|workout|cooldown|concept of operations|afrotc)\b/i.test(collapse(line));
  }
  function titleLine(parsed, kind) {
    var paras = paragraphsOf(parsed);
    var limit = paras.length;
    for (var i = 0; i < paras.length; i++) {
      if (/^(objectives|schedule|llab description)\b/i.test(collapse(paras[i]))) { limit = i; break; }
    }
    for (var j = 0; j < limit; j++) {
      var line = collapse(paras[j]);
      if (!line || isSectionHeader(line)) continue;
      if (kind === 'conops' && (/llab/i.test(line) || /week|tw\b/i.test(line)) && !/^concept of operations/i.test(line) && !/^afrotc/i.test(line)) return line;
      if (kind === 'ptplan' && (/week|tw\b|pt|workout/i.test(line))) return line;
    }
    return '';
  }

  function topicFromTitle(title, kind) {
    var t = collapse(title);
    if (!usable(t)) return '';
    t = t.replace(/^(?:training\s*)?(?:week|tw)\s*#?\s*\d+\s*[:.\-]?\s*/i, '');
    t = t.replace(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thurs|fri|sat|sun)\s+/i, '');
    t = t.replace(/^(bc|bcl)\s+/i, '');
    t = t.replace(/^(llab|pt|workout|pt plan)\s*[:.\-]?\s*/i, '');
    t = t.replace(/^(bc|bcl)\s+(llab\s*[:.\-]?\s*)?/i, '');
    t = t.replace(/^[:.\-–—]\s*/, '');
    if (!usable(t) || /^(llab|pt|workout|plan)$/i.test(t)) return '';
    if (kind === 'ptplan' && /^(workout|pt)$/i.test(t)) return '';
    return t;
  }

  function classifyAudience(text) {
    var t = lower(text).replace(/bcl/g, ' bcl ').replace(/\bbc\b/g, ' bc ');
    var hasBcl = /\bbcl\b/.test(t);
    var hasBc = /\bbc\b/.test(t);
    if (hasBcl && !hasBc) return 'bcl';
    if (hasBc && !hasBcl) return 'bc';
    if (hasBcl && hasBc) return 'both';
    return '';
  }
  function cadetsAreAll(exec) {
    if (!exec || !exec.length) return false;
    return exec.every(function (r) { return !s(r.cadets) || /^all\b/i.test(s(r.cadets)); });
  }
  function audienceFor(title, filename, exec) {
    var fromName = classifyAudience((title || '') + ' ' + (filename || ''));
    if (fromName === 'bc' || fromName === 'bcl') return fromName;
    if (cadetsAreAll(exec)) return '';
    var cadets = (exec || []).map(function (r) { return r.cadets; }).join(' ');
    var fromCadets = classifyAudience(cadets);
    return fromCadets === 'both' ? '' : fromCadets;
  }
  function mainLocation(exec) {
    var rows = exec || [];
    var prefer = rows.filter(function (r) { return /opening ceremonies|brief of llab/i.test(r.activity) && s(r.location); });
    if (prefer.length) return prefer[0].location;
    var rest = rows.filter(function (r) { return !/check-?in/i.test(r.activity); }).map(function (r) { return r.location; }).filter(Boolean);
    return mostCommon(rest) || mostCommon(rows.map(function (r) { return r.location; }));
  }
  var S27_WEEK_START = {
    1: '2027-01-19', 2: '2027-01-26', 3: '2027-02-02', 4: '2027-02-09', 5: '2027-02-16',
    6: '2027-02-23', 7: '2027-03-02', 8: '2027-03-09', 9: '2027-03-23', 10: '2027-03-30',
    11: '2027-04-06', 12: '2027-04-13', 13: '2027-04-20', 14: '2027-04-27', 15: '2027-05-04'
  };
  function mondayForTrainingWeek(n) {
    var start = S27_WEEK_START[+n];
    return start ? mondayOf(start) : '';
  }

  function outdoorPlace(text) {
    var t = lower(text).replace(/field house|fieldhouse|field training/g, ' ');
    if (/\boutside\b/.test(t)) return true;
    return /\boutdoors?\b|\btrack\b|\bcampus\b|campanile|drill field|drill pad|south lawn|\bquad\b|\bflagpole\b|\bfield\b|parking lot|land nav/.test(t);
  }
  function indoorPlace(text) {
    var t = lower(text);
    if (/\boutside\b/.test(t)) return false;
    return /\bindoors?\b|\bgym\b|\brec\b|field house|fieldhouse|\bhall\b|\broom\b|\barmory\b|pearson|\blied\b/.test(t);
  }
  function inferConducted(locations, extra) {
    var parts = (locations || []).concat([extra || '']);
    var outdoor = parts.some(outdoorPlace);
    var indoor = parts.some(indoorPlace);
    if (outdoor && indoor) return 'Indoors/Outdoors';
    if (outdoor && !indoor) return 'Outdoors';
    return 'Indoors';
  }

  function mostCommon(list) {
    var counts = {}, best = '', n = 0;
    (list || []).forEach(function (x) {
      var k = s(x); if (!k) return;
      counts[k] = (counts[k] || 0) + 1;
      if (counts[k] > n) { n = counts[k]; best = k; }
    });
    return best;
  }

  function ptOpr(activity) {
    var t = lower(activity);
    if (/check-?in|dismiss|flight time/.test(t)) return 'FLT/CCs';
    return 'A53/PFO';
  }
  function ptActivity(activity) {
    var t = collapse(activity);
    if (/^check-?in$/i.test(t)) return 'Check-In';
    if (/^warm-?ups?$/i.test(t)) return 'Warm-Ups';
    if (/cooldown|cool-down|stretch/.test(lower(t)) && /announce/.test(lower(t))) return 'Stretching & Announcements';
    if (/^dismissal/i.test(t) || /flight time/i.test(t)) return 'Flight Dismissal';
    return t;
  }

  function extractConops(parsed, filename) {
    var flags = [], filled = [];
    var paras = paragraphsOf(parsed);
    var title = titleLine(parsed, 'conops') || filename || '';
    var blob = allText(parsed) + '\n' + (filename || '');
    var week = parseWeekNumber(title) || parseWeekNumber(blob);
    var dateText = labeledValue(paras, ['DATE', 'Date']);
    var dateIso = parseLooseDate(dateText) || parseLooseDate(title);
    var days = (isPlaceholder(title) ? [] : parseWeekdays(title)).concat(parseWeekdays(filename || ''));
    if (dateIso) {
      var dw = weekdayOfIso(dateIso);
      if (dw && days.indexOf(dw) < 0) days.unshift(dw);
    }
    if (/tuesday\s*\/\s*thursday/i.test(title)) days = days.filter(function (d) { return d !== 'Tuesday' && d !== 'Thursday'; });
    var weekday = days[0] || '';
    if (!weekday) flags.push('Could not tell which weekday this CONOPS is for.');
    var audience = '';
    var topic = isPlaceholder(title) ? '' : topicFromTitle(title, 'conops');
    if (!topic) flags.push('LLAB topic / title was missing or still a template placeholder.');
    if (!title || isPlaceholder(title) || /tuesday\s*\/\s*thursday/i.test(title)) flags.push('CONOPS title still looks like the blank template.');
    else filled.push('topic');
    var uod = labeledValue(paras, ['UOD']);
    if (!usable(uod)) { flags.push('UOD was missing or still a template placeholder.'); uod = ''; }
    else filled.push('UOD');
    var evaluator = labeledValue(paras, ['Evaluator']);
    if (!usable(evaluator)) { evaluator = ''; flags.push('Evaluator was missing or still a template placeholder.'); }
    else filled.push('evaluator');
    var gmc = labeledValue(paras, ['GMC']);
    var poc = labeledValue(paras, ['POC']);
    if (!usable(gmc)) { gmc = ''; flags.push('GMC objectives were missing or still a template placeholder.'); } else filled.push('GMC objectives');
    if (!usable(poc)) { poc = ''; flags.push('POC objectives were missing or still a template placeholder.'); } else filled.push('POC objectives');

    var descLines = sectionLines(paras, /^llab description\b/i, [/^schedule\b/i, /^description of activities\b/i, /^materials required\b/i]);
    var description = descLines.filter(function (l) { return usable(l) && !/^\(and why\):?$/i.test(l); }).join(' ');
    if (description) filled.push('description'); else flags.push('LLAB Description was empty or instructional boilerplate.');

    var materialLines = sectionLines(paras, /^materials required\b/i, [/^trainer manning/i, /^trainer responsibilities/i, /^instructions\b/i, /^contingency/i]);
    var materials = materialLines.filter(usable);
    if (materials.length) filled.push('materials'); else flags.push('Materials list was empty or instructional boilerplate.');

    var contingencyLines = sectionLines(paras, /^contingency plan\b/i, [/^attached lesson/i]);
    var contingency = contingencyLines.filter(usable).join(' ');
    if (contingency) filled.push('contingency'); else flags.push('Contingency plan was empty or instructional boilerplate.');

    var pocic = labeledValue(paras, ['POCIC']);
    if (usable(pocic)) filled.push('POCIC (shown in import summary; OPORD uses schedule OPR roles)');
    var cadre = labeledValue(paras, ['Cadre Needed for Supervision', 'Cadre Needed']);
    if (usable(cadre)) filled.push('cadre needed (summary only)');

    var sched = findScheduleTable(parsed, 'conops');
    var exec = [];
    if (!sched) flags.push('No LLAB schedule table was found.');
    else {
      var idx = headerIndex(sched[0], ['cadet', 'activity', 'location', 'time', 'opr']);
      for (var r = 1; r < sched.length; r++) {
        var row = sched[r] || [];
        if (!row.some(function (c) { return s(c); })) continue;
        var cadets = s(row[idx.cadet !== undefined ? idx.cadet : 0]);
        var activity = s(row[idx.activity !== undefined ? idx.activity : 1]);
        var location = s(row[idx.location !== undefined ? idx.location : 2]);
        var time = normalizeRange(row[idx.time !== undefined ? idx.time : 3] || '');
        var opr = s(row[idx.opr !== undefined ? idx.opr : 4]);
        if (!usable(activity) && !time) continue;
        if (isPlaceholder(location)) location = '';
        if (isPlaceholder(cadets)) cadets = '';
        if (isPlaceholder(opr)) opr = '';
        exec.push(M.execRow(cadets, activity, location, time, opr));
      }
      if (exec.length) filled.push(exec.length + ' execution rows');
      else flags.push('Schedule table had no usable activity rows.');
    }
    audience = audienceFor(title, filename, exec);
    var locations = exec.map(function (e) { return e.location; }).filter(Boolean);
    var location = mainLocation(exec);
    if (location) filled.push('location'); else flags.push('Main location was empty in the schedule.');
    exec.forEach(function (e) { if (!e.location && location) e.location = location; if (!e.cadets) e.cadets = audience === 'bcl' ? 'BCL, Trainers' : (audience === 'bc' ? 'BC, Trainers' : 'ALL'); });
    var times = exec.map(function (e) { return M.parseRange(e.time); }).filter(Boolean);
    var start = times.length ? times[0].start : '';
    var end = times.length ? times[times.length - 1].end : '';
    if (start && end) filled.push('start/stop ' + start + '-' + end); else flags.push('Could not read schedule start/stop times.');
    if (dateIso) filled.push('date ' + dateIso); else flags.push('Calendar date was missing or still a template placeholder.');
    if (week) filled.push('week ' + week);
    return {
      kind: 'conops', filename: filename || '', title: title, week: week, weekday: weekday, dateIso: dateIso,
      audience: audience, topic: topic, uod: uod, location: location, start: start, end: end,
      objectives: { gmc: gmc, poc: poc, evaluator: evaluator, notes: '' },
      exec: exec, conducted: inferConducted(locations.concat([title, topic]), ''),
      extras: { pocic: usable(pocic) ? pocic : '', cadre: usable(cadre) ? cadre : '', description: description, materials: materials, contingency: contingency },
      flags: flags, filled: filled
    };
  }

  function extractPt(parsed, filename) {
    var flags = [], filled = [];
    var paras = paragraphsOf(parsed);
    var title = titleLine(parsed, 'ptplan') || filename || '';
    var blob = allText(parsed) + '\n' + (filename || '');
    var week = parseWeekNumber(title) || parseWeekNumber(blob);
    var dateIso = parseLooseDate(title) || parseLooseDate(labeledValue(paras, ['DATE', 'Date'])) || parseLooseDate(blob);
    var days = parseWeekdays(title).concat(parseWeekdays(filename || ''));
    if (dateIso) {
      var dw = weekdayOfIso(dateIso);
      if (dw && days.indexOf(dw) < 0) days.unshift(dw);
    }
    var weekday = days.filter(function (d) { return d === 'Monday' || d === 'Wednesday'; })[0] || days[0] || '';
    if (!weekday) flags.push('Could not tell which weekday this PT plan is for.');
    var topic = topicFromTitle(title, 'ptplan');
    var workoutLine = '';
    paras.forEach(function (p) {
      var m = /^workout\s*[:\-]\s*(.+)$/i.exec(collapse(p));
      if (m && usable(m[1])) workoutLine = s(m[1]);
    });
    if (!topic && workoutLine) topic = workoutLine;
    if (topic) filled.push('workout name');
    var descLines = sectionLines(paras, /^description\b/i, [/^warm-?ups?\b/i, /^workout\b/i, /^cooldown/i, /^schedule\b/i]);
    var description = descLines.filter(usable).join(' ');
    if (description) filled.push('description'); else flags.push('PT description was empty.');

    var sched = findScheduleTable(parsed, 'ptplan');
    var exec = [];
    var lastLoc = '';
    if (!sched) flags.push('No PT schedule table was found.');
    else {
      var idx = headerIndex(sched[0], ['time', 'activity', 'location', 'notes', 'opr', 'cadet']);
      for (var r = 1; r < sched.length; r++) {
        var row = sched[r] || [];
        if (!row.some(function (c) { return s(c); })) continue;
        var time = normalizeRange(row[idx.time !== undefined ? idx.time : 0] || '');
        var activity = ptActivity(row[idx.activity !== undefined ? idx.activity : 1] || '');
        var location = s(row[idx.location !== undefined ? idx.location : 2] || '');
        if (!location && lastLoc) location = lastLoc;
        if (location) lastLoc = location;
        var opr = s(idx.opr !== undefined ? row[idx.opr] : '');
        var cadets = s(idx.cadet !== undefined ? row[idx.cadet] : '') || 'ALL';
        if (!usable(activity) && !time) continue;
        if (isPlaceholder(location)) location = lastLoc && !isPlaceholder(lastLoc) ? lastLoc : '';
        exec.push(M.execRow(cadets, activity, location, time, usable(opr) ? opr : ptOpr(activity)));
      }
      if (exec.length) filled.push(exec.length + ' execution rows');
      else flags.push('PT schedule had no usable rows.');
    }
    if (!sched || exec.every(function (e) { return e.opr === 'A53/PFO' || e.opr === 'FLT/CCs'; })) {
      flags.push('PT OPR was not in the plan; used FLT/CCs for check-in/dismissal and A53/PFO for the workout.');
    }
    var locations = exec.map(function (e) { return e.location; }).filter(Boolean);
    var location = locations[0] || '';
    if (location) filled.push('location'); else flags.push('Location was empty; fill the main location by hand.');
    exec.forEach(function (e) { if (!e.location && location) e.location = location; });
    var times = exec.map(function (e) { return M.parseRange(e.time); }).filter(Boolean);
    var start = times.length ? times.reduce(function (a, b) { return a.startMin < b.startMin ? a : b; }).start : '';
    var end = times.length ? times.reduce(function (a, b) { return a.endMin > b.endMin ? a : b; }).end : '';
    if (start && end) filled.push('start/stop ' + start + '-' + end); else flags.push('Could not read PT start/stop times.');
    if (!dateIso) flags.push('PT plan had no calendar date; the OPORD date will come from the week Monday date.');
    else filled.push('date ' + dateIso);
    if (week) filled.push('week ' + week); else flags.push('Week number was not found in the PT plan title.');
    var notes = [PT_OBJ_NOTE];
    return {
      kind: 'ptplan', filename: filename || '', title: title, week: week, weekday: weekday, dateIso: dateIso,
      audience: '', topic: topic, uod: 'PTG', location: location, start: start, end: end,
      objectives: { gmc: '4.2', poc: '4.2', evaluator: '', notes: notes.join('\n') },
      exec: exec, conducted: inferConducted(locations, description),
      extras: { description: description, workout: workoutLine },
      flags: flags, filled: filled
    };
  }

  function extract(parsed, filename, hint) {
    var kind = detectKind(parsed, hint);
    if (kind === 'ptplan') return extractPt(parsed, filename);
    if (kind === 'conops') return extractConops(parsed, filename);
    return { kind: '', filename: filename || '', flags: ['Could not tell whether this file is a CONOPS or a PT plan.'], filled: [], exec: [] };
  }

  function eventIdFor(extracted, taken) {
    taken = taken || {};
    var day = extracted.weekday;
    var kind = extracted.kind;
    function free(id) { return !taken[id]; }
    if (kind === 'ptplan') {
      if (day === 'Monday' && free('mon_pt')) return 'mon_pt';
      if (day === 'Wednesday' && free('wed_pt')) return 'wed_pt';
      if (free('mon_pt')) return 'mon_pt';
      if (free('wed_pt')) return 'wed_pt';
      return '';
    }
    if (kind === 'conops') {
      if (!day) return '';
      var id = llabEventId(day, extracted.audience || '');
      return free(id) ? id : '';
    }
    return '';
  }
  function llabEventId(day, audience) {
    var def = M.makeEventDef({ day: day, kind: 'LLAB', audience: audience || '' });
    if (day === 'Tuesday' && !audience) return 'tue_llab';
    if (day === 'Thursday' && audience === 'bc') return 'thu_bc_llab';
    if (day === 'Thursday' && audience === 'bcl') return 'thu_bcl_llab';
    return def.id;
  }

  function takenMap(docs, exceptId) {
    var taken = {};
    (docs || []).forEach(function (d) { if (d.assignedTo && d.id !== exceptId) taken[d.assignedTo] = true; });
    return taken;
  }

  function resetImportedEvent(week, id) {
    var def = M.eventDef(id), ev = week.events[id], fresh = M.newEvent(def, true);
    ev.topic = '';
    ev.uod = fresh.uod;
    ev.location = '';
    ev.start = '';
    ev.end = '';
    ev.objectives = clone(fresh.objectives);
    ev.exec = clone(fresh.exec);
    ev.conducted = fresh.conducted;
    ev.enabled = true;
    ev.coldApplied = null;
  }

  function applyExtracted(week, extracted, eventId) {
    if (!eventId || !week.events[eventId] || !extracted || !extracted.kind) return;
    var ev = week.events[eventId];
    ev.enabled = true;
    if (extracted.topic) ev.topic = extracted.topic;
    if (extracted.uod) ev.uod = extracted.uod;
    if (extracted.location) ev.location = extracted.location;
    ev.start = extracted.start || '';
    ev.end = extracted.end || '';
    if (extracted.objectives) {
      ev.objectives.gmc = extracted.objectives.gmc || ev.objectives.gmc;
      ev.objectives.poc = extracted.objectives.poc || ev.objectives.poc;
      ev.objectives.evaluator = extracted.objectives.evaluator || '';
      ev.objectives.notes = extracted.objectives.notes || ev.objectives.notes;
    }
    if (extracted.exec && extracted.exec.length) ev.exec = clone(extracted.exec);
    if (extracted.conducted) ev.conducted = extracted.conducted;
  }

  function refreshFlags(docs, week) {
    (docs || []).forEach(function (d) {
      var flags = ((d.extracted && d.extracted.flags) || []).slice();
      if (!d.assignedTo) flags.push('No free matching OPORD event; assign this file by hand.');
      var ex = d.extracted || {};
      if (ex.week && s(week.meta.trainingWeek) && ex.week !== s(week.meta.trainingWeek)) flags.push('Week number ' + ex.week + ' does not match the OPORD week ' + week.meta.trainingWeek + '.');
      if (ex.dateIso && d.assignedTo && s(week.meta.mondayDate)) {
        var expect = M.eventDate(week, d.assignedTo);
        if (expect && ex.dateIso !== expect) flags.push('Document date ' + ex.dateIso + ' does not match the assigned event date ' + expect + '.');
      }
      d.flags = flags;
    });
  }
  function applyMeta(week, docs) {
    var weeks = [], mondays = [], ptOnly = true;
    (docs || []).forEach(function (d) {
      var ex = d.extracted || {};
      if (ex.week) weeks.push(ex.week);
      if (ex.dateIso) mondays.push(mondayOf(ex.dateIso));
      if (d.kind === 'conops' || (ex && ex.kind === 'conops')) ptOnly = false;
    });
    if (weeks.length && (!s(week.meta.trainingWeek) || (mondays.length && s(week.meta.trainingWeek) !== weeks[0]))) week.meta.trainingWeek = weeks[0];
    else if (!s(week.meta.trainingWeek) && weeks.length) week.meta.trainingWeek = weeks[0];
    if (mondays.length) {
      var importedMonday = mondays[0];
      if (!s(week.meta.mondayDate) || mondayOf(week.meta.mondayDate) !== importedMonday) week.meta.mondayDate = importedMonday;
    } else if (ptOnly && weeks.length) {
      var derived = mondayForTrainingWeek(weeks[0]);
      if (derived && (!s(week.meta.mondayDate) || mondayOf(week.meta.mondayDate) !== derived)) week.meta.mondayDate = derived;
      if (!s(week.meta.trainingWeek)) week.meta.trainingWeek = weeks[0];
    }
    refreshFlags(docs, week);
  }
  function assignImportedDocs(week, docs) {
    var taken = {};
    (docs || []).forEach(function (d) {
      if (d.manualAssign && d.assignedTo) taken[d.assignedTo] = true;
    });
    (docs || []).forEach(function (d) {
      if (d.manualAssign) return;
      d.assignedTo = '';
      if (!d.extracted || !d.extracted.kind) return;
      if (d.extracted.kind === 'ptplan') {
        d.assignedTo = eventIdFor(d.extracted, taken);
        if (d.assignedTo) taken[d.assignedTo] = true;
      }
    });
    var byDay = {};
    (docs || []).forEach(function (d) {
      if (d.manualAssign || !d.extracted || d.extracted.kind !== 'conops' || !d.extracted.weekday) return;
      (byDay[d.extracted.weekday] = byDay[d.extracted.weekday] || []).push(d);
    });
    Object.keys(byDay).forEach(function (day) {
      var list = byDay[day];
      if (list.length === 1) {
        var aud = list[0].extracted.audience || '';
        var id = llabEventId(day, aud);
        M.ensureEvent(week, M.makeEventDef({ id: id, day: day, kind: 'LLAB', audience: aud }), true);
        list[0].assignedTo = id;
        taken[id] = true;
        return;
      }
      list.forEach(function (d) {
        var aud = d.extracted.audience || '';
        if (aud !== 'bc' && aud !== 'bcl') aud = taken[llabEventId(day, 'bc')] ? 'bcl' : 'bc';
        var id = llabEventId(day, aud);
        M.ensureEvent(week, M.makeEventDef({ id: id, day: day, kind: 'LLAB', audience: aud }), true);
        d.assignedTo = taken[id] ? '' : id;
        if (d.assignedTo) taken[id] = true;
      });
    });
  }
  function sortEventOrder(week) {
    var ids = M.eventIds(week);
    ids.sort(function (a, b) {
      var da = M.eventDef(a), db = M.eventDef(b);
      if (da.dayOffset !== db.dayOffset) return da.dayOffset - db.dayOffset;
      if (da.kind !== db.kind) return da.kind === 'PT' ? -1 : 1;
      return String(da.audience || '').localeCompare(String(db.audience || ''));
    });
    week.eventOrder = ids;
  }

  function reapplyAll(week, docs, resetIds) {
    var w = M.normalizeWeek(week);
    assignImportedDocs(w, docs);
    var assigned = {};
    (docs || []).forEach(function (d) { if (d.assignedTo) assigned[d.assignedTo] = true; });
    var reset = {};
    (resetIds || []).forEach(function (id) { if (id) reset[id] = true; });
    M.eventIds(w).forEach(function (id) {
      if (assigned[id] || reset[id] || (docs || []).some(function (d) { return d.previousAssignedTo === id; })) resetImportedEvent(w, id);
    });
    applyMeta(w, docs);
    (docs || []).forEach(function (d) {
      d.previousAssignedTo = d.assignedTo;
      if (d.assignedTo && d.extracted) applyExtracted(w, d.extracted, d.assignedTo);
    });
    if ((docs || []).some(function (d) { return d.kind === 'conops' || (d.extracted && d.extracted.kind === 'conops'); })) {
      M.eventIds(w).forEach(function (id) {
        if (M.eventDef(id).kind === 'LLAB' && !assigned[id]) w.events[id].enabled = false;
      });
    }
    sortEventOrder(w);
    if (W && typeof W.refreshStartWeather === 'function') W.refreshStartWeather(w);
    if (C && typeof C.syncWeek === 'function') C.syncWeek(w);
    return w;
  }

  function summarize(extracted) {
    if (!extracted || !extracted.kind) return 'Unrecognized file.';
    var bits = [];
    bits.push(extracted.kind === 'ptplan' ? 'PT Plan' : 'CONOPS');
    if (extracted.week) bits.push('Week ' + extracted.week);
    if (extracted.weekday) bits.push(extracted.weekday);
    if (extracted.topic) bits.push(extracted.topic);
    if (extracted.location) bits.push(extracted.location);
    if (extracted.exec && extracted.exec.length) bits.push(extracted.exec.length + ' schedule rows');
    return bits.join(' · ');
  }

  function makeDoc(parsed, filename, hint, existing) {
    var extracted = extract(parsed, filename, hint);
    var assignedTo = eventIdFor(extracted, takenMap(existing));
    var flags = (extracted.flags || []).slice();
    if (!assignedTo) flags.push('No free matching OPORD event; assign this file by hand.');
    return {
      id: 'imp-' + Date.now() + '-' + Math.random().toString(16).slice(2),
      name: filename || 'upload.docx',
      kind: extracted.kind || hint || '',
      assignedTo: assignedTo,
      previousAssignedTo: '',
      extracted: extracted,
      flags: flags,
      summary: summarize(extracted),
      filled: extracted.filled || []
    };
  }

  function registerBuiltins() {
    if (!I || typeof I.registerImporter !== 'function') return;
    I.registerImporter({
      id: 's27-conops', kind: 'conops', label: 'S27 CONOPS',
      detect: function (p) { return p && p.type === 'docx' && detectKind(p, 'conops') === 'conops'; },
      map: function (p, week) {
        var doc = makeDoc(p, 'conops.docx', 'conops', []);
        var next = reapplyAll(week, [doc]);
        return { patch: next, notes: [doc.summary].concat(doc.flags) };
      }
    });
    I.registerImporter({
      id: 's27-ptplan', kind: 'ptplan', label: 'S27 PT Plan',
      detect: function (p) { return p && p.type === 'docx' && detectKind(p, 'ptplan') === 'ptplan'; },
      map: function (p, week) {
        var doc = makeDoc(p, 'ptplan.docx', 'ptplan', []);
        var next = reapplyAll(week, [doc]);
        return { patch: next, notes: [doc.summary].concat(doc.flags) };
      }
    });
  }
  registerBuiltins();

  return {
    isPlaceholder: isPlaceholder, isBoilerplate: isBoilerplate, detectKind: detectKind,
    extract: extract, extractConops: extractConops, extractPt: extractPt,
    eventIdFor: eventIdFor, makeDoc: makeDoc, reapplyAll: reapplyAll, resetImportedEvent: resetImportedEvent,
    applyExtracted: applyExtracted, summarize: summarize, parseLooseDate: parseLooseDate, parseWeekNumber: parseWeekNumber,
    normalizeRange: normalizeRange, mondayForTrainingWeek: mondayForTrainingWeek, mainLocation: mainLocation
  };
});
