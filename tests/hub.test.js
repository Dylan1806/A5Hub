'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const hub = require('../js/hub.js');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('safeUrl accepts http(s) and safe relative links only', () => {
  assert.strictEqual(hub.safeUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.strictEqual(hub.safeUrl('  http://example.com  '), 'http://example.com');
  assert.strictEqual(hub.safeUrl('./sheets/'), './sheets/');
  for (const bad of ['', null, undefined, 'example.com', 'ftp://example.com', 'javascript:alert(1)', 'https://', 'mailto:a@b.c', '//example.com']) {
    assert.strictEqual(hub.safeUrl(bad), null, String(bad));
  }
});

test('homepage primary resources are in the requested order', () => {
  const p = hub.links.primary;
  assert.deepStrictEqual(Object.values(p).map(x => x.title), [
    'LLAB Schedule', 'Weekly CONOPS', 'S27 Objective Guide', 'POCIC Information'
  ]);
  assert.strictEqual(p.llabSchedule.url, 'https://iowastate.sharepoint.com/:x:/s/Detachment250-POCChat/cQo14IU1d7QjQ7H6eQuLs4IWEgUDKcn7SaZmfrKU8HZC49wZjg');
  assert.strictEqual(p.weeklyConops.url, './weekly-conops/');
  assert.strictEqual(p.objectiveGuide.url, 'https://iowastate.sharepoint.com/:b:/r/sites/Detachment250-POCChat/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FDetachment250%2DPOCChat%2FShared%20Documents%2FPOC%20Chat%20%28Active%29%2FA5%20Directorate%2FV1%2E0%5FS27Objective%20Guide%2Epdf&parent=%2Fsites%2FDetachment250%2DPOCChat%2FShared%20Documents%2FPOC%20Chat%20%28Active%29%2FA5%20Directorate&p=true&share=cQqmOp%2Drjw14TKP0gBudLvT3EgUDAR2%5FKhruRX4JkiRqkv8BaQ');
  assert.strictEqual(p.pocicInformation.url, './pocic/');
  assert.ok(html.includes(p.objectiveGuide.url.replace(/&/g, '&amp;')));
  assert.ok(html.includes('POCIC Information'));
  assert.ok(html.includes('<a href="./pocic/">POCIC Information</a>'));
  assert.ok(!html.includes('POCIC Information — Link coming soon'));
});

test('trainer and director links preserve existing destinations', () => {
  assert.strictEqual(hub.links.trainer.url, './sheets/');
  assert.deepStrictEqual(Object.values(hub.links.director).map(x => x.url), [
    './opord/',
    'https://dylan1806.github.io/ObjectiveTracker/',
    './sheets/collector/',
    'https://iowastate.sharepoint.com/:x:/s/Detachment250-POCChat/cQrOxRQAlJHWQpQmiXSDfhs8EgUDfXAzHrX1E12SM2xGzrJs2Q'
  ]);
  const all = [...Object.values(hub.links.primary), hub.links.trainer, ...Object.values(hub.links.director)];
  for (const item of all) {
    if (!item.url) continue;
    assert.ok(hub.safeUrl(item.url), item.title);
    if (item.url.startsWith('./')) assert.ok(fs.existsSync(path.join(root, item.url, 'index.html')), item.url);
  }
});

test('homepage sections follow the requested order and director folder starts closed', () => {
  const primary = html.indexOf('id="primary-links"');
  const trainer = html.indexOf('id="trainer-section"');
  const director = html.indexOf('id="director"');
  assert.ok(primary >= 0 && trainer > primary && director > trainer);
  assert.ok(html.includes('<details class="director" id="director">'));
  assert.ok(html.indexOf('id="director-links"') < html.indexOf('</details>'));
});

const conops = require('../js/conops.js');

const schedule = JSON.parse(fs.readFileSync(path.join(root, 'data', 'conops.json'), 'utf8'));

