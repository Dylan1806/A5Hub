/*!
 * Live OPORD preview. Renders the same .docx the Download button builds, using vendored docx-preview.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.OPORD = root.OPORD || {}; root.OPORD.preview = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function findTextNode(root, needle) {
    if (!needle) return null;
    var walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var n;
    while ((n = walk.nextNode())) {
      if ((n.nodeValue || '').indexOf(needle) >= 0) return n.parentElement || n.parentNode;
    }
    return null;
  }

  async function renderDocx(bytes, container) {
    var lib = (typeof docx !== 'undefined' && docx.renderAsync) ? docx : (typeof window !== 'undefined' ? window.docx : null);
    if (!lib || !lib.renderAsync) throw new Error('docx-preview is not loaded.');
    container.innerHTML = '';
    await lib.renderAsync(bytes, container, null, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      breakPages: true,
      renderHeaders: true,
      renderFooters: true,
      useBase64URL: true
    });
  }

  return { renderDocx: renderDocx, findTextNode: findTextNode };
});
