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