test('Weekly CONOPS schedule has 15 dated weeks and the folder link remains', () => {
  assert.strictEqual(schedule.length, 15);
  assert.deepStrictEqual(schedule.map(x => x.week), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  for (const item of schedule) {
    assert.ok(conops.parseYmd(item.start), item.title);
    assert.ok(conops.parseYmd(item.end), item.title);
    assert.ok(conops.safeUrl(item.url), item.title);
    assert.ok(Array.isArray(item.llabs) && item.llabs.length, item.title);
  }
  const page = fs.readFileSync(path.join(root, 'weekly-conops', 'index.html'), 'utf8');
  assert.ok(page.includes('Open the full Weekly CONOPS folder'));
  assert.ok(page.includes(conops.folderUrl.replace(/&/g, '&amp;')));
  assert.deepStrictEqual(conops.planForDate([], '2027-02-03'), {
    empty: true, today: '2027-02-03', featured: null, weeks: [], others: [], label: ''
  });
});

test('Weekly CONOPS featured week follows America/Chicago training dates', () => {
  const before = conops.planForDate(schedule, '2026-12-29');
  assert.strictEqual(before.featured.week, 1);
  assert.strictEqual(before.label, 'Up next: TW 1');

  const midweek = conops.planForDate(schedule, '2027-02-03');
  assert.strictEqual(midweek.featured.week, 3);
  assert.strictEqual(midweek.label, 'This week: TW 3');
  assert.strictEqual(conops.formatRange(midweek.featured.start, midweek.featured.end), 'Feb 2 – Feb 4');

  const between = conops.planForDate(schedule, '2027-01-29');
  assert.strictEqual(between.featured.week, 3);
  assert.strictEqual(between.label, 'Up next: TW 3');

  const springBreak = conops.planForDate(schedule, '2027-03-17');
  assert.strictEqual(springBreak.featured.week, 9);
  assert.strictEqual(springBreak.label, 'Up next: TW 9');

  const after = conops.planForDate(schedule, '2027-05-10');
  assert.strictEqual(after.featured.week, 15);
  assert.strictEqual(after.label, 'Up next: TW 15');

  assert.strictEqual(conops.planForDate(schedule, '2027-02-01').label, 'This week: TW 3');
  assert.deepStrictEqual(conops.planForDate(schedule, '2027-02-03').weeks.map(x => x.week), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepStrictEqual(conops.planForDate(schedule, '2026-12-29').weeks.map(x => x.week), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.strictEqual(conops.homepageSummary(midweek), 'This week: TW 3 · Tue: PT GLP I: Planning');
  assert.deepStrictEqual(conops.splitLlab('Tue: PT GLP I: Planning'), { day: 'Tue', name: 'PT GLP I: Planning' });
});

test('Weekly CONOPS date override accepts YYYY-MM-DD only', () => {
  assert.strictEqual(conops.parseYmd('2027-02-03'), '2027-02-03');
  assert.strictEqual(conops.parseYmd('2027-02-30'), null);
  assert.strictEqual(conops.resolveToday({ location: { search: '?date=2027-02-03' } }, new Date('2026-12-29T18:00:00Z')), '2027-02-03');
  assert.strictEqual(conops.chicagoToday(new Date('2027-02-03T06:30:00Z')), '2027-02-03');
  assert.strictEqual(conops.chicagoToday(new Date('2027-02-03T05:30:00Z')), '2027-02-02');
});

test('every HTML page cache-busts local CSS and JS and asks browsers not to cache HTML', () => {
  const pages = [
    'index.html',
    'weekly-conops/index.html',
    'pocic/index.html',
    'sheets/index.html',
    'sheets/collector/index.html',
    'opord/index.html'
  ];
  for (const rel of pages) {
    const page = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(page.includes('<meta http-equiv="Cache-Control" content="no-cache">'), rel + ' cache meta');
    assert.ok(page.includes('<meta name="asset-version" content="__ASSET_VERSION__">'), rel + ' version meta');
    const refs = [...page.matchAll(/\b(?:href|src)="([^"]+\.(?:css|js|mjs)(?:\?[^"]*)?)"/g)].map((m) => m[1]);
    assert.ok(refs.length, rel + ' has local assets');
    for (const ref of refs) {
      if (/^https?:/i.test(ref)) continue;
      assert.match(ref, /\?v=__ASSET_VERSION__$/, rel + ' ' + ref);
      const file = path.join(root, path.dirname(rel), ref.split('?')[0]);
      assert.ok(fs.existsSync(file), file);
    }
  }
});

test('CONOPS JSON fetch uses no-cache and the shared asset version', async () => {
  const home = {
    location: { pathname: '/A5Hub/' },
    querySelector: () => ({ getAttribute: () => '__ASSET_VERSION__', content: '__ASSET_VERSION__' })
  };
  const weekly = {
    location: { pathname: '/A5Hub/weekly-conops/' },
    querySelector: home.querySelector
  };
  assert.strictEqual(conops.withVersion(conops.dataUrl(home), home), './data/conops.json?v=__ASSET_VERSION__');
  assert.strictEqual(conops.withVersion(conops.dataUrl(weekly), weekly), '../data/conops.json?v=__ASSET_VERSION__');

  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, json: async () => schedule };
  };
  try {
    const entries = await conops.loadEntries(home);
    assert.strictEqual(entries.length, 15);
    assert.deepStrictEqual(calls, [{ url: './data/conops.json?v=__ASSET_VERSION__', opts: { cache: 'no-cache' } }]);
  } finally {
    global.fetch = originalFetch;
  }
});

const pocic = require('../js/pocic.js');

test('POCIC download URLs add download=1 with the correct query separator', () => {
  const share = 'https://iowastate.sharepoint.com/:w:/s/Detachment250-POCChat/cQoNAcCCiRGTRZlTSo_F5GZ3EgUDqufxnl043p3ESdP5NLknWQ';
  assert.strictEqual(pocic.downloadUrl(share), share + '?download=1');
  assert.strictEqual(pocic.downloadUrl(share + '?e=abc'), share + '?e=abc&download=1');
  assert.strictEqual(pocic.downloadUrl(share + '?web=1'), share + '?download=1');
  assert.strictEqual(pocic.downloadUrl(share + '?download=1'), share + '?download=1');
  assert.strictEqual(pocic.downloadUrl(''), null);
  assert.strictEqual(pocic.downloadUrl('javascript:alert(1)'), null);
});

test('POCIC page shows submission process first, then templates in order as download links', () => {
  const page = fs.readFileSync(path.join(root, 'pocic', 'index.html'), 'utf8');
  const submit = page.indexOf('id="pocic-submit"');
  const templates = page.indexOf('id="pocic-templates"');
  assert.ok(submit >= 0 && templates > submit);
  assert.ok(page.includes('Coming soon'));
  assert.ok(page.includes('For now, email all documents to the CONO. Send Objective Proposals, 2nd Draft, and Final Draft CONOPS to the CONO and A5/DT.'));
  assert.ok(page.includes('Clicking a template downloads your own copy to edit.'));
  assert.ok(!/View original/i.test(page));
  assert.strictEqual(pocic.config.submissionProcessUrl, '');
  assert.deepStrictEqual(pocic.config.templates.map(x => x.title), [
    'POCIC Guide',
    'Objective Proposal Template',
    'CONOPS Template',
    'Trainer Responsibilities'
  ]);
  const hrefs = [...page.matchAll(/class="pocic-template"[^>]*href="([^"]+)"/g)].map(m => m[1]);
  assert.deepStrictEqual(hrefs, pocic.config.templates.map(x => pocic.downloadUrl(x.shareUrl)));
  for (const href of hrefs) {
    assert.match(href, /[?]download=1$/);
    assert.ok(!href.includes('&download=1') || href.includes('?'));
  }
  const titles = [...page.matchAll(/class="pocic-template-title">([^<]+)</g)].map(m => m[1]);
  assert.deepStrictEqual(titles, pocic.config.templates.map(x => x.title));
  const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'pages.yml'), 'utf8');
  assert.ok(workflow.includes('pocic'));
});

test('hub and CONOPS boot stay quiet when expected nodes or data are missing', async () => {
  assert.doesNotThrow(() => pocic.init(null));
  assert.doesNotThrow(() => pocic.init({
    getElementById: () => null,
    createElement: () => ({ appendChild() {}, setAttribute() {} })
  }));
  assert.doesNotThrow(() => hub.init(null));
  assert.doesNotThrow(() => hub.init({
    getElementById: () => null,
    querySelector: () => null,
    createElement: () => ({ appendChild() {}, setAttribute() {} })
  }));
  assert.doesNotThrow(() => conops.boot(null));
  assert.doesNotThrow(() => conops.bootHome({ getElementById: () => null }));
  assert.doesNotThrow(() => conops.renderPage({}, [], '2027-02-03'));
  const originalFetch = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  try {
    const entries = await conops.loadEntries({ location: { pathname: '/' } });
    assert.deepStrictEqual(entries, []);
  } finally {
    global.fetch = originalFetch;
  }
});
