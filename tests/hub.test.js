'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const hub = require('../js/hub.js');

test('validateUrl accepts only http(s) links', () => {
  assert.strictEqual(hub.validateUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.strictEqual(hub.validateUrl('  http://example.com  '), 'http://example.com/');
  for (const bad of ['', null, undefined, 'example.com', 'ftp://example.com', 'javascript:alert(1)', 'https://', 'mailto:a@b.c']) {
    assert.strictEqual(hub.validateUrl(bad), null, String(bad));
  }
});

test('readStored ignores missing or tampered storage values', () => {
  assert.strictEqual(hub.KEY, 'a5hub.llabScheduleUrl');
  assert.strictEqual(hub.readStored({ getItem: () => null }), null);
  assert.strictEqual(hub.readStored({ getItem: () => 'javascript:alert(1)' }), null);
  assert.strictEqual(hub.readStored({ getItem: () => 'https://example.com/x' }), 'https://example.com/x');
  assert.strictEqual(hub.readStored({ getItem: () => { throw new Error('blocked'); } }), null);
});

test('formatClock uses America/Chicago', () => {
  assert.match(hub.formatClock(new Date('2027-01-15T18:30:00Z')).time, /^12:30:00 CST$/);
  assert.match(hub.formatClock(new Date('2027-07-15T18:30:00Z')).time, /^13:30:00 CDT$/);
});

test('hub page links and exact required hrefs', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('href="./opord/"'));
  assert.ok(html.includes('href="https://dylan1806.github.io/ObjectiveTracker/"'));
  assert.ok(html.includes('https://iowastate.sharepoint.com/:x:/s/Detachment250-POCChat/cQrOxRQAlJHWQpQmiXSDfhs8EgUDfXAzHrX1E12SM2xGzrJs2Q" target="_blank" rel="noopener noreferrer"'));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'opord', 'index.html')));
});
