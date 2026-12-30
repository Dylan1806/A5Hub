'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const M = require('../js/opord-model.js');
const W = require('../js/weather.js');
const nws = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'nws_forecast.json'), 'utf8'));
const meteo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'openmeteo.json'), 'utf8'));

const WEEK = ['2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28'];
const DEG = '\u00B0';

// Text as copied from AccuWeather's Ames 10-day list (the same shape the page renders)
const ACCU_PAGE = [
  '# Ames, IA', '', '## Mon 1/25', '', ' 45' + DEG + ' /41' + DEG, '', ' 1%', '', 'Breezy with intervals of clouds and sunshine; quiet weather for early holiday travelers', '',
  'RealFeel\u00AE 36' + DEG, '', 'RealFeel Shade\u2122 34' + DEG, '', 'Max UV Index 2.0 (Low)', '', 'Wind SE 14 mph', '',
  '## Tue 1/26', '', ' 58' + DEG + ' /23' + DEG, '', ' 84%', '', '### WinterCast', '', ' 4 - 8 in', '', ' Tue, 1/26, 8:00 PM - Thu, 1/28, 1:00 AM', '', 'Snow', '', ' Trace - 0.05 in', '', ' Wed, 1/27, 3:00 AM - Wed, 1/27, 7:00 AM', '', 'Ice', '',
  'Occasional rain and drizzle; wet weather can make for slow travel', '', 'alerts', '', 'Winter Storm Warning', '', '12:00 AM Wednesday - 6:00 AM Thursday', '', 'RealFeel\u00AE 54' + DEG, '', 'Max UV Index 0.0 (Low)', '', 'Wind W 12 mph', '', 'Total Hours of Precipitation 3', '',
  '## Wed 1/27', '', ' 29' + DEG + ' /15' + DEG, '', ' 96%', '', 'Breezy and much colder with occasional snow', '', 'RealFeel\u00AE-1' + DEG, '', 'Wind NNW 18 mph', '',
  '## Thu 1/28', '', ' 20' + DEG + ' /10' + DEG, '', ' 8%', '', 'Partly sunny', '', 'RealFeel\u00AE 9' + DEG, '', 'Wind W 12 mph', '',
  '## Fri 1/29', '', ' 33' + DEG + ' /20' + DEG, '', ' 8%', '', 'Not as cold', '', 'Wind SSW 7 mph'
].join('\n');

test('AccuWeather paste parser: high/low, precip, winds, conditions for Mon-Thu (ignores RealFeel and WinterCast noise)', () => {
  const r = W.parseAccuWeatherPaste(ACCU_PAGE, WEEK);
  assert.strictEqual(r.days.length, 5);
  assert.deepStrictEqual(r.byDate['2027-01-25'], { conditions: 'Breezy with intervals of clouds and sunshine', high: '45' + DEG, low: '41' + DEG, precip: '1%', winds: 'SE 14 mph' });
  assert.deepStrictEqual(r.byDate['2027-01-26'], { conditions: 'Occasional rain and drizzle', high: '58' + DEG, low: '23' + DEG, precip: '84%', winds: 'W 12 mph' });
  assert.deepStrictEqual(r.byDate['2027-01-27'], { conditions: 'Breezy and much colder with occasional snow', high: '29' + DEG, low: '15' + DEG, precip: '96%', winds: 'NNW 18 mph' });
  assert.deepStrictEqual(r.byDate['2027-01-28'], { conditions: 'Partly sunny', high: '20' + DEG, low: '10' + DEG, precip: '8%', winds: 'W 12 mph' });
  assert.strictEqual(Object.keys(r.byDate).length, 4, 'Friday is not part of the week');
});

