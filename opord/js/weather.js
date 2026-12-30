/*!
 * Det 250 SPMT OPORD Generator - Ames, IA weather helpers (zero API key, zero AI, no backend).
 *  - AccuWeather: 1-click link + a "paste the 10-day page text" parser (AccuWeather blocks direct browser fetches without a paid API key).
 *  - Live auto-fill: free, public, CORS-enabled National Weather Service (api.weather.gov) with an Open-Meteo fallback.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./opord-model.js'));
  else { root.OPORD = root.OPORD || {}; root.OPORD.weather = factory(root.OPORD.model); }
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  var AMES = { name: 'Ames, IA', lat: 42.0308, lon: -93.6319 };
  var ACCUWEATHER_URL = 'https://www.accuweather.com/en/us/ames/50010/daily-weather-forecast/333081';
  var ACCUWEATHER_SEARCH_URL = 'https://www.accuweather.com/en/search-locations?query=50010';
  var NWS_POINTS_URL = 'https://api.weather.gov/points/' + AMES.lat + ',' + AMES.lon;
  var OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast?latitude=' + AMES.lat + '&longitude=' + AMES.lon +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant' +
    '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FChicago&forecast_days=16';
  var OPEN_METEO_HOURLY_URL = 'https://api.open-meteo.com/v1/forecast?latitude=' + AMES.lat + '&longitude=' + AMES.lon +
    '&hourly=temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m' +
    '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FChicago&forecast_days=16';
  var ACCUWEATHER_NOTE = 'AccuWeather blocks direct browser fetches without a paid API key, so live auto-fill uses the free National Weather Service forecast for Ames, IA. Use the AccuWeather link + paste box to match AccuWeather word-for-word in seconds.';

  /* ---------------- shared helpers ---------------- */
  var DAY_ABBR = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  function compass(deg) {
    if (deg === null || deg === undefined || isNaN(deg)) return '';
    var dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
  }
  function deg(n) { return Math.round(n) + '\u00B0'; }
  function pct(n) { return Math.round(n) + '%'; }
  function cap(str) { return String(str || '').trim(); }

  /* ---------------- AccuWeather paste parser ---------------- */
  var HEAD_BODY = '\\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day|sday|nesday|rsday|urday)?\\.?,?[ \\t]*\\n?[ \\t]*(\\d{1,2})\\/(\\d{1,2})\\b(?![ \\t]*,[ \\t]*\\d{1,2}:\\d{2})';
  function headRegex(anchored) { return new RegExp((anchored ? '^[ \\t#]*' : '') + HEAD_BODY, 'gim'); }
  var SKIP_LINE = /^(#+\s|RealFeel|Max UV|Wind|Total Hours|alerts?$|Winter|Hi\b|Lo\b|High\b|Low\b|Precip|Day$|Night$|Today$|Tonight$|Trace|[-\d])/i;
  var WEATHER_SINGLE = /^(snow|ice|rain|sleet|freezing rain|mixed|mix|drizzle)$/i;

  function shortCondition(line) {
    var t = String(line).split(/[;]/)[0].replace(/\.\s.*$/, '').replace(/\.$/, '').trim();
    if (t.length > 48) {
      var cut = t.slice(0, 48), sp = cut.lastIndexOf(' ');
      t = (sp > 20 ? cut.slice(0, sp) : cut).trim();
    }
    return t;
  }

  function parseBlock(block) {
    var text = block.replace(/RealFeel[^\n]*/gi, ' ');
    var res = { conditions: '', high: '', low: '', precip: '', winds: '' };
    var m = /(-?\d{1,3})\s*\u00B0\s*F?\s*\/\s*(-?\d{1,3})\s*\u00B0/.exec(text);
    if (m) { res.high = m[1] + '\u00B0'; res.low = m[2] + '\u00B0'; }
    else {
      var hi = /\b(?:Hi|High)\b[:\s]*(-?\d{1,3})\s*\u00B0/i.exec(text), lo = /\b(?:Lo|Low)\b[:\s]*(-?\d{1,3})\s*\u00B0/i.exec(text);
      if (hi) res.high = hi[1] + '\u00B0';
      if (lo) res.low = lo[1] + '\u00B0';
      if (!hi && !lo) {
        var two = /(-?\d{1,3})\s*\u00B0\s+(-?\d{1,3})\s*\u00B0/.exec(text);
        if (two) { res.high = two[1] + '\u00B0'; res.low = two[2] + '\u00B0'; }
      }
    }
    var p = /(\d{1,3})\s*%/.exec(text);
    if (p) res.precip = p[1] + '%';
    var w = /Winds?\b:?\s+([NSEW]{1,3})\s+(\d{1,3})\s*mph/i.exec(text);
    if (w) res.winds = w[1].toUpperCase() + ' ' + w[2] + ' mph';
    var winter = /WinterCast/i.test(text);
    var lines = text.split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (SKIP_LINE.test(l)) continue;
      if (/\b(AM|PM)\b/.test(l) || /^\d/.test(l) || /\d\s*(?:-\s*\d+\s*)?in\b/.test(l)) continue;
      if (/\u00B0|%/.test(l) && l.length < 14) continue;
      if (winter && WEATHER_SINGLE.test(l)) continue;
      if (l.replace(/[^A-Za-z]/g, '').length < 3) continue;
      res.conditions = shortCondition(l);
      break;
    }
    return res;
  }

  /**
   * Parse text copied from AccuWeather's Ames 10-day / daily page.
   * Returns { days:[{weekday, month, day, ...fields}], byDate:{ISO:fields} }.
   * dates: optional array of ISO dates (the week's Mon-Thu) used to resolve headings to real dates.
   */
  function parseAccuWeatherPaste(text, dates) {
    text = String(text || '').replace(/\r/g, '');
    function findHeads(anchored) {
      var out = [], m, re = headRegex(anchored);
      while ((m = re.exec(text))) out.push({ idx: m.index, end: m.index + m[0].length, wd: DAY_ABBR[m[1].toLowerCase()], month: +m[2], day: +m[3] });
      return out;
    }
    // Day headings normally start a line; if the paste was flattened onto one line, fall back to a looser match.
    var heads = findHeads(true);
    if (heads.length < 2) heads = findHeads(false);
    var days = [];
    for (var i = 0; i < heads.length; i++) {
      var block = text.slice(heads[i].end, i + 1 < heads.length ? heads[i + 1].idx : text.length);
      var f = parseBlock(block);
      f.weekday = heads[i].wd; f.month = heads[i].month; f.day = heads[i].day;
      days.push(f);
    }
    var byDate = {};
    (dates || []).forEach(function (iso) {
      var dt = M.parseISO(iso);
      if (!dt) return;
      var mo = dt.getUTCMonth() + 1, d = dt.getUTCDate(), wd = dt.getUTCDay();
      var hit = days.filter(function (x) { return x.month === mo && x.day === d; })[0] || days.filter(function (x) { return x.weekday === wd; })[0];
      if (hit) byDate[iso] = { conditions: hit.conditions, high: hit.high, low: hit.low, precip: hit.precip, winds: hit.winds };
    });
    return { days: days, byDate: byDate };
  }

  /* ---------------- National Weather Service ---------------- */
  function nwsWind(p) {
    var nums = String(p.windSpeed || '').match(/\d+/g);
    if (!nums) return '';
    return (p.windDirection ? p.windDirection + ' ' : '') + Math.max.apply(null, nums.map(Number)) + ' mph';
  }
  function nwsCondition(sf) {
    var t = cap(sf);
    if (t.length > 48 && /\sthen\s/i.test(t)) t = t.split(/\sthen\s/i)[0];
    return t;
  }
  /** json: the NWS /gridpoints/.../forecast response. dates: ISO list. */
  function formatNwsForecast(json, dates) {
    var periods = (json && json.properties && json.properties.periods) || [];
    var byDate = {};
    dates.forEach(function (iso) {
      var day = periods.filter(function (p) { return p.isDaytime && String(p.startTime).slice(0, 10) === iso; })[0];
      var night = periods.filter(function (p) { return !p.isDaytime && String(p.startTime).slice(0, 10) === iso && +String(p.startTime).slice(11, 13) >= 12; })[0];
      if (!day && !night) return;
      var pop = day && day.probabilityOfPrecipitation ? day.probabilityOfPrecipitation.value : null;
      if ((pop === null || pop === undefined) && night && night.probabilityOfPrecipitation) pop = night.probabilityOfPrecipitation.value;
      byDate[iso] = {
        conditions: day ? nwsCondition(day.shortForecast) : (night ? nwsCondition(night.shortForecast) : ''),
        high: day ? deg(day.temperature) : '',
        low: night ? deg(night.temperature) : '',
        precip: pop === null || pop === undefined ? '' : pct(pop),
        winds: day ? nwsWind(day) : nwsWind(night)
      };
    });
    return byDate;
  }

  /* ---------------- Open-Meteo ---------------- */
  var WMO = { 0: 'Clear', 1: 'Mostly Clear', 2: 'Partly Cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing Fog', 51: 'Light Drizzle', 53: 'Drizzle', 55: 'Heavy Drizzle',
    56: 'Freezing Drizzle', 57: 'Heavy Freezing Drizzle', 61: 'Light Rain', 63: 'Rain', 65: 'Heavy Rain', 66: 'Freezing Rain', 67: 'Heavy Freezing Rain',
    71: 'Light Snow', 73: 'Snow', 75: 'Heavy Snow', 77: 'Snow Grains', 80: 'Light Rain Showers', 81: 'Rain Showers', 82: 'Heavy Rain Showers',
    85: 'Light Snow Showers', 86: 'Heavy Snow Showers', 95: 'Thunderstorms', 96: 'Thunderstorms and Hail', 99: 'Severe Thunderstorms and Hail' };
  function wmoText(code) { return WMO[code] || ''; }
  function formatOpenMeteo(json, dates) {
    var d = json && json.daily, byDate = {};
    if (!d || !d.time) return byDate;
    dates.forEach(function (iso) {
      var i = d.time.indexOf(iso);
      if (i < 0) return;
      byDate[iso] = {
        conditions: wmoText(d.weather_code[i]),
        high: deg(d.temperature_2m_max[i]), low: deg(d.temperature_2m_min[i]),
        precip: d.precipitation_probability_max[i] === null || d.precipitation_probability_max[i] === undefined ? '' : pct(d.precipitation_probability_max[i]),
        winds: (compass(d.wind_direction_10m_dominant[i]) + ' ' + Math.round(d.wind_speed_10m_max[i]) + ' mph').trim()
      };
    });
    return byDate;
  }

  /** Fetch the live Ames forecast: NWS first, Open-Meteo for anything NWS cannot supply. */
  async function fetchAmesForecast(opts) {
    opts = opts || {};
    var f = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) throw new Error('fetch is not available in this browser.');
    var dates = opts.dates || [];
    var out = { byDate: {}, sources: {}, missing: [], errors: [] };
    async function getJson(url) {
      var res = await f(url, { headers: { Accept: 'application/geo+json, application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + url.split('?')[0]);
      return res.json();
    }
    try {
      var pts = await getJson(NWS_POINTS_URL);
      var fc = await getJson(pts.properties.forecast);
      var nws = formatNwsForecast(fc, dates);
      Object.keys(nws).forEach(function (k) { out.byDate[k] = nws[k]; out.sources[k] = 'NWS'; });
    } catch (e) { out.errors.push('NWS: ' + (e && e.message ? e.message : e)); }
    var need = dates.filter(function (d) { return !out.byDate[d] || !out.byDate[d].high; });
    if (need.length) {
      try {
        var om = formatOpenMeteo(await getJson(OPEN_METEO_URL), need);
        Object.keys(om).forEach(function (k) { out.byDate[k] = om[k]; out.sources[k] = 'Open-Meteo'; });
      } catch (e) { out.errors.push('Open-Meteo: ' + (e && e.message ? e.message : e)); }
    }
    out.missing = dates.filter(function (d) { return !out.byDate[d]; });
    var used = {};
    Object.keys(out.sources).forEach(function (k) { used[out.sources[k]] = 1; });
    out.source = Object.keys(used).length === 2 ? 'NWS / Open-Meteo' : (Object.keys(used)[0] || '');
    return out;
  }

  /** NWS wind chill, Fahrenheit. Used only when the hourly product has no feels-like value. */
  function windChillF(tempF, windMph) {
    if (tempF === null || tempF === undefined || isNaN(tempF)) return null;
    if (windMph === null || windMph === undefined || isNaN(windMph) || tempF > 50 || windMph <= 3) return tempF;
    var v = Math.pow(windMph, 0.16);
    return 35.74 + 0.6215 * tempF - 35.75 * v + 0.4275 * tempF * v;
  }
  function windMph(text) {
    var nums = String(text || '').match(/\d+/g);
    if (!nums) return null;
    return Math.max.apply(null, nums.map(Number));
  }
  function hourKey(isoDate, hhmm) {
    var t = M.normTime(hhmm);
    if (!isoDate || !t) return '';
    return isoDate + 'T' + t.slice(0, 2) + ':00';
  }
  function formatOpenMeteoHourly(json) {
    var h = json && json.hourly, byHour = {};
    if (!h || !h.time) return byHour;
    h.time.forEach(function (stamp, i) {
      var key = String(stamp).slice(0, 13) + ':00';
      var temp = h.temperature_2m ? h.temperature_2m[i] : null;
      var feels = h.apparent_temperature ? h.apparent_temperature[i] : null;
      var spd = h.wind_speed_10m ? h.wind_speed_10m[i] : null;
      var dir = h.wind_direction_10m ? h.wind_direction_10m[i] : null;
      if (feels === null || feels === undefined) return;
      byHour[key] = {
        temp: temp === null || temp === undefined ? '' : String(Math.round(temp)),
        feels: String(Math.round(feels)),
        wind: ((compass(dir) + ' ' + (spd === null || spd === undefined ? '' : Math.round(spd) + ' mph')).trim()),
        source: 'Open-Meteo'
      };
    });
    return byHour;
  }
  function formatNwsHourly(json) {
    var periods = (json && json.properties && json.properties.periods) || [];
    var byHour = {};
    periods.forEach(function (p) {
      var start = String(p.startTime || '');
      var key = start.slice(0, 13) + ':00';
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(key)) return;
      var temp = typeof p.temperature === 'number' ? p.temperature : parseFloat(p.temperature);
      if (isNaN(temp)) return;
      var mph = windMph(p.windSpeed);
      var feels = windChillF(temp, mph);
      byHour[key] = {
        temp: String(Math.round(temp)),
        feels: String(Math.round(feels)),
        wind: ((p.windDirection ? p.windDirection + ' ' : '') + (mph === null ? '' : mph + ' mph')).trim(),
        source: 'NWS'
      };
    });
    return byHour;
  }

  /** Hourly Ames forecast for the event start hour. Open-Meteo apparent temperature first, then NWS hourly with wind chill. */
  async function fetchAmesHourly(opts) {
    opts = opts || {};
    var f = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!f) throw new Error('fetch is not available in this browser.');
    var out = { byHour: {}, source: '', errors: [] };
    async function getJson(url, headers) {
      var res = await f(url, { headers: headers || { Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + url.split('?')[0]);
      return res.json();
    }
    try {
      out.byHour = formatOpenMeteoHourly(await getJson(OPEN_METEO_HOURLY_URL));
      if (Object.keys(out.byHour).length) out.source = 'Open-Meteo';
    } catch (e) { out.errors.push('Open-Meteo hourly: ' + (e && e.message ? e.message : e)); }
    if (!Object.keys(out.byHour).length) {
      try {
        var pts = await getJson(NWS_POINTS_URL, { Accept: 'application/geo+json, application/json' });
        var hourlyUrl = pts.properties && pts.properties.forecastHourly;
        if (!hourlyUrl) throw new Error('NWS points response had no hourly forecast.');
        out.byHour = formatNwsHourly(await getJson(hourlyUrl, { Accept: 'application/geo+json, application/json' }));
        if (Object.keys(out.byHour).length) out.source = 'NWS';
      } catch (e) { out.errors.push('NWS hourly: ' + (e && e.message ? e.message : e)); }
    }
    return out;
  }

  /** Fill start-hour temp, wind, and feels-like from a cached hourly map. Manual overrides are kept. */
  function applyHourlyForecast(week, byHour, sourceLabel) {
    var applied = [], missing = [];
    byHour = byHour || {};
    M.eventIds(week).forEach(function (id) {
      var ev = week.events[id];
      if (!ev || !ev.enabled) return;
      var times = M.effectiveTimes(ev);
      var key = hourKey(M.eventDate(week, id), times && times.start);
      var slot = key && byHour[key];
      if (!slot) {
        clearStaleStartWeather(ev);
        missing.push(id);
        return;
      }
      if (!ev.weather.tempManual && slot.temp) ev.weather.tempAtStart = slot.temp;
      if (!ev.weather.windManual && slot.wind) ev.weather.windAtStart = slot.wind;
      if (!ev.weather.feelsManual && slot.feels) ev.weather.feelsLike = slot.feels;
      ev.weather.startWxSource = sourceLabel || slot.source || '';
      ev.weather.startWxHour = key;
      applied.push(id);
    });
    week.meta.hourly = { source: sourceLabel || '', byHour: byHour };
    return { applied: applied, missing: missing };
  }
  /** Drop auto-filled start-hour values that no longer belong to this event's date and start hour. Manual entries stay. */
  function clearStaleStartWeather(ev) {
    if (!ev || !ev.weather) return;
    if (!ev.weather.tempManual) ev.weather.tempAtStart = '';
    if (!ev.weather.windManual) ev.weather.windAtStart = '';
    if (!ev.weather.feelsManual) ev.weather.feelsLike = '';
    if (!ev.weather.tempManual && !ev.weather.windManual && !ev.weather.feelsManual) {
      ev.weather.startWxSource = '';
      ev.weather.startWxHour = '';
    }
  }
  /** Re-read cached hourly values after a date or start-time change. */
  function refreshStartWeather(week) {
    var cache = week.meta && week.meta.hourly;
    if (cache && cache.byHour) return applyHourlyForecast(week, cache.byHour, cache.source);
    var missing = [];
    M.eventIds(week).forEach(function (id) {
      var ev = week.events[id];
      if (!ev || !ev.enabled) return;
      var times = M.effectiveTimes(ev);
      var key = hourKey(M.eventDate(week, id), times && times.start);
      if (ev.weather && ev.weather.startWxHour && ev.weather.startWxHour !== key) {
        clearStaleStartWeather(ev);
        missing.push(id);
      } else if (ev.weather && ev.weather.startWxSource && !ev.weather.startWxHour) {
        clearStaleStartWeather(ev);
        missing.push(id);
      }
    });
    return { applied: [], missing: missing };
  }

  /** Copy a {ISO:fields} forecast onto every enabled event by event date. Returns {applied:[ids], missing:[ids]}. */
  function applyForecast(week, byDate, sourceLabel) {
    var applied = [], missing = [];
    M.eventIds(week).forEach(function (id) {
      var ev = week.events[id];
      if (!ev || !ev.enabled) return;
      var wx = byDate[M.eventDate(week, id)];
      if (!wx) { missing.push(id); return; }
      ['conditions', 'high', 'low', 'precip', 'winds'].forEach(function (k) { if (wx[k]) ev.weather[k] = wx[k]; });
      applied.push(id);
    });
    if (applied.length && sourceLabel) week.meta.weatherSource = sourceLabel;
    return { applied: applied, missing: missing };
  }

  return {
    AMES: AMES, ACCUWEATHER_URL: ACCUWEATHER_URL, ACCUWEATHER_SEARCH_URL: ACCUWEATHER_SEARCH_URL, NWS_POINTS_URL: NWS_POINTS_URL, OPEN_METEO_URL: OPEN_METEO_URL, OPEN_METEO_HOURLY_URL: OPEN_METEO_HOURLY_URL, ACCUWEATHER_NOTE: ACCUWEATHER_NOTE,
    parseAccuWeatherPaste: parseAccuWeatherPaste, formatNwsForecast: formatNwsForecast, formatOpenMeteo: formatOpenMeteo,
    fetchAmesForecast: fetchAmesForecast, applyForecast: applyForecast, compass: compass, wmoText: wmoText,
    windChillF: windChillF, hourKey: hourKey, formatOpenMeteoHourly: formatOpenMeteoHourly, formatNwsHourly: formatNwsHourly,
    fetchAmesHourly: fetchAmesHourly, applyHourlyForecast: applyHourlyForecast, refreshStartWeather: refreshStartWeather
  };
});
