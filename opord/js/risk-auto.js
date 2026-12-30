/*!
 * Det 250 SPMT OPORD Generator - deterministic extra risk groups from imported CONOPS / PT plans.
 * Uses only the existing preset wording. Never overwrites a row the user added or edited.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.riskAuto = factory(root.OPORD.model); }
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  function s(v) { return v === undefined || v === null ? '' : String(v).trim(); }
  function lower(v) { return s(v).toLowerCase(); }

  function eventText(week, id, extracted) {
    var ev = week.events[id] || {};
    var bits = [ev.topic, ev.location, ev.conducted];
    (ev.exec || []).forEach(function (r) { bits.push(r.activity, r.location); });
    if (extracted && extracted.extras) {
      bits.push(extracted.extras.description, extracted.extras.contingency, extracted.extras.workout);
    }
    return bits.filter(Boolean).join(' \n ');
  }
  function scheduleText(ev) {
    return (ev.exec || []).map(function (r) { return s(r.activity) + ' ' + s(r.location); }).join(' \n ');
  }
  function countMatches(text, re) {
    var m = lower(text).match(re);
    return m ? m.length : 0;
  }
  function monthOf(week, id) {
    var iso = M.eventDate(week, id) || week.meta.mondayDate;
    var dt = M.parseISO(iso);
    return dt ? dt.getUTCMonth() + 1 : 0;
  }
  function highTemp(ev) {
    var n = parseFloat(String((ev.weather && ev.weather.high) || '').replace(/[^\d.-]/g, ''));
    return isNaN(n) ? null : n;
  }
  function lowTemp(ev) {
    var n = parseFloat(String((ev.weather && ev.weather.low) || '').replace(/[^\d.-]/g, ''));
    return isNaN(n) ? null : n;
  }
  function outdoorPlace(text) {
    var t = lower(text).replace(/field house|fieldhouse|field training/g, ' ');
    if (/\boutside\b/.test(t)) return true;
    return /\boutdoors?\b|\btrack\b|\bcampus\b|campanile|drill field|drill pad|south lawn|\bquad\b|\bflagpole\b|\bfield\b|parking lot|land nav|campus marching|reveille/.test(t);
  }
  function outdoors(ev) {
    if (/outdoor/i.test(ev.conducted || '')) return true;
    if (outdoorPlace(ev.topic) || outdoorPlace(ev.location)) return true;
    return (ev.exec || []).some(function (r) { return outdoorPlace(r.location) || outdoorPlace(r.activity); });
  }
  function indoorOnly(ev) {
    return /^indoors$/i.test(s(ev.conducted)) && !outdoors(ev);
  }
  function dismissed(ev, hazard) {
    return (ev.riskDismissed || []).indexOf(hazard) >= 0;
  }

  function decide(week, id, extracted) {
    var ev = week.events[id];
    var def = M.eventDef(id);
    var title = s(ev.topic);
    var sched = scheduleText(ev);
    var desc = extracted && extracted.extras ? s(extracted.extras.description) : '';
    var reasons = [];
    var groups = [];

    if (def.kind === 'PT' && indoorOnly(ev) && /\bgym\b|\brec\b|field house|fieldhouse|fitness|\blied\b/i.test(ev.location + ' ' + sched)) {
      groups.push('indoor_gym');
      reasons.push({ group: 'indoor_gym', reason: 'Indoor PT at ' + (ev.location || 'a gym') + '.' });
    }

    var drillTitle = /\b(d\s*&\s*c|drill|marching|reveille|campus marching)\b/i.test(title);
    var drillActs = countMatches(sched, /\b(drill|marching|reveille|flight drill)\b/g);
    var incidentalMarch = countMatches(desc, /\bmarching\b/g) <= 1 && !drillTitle && drillActs === 0;
    if (def.kind === 'LLAB' && outdoors(ev) && (drillTitle || drillActs >= 2) && !incidentalMarch) {
      groups.push('outdoor_drill');
      reasons.push({ group: 'outdoor_drill', reason: drillTitle ? 'LLAB title is drill, marching, or reveille and the event is outdoors.' : 'Schedule has repeated drill or marching activities outdoors.' });
    }

    var glpTitle = /\bglp\b|\bwargam|\bscenario\b|team movement|\bfde\b|\bexped(?:itionary)?\b|exped skills|land nav/i.test(title);
    var oriField = /\boris?\b/i.test(title) && outdoors(ev);
    var glpActs = countMatches(sched + ' ' + desc, /\bglp\b|\bscenario\b|team movement/g);
    if (def.kind === 'LLAB' && (glpTitle || oriField || glpActs >= 2)) {
      groups.push('glp_team');
      reasons.push({ group: 'glp_team', reason: glpTitle || oriField ? 'LLAB title is a GLP, field exercise, land navigation, or outdoor ORI-style event.' : 'Schedule or description repeatedly describes GLP or team movement.' });
    }

    var month = monthOf(week, id);
    var high = highTemp(ev);
    var hotForecast = high !== null && high >= 80 || /heat|hot|humid/i.test((ev.weather && ev.weather.conditions) || '');
    var warmSeason = month >= 5 && month <= 9;
    if (outdoors(ev) && (hotForecast || (warmSeason && high === null))) {
      groups.push('hot_humid');
      reasons.push({ group: 'hot_humid', reason: hotForecast ? 'Outdoor event and the forecast indicates heat.' : 'Outdoor event in May or later, when Ames can be warm.' });
    }

    var low = lowTemp(ev);
    var coldForecast = (low !== null && low <= 40) || /snow|ice|freez|blizzard/i.test((ev.weather && ev.weather.conditions) || '');
    var coldSeason = month > 0 && month <= 3;
    var aprilCold = month === 4 && (coldForecast || low === null);
    var keepCold = coldSeason || aprilCold || coldForecast;
    if (!keepCold) reasons.push({ group: 'cold_ice', reason: 'Late spring and no cold or ice forecast, so Cold Weather / Ice was not kept.' });
    else if (indoorOnly(ev)) reasons.push({ group: 'cold_ice', reason: 'Cold season or cold forecast; frostbite row omitted because the event is indoors.' });
    else reasons.push({ group: 'cold_ice', reason: 'Cold season or cold forecast, including outdoor cold-weather rows.' });

    return { groups: groups, reasons: reasons, keepCold: keepCold, dropFrostbite: indoorOnly(ev) };
  }

  function rowEdited(row) {
    if (!row || row.origin === 'user') return true;
    if (!row.group) return row.origin !== 'default' && row.origin !== 'auto';
    return !M.presetRowMatches(row, row.group);
  }

  function removeAutoGroup(ev, groupId, predicate) {
    ev.risk = (ev.risk || []).filter(function (r) {
      if (r.group !== groupId) return true;
      if (r.origin === 'user' || rowEdited(r)) return true;
      if (predicate && !predicate(r)) return true;
      return false;
    });
  }

  function syncEvent(week, id, extracted) {
    var ev = week.events[id];
    if (!ev) return [];
    var decision = decide(week, id, extracted);
    var wanted = {};
    decision.groups.forEach(function (g) { wanted[g] = true; });

    ['indoor_gym', 'outdoor_drill', 'glp_team', 'hot_humid'].forEach(function (g) {
      if (!wanted[g]) removeAutoGroup(ev, g);
    });

    if (!decision.keepCold) removeAutoGroup(ev, 'cold_ice');
    else if (decision.dropFrostbite) {
      removeAutoGroup(ev, 'cold_ice', function (r) { return /frostbite/i.test(r.hazard); });
    } else {
      var have = {};
      (ev.risk || []).forEach(function (r) { have[s(r.hazard).toLowerCase()] = 1; });
      M.presetRows('cold_ice').forEach(function (r) {
        if (decision.dropFrostbite && /frostbite/i.test(r.hazard)) return;
        if (have[r.hazard.toLowerCase()] || dismissed(ev, r.hazard)) return;
        r.origin = 'auto';
        r.group = 'cold_ice';
        ev.risk.push(r);
      });
    }

    decision.groups.forEach(function (g) {
      M.presetRows(g).forEach(function (r) {
        if (dismissed(ev, r.hazard)) return;
        if ((ev.risk || []).some(function (x) { return s(x.hazard).toLowerCase() === r.hazard.toLowerCase(); })) return;
        r.origin = 'auto';
        r.group = g;
        ev.risk.push(r);
      });
    });
    ev.riskAuto = decision.reasons.filter(function (r) {
      return r.group === 'cold_ice' || wanted[r.group];
    });
    return ev.riskAuto;
  }

  function syncWeek(week, docs) {
    var byEvent = {};
    (docs || []).forEach(function (d) {
      if (d.assignedTo && d.extracted) byEvent[d.assignedTo] = d.extracted;
    });
    M.eventIds(week).forEach(function (id) {
      if (!week.events[id] || !week.events[id].enabled) return;
      if (byEvent[id] || week.events[id].riskAuto) syncEvent(week, id, byEvent[id]);
      else if (week.events[id].riskAuto) {
        // File removed or reassigned away: drop unedited auto extras, keep user rows.
        ['indoor_gym', 'outdoor_drill', 'glp_team', 'hot_humid'].forEach(function (g) { removeAutoGroup(week.events[id], g); });
        week.events[id].riskAuto = [];
      }
    });
    return week;
  }

  function dismissRow(ev, row) {
    if (!ev || !row || !s(row.hazard)) return;
    ev.riskDismissed = ev.riskDismissed || [];
    if (ev.riskDismissed.indexOf(row.hazard) < 0) ev.riskDismissed.push(row.hazard);
  }

  return { decide: decide, syncEvent: syncEvent, syncWeek: syncWeek, rowEdited: rowEdited, dismissRow: dismissRow, outdoorPlace: outdoorPlace };
});
