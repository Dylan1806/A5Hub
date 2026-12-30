/*!
 * Det 250 SPMT OPORD Generator - cold weather gear from the start-hour feels-like temperature.
 * Uses only the feels-like value at the event start hour. Never uses the daily high or low.
 * Strictly below 20°F and strictly below 0°F. The below-0 tier replaces the below-20 tier.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.cold = factory(root.OPORD.model); }
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  function s(v) { return v === undefined || v === null ? '' : String(v).trim(); }

  var BELOW_20 = {
    id: 'below20',
    belowF: 20,
    indoorUodSuffix: '; Cold weather gear mandatory for travel (see 3.b)',
    outdoorUodSuffix: '; cold weather gear mandatory (see 3.b)',
    risk: {
      severity: 'III', prob: 'C', residual: 'Low', bold: true,
      hazardPrefix: 'Cold/Freezing weather',
      controlIndoor: 'Jacket, hat, and gloves required for travel (see 3.b)',
      controlOutdoor: 'Jacket, hat, and gloves required for travel (see 3.b)',
      method: 'Cadets have been informed to wear cold weather gear for travel or be sent home; FLT/CCs verify at check-in.'
    }
  };

  var BELOW_0 = {
    id: 'below0',
    belowF: 0,
    indoorUodSuffix: '; Parka or approved coat mandatory for travel (see 3.b)',
    outdoorUodSuffix: '; Parka or approved coat mandatory (see 3.b)',
    risk: {
      severity: 'III', prob: 'C', residual: 'Low', bold: true,
      hazardPrefix: 'Extreme cold weather',
      controlIndoor: 'Parka or other approved coat, hat, and gloves required for travel (see 3.b)',
      controlOutdoor: 'Parka or other approved coat, hat, and gloves required (see 3.b)',
      method: 'Cadets have been informed to wear a parka or other approved coat, hat, and gloves for travel or be sent home; FLT/CCs verify at check-in.'
    }
  };

  var UOD_SUFFIXES = [
    BELOW_20.indoorUodSuffix, BELOW_20.outdoorUodSuffix,
    BELOW_0.indoorUodSuffix, BELOW_0.outdoorUodSuffix
  ];

  function parseTemp(v) {
    var t = s(v).replace(/\u00B0/g, '').replace(/F$/i, '').trim();
    if (!t) return null;
    var n = parseFloat(t.replace(/[^\d.-]/g, ''));
    return isNaN(n) ? null : n;
  }
  function displayTemp(v) {
    var n = typeof v === 'number' ? v : parseTemp(v);
    return n === null ? '' : String(Math.round(n));
  }

  function outdoorEvent(ev) {
    return /outdoor/i.test(s(ev.conducted));
  }

  function stripUodSuffix(uod) {
    var t = s(uod);
    UOD_SUFFIXES.forEach(function (suf) {
      if (t.length >= suf.length && t.slice(-suf.length) === suf) t = t.slice(0, -suf.length).trim();
    });
    return t;
  }

  function forecastSentence(ev, thresholdF) {
    var feels = displayTemp(ev.weather && ev.weather.feelsLike);
    var temp = displayTemp(ev.weather && ev.weather.tempAtStart);
    var wind = s(ev.weather && ev.weather.windAtStart).replace(/\s+wind$/i, '');
    var feelsBit = '("feels like" approx. ' + feels + '\u00B0F, below the ' + thresholdF + '\u00B0F Cadet Policy Packet threshold)';
    if (temp && wind) return 'Forecast at report time is ' + temp + '\u00B0F with a ' + wind + ' wind ' + feelsBit + '.';
    if (temp) return 'Forecast at report time is ' + temp + '\u00B0F ' + feelsBit + '.';
    if (wind) return 'Forecast at report time has a ' + wind + ' wind ' + feelsBit + '.';
    return 'Forecast at report time feels like approx. ' + feels + '\u00B0F, below the ' + thresholdF + '\u00B0F Cadet Policy Packet threshold.';
  }

  function treatmentFor(week, id) {
    var ev = week.events[id];
    var def = M.eventDef(id);
    var feels = parseTemp(ev.weather && ev.weather.feelsLike);
    if (feels === null) return { tier: 'unknown', feels: null };
    if (!(feels < BELOW_20.belowF)) return { tier: 'none', feels: feels };
    var tier = feels < BELOW_0.belowF ? 'below0' : 'below20';
    var cfg = tier === 'below0' ? BELOW_0 : BELOW_20;
    var outdoor = outdoorEvent(ev);
    var kind = def.kind === 'PT' ? 'PT' : 'LLAB';
    var loc = s(ev.location) || 'the event location';
    var times = M.effectiveTimes(ev);
    var start = times ? times.start : (M.normTime(ev.start) || 'start');
    var base = stripUodSuffix(ev.coldApplied && ev.uod === ev.coldApplied.uod ? ev.coldApplied.uodBase : ev.uod);
    if (ev.coldApplied && ev.uod !== ev.coldApplied.uod) base = stripUodSuffix(ev.uod);
    var suffix = outdoor ? cfg.outdoorUodSuffix : cfg.indoorUodSuffix;
    var shown = displayTemp(feels);
    var lead, body;
    if (tier === 'below0') {
      lead = outdoor ? 'Extreme Cold Weather Gear (CWG):' : ('Extreme Cold Weather Gear (travel to/from ' + kind + '):');
      body = forecastSentence(ev, 0) + ' ';
      if (outdoor) {
        body += 'All cadets and trainers will wear a parka or other approved coat, hat, and gloves. IAW the Cadet Policy Packet, cold weather gear (including parkas, fleeces, watch caps, and gloves) will not be worn indoors. Trainers verify gear at the ' + start + ' regs check; cadets without CWG will be sent home.';
      } else {
        body += 'All cadets will wear a parka or other approved coat, hat, and gloves for travel to and from ' + loc + '. IAW the Cadet Policy Packet, cold weather gear (including parkas, fleeces, watch caps, and gloves) will not be worn indoors; cadets will remove and stow it upon arrival.';
      }
    } else {
      lead = outdoor ? 'Cold Weather Gear (CWG):' : ('Cold Weather Gear (travel to/from ' + kind + '):');
      body = forecastSentence(ev, 20) + ' ';
      if (outdoor) {
        body += 'All cadets and trainers will wear an OCP fleece or other approved jacket, hat, and gloves. Gear will not be worn indoors. Trainers verify gear at the ' + start + ' regs check; cadets without CWG will be sent home.';
      } else {
        body += 'All cadets will wear an OCP fleece or other approved jacket, hat, and gloves for travel to and from ' + loc + '. IAW the Cadet Policy Packet, cold weather gear will not be worn indoors; cadets will remove and stow it upon arrival.';
      }
    }
    return {
      tier: tier,
      feels: feels,
      outdoor: outdoor,
      uodBase: base,
      uod: base ? base + suffix : suffix.replace(/^;\s*/, ''),
      impact: M.STANDARD_IMPACT + '\n\n' + lead + ' ' + body,
      impactLead: lead,
      impactBody: body,
      risk: {
        hazard: cfg.risk.hazardPrefix + ' (feels like ~' + shown + '\u00B0F)',
        severity: cfg.risk.severity,
        prob: cfg.risk.prob,
        control: outdoor ? cfg.risk.controlOutdoor : cfg.risk.controlIndoor,
        residual: cfg.risk.residual,
        method: cfg.risk.method,
        bold: true,
        coldRole: tier,
        origin: 'auto',
        group: 'cold'
      }
    };
  }

  function standardColdRow() {
    var r = M.clone(M.COLD_ROW);
    r.origin = 'default';
    r.group = 'cold';
    r.coldRole = 'standard';
    r.bold = false;
    return r;
  }

  function findColdIndex(ev) {
    var rows = ev.risk || [];
    for (var i = 0; i < rows.length; i++) {
      var h = s(rows[i].hazard);
      if (rows[i].coldRole || /^Cold or freezing weather$/i.test(h) || /^Cold\/Freezing weather/i.test(h) || /^Extreme cold weather/i.test(h)) return i;
    }
    return -1;
  }

  function rowEquals(row, snap) {
    if (!row || !snap) return false;
    return s(row.hazard) === s(snap.hazard) && s(row.severity) === s(snap.severity) && s(row.prob) === s(snap.prob) &&
      s(row.control) === s(snap.control) && s(row.residual) === s(snap.residual) && s(row.method) === s(snap.method);
  }

  function syncEvent(week, id) {
    var ev = week.events[id];
    if (!ev) return null;
    if (!ev.weather) ev.weather = {};
    if (!s(ev.impactPlan)) ev.impactPlan = M.STANDARD_IMPACT;
    var plan = treatmentFor(week, id);
    var prev = ev.coldApplied || null;
    var apply = plan.tier === 'below20' || plan.tier === 'below0';

    var uodAuto = !prev || s(ev.uod) === s(prev.uod) || s(ev.uod) === s(prev.uodBase);
    if (uodAuto) {
      if (apply) ev.uod = plan.uod;
      else if (prev && s(ev.uod) === s(prev.uod)) ev.uod = prev.uodBase || stripUodSuffix(ev.uod);
    }

    var impactAuto = !prev ? s(ev.impactPlan) === M.STANDARD_IMPACT || !s(ev.impactPlan) : s(ev.impactPlan) === s(prev.impact);
    if (impactAuto) ev.impactPlan = apply ? plan.impact : M.STANDARD_IMPACT;

    var idx = findColdIndex(ev);
    if (idx >= 0) {
      var row = ev.risk[idx];
      var std = standardColdRow();
      var rowAuto = prev && prev.risk ? (rowEquals(row, prev.risk) || rowEquals(row, std)) : rowEquals(row, std);
      if (rowAuto) {
        if (apply) ev.risk[idx] = M.clone(plan.risk);
        else ev.risk[idx] = std;
      }
    }

    if (apply) {
      ev.coldApplied = {
        tier: plan.tier,
        uod: uodAuto ? plan.uod : ((prev && prev.uod) || plan.uod),
        uodBase: plan.uodBase,
        impact: impactAuto ? plan.impact : ((prev && prev.impact) || plan.impact),
        risk: plan.risk
      };
    } else {
      ev.coldApplied = null;
    }
    ev.coldStatus = { tier: plan.tier, feels: plan.feels, unknown: plan.tier === 'unknown' };
    return ev.coldStatus;
  }

  function syncWeek(week) {
    M.eventIds(week).forEach(function (id) {
      if (week.events[id] && week.events[id].enabled) syncEvent(week, id);
    });
    return week;
  }

  function statusText(ev) {
    var st = ev && ev.coldStatus;
    if (!st || st.unknown) return 'Feels like at start is unknown. No cold-weather gear treatment was added.';
    if (st.tier === 'none') return 'Feels like at start is ' + displayTemp(st.feels) + '\u00B0F, at or above 20\u00B0F. Standard cold row only.';
    if (st.tier === 'below0') return 'Feels like at start is ' + displayTemp(st.feels) + '\u00B0F, below 0\u00B0F. Extreme cold weather gear treatment is applied.';
    return 'Feels like at start is ' + displayTemp(st.feels) + '\u00B0F, below 20\u00B0F. Cold weather gear treatment is applied.';
  }

  return {
    BELOW_20: BELOW_20, BELOW_0: BELOW_0,
    parseTemp: parseTemp, treatmentFor: treatmentFor, syncEvent: syncEvent, syncWeek: syncWeek,
    statusText: statusText, stripUodSuffix: stripUodSuffix, forecastSentence: forecastSentence
  };
});
