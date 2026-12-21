'use strict';
// Privacy guard for the PUBLIC repo: no real cadet/cadre names, no Fall 2026 dates, no Week-15 text anywhere in the app,
// including inside the bundled template, the embedded template copy, demo data and tests.
const test = require('node:test');
const assert = require('node:assert');
const { fs, path, JSZip, M, B, root, templateBytes, walk, textOf, tablesOf, build, docXml } = require('./_helpers');

const SKIP_FILES = new Set(['jszip.min.js', 'JSZIP-LICENSE.markdown', 'sanitization.test.js']); // this file only holds the patterns themselves
const BINARY = /\.(png|jpg|jpeg|gif|docx|xlsx|zip|ico)$/i;

// Generic patterns that identify real Fall 2026 / Week 15 material without naming anyone.
const LEAK_PATTERNS = [
  [/\b2026\b/, 'a 2026 date'],
  [/Week 15/, 'Week 15 text'],
  [/\bGLP IV\b/, 'Week 15 LLAB topic'],
  [/\bIFTP\b/, 'Week 15 LLAB topic'],
  [/\bC\/(?:Maj|Lt Col|Col|Capt|1st Lt|2d Lt|Lt|Cadet)\s+(?!Name\b|Sample\b|Example\b)[A-Z][a-z]+/, 'a "C/Rank Name" evaluator']
];

function privateNames() {
  const file = process.env.OPORD_FORBIDDEN_NAMES_FILE || path.join(root, '..', 'private', 'forbidden-names.txt');
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

async function textCorpus() {
  const corpus = [];
  for (const f of walk(root)) {
    const rel = path.relative(root, f);
    if (SKIP_FILES.has(path.basename(f))) continue;
    if (rel.split(path.sep)[0] === 'node_modules') continue;
    if (rel === path.join('js', 'template-embedded.js')) continue; // decoded below
    if (/\.docx$/i.test(f)) {
      const z = await JSZip.loadAsync(fs.readFileSync(f));
      for (const name of Object.keys(z.files)) if (/\.(xml|rels)$/.test(name)) corpus.push([rel + '!' + name, await z.file(name).async('string')]);
    } else if (!BINARY.test(f)) corpus.push([rel, fs.readFileSync(f, 'utf8')]);
  }
  // decode the base64 copy of the template embedded in js/template-embedded.js
  const emb = fs.readFileSync(path.join(root, 'js', 'template-embedded.js'), 'utf8');
  const b64 = /"([A-Za-z0-9+/=]+)"/.exec(emb)[1];
  const z = await JSZip.loadAsync(Buffer.from(b64, 'base64'));
  for (const name of Object.keys(z.files)) if (/\.(xml|rels)$/.test(name)) corpus.push(['js/template-embedded.js!' + name, await z.file(name).async('string')]);
  return corpus;
}

test('bundled template: every highlighted (fillable) run is a generic [placeholder]', async () => {
  const xml = await (await JSZip.loadAsync(templateBytes)).file('word/document.xml').async('string');
  const runs = xml.match(/<w:r(?:\s[^>]*)?>(?:(?!<\/w:r>)[\s\S])*<w:highlight\s[\s\S]*?<\/w:r>/g) || [];
  assert.ok(runs.length > 400, 'expected hundreds of fillable fields, got ' + runs.length);
  const bad = [];
  for (const r of runs) {
    const t = (r.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g) || []).map((x) => x.replace(/<[^>]+>/g, '')).join('');
    // the Weekly Hours table's fixed row labels are fillable too, but carry only generic day / event words
    if (!/\[[^\]]+\]/.test(t) && !/^(Monday|Tuesday|Wednesday|Thursday|PT|LLAB|BC LLAB or BCL LLAB \(a cadet attends one\))$/.test(t)) bad.push(t);
  }
  assert.deepStrictEqual(bad, [], 'non-placeholder text in a highlighted run');
  assert.strictEqual(tablesOf(xml).length, 25);
});

test('no Fall 2026 dates, Week 15 text or rank+name evaluators anywhere in the app, template, embedded template, demo data or tests', async () => {
  const corpus = await textCorpus();
  assert.ok(corpus.length > 15, 'scanned ' + corpus.length + ' text parts');
  const hits = [];
  for (const [name, text] of corpus) for (const [re, what] of LEAK_PATTERNS) if (re.test(text)) hits.push(name + ' -> ' + what);
  assert.deepStrictEqual(hits, []);
  // the generated demo OPORD is clean too
  const demoText = textOf(await docXml((await build(M.createDemoWeek())).data));
  for (const [re, what] of LEAK_PATTERNS) assert.ok(!re.test(demoText), 'demo output has ' + what);
});

test('no real cadet / cadre / POC names (private list kept outside the repo)', async (t) => {
  const names = privateNames();
  if (!names) { t.skip('private/forbidden-names.txt not present (it is intentionally not part of the repo)'); return; }
  assert.ok(names.length >= 10);
  const corpus = await textCorpus();
  corpus.push(['demo-output', textOf(await docXml((await build(M.createDemoWeek())).data))]);
  const hits = [];
  for (const [name, text] of corpus) for (const n of names) if (new RegExp('\\b' + n + '\\b').test(text)) hits.push(name + ' -> ' + n);
  assert.deepStrictEqual(hits, []);
});

test('demo week uses synthetic placeholder names only', () => {
  const w = M.createDemoWeek();
  const names = [];
  M.EVENT_IDS.forEach((id) => { const e = w.events[id].objectives.evaluator; if (e) names.push(e); });
  assert.ok(names.length >= 3);
  names.forEach((n) => assert.match(n, /^Sample Evaluator [A-Z]$/));
  assert.ok(JSON.stringify(w).includes('Sample'));
});

test('embedded template copy is identical to assets/opord-template.docx', () => {
  const emb = fs.readFileSync(path.join(root, 'js', 'template-embedded.js'), 'utf8');
  const b64 = /"([A-Za-z0-9+/=]+)"/.exec(emb)[1];
  assert.ok(Buffer.compare(Buffer.from(b64, 'base64'), templateBytes) === 0, 'run: node tools/embed-template.js');
});
