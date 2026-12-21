#!/usr/bin/env node
/* Generates a .docx from the synthetic Demo Week using the real builder:  node tools/make-sample.js [out.docx] */
const fs = require('fs'), path = require('path');
const JSZip = require('../js/vendor/jszip.min.js');
const M = require('../js/opord-model.js');
const B = require('../js/docx-builder.js');
(async () => {
  const out = process.argv[2] || 'sample_generated_OPORD.docx';
  const res = await B.buildDocx(M.createDemoWeek(), { JSZip, templateBytes: fs.readFileSync(path.join(__dirname, '..', 'assets', 'opord-template.docx')) });
  fs.writeFileSync(out, res.data);
  console.log('wrote', out, res.data.length, 'bytes as', res.filename, '| fields still highlighted:', res.unfilled);
})();
