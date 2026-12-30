/*!
 * Det 250 SPMT OPORD Generator - UI (vanilla JS, no framework, no network except the optional weather buttons).
 */
(function () {
  'use strict';
  if (typeof OPORD === 'undefined' || !OPORD.model || !OPORD.docx || !OPORD.weather || !OPORD.importers || !OPORD.sources || !OPORD.preview || !OPORD.cold) return;
  var M = OPORD.model, D = OPORD.docx, W = OPORD.weather, I = OPORD.importers, S = OPORD.sources, P = OPORD.preview, C = OPORD.cold;
  var coldTimer = null;
  function syncColdNow(rerender) {
    W.refreshStartWeather(week);
    C.syncWeek(week);
    if (rerender) renderPanel();
    else { renderSide(); schedulePreview(false); }
  }
  function scheduleColdSync() {
    clearTimeout(coldTimer);
    coldTimer = setTimeout(function () {
      var active = document.activeElement;
      var marker = active && active.getAttribute && (active.getAttribute('placeholder') || active.tagName);
      var value = active && active.value;
      W.refreshStartWeather(week);
      C.syncWeek(week);
      renderPanel();
      if (marker) {
        var again = Array.prototype.find.call(document.querySelectorAll('input, textarea, select'), function (el) {
          return (el.getAttribute('placeholder') || el.tagName) === marker && (value === undefined || el.value === value);
        });
        if (again) { again.focus(); if (again.setSelectionRange && again.selectionStart === 0 && again.value) again.setSelectionRange(again.value.length, again.value.length); }
      }
      schedulePreview(false);
    }, 500);
  }

  var autosave = I.createAutosave(window.localStorage);
  var week = null;
  var activeTab = 'overview';
  var liveFns = [];
  var saveTimer = null;
  var restoredAt = null;
  var weatherStatus = '';
  var importStatus = { conops: '', ptplan: '' };
  var importedDocs = [];

  function currentTabs() {
    return [{ id: 'overview', label: 'Overview & Dates' }]
      .concat(M.eventIds(week).map(function (id) { return { id: id, label: M.eventDef(id).tab }; }))
      .concat([{ id: 'hours', label: 'Weekly Hours & Routing' }]);
  }
  var TABS = currentTabs();

  /* ---------------- tiny DOM helper ---------------- */
  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === undefined || c === null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) el.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
      else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }
  function $(id) { return document.getElementById(id); }
  function toast(msg, ms) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, ms || 4200);
  }
  function live(fn) { liveFns.push(fn); fn(); }

  /* ---------------- change tracking ---------------- */
  function changed() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { if (autosave.save(week, { imports: importedDocs })) { var s = $('save-state'); if (s) s.textContent = 'Autosaved in this browser ' + new Date().toLocaleTimeString(); } }, 400);
    liveFns.forEach(function (f) { f(); });
    renderSide();
    renderTabs();
    schedulePreview(false);
  }
  function bindInput(el, obj, key, opts) {
    opts = opts || {};
    function sync() { if (el.classList) el.classList.toggle('empty', !String(obj[key] === undefined ? '' : obj[key]).trim() && !opts.optional); }
    el.addEventListener('input', function () { obj[key] = el.value; sync(); if (opts.onInput) opts.onInput(el.value); changed(); });
    el.addEventListener('change', function () { obj[key] = el.value; sync(); if (opts.onInput) opts.onInput(el.value); changed(); });
    sync();
    return el;
  }
  function textField(label, obj, key, opts) {
    opts = opts || {};
    var el = bindInput(h('input', { type: opts.type || 'text', value: obj[key] || '', placeholder: opts.placeholder || '', list: opts.list }), obj, key, opts);
    return h('div', { class: 'field' }, h('label', { text: label }), el, opts.note ? h('span', { class: 'hint', text: opts.note }) : null);
  }
  function areaField(label, obj, key, opts) {
    opts = opts || {};
    var el = bindInput(h('textarea', { placeholder: opts.placeholder || '', rows: opts.rows || 3 }), obj, key, opts);
    el.value = obj[key] || '';
    el.classList.toggle('empty', !el.value.trim() && !opts.optional);
    return h('div', { class: 'field' }, h('label', { text: label }), el, opts.note ? h('span', { class: 'hint', text: opts.note }) : null);
  }
  function selectField(label, obj, key, options, opts) {
    opts = opts || {};
    var el = h('select', null, options.map(function (o) { var v = typeof o === 'string' ? o : o.value, t = typeof o === 'string' ? o : o.label; return h('option', { value: v, text: t }); }));
    el.value = obj[key] || '';
    bindInput(el, obj, key, opts);
    return opts.bare ? el : h('div', { class: 'field' }, h('label', { text: label }), el);
  }

  /* ---------------- tabs ---------------- */
  function tabStatus(id) {
    if (id === 'overview' || id === 'hours') return null;
    var ev = week.events[id];
    if (!ev.enabled) return 'off';
    var v = M.validate(week);
    return v.missing.some(function (m) { return m.tab === id; }) ? 'todo' : 'done';
  }
  function renderTabs() {
    var nav = $('tabs');
    if (!nav) return;
    nav.innerHTML = '';
    var v = M.validate(week);
    TABS = currentTabs();
    TABS.forEach(function (t) {
      var st = null;
      if (t.id === 'overview') st = v.missing.some(function (m) { return m.tab === 'overview'; }) ? 'todo' : 'done';
      else if (t.id !== 'hours') st = !week.events[t.id].enabled ? 'off' : (v.missing.some(function (m) { return m.tab === t.id; }) ? 'todo' : 'done');
      var b = h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': t.id === activeTab ? 'true' : 'false', onclick: function () { goTab(t.id); } },
        st ? h('span', { class: 'dot ' + (st === 'done' ? 'done' : (st === 'off' ? 'off' : '')) }) : null, t.label);
      nav.appendChild(b);
    });
  }
  function goTab(id) { activeTab = id; renderTabs(); renderPanel(); window.scrollTo({ top: 0, behavior: 'smooth' }); jumpPreviewToTab(); }

  /* ---------------- side summary + live preview ---------------- */
  var previewTimer = null, previewSeq = 0, previewZoom = 0.72, previewReady = false, previewJump = false;
  function ensureSideShell() {
    var side = $('side');
    if (!side || $('preview-scroll')) return;
    side.innerHTML = '';
    side.appendChild(h('div', { id: 'side-status', class: 'side-status' }));
    var zoomLabel = h('span', { id: 'preview-zoom-label', class: 'hint', text: Math.round(previewZoom * 100) + '%' });
    var scroll = h('div', { id: 'preview-scroll', class: 'preview-scroll' }, h('div', { id: 'preview-doc', class: 'preview-zoom-wrap' }));
    var pane = h('div', { class: 'preview-pane' },
      h('div', { class: 'preview-toolbar' },
        h('strong', { text: 'OPORD preview' }),
        h('button', { type: 'button', class: 'btn btn-small', text: '−', title: 'Zoom out', onclick: function () { setPreviewZoom(previewZoom - 0.1); } }),
        zoomLabel,
        h('button', { type: 'button', class: 'btn btn-small', text: '+', title: 'Zoom in', onclick: function () { setPreviewZoom(previewZoom + 0.1); } }),
        h('button', { type: 'button', class: 'btn btn-small', text: 'Enlarge', onclick: openPreviewOverlay }),
        h('button', { type: 'button', class: 'btn btn-small preview-toggle', text: 'Hide preview', onclick: function () {
          side.classList.toggle('preview-collapsed');
          var layout = document.querySelector('.layout');
          if (layout) layout.classList.toggle('preview-collapsed', side.classList.contains('preview-collapsed'));
          this.textContent = side.classList.contains('preview-collapsed') ? 'Show preview' : 'Hide preview';
        } })),
      scroll);
    side.appendChild(pane);
  }
  function setPreviewZoom(z) {
    previewZoom = Math.max(0.4, Math.min(1.6, Math.round(z * 10) / 10));
    var doc = $('preview-doc');
    if (doc) doc.style.zoom = String(previewZoom);
    var label = $('preview-zoom-label');
    if (label) label.textContent = Math.round(previewZoom * 100) + '%';
    var overlayDoc = document.querySelector('.preview-overlay #preview-doc-large');
    if (overlayDoc) overlayDoc.style.zoom = String(Math.max(previewZoom, 1));
  }
  function openPreviewOverlay() {
    var existing = document.querySelector('.preview-overlay');
    if (existing) existing.remove();
    var scroll = h('div', { class: 'preview-scroll' }, h('div', { id: 'preview-doc-large', class: 'preview-zoom-wrap' }));
    var overlay = h('div', { class: 'preview-overlay' },
      h('div', { class: 'preview-toolbar' }, h('strong', { text: 'OPORD preview' }), h('button', { type: 'button', class: 'btn', text: 'Close', onclick: function () { overlay.remove(); } })),
      scroll);
    document.body.appendChild(overlay);
    var src = $('preview-doc');
    if (src) {
      $('preview-doc-large').innerHTML = src.innerHTML;
      $('preview-doc-large').style.zoom = '1';
    }
  }
  function schedulePreview(jump) {
    if (jump) previewJump = true;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(refreshPreview, 650);
  }
  function jumpPreviewToTab() { previewJump = true; schedulePreview(true); }
  async function refreshPreview() {
    ensureSideShell();
    var host = $('preview-doc'), scroll = $('preview-scroll');
    if (!host || !scroll) return;
    var seq = ++previewSeq;
    var keep = scroll.scrollTop;
    var jump = previewJump;
    previewJump = false;
    try {
      var res = await D.buildDocx(week);
      if (seq !== previewSeq) return;
      await P.renderDocx(res.data, host);
      if (seq !== previewSeq) return;
      host.style.zoom = String(previewZoom);
      previewReady = true;
      if (jump && activeTab !== 'overview' && activeTab !== 'hours') {
        var title = M.eventTitle(week, activeTab, false);
        var hit = P.findTextNode(host, title) || P.findTextNode(host, M.eventDef(activeTab).day + ' ' + M.eventDef(activeTab).name);
        if (hit && hit.scrollIntoView) hit.scrollIntoView({ block: 'start' });
        else scroll.scrollTop = keep;
      } else scroll.scrollTop = keep;
    } catch (e) {
      if (seq !== previewSeq) return;
      host.innerHTML = '';
      host.appendChild(h('p', { class: 'hint', text: 'Preview could not be built: ' + e.message }));
    }
  }
  function renderSide() {
    var side = $('side'), v = M.validate(week), pctDone = v.total ? Math.round(v.filled / v.total * 100) : 0;
    if (!side) return;
    ensureSideShell();
    var status = $('side-status');
    status.innerHTML = '';
    var hrs = v.hours;
    var hrsCls = hrs.over8 ? 'bad' : (hrs.over6 ? 'warn' : 'ok');
    var card = h('div', { class: 'card' },
      h('h2', { text: 'OPORD status' }),
      h('div', { class: 'statline' }, h('span', { text: v.filled + ' of ' + v.total + ' fields filled' }), h('strong', { text: pctDone + '%' })),
      h('div', { class: 'bar' + (v.complete ? ' done' : '') }, h('span', { style: 'width:' + pctDone + '%' })),
      h('div', { class: 'banner ' + hrsCls, text: 'Weekly SPMT hours: ' + hrs.totalHours + ' (6.0 standard, 8.0 max)' }));
    status.appendChild(card);
    if (v.errors.length) status.appendChild(h('div', { class: 'banner bad' }, v.errors.map(function (e) { return h('div', { text: e }); })));
    if (v.warnings.length) status.appendChild(h('div', { class: 'banner warn' }, v.warnings.map(function (e) { return h('div', { text: e }); })));
    var rem = h('details', { class: 'card' }, h('summary', { text: v.missing.length ? 'Still to fill (' + v.missing.length + ')' : 'Nothing left to fill' }));
    if (v.missing.length) {
      var groups = {};
      v.missing.forEach(function (m) { (groups[m.tab] = groups[m.tab] || []).push(m.label); });
      Object.keys(groups).forEach(function (tab) {
        var t = TABS.filter(function (x) { return x.id === tab; })[0];
        var det = h('details', null, h('summary', { text: (t ? t.label : tab) + ' - ' + groups[tab].length }),
          h('ul', null, groups[tab].slice(0, 8).map(function (l) { return h('li', { text: l.replace(/^[^:]+: /, '') }); }), groups[tab].length > 8 ? h('li', { text: '+ ' + (groups[tab].length - 8) + ' more' }) : null),
          h('button', { type: 'button', class: 'linkish', text: 'Go to ' + (t ? t.label : tab), onclick: function () { goTab(tab); } }));
        rem.appendChild(det);
      });
    }
    status.appendChild(rem);
    var dl = $('btn-download');
    if (dl) { dl.disabled = v.errors.length > 0; dl.title = v.errors.length ? v.errors[0] : 'Build the OPORD .docx'; }
    if (!previewReady) schedulePreview(false);
  }

  /* ---------------- panels ---------------- */
  function renderPanel() {
    liveFns = [];
    var p = $('panel');
    if (!p) return;
    p.innerHTML = '';
    W.refreshStartWeather(week);
    C.syncWeek(week);
    if (activeTab === 'overview') renderOverview(p);
    else if (activeTab === 'hours') renderHours(p);
    else renderEvent(p, activeTab);
    renderSide();
  }

  var lastImportedEvents = [];
  function applyImportedDocs() {
    var resetIds = lastImportedEvents.slice();
    importedDocs.forEach(function (d) { if (d.assignedTo) resetIds.push(d.assignedTo); if (d.previousAssignedTo) resetIds.push(d.previousAssignedTo); });
    week = S.reapplyAll(week, importedDocs, resetIds);
    lastImportedEvents = importedDocs.map(function (d) { return d.assignedTo; }).filter(Boolean);
  }
  function ingestFiles(kind, fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return Promise.resolve();
    var chain = Promise.resolve();
    files.forEach(function (file) {
      chain = chain.then(function () {
        return file.arrayBuffer().then(function (buf) { return I.parseUpload(file.name, buf); }).then(function (parsed) {
          if (parsed.type !== 'docx') {
            importedDocs.push({ id: 'imp-' + Date.now(), name: file.name, kind: kind, assignedTo: '', extracted: { flags: ['Excel files are read, but CONOPS / PT mapping uses Word .docx files.'], filled: [] }, flags: ['Excel files are read, but CONOPS / PT mapping uses Word .docx files.'], summary: I.describeParsed(parsed), filled: [] });
            return;
          }
          importedDocs.push(S.makeDoc(parsed, file.name, kind, importedDocs));
        }).catch(function (e) {
          importedDocs.push({ id: 'imp-' + Date.now() + '-err', name: file.name, kind: kind, assignedTo: '', extracted: { flags: [e.message], filled: [] }, flags: ['Could not read that file: ' + e.message], summary: 'Could not read file', filled: [] });
        });
      });
    });
    return chain.then(function () {
      applyImportedDocs();
      importStatus[kind] = files.length + ' file(s) added. Earlier imports were kept.';
      renderPanel();
      changed();
      toast('Imported ' + files.length + ' file(s).');
    });
  }
  function dropzone(kind, title) {
    var input = h('input', { type: 'file', accept: '.docx,.xlsx', hidden: true, multiple: true });
    var status = h('div', { class: 'status', text: importStatus[kind] || I.STATUS_TEXT });
    var box = h('div', { class: 'drop', tabindex: '0', role: 'button', onclick: function () { input.click(); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
      ondragover: function (e) { e.preventDefault(); box.classList.add('over'); }, ondragleave: function () { box.classList.remove('over'); },
      ondrop: function (e) { e.preventDefault(); box.classList.remove('over'); ingestFiles(kind, e.dataTransfer.files); } },
      h('strong', { text: title }), h('div', { text: 'Drop one or more .docx files here, or click to choose several (read locally, never uploaded)' }), status);
    input.addEventListener('change', function () { ingestFiles(kind, input.files); input.value = ''; });
    return h('div', null, box, input);
  }
  function importListCard() {
    var card = h('div', { class: 'card' }, h('h2', { text: 'Imported files' }),
      h('p', { class: 'hint', text: 'Each file is assigned by weekday and type. Reassign or remove a file without clearing the others. Unfilled template placeholders are skipped and listed as flags.' }));
    if (!importedDocs.length) {
      card.appendChild(h('p', { class: 'hint', text: 'No CONOPS or PT plans imported yet.' }));
      return card;
    }
    var list = h('div', { class: 'import-list' });
    importedDocs.forEach(function (doc) {
      var sel = h('select', null, [h('option', { value: '', text: 'Unassigned' })].concat(M.eventIds(week).map(function (id) { return h('option', { value: id, text: M.eventDef(id).tab }); })));
      sel.value = doc.assignedTo || '';
      sel.addEventListener('change', function () { doc.assignedTo = sel.value; doc.manualAssign = true; applyImportedDocs(); renderPanel(); changed(); });
      var flags = (doc.flags || []).filter(Boolean);
      list.appendChild(h('div', { class: 'import-item' },
        h('div', { class: 'row' }, h('strong', { text: doc.name }), h('span', { class: 'pill', text: doc.kind === 'ptplan' ? 'PT Plan' : (doc.kind === 'conops' ? 'CONOPS' : 'Unknown') }),
          h('button', { type: 'button', class: 'btn btn-small btn-danger', text: 'Remove', onclick: function () {
            importedDocs = importedDocs.filter(function (x) { return x.id !== doc.id; });
            applyImportedDocs(); renderPanel(); changed();
          } })),
        h('div', { class: 'hint', text: doc.summary || '' }),
        h('div', { class: 'field' }, h('label', { text: 'Assign to event' }), sel),
        doc.filled && doc.filled.length ? h('div', { class: 'hint', text: 'Imported: ' + doc.filled.join(', ') }) : null,
        referenceBlock(doc),
        flags.length ? h('ul', { class: 'import-flags' }, flags.map(function (f) { return h('li', { text: f }); })) : h('div', { class: 'hint', text: 'No import flags.' })));
    });
    card.appendChild(list);
    return card;
  }
  function referenceBlock(doc) {
    var ex = doc.extracted && doc.extracted.extras;
    if (!ex) return null;
    var bits = [];
    if (ex.description) bits.push('Description: ' + ex.description);
    if (ex.materials && ex.materials.length) bits.push('Materials: ' + ex.materials.join('; '));
    if (ex.contingency) bits.push('Contingency: ' + ex.contingency);
    if (!bits.length) return null;
    return h('div', { class: 'hint', text: 'Reference only, not copied into the OPORD. ' + bits.join(' ') });
  }

  function renderOverview(p) {
    var m = week.meta;
    var rangeEl = h('div', { class: 'hint' });
    var warnEl = h('div');
    p.appendChild(h('div', { class: 'card' },
      h('h2', { text: 'Week setup' }),
      h('p', { class: 'hint', text: 'Enter the Training Week and the Monday date. Every event date, the CAO date and the OPORD date follow from it (CAO and OPORD dates can be overridden).' }),
      h('div', { class: 'grid' },
        textField('Semester (file name)', m, 'semester', { placeholder: 'S27' }),
        textField('Training Week number', m, 'trainingWeek', { placeholder: 'e.g. 2', onInput: function () { liveRefresh(); } }),
        textField('Monday date', m, 'mondayDate', { type: 'date', onInput: function () { liveRefresh(); scheduleColdSync(); } }),
        textField('Week label prefix', m, 'weekPrefix', { placeholder: 'Week', optional: true, note: 'Titles read "Week 2 - Monday PT"' })),
      rangeEl, warnEl,
      h('div', { class: 'grid' },
        dateAuto('CAO date', 'caoDate', 'caoDateAuto', function () { return M.caoDate(week); }),
        dateAuto('OPORD date (top right of page 1)', 'opordDate', 'opordDateAuto', function () { return M.opordDate(week); }))));
    function liveRefresh() { /* recompute derived labels */ }
    live(function () {
      var d = M.deriveDates(m.mondayDate);
      rangeEl.textContent = d ? ('Week: ' + M.weekRangeLabel(week) + '  |  Mon ' + M.formatShortDate(d.mon) + ', Tue ' + M.formatShortDate(d.tue) + ', Wed ' + M.formatShortDate(d.wed) + ', Thu ' + M.formatShortDate(d.thu)) : 'Pick the Monday date to see the week.';
      warnEl.innerHTML = '';
      if (d && !d.isMonday) warnEl.appendChild(h('div', { class: 'banner warn', text: 'That date is not a Monday. Event dates are counted from it, so double-check.' }));
    });

    var evCard = h('div', { class: 'card' }, h('h2', { text: 'Events in this OPORD' }),
      h('p', { class: 'hint', text: 'Turn off an event that is not happening this week (holiday, no BCL LLAB, etc). Its pages and its Weekly Hours row are removed from the Word file.' }));
    var row = h('div', { class: 'row' });
    M.eventIds(week).forEach(function (id) {
      var d = M.eventDef(id);
      var cb = h('input', { type: 'checkbox' });
      cb.checked = week.events[id].enabled;
      cb.addEventListener('change', function () { week.events[id].enabled = cb.checked; changed(); });
      row.appendChild(h('label', { class: 'check' }, cb, d.day + ' ' + d.name));
    });
    evCard.appendChild(row);
    p.appendChild(evCard);

    p.appendChild(weatherCard());

    p.appendChild(h('div', { class: 'card' },
      h('h2', { text: 'Weekly CONOPS and PT Plan' }),
      h('p', { class: 'hint', text: 'Upload every CONOPS and PT plan for this week (typically 2-3 CONOPS and 2 PT plans). Files are parsed in the browser and fill the matching OPORD events. Adding a file does not wipe earlier imports.' }),
      h('div', { class: 'grid' }, dropzone('conops', 'Weekly CONOPS'), dropzone('ptplan', 'Weekly PT Plan'))));
    p.appendChild(importListCard());
  }

  function dateAuto(label, key, autoKey, derived) {
    var m = week.meta;
    var auto = h('input', { type: 'checkbox' }); auto.checked = !!m[autoKey];
    var inp = h('input', { type: 'date', value: m[autoKey] ? derived() : m[key] });
    inp.disabled = !!m[autoKey];
    auto.addEventListener('change', function () {
      m[autoKey] = auto.checked;
      if (!auto.checked && !m[key]) m[key] = derived();
      inp.disabled = auto.checked; inp.value = auto.checked ? derived() : m[key]; changed();
    });
    inp.addEventListener('input', function () { m[key] = inp.value; changed(); });
    live(function () { if (m[autoKey]) inp.value = derived(); });
    return h('div', { class: 'field' }, h('label', { text: label }), inp, h('label', { class: 'check' }, auto, 'Set automatically from the Monday date'));
  }

  function weatherCard() {
    var paste = h('textarea', { rows: 5, placeholder: 'Open AccuWeather, select the 10-day list for Ames, copy it, and paste it here. Example lines: "Mon 1/25", "31\u00B0 /18\u00B0", "5%", "Mostly sunny", "Wind NW 8 mph"' });
    var status = h('div', { class: 'hint', text: weatherStatus });
    var src = h('span', { class: 'pill' });
    live(function () { src.textContent = 'Forecast source shown on the OPORD: ' + (week.meta.weatherSource || 'AccuWeather'); });
    function weekDates() {
      var d = M.deriveDates(week.meta.mondayDate);
      if (!d) return [];
      var dates = [d.mon, d.tue, d.wed, d.thu, d.sun];
      M.eventIds(week).forEach(function (id) {
        var iso = M.eventDate(week, id);
        if (iso && dates.indexOf(iso) < 0) dates.push(iso);
      });
      return dates;
    }
    function afterApply(r, label) {
      var names = r.applied.map(function (id) { return M.eventDef(id).tab; });
      weatherStatus = label + ': filled ' + (names.length ? names.join(', ') : 'nothing') + (r.missing.length ? '. No forecast yet for: ' + r.missing.map(function (id) { return M.eventDef(id).tab; }).join(', ') : '.');
      status.textContent = weatherStatus;
      changed();
    }
    var auto = h('button', { type: 'button', class: 'btn btn-primary', text: 'Auto-Fill Live Ames Forecast', onclick: function () {
      var dates = weekDates();
      if (!dates.length) { status.textContent = 'Enter the Monday date first.'; return; }
      auto.disabled = true; status.textContent = 'Fetching the Ames forecast...';
      W.fetchAmesForecast({ dates: dates }).then(function (res) {
        var r = W.applyForecast(week, res.byDate, res.source);
        return W.fetchAmesHourly({}).then(function (hourly) {
          var hr = W.applyHourlyForecast(week, hourly.byHour, hourly.source);
          C.syncWeek(week);
          var extra = res.errors.concat(hourly.errors).length ? ' (' + res.errors.concat(hourly.errors).join('; ') + ')' : '';
          var hourNote = hr.applied.length ? ' Start-hour feels-like filled for ' + hr.applied.length + ' event(s) from ' + (hourly.source || 'no hourly source') + '.' : ' Start-hour feels-like was not available; enter it on each event.';
          afterApply(r, 'Live forecast from ' + (res.source || 'no source') + extra + hourNote);
          renderPanel();
        });
      }).catch(function (e) { status.textContent = 'Could not fetch the forecast: ' + e.message; })
        .then(function () { auto.disabled = false; });
    } });
    var parse = h('button', { type: 'button', class: 'btn', text: 'Fill from pasted AccuWeather', onclick: function () {
      var dates = weekDates();
      if (!dates.length) { status.textContent = 'Enter the Monday date first.'; return; }
      var res = W.parseAccuWeatherPaste(paste.value, dates);
      if (!Object.keys(res.byDate).length) { status.textContent = 'I could not find any day headings like "Mon 1/25" in that text. Paste the AccuWeather daily list again.'; return; }
      var r = W.applyForecast(week, res.byDate, 'AccuWeather');
      C.syncWeek(week);
      afterApply(r, 'AccuWeather paste. Daily paste has no start-hour feels-like; enter it on each event if the hourly forecast is unavailable.');
      renderPanel();
    } });
    return h('div', { class: 'card' },
      h('h2', { text: 'Weather (Ames, IA)' }),
      h('p', { class: 'hint', text: W.ACCUWEATHER_NOTE }),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: W.ACCUWEATHER_URL, target: '_blank', rel: 'noopener', text: 'Open AccuWeather (Ames, IA)' }), auto, src),
      h('div', { class: 'field', style: 'margin-top:10px' }, h('label', { text: 'Paste from AccuWeather' }), paste),
      h('div', { class: 'row', style: 'margin-top:8px' }, parse),
      status);
  }

  /* ---------------- event editor ---------------- */
  function renderEvent(p, id) {
    var def = M.eventDef(id), ev = week.events[id];
    var title = h('div', { class: 'preview' }), dt = h('div', { class: 'hint' });
    live(function () {
      var tp = M.eventTitleParts(week, id, false);
      title.textContent = tp.text;
      var t = M.effectiveTimes(ev), d = M.formatDate(M.eventDate(week, id));
      dt.textContent = (d || 'Set the Monday date on Overview') + (t ? '  |  ' + t.start + '-' + t.end + ' (' + M.hoursStr(t.minutes) + ' h' + (t.source === 'rows' ? ', from Execution rows' : '') + ')' : '  |  add Execution times or start/stop below');
    });
    var enable = h('input', { type: 'checkbox' }); enable.checked = ev.enabled;
    enable.addEventListener('change', function () { ev.enabled = enable.checked; changed(); renderPanel(); });
    p.appendChild(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('h2', { text: def.day + ' ' + def.name }), h('label', { class: 'check' }, enable, 'Include in this OPORD')),
      title, dt));
    if (!ev.enabled) { p.appendChild(h('div', { class: 'banner info', text: 'This event is turned off, so it is left out of the Word file and the weekly hours.' })); return; }

    var mission = h('div', { class: 'card' }, h('h2', { text: '1. Mission' }), h('div', { class: 'grid' }));
    var g = mission.lastChild;
    if (def.hasTopic) g.appendChild(textField('LLAB topic', ev, 'topic', { placeholder: 'e.g. the lesson name' }));
    else if (def.kind === 'PT') g.appendChild(textField('PT topic (optional)', ev, 'topic', { optional: true, placeholder: 'e.g. the workout name' }));
    g.appendChild(textField('UOD (uniform)', ev, 'uod', { placeholder: def.kind === 'PT' ? 'PTG' : 'Warrior', onInput: scheduleColdSync }));
    g.appendChild(textField('Main location', ev, 'location', { placeholder: 'Building / room', onInput: scheduleColdSync }));
    g.appendChild(textField('Start (optional)', ev, 'start', { optional: true, placeholder: 'auto from rows', note: 'HHMM, e.g. 0605', onInput: scheduleColdSync }));
    g.appendChild(textField('Stop (optional)', ev, 'end', { optional: true, placeholder: 'auto from rows', note: 'HHMM, e.g. 0725' }));
    p.appendChild(mission);

    p.appendChild(execCard(def, ev));
    p.appendChild(adminCard(def, ev));
    p.appendChild(riskCard(def, id, ev));
  }

  function moveRow(arr, i, d) { var j = i + d; if (j < 0 || j >= arr.length) return; var t = arr[i]; arr[i] = arr[j]; arr[j] = t; }

  function execCard(def, ev) {
    var card = h('div', { class: 'card' }, h('h2', { text: '2. Execution' }),
      h('p', { class: 'hint', text: 'One row per activity. Times as 0605-0610; they drive the event start/stop and the weekly hours.' }));
    var tbody = h('tbody');
    var cols = [['cadets', 'Cadets'], ['activity', 'Activity'], ['location', 'Location'], ['time', 'Time'], ['opr', 'OPR']];
    ev.exec.forEach(function (r, i) {
      var tr = h('tr');
      cols.forEach(function (c) { tr.appendChild(h('td', null, bindInput(h('input', { type: 'text', value: r[c[0]] || '', placeholder: c[1] }), r, c[0], c[0] === 'time' ? { onInput: scheduleColdSync } : null))); });
      tr.appendChild(h('td', { class: 'act' },
        h('button', { type: 'button', class: 'btn btn-small', title: 'Move up', text: '\u2191', onclick: function () { moveRow(ev.exec, i, -1); changed(); renderPanel(); } }), ' ',
        h('button', { type: 'button', class: 'btn btn-small', title: 'Move down', text: '\u2193', onclick: function () { moveRow(ev.exec, i, 1); changed(); renderPanel(); } }), ' ',
        h('button', { type: 'button', class: 'btn btn-small', title: 'Duplicate', text: '\u29C9', onclick: function () { ev.exec.splice(i + 1, 0, M.clone(r)); changed(); renderPanel(); } }), ' ',
        h('button', { type: 'button', class: 'btn btn-small btn-danger', title: 'Delete row', text: '\u2715', onclick: function () { ev.exec.splice(i, 1); changed(); renderPanel(); } })));
      tbody.appendChild(tr);
    });
    card.appendChild(h('div', { class: 'tablewrap' }, h('table', { class: 'edit' },
      h('thead', null, h('tr', null, cols.map(function (c) { return h('th', { text: c[1] }); }), h('th'))), tbody)));
    var paste = h('textarea', { rows: 4, placeholder: 'Paste rows copied from Excel or a Word table: Cadets, Activity, Location, Time, OPR (tab-separated). 4 columns = Activity, Location, Time, OPR.' });
    paste.style.display = 'none';
    var pasteBtn = h('button', { type: 'button', class: 'btn', text: 'Paste rows...', onclick: function () { paste.style.display = paste.style.display === 'none' ? '' : 'none'; } });
    var addPasted = h('button', { type: 'button', class: 'btn', text: 'Add pasted rows', onclick: function () {
      var n = 0;
      paste.value.split(/\r?\n/).forEach(function (line) {
        if (!line.trim()) return;
        var c = line.split('\t').map(function (x) { return x.trim(); });
        if (/^cadets?$/i.test(c[0]) && /activity/i.test(c[1] || '')) return;
        if (c.length >= 5) ev.exec.push(M.execRow(c[0], c[1], c[2], c[3], c[4]));
        else if (c.length === 4) ev.exec.push(M.execRow(def.defaultCadets, c[0], c[1], c[2], c[3]));
        else return;
        n++;
      });
      toast(n ? 'Added ' + n + ' row(s).' : 'No tab-separated rows found.');
      if (n) { changed(); renderPanel(); }
    } });
    addPasted.style.display = 'none';
    pasteBtn.addEventListener('click', function () { addPasted.style.display = paste.style.display; });
    card.appendChild(h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { type: 'button', class: 'btn', text: '+ Add row', onclick: function () { ev.exec.push(M.execRow(def.defaultCadets)); changed(); renderPanel(); } }),
      pasteBtn, addPasted,
      h('button', { type: 'button', class: 'btn btn-ghost', text: 'Load standard skeleton', onclick: function () {
        if (ev.exec.length && !confirm('Replace the current Execution rows with the standard skeleton?')) return;
        ev.exec = M.skeletonRows(def); changed(); renderPanel(); } })));
    card.appendChild(paste);
    return card;
  }

  function adminCard(def, ev) {
    var wx = ev.weather;
    var card = h('div', { class: 'card' }, h('h2', { text: '3. Admin' }), h('h3', { text: 'a. Objectives' }));
    card.appendChild(h('div', { class: 'grid' },
      textField('GMC objectives', ev.objectives, 'gmc', { placeholder: 'e.g. 1.3, 3.1 (or N/A)' }),
      textField('POC objectives', ev.objectives, 'poc', { placeholder: 'e.g. 1.3, 1.4' }),
      def.kind === 'LLAB' ? textField('Evaluator (optional)', ev.objectives, 'evaluator', { optional: true, placeholder: 'e.g. C/Maj Name' }) : null));
    card.appendChild(areaField('Extra objective text (optional, one paragraph per line)', ev.objectives, 'notes', { optional: true, rows: 3 }));
    card.appendChild(h('h3', { text: 'b. Weather' }));
    card.appendChild(h('div', { class: 'grid' },
      selectField('Event will be conducted', ev, 'conducted', ['Indoors', 'Outdoors', 'Indoors/Outdoors'], { onInput: function () { C.syncWeek(week); renderPanel(); } }),
      textField('Conditions', wx, 'conditions', { placeholder: 'Mostly Sunny' }),
      textField('High', wx, 'high', { placeholder: '48' }),
      textField('Low', wx, 'low', { placeholder: '29' }),
      textField('Precip', wx, 'precip', { placeholder: '11' }),
      textField('Winds', wx, 'winds', { placeholder: 'NNW 6 mph' })));
    card.appendChild(h('p', { class: 'hint', text: 'Cold weather gear uses only the feels-like temperature at this event\'s start hour. The daily high and low are never used for that decision.' }));
    card.appendChild(h('div', { class: 'grid' },
      textField('Temperature at start', wx, 'tempAtStart', { optional: true, placeholder: '25', onInput: function () { wx.tempManual = true; scheduleColdSync(); } }),
      textField('Wind at start', wx, 'windAtStart', { optional: true, placeholder: 'S 4 mph', onInput: function () { wx.windManual = true; scheduleColdSync(); } }),
      textField('Feels like at start', wx, 'feelsLike', { placeholder: '18', note: 'Start-hour feels-like, \u00B0F', onInput: function () { wx.feelsManual = true; scheduleColdSync(); } })));
    var coldBanner = h('div', { class: 'banner info' });
    live(function () {
      C.syncEvent(week, def.id);
      var st = ev.coldStatus || {};
      coldBanner.className = 'banner ' + (st.unknown || st.tier === 'below20' || st.tier === 'below0' ? 'warn' : 'info');
      coldBanner.textContent = C.statusText(ev);
    });
    card.appendChild(coldBanner);
    card.appendChild(areaField('Impact plan', ev, 'impactPlan', { rows: 10, onInput: scheduleColdSync }));
    card.appendChild(h('p', { class: 'hint', text: 'Tip: use the Weather box on the Overview tab to fill daily values and, when the hourly forecast is available, the start-hour temperature, wind, and feels-like. You can override the start-hour fields by hand.' }));
    return card;
  }

  function riskCard(def, id, ev) {
    var card = h('div', { class: 'card' }, h('h2', { text: 'c. Risk Management' }),
      h('p', { class: 'hint', text: 'Assessment is calculated from Severity and Probability with the DAFI 90-802 matrix. Add standard hazards in one click with the presets.' }));
    var presetSel = h('select', null, M.RISK_PRESETS.map(function (pr) { return h('option', { value: pr.id, text: pr.name + ' (' + pr.rows.length + ')' }); }));
    var hazards = M.allPresetHazards();
    var oneSel = h('select', null, hazards.map(function (x, i) { return h('option', { value: String(i), text: x.row.hazard + '  [' + x.presetName + ']' }); }));
    card.appendChild(h('div', { class: 'row' },
      h('span', { class: 'lbl', text: 'Preset group' }), presetSel,
      h('button', { type: 'button', class: 'btn', text: 'Add group', onclick: function () { var n = M.addPresetToEvent(ev, presetSel.value, 'user'); toast(n ? 'Added ' + n + ' risk row(s).' : 'Those hazards are already on this event.'); changed(); renderPanel(); } })));
    card.appendChild(h('div', { class: 'row', style: 'margin:8px 0' },
      h('span', { class: 'lbl', text: 'Single hazard' }), oneSel,
      h('button', { type: 'button', class: 'btn', text: 'Add hazard', onclick: function () { var row = M.clone(hazards[+oneSel.value].row); row.origin = 'user'; ev.risk.push(row); changed(); renderPanel(); } }),
      h('button', { type: 'button', class: 'btn', text: '+ Blank row', onclick: function () { var row = M.riskRow('', '', '', '', 'Low', ''); row.origin = 'user'; ev.risk.push(row); changed(); renderPanel(); } })));
    var tbody = h('tbody');
    ev.risk.forEach(function (r, i) {
      var assess = h('td', { class: 'assess' });
      assess.setAttribute('data-label', 'Assessment');
      function upd() { var a = (r.severity && r.prob) ? M.riskAssess(r.severity, r.prob) : ''; assess.innerHTML = ''; if (a) assess.appendChild(h('span', { class: 'pill ' + a.split(' ')[0], text: a })); }
      liveFns.push(upd); upd();
      var tr = h('tr', null,
        h('td', { class: 'risk-hazard', 'data-label': 'Hazard / Causes', style: 'min-width:180px' }, bindInput(h('textarea', { rows: 2, text: r.hazard || '' }), r, 'hazard', { onInput: function () { r.origin = 'user'; } })),
        h('td', { class: 'risk-sev', 'data-label': 'Severity' }, selectField('', r, 'severity', [''].concat(M.SEVERITIES), { bare: true })),
        h('td', { class: 'risk-prob', 'data-label': 'Prob' }, selectField('', r, 'prob', [''].concat(M.PROBABILITIES), { bare: true })),
        assess,
        h('td', { class: 'risk-control', 'data-label': 'Mitigation Measure', style: 'min-width:200px' }, bindInput(h('textarea', { rows: 2, text: r.control || '' }), r, 'control')),
        h('td', { class: 'risk-resid', 'data-label': 'New Assessment' }, selectField('', r, 'residual', [''].concat(M.RISK_LEVELS), { bare: true })),
        h('td', { class: 'risk-method', 'data-label': 'Method', style: 'min-width:200px' }, bindInput(h('textarea', { rows: 2, text: r.method || '' }), r, 'method')),
        h('td', { class: 'act' },
          h('button', { type: 'button', class: 'btn btn-small', text: '\u2191', onclick: function () { moveRow(ev.risk, i, -1); changed(); renderPanel(); } }), ' ',
          h('button', { type: 'button', class: 'btn btn-small', text: '\u2193', onclick: function () { moveRow(ev.risk, i, 1); changed(); renderPanel(); } }), ' ',
          h('button', { type: 'button', class: 'btn btn-small btn-danger', text: '\u2715', onclick: function () {
            var gone = ev.risk[i];
            if (gone && gone.hazard) { ev.riskDismissed = ev.riskDismissed || []; if (ev.riskDismissed.indexOf(gone.hazard) < 0) ev.riskDismissed.push(gone.hazard); }
            ev.risk.splice(i, 1); changed(); renderPanel();
          } })));
      tr.querySelectorAll('textarea').forEach(function (t) { t.classList.toggle('empty', !t.value.trim()); });
      tbody.appendChild(tr);
    });
    card.appendChild(h('div', { class: 'tablewrap' }, h('table', { class: 'edit risk' },
      h('thead', null, h('tr', null, ['Hazard / Causes', 'Severity', 'Prob', 'Assessment', 'Mitigation Measure', 'New Assessment', 'Method', ''].map(function (t) { return h('th', { text: t }); }))), tbody)));
    var overall = h('div', { class: 'row', style: 'margin-top:10px' });
    live(function () {
      var o = M.overallRisk(ev);
      overall.innerHTML = '';
      overall.appendChild(h('span', { class: 'lbl', text: 'Overall' }));
      overall.appendChild(h('span', { class: 'pill ' + (o.before || '').split(' ')[0], text: o.before || '-' }));
      overall.appendChild(h('span', { class: 'lbl', text: 'After controls' }));
      overall.appendChild(h('span', { class: 'pill ' + (o.after || '').split(' ')[0], text: o.after || '-' }));
      overall.appendChild(h('span', { class: 'hint', text: o.needsDetCc ? 'Medium or higher after controls: Det/CC approval and initials are required.' : (o.after ? 'Det/CC initials: N/A' : '') }));
    });
    card.appendChild(overall);
    return card;
  }

  /* ---------------- hours & routing ---------------- */
  function renderHours(p) {
    var tbody = h('tbody'), totalEl = h('div', { class: 'banner' }), fname = h('code');
    live(function () {
      var hr = M.computeHours(week);
      tbody.innerHTML = '';
      hr.rows.forEach(function (r) { tbody.appendChild(h('tr', null, h('td', { text: r.day }), h('td', { text: r.event }), h('td', { text: r.time || '(add times)' }), h('td', { text: r.hours || '-' }))); });
      totalEl.className = 'banner ' + (hr.over8 ? 'bad' : (hr.over6 ? 'warn' : 'ok'));
      totalEl.textContent = 'Total for a cadet this week: ' + hr.totalHours + ' hours' + (hr.over8 ? ' - OVER the 8.0 maximum' : (hr.over6 ? ' - over 6.0: Det/CC approval needed before the first event' : ''));
      fname.textContent = M.fileName(week);
    });
    p.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Weekly mandatory SPMT hours' }),
      h('p', { class: 'hint', text: 'Calculated from each event\u2019s start/stop (or its timed Execution rows). Thursday counts the longer of BC / BCL LLAB because a cadet attends one. 6 hours a week standard; the Det/CC approves more, never over 8.' }),
      h('div', { class: 'tablewrap' }, h('table', { class: 'edit' }, h('thead', null, h('tr', null, ['Day', 'Event', 'Time', 'Hours'].map(function (t) { return h('th', { text: t }); }))), tbody)),
      totalEl,
      h('div', { class: 'field', style: 'margin-top:10px' }, h('label', { text: 'Det/CC justification (only needed over 6.0 hours)' }),
        bindInput(h('input', { type: 'text', value: week.routing.detCcJustification || '' }), week.routing, 'detCcJustification', { optional: true }))));

    var chk = week.routing.checklist;
    function cb(label, key) { var c = h('input', { type: 'checkbox' }); c.checked = !!chk[key]; c.addEventListener('change', function () { chk[key] = c.checked; changed(); }); return h('label', { class: 'check' }, c, label); }
    p.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Routing' }),
      h('p', { class: 'hint', text: 'Page 4 of the OPORD (4. Approval) is left blank for signatures. This checklist is only for your own tracking and is saved with the draft.' }),
      h('div', { class: 'row' }, cb('A5/DT reviewed', 'a5dt'), cb('OFC approval', 'ofc'), cb('Det/CC approval (if required)', 'detCc')),
      h('div', { class: 'grid', style: 'margin-top:10px' },
        textField('A5/DT reviewer (notes only)', week.routing, 'a5dtReviewer', { optional: true }),
        textField('OFC reviewer (notes only)', week.routing, 'ofcReviewer', { optional: true })),
      areaField('Routing notes (not printed)', week.routing, 'notes', { optional: true, rows: 3 })));

    p.appendChild(h('div', { class: 'card' }, h('h2', { text: 'Download' }),
      h('p', { class: 'hint' }, 'File name: ', fname),
      h('button', { type: 'button', class: 'btn btn-primary btn-big', text: 'Download OPORD (.docx)', onclick: download })));
  }

  /* ---------------- download / drafts ---------------- */
  function download() {
    var v = M.validate(week);
    if (v.errors.length) { toast(v.errors[0], 7000); return; }
    D.buildDocx(week).then(function (res) {
      var blob = new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      var a = h('a', { href: URL.createObjectURL(blob), download: res.filename });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      toast(res.filename + ' downloaded.' + (res.unfilled ? ' ' + res.unfilled + ' unfilled field(s) are highlighted yellow in the document.' : ' Every field is filled.'), 7000);
    }).catch(function (e) { toast('Could not build the document: ' + e.message, 9000); });
  }
  function downloadText(name, text, type) {
    var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function setWeek(w, msg) { week = w; importedDocs = []; lastImportedEvents = []; activeTab = 'overview'; changed(); renderTabs(); renderPanel(); if (msg) toast(msg); }

  function wire() {
    if (!$('btn-download') || !$('btn-sample') || !$('btn-new') || !$('btn-save') || !$('btn-load') || !$('file-draft') || !$('btn-theme')) return false;
    $('btn-download').addEventListener('click', download);
    $('btn-sample').addEventListener('click', function () {
      if (!confirm('Replace the current draft with the synthetic Demo Week? (Your current draft stays in Save Draft if you saved it.)')) return;
      setWeek(I.loadSampleWeek(), 'Demo week loaded (placeholder names only).');
    });
    $('btn-new').addEventListener('click', function () { if (confirm('Start a new blank week? Unsaved changes in this draft will be lost.')) setWeek(M.createEmptyWeek(), 'New blank week.'); });
    $('btn-save').addEventListener('click', function () {
      var tw = String(week.meta.trainingWeek || 'X').replace(/[^A-Za-z0-9]+/g, '');
      downloadText((week.meta.semester || 'S27') + '_TW' + tw + '_OPORD_draft.json', I.saveDraftText(week), 'application/json');
      toast('Draft saved to your downloads.');
    });
    $('btn-load').addEventListener('click', function () { $('file-draft').click(); });
    $('file-draft').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (t) { setWeek(I.loadDraftText(t), 'Draft loaded: ' + f.name); }).catch(function (err) { toast(err.message, 7000); });
      e.target.value = '';
    });
    $('btn-theme').addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme');
      var dark = cur ? cur === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
      var next = dark ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('det250-opord-generator:theme', next); } catch (e) { /* ignore */ }
    });
    try { var th = localStorage.getItem('det250-opord-generator:theme'); if (th) document.documentElement.setAttribute('data-theme', th); } catch (e) { /* ignore */ }
    return true;
  }

  /* ---------------- start ---------------- */
  try {
    var saved = autosave.load();
    week = saved ? M.normalizeWeek(saved.week) : M.createEmptyWeek();
    C.syncWeek(week);
    importedDocs = saved && Array.isArray(saved.imports) ? saved.imports : [];
    lastImportedEvents = importedDocs.map(function (d) { return d.assignedTo; }).filter(Boolean);
    restoredAt = saved ? saved.savedAt : null;
    if (!wire()) return;
    renderTabs();
    renderPanel();
    var foot = document.querySelector('.foot');
    if (foot) {
      var statePill = h('div', { class: 'hint', id: 'save-state', text: restoredAt ? 'Restored your autosaved draft from ' + new Date(restoredAt).toLocaleString() : 'New draft - autosaves in this browser.' });
      foot.insertBefore(statePill, foot.firstChild);
    }
    window.OPORD_APP = { getWeek: function () { return week; }, getImports: function () { return importedDocs; } };
  } catch (e) { /* keep the static OPORD page visible */ }
})();
