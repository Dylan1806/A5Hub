// ============================================================
// EDIT LINKS HERE
// Paste a full https:// link between the quotes to replace
// "Link coming soon". Leave url as '' to keep the placeholder.
// ============================================================
var HUB_LINKS = {
  primary: {
    llabSchedule: {
      title: 'LLAB Schedule',
      description: 'View the current schedule.',
      url: 'https://iowastate.sharepoint.com/:x:/s/Detachment250-POCChat/cQo14IU1d7QjQ7H6eQuLs4IWEgUDKcn7SaZmfrKU8HZC49wZjg',
      icon: 'calendar'
    },
    weeklyConops: {
      title: 'Weekly CONOPS',
      description: 'Review the plan for this week.',
      url: './weekly-conops/',
      icon: 'document'
    },
    objectiveGuide: {
      title: 'S27 Objective Guide',
      description: 'Look up training objectives.',
      url: 'https://iowastate.sharepoint.com/:b:/r/sites/Detachment250-POCChat/Shared%20Documents/Forms/AllItems.aspx?id=%2Fsites%2FDetachment250%2DPOCChat%2FShared%20Documents%2FPOC%20Chat%20%28Active%29%2FA5%20Directorate%2FV1%2E0%5FS27Objective%20Guide%2Epdf&parent=%2Fsites%2FDetachment250%2DPOCChat%2FShared%20Documents%2FPOC%20Chat%20%28Active%29%2FA5%20Directorate&p=true&share=cQqmOp%2Drjw14TKP0gBudLvT3EgUDAR2%5FKhruRX4JkiRqkv8BaQ',
      icon: 'book'
    },
    pocicInformation: {
      title: 'POCIC Information',
      description: 'Download POCIC templates.',
      url: './pocic/',
      icon: 'people'
    }
  },
  trainer: {
    title: 'Digital Objective Tracker',
    description: 'Trainers, open your sheet to record objectives and submit your results.',
    action: 'Open trainer sheet',
    url: './sheets/',
    icon: 'tablet'
  },
  director: {
    opordGenerator: {
      title: 'OPORD Generator',
      description: 'Create weekly SPMT OPORD documents.',
      url: './opord/',
      icon: 'document'
    },
    objectiveTracker: {
      title: 'S27 Objective Tracker',
      description: 'Prepare objective sheets and digital packets.',
      url: 'https://dylan1806.github.io/ObjectiveTracker/',
      icon: 'checklist'
    },
    objectiveCollector: {
      title: 'Objective Sheet Collector',
      description: 'Combine returned sheets into one Excel file.',
      url: './sheets/collector/',
      icon: 'collect'
    },
    objectiveExcel: {
      title: 'S27 Objective Tracker (Excel)',
      description: 'Open the master workbook on SharePoint.',
      url: 'https://iowastate.sharepoint.com/:x:/s/Detachment250-POCChat/cQrOxRQAlJHWQpQmiXSDfhs8EgUDfXAzHrX1E12SM2xGzrJs2Q',
      icon: 'spreadsheet'
    }
  }
};

