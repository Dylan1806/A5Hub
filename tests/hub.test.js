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
  assert.strictEqual(p.pocicInformation.url, '');
  assert.ok(html.includes(p.objectiveGuide.url.replace(/&/g, '&amp;')));
  assert.ok(html.includes('POCIC Information'));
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

test('Weekly CONOPS data ships empty and the view has a clean empty state', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(root, 'data', 'conops.json'), 'utf8'));
  assert.deepStrictEqual(raw, []);
  const plan = conops.splitWeeks(raw);
  assert.strictEqual(plan.empty, true);
  assert.strictEqual(plan.current, null);
  assert.deepStrictEqual(plan.earlier, []);
  const page = fs.readFileSync(path.join(root, 'weekly-conops', 'index.html'), 'utf8');
  assert.ok(page.includes('No CONOPS posted yet'));
  assert.ok(page.includes('Open the full Weekly CONOPS folder'));
  assert.ok(page.includes(conops.folderUrl.replace(/&/g, '&amp;')));
});

test('Weekly CONOPS entries sort by week with the newest first', () => {
  const shuffled = [
    { week: 2, title: 'TW 2 CONOPS', url: 'https://example.com/tw2' },
    { week: 1, title: 'TW 1 CONOPS', url: 'https://example.com/tw1' },
    { week: 3, title: 'TW 3 CONOPS', url: 'https://example.com/tw3' }
  ];
  assert.deepStrictEqual(conops.sortWeeks(shuffled).map(x => x.week), [3, 2, 1]);
  const plan = conops.splitWeeks(shuffled);
  assert.strictEqual(plan.empty, false);
  assert.strictEqual(plan.current.week, 3);
  assert.strictEqual(plan.current.title, 'TW 3 CONOPS');
  assert.deepStrictEqual(plan.earlier.map(x => x.week), [2, 1]);
});
