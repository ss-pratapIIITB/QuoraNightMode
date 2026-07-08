/*
 * Flash-of-white guard. Runs at document_start, before the page paints. Most
 * users keep dark mode on, so we optimistically paint a dark background (with a
 * readable fallback text color) immediately. The orchestrator removes this the
 * instant it decides the site should be light/off -- a brief dark blink on
 * those sites is far less jarring than a full white flash on the dark ones.
 */
(function () {
  'use strict';
  try {
    var css = 'html{background-color:#1b1b1d !important;}' +
              'html{color-scheme:dark;}' +
              'html,body{background-color:#1b1b1d !important;color:#d6d3cd !important;}';
    var el = document.createElement('style');
    el.id = 'nocturne-fouc';
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
  } catch (e) { /* pre-DOM edge cases */ }
})();
