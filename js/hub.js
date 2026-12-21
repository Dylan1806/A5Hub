/* A5 Hub: live Ames clock + LLAB schedule quick link (stored only in this browser). */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.A5Hub = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () { api.init(document, root.localStorage); });
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KEY = 'a5hub.llabScheduleUrl';
  var TZ = 'America/Chicago';

  /** Returns the normalized URL when it is a valid http(s) link, else null. */
  function validateUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!/^https?:\/\//i.test(s)) return null;
    try { var u = new URL(s); return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u.href : null; } catch (e) { return null; }
  }

  function readStored(storage) {
    try { return validateUrl(storage && storage.getItem(KEY)); } catch (e) { return null; }
  }

  function formatClock(date) {
    var t = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date).replace(/^24:/, '00:');
    var d = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(date).replace(/,/g, '').toUpperCase();
    var z = (new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'short' }).formatToParts(date).find(function (p) { return p.type === 'timeZoneName'; }) || {}).value || 'CT';
    return { time: t + ' ' + z.replace(/^C([SD])T$/, 'C$1T'), date: d };
  }

  function init(doc, storage) {
    var $ = function (id) { return doc.getElementById(id); };
    var clock = $('clock'), dateEl = $('date');
    function tick() {
      var now = new Date(), f = formatClock(now);
      clock.textContent = f.time; dateEl.textContent = f.date; clock.setAttribute('datetime', now.toISOString());
    }
    tick(); setInterval(tick, 1000);

    var card = $('card-llab'), view = $('llab-view'), form = $('llab-form'), input = $('llab-url'), err = $('llab-error');
    var setBtn = $('llab-set'), openBtn = $('llab-open'), editBtn = $('llab-edit'), clearBtn = $('llab-clear'), cancelBtn = $('llab-cancel');
    var chip = $('llab-chip'), msg = $('llab-msg');

    function render() {
      var url = readStored(storage);
      card.dataset.state = url ? 'set' : 'empty';
      setBtn.hidden = !!url; openBtn.hidden = !url; editBtn.hidden = !url;
      if (url) { openBtn.href = url; chip.textContent = 'LINK SAVED'; msg.textContent = 'Opens in a new tab.'; }
      else { openBtn.removeAttribute('href'); chip.textContent = 'LINK PENDING'; msg.textContent = 'Link pending. Add the schedule link once it is shared.'; }
    }
    function openEditor() {
      var url = readStored(storage);
      input.value = url || ''; err.hidden = true; clearBtn.hidden = !url;
      view.hidden = true; form.hidden = false; input.focus();
    }
    function closeEditor() { form.hidden = true; view.hidden = false; err.hidden = true; }

    setBtn.addEventListener('click', openEditor);
    editBtn.addEventListener('click', openEditor);
    cancelBtn.addEventListener('click', function () { closeEditor(); render(); });
    clearBtn.addEventListener('click', function () { try { storage.removeItem(KEY); } catch (e) {} closeEditor(); render(); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ok = validateUrl(input.value);
      if (!ok) { err.hidden = false; input.focus(); return; }
      try { storage.setItem(KEY, ok); } catch (e) { err.textContent = 'Could not save in this browser (storage blocked).'; err.hidden = false; return; }
      closeEditor(); render();
    });
    // The whole card opens the saved link, except clicks on its own controls.
    card.addEventListener('click', function (ev) {
      var url = readStored(storage);
      if (!url || !form.hidden || ev.target.closest('button, a, input, form')) return;
      window.open(url, '_blank', 'noopener,noreferrer');
    });
    render();
  }

  return { KEY: KEY, validateUrl: validateUrl, readStored: readStored, formatClock: formatClock, init: init };
});
