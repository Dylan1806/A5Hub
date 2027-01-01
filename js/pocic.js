// ============================================================
// EDIT LINKS HERE
// Set submissionProcessUrl to a full https:// link when the
// submission process is ready. Leave it as '' to show Coming soon.
// shareUrl values are the original SharePoint sharing links.
// The page adds download=1 so each click saves a personal copy.
// ============================================================
var POCIC_CONFIG = {
  submissionProcessUrl: '',
  templates: [
    {
      id: 'pocicGuide',
      title: 'POCIC Guide',
      description: 'Guidance for planning and running LLAB as POCIC.',
      shareUrl: 'https://iowastate.sharepoint.com/:w:/s/Detachment250-POCChat/cQoNAcCCiRGTRZlTSo_F5GZ3EgUDqufxnl043p3ESdP5NLknWQ'
    },
    {
      id: 'objectiveProposal',
      title: 'Objective Proposal Template',
      description: 'Template for the LLAB objective proposal.',
      shareUrl: 'https://iowastate.sharepoint.com/:w:/s/Detachment250-POCChat/cQrgyX9R2D_ARIQq9Xn52ymsEgUDMCJGRpPh23piArX3Hi7I_A'
    },
    {
      id: 'conopsTemplate',
      title: 'CONOPS Template',
      description: 'Template for the LLAB concept of operations.',
      shareUrl: 'https://iowastate.sharepoint.com/:w:/s/Detachment250-POCChat/cQqCFvysWlReTomlqh4VPSp9EgUDNTlbE6bW4QE6im66e8zucw'
    },
    {
      id: 'trainerResponsibilities',
      title: 'Trainer Responsibilities',
      description: 'Template covering trainer duties for LLAB.',
      shareUrl: 'https://iowastate.sharepoint.com/:w:/s/Detachment250-POCChat/cQrS7XhDlApjQ6uP5uLL3DkREgUDzHWVXNIXjtSeWK0vploPnw'
    }
  ]
};

(function (root, factory) {
  var api = factory(POCIC_CONFIG);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.A5Pocic = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () {
    try { api.init(document); } catch (e) { /* keep the static page visible if a node is missing */ }
  });
})(typeof self !== 'undefined' ? self : this, function (config) {
  'use strict';

  var ICONS = {
    document: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    download: '<path d="M12 4v12m0 0 4-4m-4 4-4-4M5 20h14"/>',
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
    return null;
  }

  // SharePoint sharing links download a copy when download=1 is present.
  // Use ?download=1 when the URL has no query string, and &download=1 when it already does.
  function downloadUrl(raw) {
    var s = safeUrl(raw);
    if (!s) return null;
    try {
      var u = new URL(s);
      u.searchParams.delete('web');
      u.searchParams.set('download', '1');
      return u.toString();
    } catch (e) { return null; }
  }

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

      var submit = doc.getElementById('pocic-submit');
      if (submit && config) {
        var processUrl = safeUrl(config.submissionProcessUrl);
        var action = doc.getElementById('pocic-submit-action');
        if (action) {
          action.textContent = '';
          if (processUrl) {
            var button = el('a', 'button', 'Open submission process');
            button.setAttribute('href', processUrl);
            button.setAttribute('target', '_blank');
            button.setAttribute('rel', 'noopener noreferrer');
            button.appendChild(icon('external', 'button-arrow'));
            button.appendChild(el('span', 'sr-only', ' (opens in a new tab)'));
            action.appendChild(button);
          } else {
            action.appendChild(el('p', 'pocic-coming-soon', 'Coming soon'));
          }
        }
      }

      var list = doc.getElementById('pocic-templates');
      if (list && config && Array.isArray(config.templates)) {
        list.textContent = '';
        config.templates.forEach(function (item) {
          var href = downloadUrl(item && item.shareUrl);
          var card = el(href ? 'a' : 'div', 'pocic-template' + (href ? '' : ' is-pending'));
          card.id = 'template-' + (item && item.id ? item.id : 'unknown');
          if (href) {
            card.setAttribute('href', href);
            card.setAttribute('target', '_blank');
            card.setAttribute('rel', 'noopener noreferrer');
          } else {
            card.setAttribute('aria-disabled', 'true');
          }
          card.appendChild(icon('document'));
          var copy = el('div', 'pocic-template-copy');
          copy.appendChild(el('h3', 'pocic-template-title', item && item.title ? item.title : 'Template'));
          copy.appendChild(el('p', 'description', item && item.description ? item.description : ''));
          card.appendChild(copy);
          if (href) {
            var label = el('span', 'pocic-download', 'Download');
            label.appendChild(icon('download', 'pocic-download-icon'));
            card.appendChild(label);
            card.appendChild(el('span', 'sr-only', ' (downloads a copy; opens in a new tab)'));
          }
          list.appendChild(card);
        });
      }
    } catch (e) { /* keep whatever the page already rendered */ }
  }

  return {
    config: config,
    safeUrl: safeUrl,
    downloadUrl: downloadUrl,
    init: init
  };
});