(function (root, factory) {
  var api = factory(HUB_LINKS);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.A5Hub = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () {
    try { api.init(document); } catch (e) { /* keep the static page visible if a node is missing */ }
  });
})(typeof self !== 'undefined' ? self : this, function (links) {
  'use strict';

  var ICONS = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M8 15h3"/>',
    document: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    book: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1z"/><path d="M12 6v14"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-2a6.5 6.5 0 0 1 13 0v2M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a5.5 5.5 0 0 1 3.5 5v1"/>',
    tablet: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="m9 11 2 2 4-4M11 18h2"/>',
    checklist: '<path d="m3 6 1.5 1.5L7 5m-4 7 1.5 1.5L7 11m-4 7 1.5 1.5L7 17M11 6h10M11 12h10M11 18h10"/>',
    collect: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="m5 5-2 8v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5l-2-8a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/>',
    spreadsheet: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
    folder: '<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    external: '<path d="M7 17 17 7M7 7h10v10"/>'
  };

  function safeUrl(raw) {
    if (typeof raw !== 'string') return null;
    var s = raw.trim();
    if (/^https?:[/][/]/i.test(s)) {
      try {
        var u = new URL(s);
        return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? s : null;
      } catch (e) { return null; }
    }
    if (s.indexOf('./') === 0 && s.indexOf(String.fromCharCode(92)) === -1) return s;
    return null;
  }

  function isExternal(url) { return !!url && /^https?:/i.test(url); }

  function init(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    try {
      function el(tag, className, text) {
        var node = doc.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
      }
      function svg(name) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.document) + '</svg>';
      }
      function icon(name, className) {
        var span = el('span', className || 'icon-box');
        span.setAttribute('aria-hidden', 'true');
        span.innerHTML = svg(name);
        return span;
      }
      function makeItem(key, item, className) {
        var url = safeUrl(item && item.url);
        var node = el(url ? 'a' : 'div', className + (url ? '' : ' is-pending'));
        node.id = 'card-' + key;
        if (url) {
          node.setAttribute('href', url);
          if (isExternal(url)) {
            node.setAttribute('target', '_blank');
            node.setAttribute('rel', 'noopener noreferrer');
          }
        } else {
          node.setAttribute('aria-disabled', 'true');
        }
        return node;
      }
      function addNewTabHint(node, item) {
        if (isExternal(safeUrl(item && item.url))) node.appendChild(el('span', 'sr-only', ' (opens in a new tab)'));
      }
      function keys(obj) { return obj && typeof obj === 'object' ? Object.keys(obj) : []; }

      var primary = doc.getElementById('primary-links');
      if (primary && links && links.primary) {
        primary.textContent = '';
        keys(links.primary).forEach(function (key) {
          var item = links.primary[key] || {};
          var url = safeUrl(item.url);
          var card = makeItem(key, item, key === 'llabSchedule' ? 'resource is-featured' : 'resource');
          var top = el('div', 'resource-top');
          top.appendChild(icon(item.icon));
          if (url) top.appendChild(icon(isExternal(url) ? 'external' : 'arrow', 'arrow'));
          card.appendChild(top);
          card.appendChild(el('h2', 'resource-title', item.title));
          card.appendChild(el('p', 'description', item.description));
          if (!url) card.appendChild(el('span', 'pending', 'Link coming soon'));
          addNewTabHint(card, item);
          primary.appendChild(card);
        });
      }

      var trainerSection = doc.getElementById('trainer-section');
      if (trainerSection && links && links.trainer) {
        trainerSection.textContent = '';
        trainerSection.appendChild(el('h2', 'section-title', 'For trainers'));
        var t = links.trainer;
        var trainer = makeItem('sheets', t, 'trainer');
        trainer.appendChild(icon(t.icon, 'icon-box trainer-icon'));
        var copy = el('div', 'trainer-copy');
        copy.appendChild(el('h3', '', t.title));
        copy.appendChild(el('p', 'description', safeUrl(t.url) ? t.description : 'Link coming soon'));
        trainer.appendChild(copy);
        if (safeUrl(t.url)) {
          var action = el('span', 'button', t.action || 'Open');
          action.appendChild(icon(isExternal(safeUrl(t.url)) ? 'external' : 'arrow', 'button-arrow'));
          trainer.appendChild(action);
        }
        addNewTabHint(trainer, t);
        trainerSection.appendChild(trainer);
      }

      var director = doc.getElementById('director-links');
      if (director && links && links.director) {
        director.textContent = '';
        keys(links.director).forEach(function (key) {
          var item = links.director[key] || {};
          var url = safeUrl(item.url);
          var row = makeItem(key, item, 'director-link');
          row.appendChild(icon(item.icon, 'icon-box small'));
          var text = el('div', 'director-copy');
          text.appendChild(el('h3', '', item.title));
          text.appendChild(el('p', 'description', url ? item.description : 'Link coming soon'));
          row.appendChild(text);
          if (url) row.appendChild(icon(isExternal(url) ? 'external' : 'arrow', 'arrow'));
          addNewTabHint(row, item);
          director.appendChild(row);
        });
      }

      var folder = typeof doc.querySelector === 'function' ? doc.querySelector('[data-icon="folder"]') : null;
      if (folder) folder.innerHTML = svg('folder');

      if (typeof A5Conops !== 'undefined' && A5Conops.bootHome) A5Conops.bootHome(doc);
    } catch (e) { /* keep whatever the page already rendered */ }
  }

  return { links: links, safeUrl: safeUrl, init: init };
});
