// Weekly CONOPS schedule. Edit data/conops.json to change weeks, dates, LLAB names, or folder URLs.
var CONOPS_FOLDER_URL = 'https://iowastate.sharepoint.com/:f:/r/sites/Detachment250-POCChat/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FDetachment250%2DPOCChat%2FShared%20Documents%2FPOC%20Chat%20%28Active%29%2FA5%20Directorate%2FWeekly%20CONOPS&p=true&share=cgpPkfiw4On1Rqshfs%2DlqlVpEgUD3IPZ3c8CiKnKYYmWJqaRug';
var CONOPS_TZ = 'America/Chicago';

(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.A5Conops = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () {
    try { api.boot(document); } catch (e) { /* keep the static page visible if a node is missing */ }
  });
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

  function parseYmd(raw) {
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    var p = raw.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    if (dt.getUTCFullYear() !== p[0] || dt.getUTCMonth() !== p[1] - 1 || dt.getUTCDate() !== p[2]) return null;
    return raw;
  }

  function ymdUtc(ymd) {
    var p = ymd.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  }

  function addDays(ymd, days) {
    var dt = ymdUtc(ymd);
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  }

  function mondayOnOrBefore(ymd) {
    var day = ymdUtc(ymd).getUTCDay();
    return addDays(ymd, day === 0 ? -6 : 1 - day);
  }

  function sundayOnOrAfter(ymd) {
    var day = ymdUtc(ymd).getUTCDay();
    return addDays(ymd, day === 0 ? 0 : 7 - day);
  }

  function chicagoToday(now) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: CONOPS_TZ, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(now || new Date());
  }

  function dateOverride(doc) {
    try {
      var search = (doc && doc.location && doc.location.search) || '';
      return parseYmd(new URLSearchParams(search).get('date'));
    } catch (e) { return null; }
  }

  function resolveToday(doc, now) {
    return dateOverride(doc) || chicagoToday(now);
  }

  function labelFor(entry) {
    var title = typeof entry.title === 'string' ? entry.title.trim() : '';
    return title || ('TW ' + entry.week + ' CONOPS');
  }

  function llabsOf(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(function (line) { return String(line == null ? '' : line).trim(); }).filter(Boolean);
  }

  function splitLlab(line) {
    var m = /^([A-Za-z]{3}):\s*(.*)$/.exec(line);
    return m ? { day: m[1], name: m[2] } : { day: '', name: line };
  }

  function formatRange(start, end) {
    function fmt(ymd) {
      return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(ymdUtc(ymd));
    }
    return fmt(start) + ' – ' + fmt(end);
  }

  function normalizeEntries(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var item = raw[i];
      if (!item || typeof item !== 'object') continue;
      var week = weekNumber(item.week);
      var url = safeUrl(item.url);
      var start = parseYmd(item.start);
      var end = parseYmd(item.end);
      if (!week || !url || !start || !end || start > end) continue;
      out.push({
        week: week,
        title: labelFor({ week: week, title: item.title }),
        start: start,
        end: end,
        llabs: llabsOf(item.llabs),
        url: url
      });
    }
    return out;
  }

  function sortWeeks(entries) {
    return normalizeEntries(entries).sort(function (a, b) { return a.week - b.week; });
  }

  function isCurrentWeek(today, entry) {
    if (today >= entry.start && today <= entry.end) return true;
    return today >= mondayOnOrBefore(entry.start) && today <= sundayOnOrAfter(entry.end);
  }

  function featureLabel(today, entry) {
    return (isCurrentWeek(today, entry) ? 'This week: TW ' : 'Up next: TW ') + entry.week;
  }

  function planForDate(entries, today) {
    var weeks = sortWeeks(entries);
    if (!weeks.length) return { empty: true, today: today, featured: null, weeks: [], others: [], label: '' };
    var featured = null;
    for (var i = 0; i < weeks.length; i++) {
      if (weeks[i].end >= today) { featured = weeks[i]; break; }
    }
    if (!featured) featured = weeks[weeks.length - 1];
    return {
      empty: false,
      today: today,
      featured: featured,
      weeks: weeks,
      others: weeks.filter(function (week) { return week.week !== featured.week; }),
      label: featureLabel(today, featured),
      current: isCurrentWeek(today, featured)
    };
  }

  function homepageSummary(plan) {
    if (!plan.featured) return 'No CONOPS posted yet';
    var first = plan.featured.llabs[0];
    return first ? plan.label + ' · ' + first : plan.label;
  }

  function dataUrl(doc) {
    var path = (doc && doc.location && doc.location.pathname) || '';
    return /\/weekly-conops(\/|$)/.test(path) ? '../data/conops.json' : './data/conops.json';
  }

  function assetVersion(doc) {
    try {
      var meta = doc && typeof doc.querySelector === 'function' ? doc.querySelector('meta[name="asset-version"]') : null;
      var value = meta && (meta.getAttribute('content') || meta.content);
      return value ? String(value).trim() : '';
    } catch (e) { return ''; }
  }

  function withVersion(url, doc) {
    var version = assetVersion(doc);
    if (!version) return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(version);
  }

  function loadEntries(doc) {
    if (typeof fetch !== 'function') return Promise.resolve([]);
    return fetch(withVersion(dataUrl(doc), doc), { cache: 'no-cache' }).then(function (res) {
      if (!res || !res.ok) return [];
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

  function addLlabList(doc, parent, llabs) {
    var list = el(doc, 'ul', 'conops-llabs');
    llabs.forEach(function (line) {
      var parts = splitLlab(line);
      var item = el(doc, 'li', 'conops-llab');
      if (parts.day) item.appendChild(el(doc, 'span', 'conops-day', parts.day));
      item.appendChild(el(doc, 'span', 'conops-llab-name', parts.name || line));
      list.appendChild(item);
    });
    parent.appendChild(list);
  }

  function renderPage(doc, entries, today) {
    var plan = planForDate(entries, today || resolveToday(doc));
    if (!doc || typeof doc.getElementById !== 'function') return plan;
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
    var featured = plan.featured;
    var current = el(doc, 'a', 'conops-current');
    current.href = featured.url;
    current.target = '_blank';
    current.rel = 'noopener noreferrer';
    current.appendChild(el(doc, 'span', 'conops-status', plan.label));
    current.appendChild(el(doc, 'span', 'conops-current-title', featured.title));
    current.appendChild(el(doc, 'span', 'conops-dates', formatRange(featured.start, featured.end)));
    addLlabList(doc, current, featured.llabs);
    current.appendChild(el(doc, 'span', 'sr-only', ' (opens in a new tab)'));
    currentHost.appendChild(current);

    if (!plan.weeks.length) {
      earlierHost.hidden = true;
      return plan;
    }

    earlierHost.hidden = false;
    earlierHost.appendChild(el(doc, 'h2', 'section-title', 'All weeks'));
    var list = el(doc, 'div', 'conops-list');
    plan.weeks.forEach(function (item) {
      var featuredRow = item.week === plan.featured.week;
      var row = el(doc, 'a', featuredRow ? 'conops-week is-featured' : 'conops-week');
      row.href = item.url;
      row.target = '_blank';
      row.rel = 'noopener noreferrer';
      var top = el(doc, 'span', 'conops-week-top');
      var title = el(doc, 'span', 'conops-week-heading');
      title.appendChild(el(doc, 'span', 'conops-week-title', 'TW ' + item.week));
      if (featuredRow) title.appendChild(el(doc, 'span', 'conops-week-tag', plan.current ? 'This week' : 'Up next'));
      top.appendChild(title);
      top.appendChild(el(doc, 'span', 'conops-week-dates', formatRange(item.start, item.end)));
      row.appendChild(top);
      row.appendChild(el(doc, 'span', 'conops-week-llabs', item.llabs.join(' · ')));
      row.appendChild(el(doc, 'span', 'sr-only', ' (opens in a new tab)'));
      list.appendChild(row);
    });
    earlierHost.appendChild(list);
    return plan;
  }

  function decorateHomepageCard(doc, entries, today) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    var card = doc.getElementById('card-weeklyConops');
    if (!card) return;
    var desc = typeof card.querySelector === 'function' ? card.querySelector('.description') : null;
    var plan = planForDate(entries, today || resolveToday(doc));
    if (desc) desc.textContent = homepageSummary(plan);
    var override = dateOverride(doc);
    if (override && card.tagName === 'A') card.setAttribute('href', './weekly-conops/?date=' + override);
  }

  function boot(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    try {
      var folder = doc.getElementById('conops-folder');
      if (folder) {
        folder.href = CONOPS_FOLDER_URL;
        folder.target = '_blank';
        folder.rel = 'noopener noreferrer';
      }
      if (!doc.getElementById('conops-current')) return;
      loadEntries(doc).then(function (entries) {
        try { renderPage(doc, entries, resolveToday(doc)); } catch (e) { /* leave the empty-state copy in place */ }
      }).catch(function () { /* missing data should not blank the page */ });
    } catch (e) { /* keep the static page visible */ }
  }

  function bootHome(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    if (!doc.getElementById('card-weeklyConops')) return;
    loadEntries(doc).then(function (entries) {
      try { decorateHomepageCard(doc, entries, resolveToday(doc)); } catch (e) { /* keep the default card copy */ }
    }).catch(function () { /* missing data should not blank the homepage */ });
  }

  return {
    folderUrl: CONOPS_FOLDER_URL,
    safeUrl: safeUrl,
    parseYmd: parseYmd,
    chicagoToday: chicagoToday,
    resolveToday: resolveToday,
    formatRange: formatRange,
    splitLlab: splitLlab,
    normalizeEntries: normalizeEntries,
    sortWeeks: sortWeeks,
    isCurrentWeek: isCurrentWeek,
    featureLabel: featureLabel,
    planForDate: planForDate,
    homepageSummary: homepageSummary,
    dataUrl: dataUrl,
    assetVersion: assetVersion,
    withVersion: withVersion,
    loadEntries: loadEntries,
    renderPage: renderPage,
    decorateHomepageCard: decorateHomepageCard,
    boot: boot,
    bootHome: bootHome
  };
});