test('AccuWeather paste parser: other copy formats (Hi/Lo labels, full day names, weekday-only matching, junk input)', () => {
  let r = W.parseAccuWeatherPaste('Mon 1/25\n31' + DEG + '/18' + DEG + '\n5%\nMostly sunny\nWind NW 8 mph\nTue 1/26\n27' + DEG + '/14' + DEG + '\n60%\nLight snow\nWind N 12 mph', WEEK);
  assert.deepStrictEqual(r.byDate['2027-01-25'], { conditions: 'Mostly sunny', high: '31' + DEG, low: '18' + DEG, precip: '5%', winds: 'NW 8 mph' });
  assert.strictEqual(r.byDate['2027-01-26'].precip, '60%');
  r = W.parseAccuWeatherPaste('Monday, 1/25\nHi: 31' + DEG + '\nLo: 18' + DEG + '\nPrecipitation 5%\nMostly sunny\nWind: NW 8 mph', WEEK);
  assert.deepStrictEqual(r.byDate['2027-01-25'], { conditions: 'Mostly sunny', high: '31' + DEG, low: '18' + DEG, precip: '5%', winds: 'NW 8 mph' });
  r = W.parseAccuWeatherPaste('Wed 3/10\n40' + DEG + ' /30' + DEG + '\n10%\nCloudy\nWind S 5 mph', WEEK);
  assert.strictEqual(r.byDate['2027-01-27'].conditions, 'Cloudy', 'headings for another week still map by weekday');
  assert.deepStrictEqual(W.parseAccuWeatherPaste('nothing useful here', WEEK).byDate, {});
  assert.deepStrictEqual(W.parseAccuWeatherPaste('', WEEK).days, []);
});

test('NWS formatter: daytime high/precip/winds, overnight low, trimmed conditions', () => {
  const r = W.formatNwsForecast(nws, ['2027-01-22', '2027-01-23', '2027-01-24', '2027-01-25', '2027-02-20']);
  assert.deepStrictEqual(r['2027-01-22'], { conditions: 'Mostly Cloudy then Slight Chance Drizzle', high: '58' + DEG, low: '25' + DEG, precip: '15%', winds: 'SW 12 mph' });
  assert.strictEqual(r['2027-01-23'].winds, 'NNW 23 mph');
  assert.strictEqual(r['2027-01-24'].conditions, 'Mostly Sunny');
  assert.strictEqual(r['2027-01-24'].high, '22' + DEG);
  assert.strictEqual(r['2027-02-20'], undefined, 'dates beyond the forecast are left out');
  const today = W.formatNwsForecast(nws, ['2027-01-21'])['2027-01-21'];
  assert.strictEqual(today.high, '49' + DEG, '"This Afternoon" still yields a high');
  assert.strictEqual(today.low, '45' + DEG, 'low comes from "Tonight"');
  assert.deepStrictEqual(W.formatNwsForecast({}, WEEK), {});
});

test('Open-Meteo formatter: WMO codes, compass winds, rounded values', () => {
  const r = W.formatOpenMeteo(meteo, ['2027-01-22', '2027-01-29', '2027-03-01']);
  assert.deepStrictEqual(r['2027-01-22'], { conditions: 'Heavy Snow', high: '52' + DEG, low: '32' + DEG, precip: '93%', winds: 'NNW 19 mph' });
  assert.ok(r['2027-01-29'].conditions && r['2027-01-29'].winds.endsWith('mph'));
  assert.strictEqual(r['2027-03-01'], undefined);
  assert.strictEqual(W.wmoText(0), 'Clear');
  assert.strictEqual(W.wmoText(95), 'Thunderstorms');
  assert.strictEqual(W.compass(0), 'N');
  assert.strictEqual(W.compass(225), 'SW');
  assert.strictEqual(W.compass(359), 'N');
});

function fakeFetch(routes) {
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    for (const [frag, val] of routes) if (url.includes(frag)) { if (val instanceof Error) throw val; return { ok: val.ok !== false, status: val.status || 200, json: async () => val.body }; }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  f.calls = calls;
  return f;
}

test('fetchAmesForecast: NWS first, Open-Meteo fills what NWS cannot, clear errors when both fail', async () => {
  const dates = ['2027-01-22', '2027-01-23', '2027-01-30'];
  let f = fakeFetch([['api.weather.gov/points/42.0308,-93.6319', { body: { properties: { forecast: 'https://api.weather.gov/gridpoints/DMX/73,69/forecast' } } }], ['gridpoints', { body: nws }], ['open-meteo', { body: meteo }]]);
  let r = await W.fetchAmesForecast({ fetchImpl: f, dates });
  assert.strictEqual(r.sources['2027-01-22'], 'NWS');
  assert.strictEqual(r.sources['2027-01-30'], 'Open-Meteo');
  assert.strictEqual(r.source, 'NWS / Open-Meteo');
  assert.deepStrictEqual(r.missing, []);
  assert.ok(f.calls[0].includes('42.0308,-93.6319'), 'Ames coordinates');
  f = fakeFetch([['api.weather.gov', new Error('network down')], ['open-meteo', { body: meteo }]]);
  r = await W.fetchAmesForecast({ fetchImpl: f, dates: ['2027-01-22', '2027-01-23'] });
  assert.strictEqual(r.source, 'Open-Meteo');
  assert.ok(r.errors[0].startsWith('NWS:'));
  f = fakeFetch([['api.weather.gov', { ok: false, status: 503, body: {} }], ['open-meteo', new Error('offline')]]);
  r = await W.fetchAmesForecast({ fetchImpl: f, dates });
  assert.deepStrictEqual(r.missing, dates);
  assert.strictEqual(r.errors.length, 2);
  assert.strictEqual(r.source, '');
});

