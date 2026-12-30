'use strict';
// Builds synthetic CONOPS / PT Plan .docx files for importer tests. Placeholder names only.
const JSZip = require('../../js/vendor/jszip.min.js');

function esc(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function runs(text) {
  const t = String(text);
  if (t.length < 4) return '<w:r><w:t xml:space="preserve">' + esc(t) + '</w:t></w:r>';
  const mid = Math.ceil(t.length / 2);
  return '<w:r><w:t xml:space="preserve">' + esc(t.slice(0, mid)) + '</w:t></w:r><w:r><w:t xml:space="preserve">' + esc(t.slice(mid)) + '</w:t></w:r>';
}
function p(text) {
  return '<w:p w:rsidR="00A1B2C3" w:rsidRDefault="00A1B2C3">' + (text ? runs(text) : '') + '</w:p>';
}
function emptyP() { return '<w:p w:rsidR="00A1B2C3"/>'; }
function cell(text, opts) {
  opts = opts || {};
  const merge = opts.vMerge ? '<w:vMerge' + (opts.vMerge === 'restart' ? ' w:val="restart"' : '') + '/>' : '';
  return '<w:tc><w:tcPr>' + merge + '</w:tcPr>' + p(text || '') + '</w:tc>';
}
function row(cells) { return '<w:tr>' + cells.join('') + '</w:tr>'; }
function table(rows) { return '<w:tbl>' + rows.map(row).join('') + '</w:tbl>'; }

async function pack(bodyXml) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
  zip.file('word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    bodyXml + '<w:sectPr/></w:body></w:document>');
  return zip.generateAsync({ type: 'uint8array' });
}

function conopsDocx(opts) {
  const o = Object.assign({
    week: '3', day: 'TUESDAY', audience: '', topic: 'Sample Drill Practice',
    date: '2 February 2027 at 0605 hours', uod: 'Warrior',
    evaluator: 'Sample Evaluator A', gmc: '1.3, 3.1', poc: '1.3, 1.4, 3.1',
    location: 'Sample Hall Rm 100', checkInLocation: 'Sample Hall Hallway', cadets: 'ALL',
    description: 'Cadets practice drill movements in flights and receive trainer feedback.',
    materials: ['Guidons (4) - FLT/CCs', 'Speaker - Sample Lead'],
    contingency: 'If weather is unsafe, the LLAB moves to Sample Hall Rm 100.',
    extraRow: true
  }, opts || {});
  const title = 'WEEK ' + o.week + ' ' + o.day + (o.audience ? ' ' + o.audience : '') + ' LLAB - ' + o.topic;
  const sched = [
    ['a. Cadets', 'b. Activity', 'c. Location', 'd. Time', 'e. OPR', 'f. BC Intensity', 'g. BCL Intensity'].map((t) => cell(t)),
    [o.cadets, 'Check-In', o.checkInLocation || o.location, '0605-0615', 'FLT/CCs', 'I', 'I'].map((t) => cell(t)),
    [o.cadets, 'Opening Ceremonies', o.location, '06:15-06:18', 'FLT/CCs', 'I', 'I'].map((t) => cell(t)),
    [o.cadets, 'Brief of LLAB', o.location, '0618-0625', 'POCIC', 'I', 'I'].map((t) => cell(t)),
    [o.cadets, 'Execution', o.location, '0625-0735', 'Trainers', 'I', 'I'].map((t) => cell(t)),
    [o.cadets, 'Wing Hotwash and Announcements', o.location, '0735-0750', 'POCIC', 'I', 'I'].map((t) => cell(t))
  ];
  if (o.extraRow) sched.push([o.cadets, 'Dismissal', o.location, '0750-0755', 'FLT/CCs', 'I', 'I'].map((t) => cell(t)));
  const body = [
    p('AFROTC DETACHMENT 250'),
    p('CONCEPT OF OPERATIONS (CONOPS)'),
    p(title),
    p('POCIC: Sample POCIC'),
    p('Evaluator: ' + o.evaluator),
    p('UOD: ' + o.uod),
    p('DATE: ' + o.date),
    p('OBJECTIVES:'),
    p('GMC: ' + o.gmc),
    p('POC: ' + o.poc),
    p('LLAB Description (and Why):'),
    p(o.description),
    p('SCHEDULE:'),
    table(sched),
    emptyP(),
    p('MATERIALS REQUIRED'),
    p('The Materials required section should list all the materials needed for the LLAB, quantity of materials needed, and the person responsible for bringing them.'),
    ...o.materials.map(p),
    p('Contingency Plan:'),
    p(o.contingency)
  ].join('');
  return pack(body);
}

function ptDocx(opts) {
  const o = Object.assign({
    week: '3', day: 'MONDAY', workout: 'Sample Circuit',
    location: 'Sample Gym',
    description: 'Cadets complete a circuit workout focused on muscular endurance.'
  }, opts || {});
  const sched = table([
    ['Time', 'Activity', 'Location', 'Notes'].map((t) => cell(t)),
    [cell('0605-0610'), cell('Check-in'), cell(o.location, { vMerge: 'restart' }), cell('')],
    [cell('0610-0620'), cell('Warm-ups'), cell('', { vMerge: 'continue' }), cell('')],
    [cell('0620-0625'), cell('Workout Brief'), cell('', { vMerge: 'continue' }), cell('See info. below')],
    [cell('0625-0710'), cell('Workout'), cell('', { vMerge: 'continue' }), cell('')],
    [cell('0710-0720'), cell('Cooldown/Announcements'), cell('', { vMerge: 'continue' }), cell('')],
    [cell('0720-0725'), cell('Dismissal/Flight Time'), cell('', { vMerge: 'continue' }), cell('')]
  ]);
  const body = [
    p('WEEK ' + o.week + ' ' + o.day + ' WORKOUT'),
    emptyP(),
    p('SCHEDULE:'),
    sched,
    p('DESCRIPTION:'),
    p(o.description),
    p('Warm-ups'),
    table([
      ['Exercise/Warmup', 'Duration/Distance'].map((t) => cell(t)),
      ['High Knees', '15 yards'].map((t) => cell(t))
    ]),
    p('WORKOUT: ' + o.workout),
    p('Flights complete the circuit with water breaks as needed.'),
    p('Cooldown Stretches:')
  ].join('');
  return pack(body);
}

function templateConopsDocx() {
  return conopsDocx({
    week: '#', day: 'TUESDAY/THURSDAY', topic: 'NAME OF LLAB',
    date: 'DD Month 2027 at 0620 hours', uod: 'Warrior/ Service Dress & Blues (A or B)',
    evaluator: 'Rank First Last', gmc: '1.0, 1.1, ...', poc: '1.0, 1.1, ...',
    description: '', materials: [], contingency: 'This section should contain the detailed plan of how the LLAB will shift due to weather or other concerns.'
  });
}

module.exports = { conopsDocx, ptDocx, templateConopsDocx, pack };
