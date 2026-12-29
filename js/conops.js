// Weekly CONOPS list. Add a week by appending one object to data/conops.json:
// {"week": 1, "title": "TW 1 CONOPS", "url": "https://..."}
var CONOPS_FOLDER_URL = 'https://iowastate.sharepoint.com/:f:/r/sites/Detachment250-POCChat/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FDetachment250%2DPOCChat%2FShared%20Documents%2FPOC%20Chat%20%28Active%29%2FA5%20Directorate%2FWeekly%20CONOPS&p=true&share=cgpPkfiw4On1Rqshfs%2DlqlVpEgUD3IPZ3c8CiKnKYYmWJqaRug';

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.A5Conops = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () { api.boot(document); });
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function safeUrl(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim();
    if (/^https?:[/][/]/i.test(s)) {
      try {
        var u = new URL(s);
        return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? s : null;
      } catch (e) { return null; }
    }
    return null;
  }

  function weekNumber(value) {
    var n = typeof value === 'number' ? value : Number(value);
    return Number.isInteger(n) && n > 0 ? n : null;
  }

  function labelFor(entry) {
    var title = typeof entry.title === 'string' ? entry.title.trim() : '';
    return title || ('TW ' + entry.week + ' CONOPS');
  }

  function normalizeEntries(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var item = raw[i];
      if (!item || typeof item !== 'object') continue;
      var week = weekNumber(item.week);
      var url = safeUrl(item.url);
      if (!week || !url) continue;
      out.push({ week: week, title: labelFor({ week: week, title: item.title }), url: url });
    }
    return out;
  }

  function sortWeeks(entries) {
    return normalizeEntries(entries).sort(function (a, b) { return b.week - a.week; });
  }

  function splitWeeks(entries) {
    var sorted = sortWeeks(entries);
    return {
      current: sorted[0] || null,
      earlier: sorted.slice(1),
      empty: sorted.length === 0
    };
  }

  function dataUrl(doc) {
    var path = (doc.location && doc.location.pathname) || '';
    return /\/weekly-conops(\/|$)/.test(path) ? '../data/conops.json' : './data/conops.json';
  }

  function loadEntries(doc) {
    if (typeof fetch !== 'function') return Promise.resolve([]);
    return fetch(dataUrl(doc), { cache: 'no-store' }).then(function (res) {
      if (!res.ok) return [];
      return res.json();
    }).then(function (raw) {
      return sortWeeks(raw);
    }).catch(function () { return []; });
  }

  function el(doc, tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function renderPage(doc, entries) {
    var plan = splitWeeks(entries);
    var currentHost = doc.getElementById('conops-current');
    var earlierHost = doc.getElementById('conops-earlier');
    var emptyHost = doc.getElementById('conops-empty');
    if (!currentHost || !earlierHost || !emptyHost) return plan;

    currentHost.textContent = '';
    earlierHost.textContent = '';

    if (plan.empty) {
      emptyHost.hidden = false;
      earlierHost.hidden = true;
      return plan;
    }

    emptyHost.hidden = true;
    var current = el(doc, 'a', 'conops-current');
    current.href = plan.current.url;
    current.target = '_blank';
    current.rel = 'noopener noreferrer';
    current.appendChild(el(doc, 'span', 'conops-current-title', 'This week: ' + plan.current.title));
    current.appendChild(el(doc, 'span', 'sr-only', ' (opens in a new tab)'));
    currentHost.appendChild(current);

    if (!plan.earlier.length) {
      earlierHost.hidden = true;
      return plan;
    }

    earlierHost.hidden = false;
    earlierHost.appendChild(el(doc, 'h2', 'section-title', 'Earlier weeks'));
    var list = el(doc, 'div', 'conops-list');
    plan.earlier.forEach(function (item) {
      var row = el(doc, 'a', 'conops-week');
      row.href = item.url;
      row.target = '_blank';
      row.rel = 'noopener noreferrer';
      row.appendChild(el(doc, 'span', 'conops-week-title', item.title));
      row.appendChild(el(doc, 'span', 'sr-only', ' (opens in a new tab)'));
      list.appendChild(row);
    });
    earlierHost.appendChild(list);
    return plan;
  }

  function decorateHomepageCard(doc, entries) {
    var card = doc.getElementById('card-weeklyConops');
    if (!card) return;
    var desc = card.querySelector('.description');
    var plan = splitWeeks(entries);
    if (!desc) return;
    desc.textContent = plan.current ? plan.current.title : 'No CONOPS posted yet';
  }

  function boot(doc) {
    var folder = doc.getElementById('conops-folder');
    if (folder) {
      folder.href = CONOPS_FOLDER_URL;
      folder.target = '_blank';
      folder.rel = 'noopener noreferrer';
    }
    if (!doc.getElementById('conops-current')) return;
    loadEntries(doc).then(function (entries) { renderPage(doc, entries); });
  }

  function bootHome(doc) {
    if (!doc.getElementById('card-weeklyConops')) return;
    loadEntries(doc).then(function (entries) { decorateHomepageCard(doc, entries); });
  }

  return {
    folderUrl: CONOPS_FOLDER_URL,
    safeUrl: safeUrl,
    normalizeEntries: normalizeEntries,
    sortWeeks: sortWeeks,
    splitWeeks: splitWeeks,
    loadEntries: loadEntries,
    renderPage: renderPage,
    decorateHomepageCard: decorateHomepageCard,
    boot: boot,
    bootHome: bootHome
  };
});