test('applyForecast writes every enabled event by its own date and sets the source label', () => {
  const w = M.createDemoWeek();
  w.events.thu_bcl_llab.enabled = false;
  const byDate = W.formatNwsForecast(nws, ['2027-01-22', '2027-01-23']);
  w.meta.mondayDate = '2027-01-22'; // pretend the week starts on the 22nd so only Mon/Tue have data
  const r = W.applyForecast(w, byDate, 'NWS');
  assert.deepStrictEqual(r.applied, ['mon_pt', 'tue_llab']);
  assert.deepStrictEqual(r.missing, ['wed_pt', 'thu_bc_llab']);
  assert.strictEqual(w.events.mon_pt.weather.high, '58' + DEG);
  assert.strictEqual(w.events.tue_llab.weather.winds, 'NNW 23 mph');
  assert.strictEqual(w.meta.weatherSource, 'NWS');
  assert.ok(W.ACCUWEATHER_URL.endsWith('/50010/daily-weather-forecast/333081'));
  assert.ok(/blocks direct browser fetches/.test(W.ACCUWEATHER_NOTE));
});

test('hourly start weather uses the start hour, not the daily low, and keeps a manual feels-like', () => {
  const hourly = {
    hourly: {
      time: ['2027-01-25T05:00', '2027-01-25T06:00', '2027-01-25T07:00'],
      temperature_2m: [12, 25, 27],
      apparent_temperature: [4, 18, 22],
      wind_speed_10m: [8, 4, 5],
      wind_direction_10m: [180, 180, 200]
    }
  };
  const byHour = W.formatOpenMeteoHourly(hourly);
  assert.strictEqual(byHour['2027-01-25T06:00'].feels, '18');
  assert.strictEqual(byHour['2027-01-25T06:00'].temp, '25');
  assert.strictEqual(byHour['2027-01-25T05:00'].feels, '4');
  const nws = W.formatNwsHourly({ properties: { periods: [
    { startTime: '2027-01-25T06:00:00-06:00', temperature: 25, windSpeed: '4 mph', windDirection: 'S' }
  ] } });
  assert.strictEqual(nws['2027-01-25T06:00'].temp, '25');
  assert.ok(Number(nws['2027-01-25T06:00'].feels) < 25, 'wind chill lowers the feels-like value');
  const w = M.createDemoWeek();
  w.events.mon_pt.start = '0605';
  w.events.mon_pt.end = '0725';
  w.events.mon_pt.weather.low = '4';
  const r = W.applyHourlyForecast(w, byHour, 'Open-Meteo');
  assert.ok(r.applied.includes('mon_pt'));
  assert.strictEqual(w.events.mon_pt.weather.feelsLike, '18');
  assert.strictEqual(w.events.mon_pt.weather.tempAtStart, '25');
  w.events.mon_pt.weather.feelsLike = '21';
  w.events.mon_pt.weather.feelsManual = true;
  W.applyHourlyForecast(w, byHour, 'Open-Meteo');
  assert.strictEqual(w.events.mon_pt.weather.feelsLike, '21');
  assert.strictEqual(W.hourKey('2027-01-25', '0605'), '2027-01-25T06:00');
  w.meta.mondayDate = '2027-02-01';
  w.events.mon_pt.weather.feelsManual = false;
  W.refreshStartWeather(w);
  assert.strictEqual(w.events.mon_pt.weather.feelsLike, '', 'auto feels-like is cleared when the new date has no cached hour');
  assert.strictEqual(w.events.mon_pt.weather.tempAtStart, '');
  assert.strictEqual(w.events.mon_pt.weather.windAtStart, '');
  w.events.tue_llab.weather.feelsLike = '12';
  w.events.tue_llab.weather.feelsManual = true;
  w.events.tue_llab.weather.tempAtStart = '15';
  w.events.tue_llab.weather.tempManual = true;
  W.refreshStartWeather(w);
  assert.strictEqual(w.events.tue_llab.weather.feelsLike, '12');
  assert.strictEqual(w.events.tue_llab.weather.tempAtStart, '15');
});
