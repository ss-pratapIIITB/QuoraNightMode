/*
 * Content orchestrator. Resolves the effective mode for this page, drives the
 * theming engine, and stays in sync with live changes from the popup, storage,
 * and the toolbar/hotkey toggle.
 */
(function () {
  'use strict';

  var Settings = globalThis.NocturneSettings;
  var Engine = globalThis.NocturneEngine;
  var currentMode = 'off';

  function removeFouc() {
    var f = document.getElementById('nocturne-fouc');
    if (f && f.parentNode) f.parentNode.removeChild(f);
  }

  function optsFrom(settings) {
    return {
      warmth: settings.warmth,
      brightness: settings.brightness,
      contrast: settings.contrast,
      dimImages: settings.dimImages
    };
  }

  function applyFrom(settings) {
    var mode = Settings.resolveMode(settings, location.hostname);
    currentMode = mode;
    if (mode === 'off') {
      Engine.disable();
      removeFouc();
    } else if (mode === 'warm') {
      // light page + warmth only: drop the dark guard first
      removeFouc();
      Engine.apply('warm', optsFrom(settings));
    } else {
      Engine.apply('dark', optsFrom(settings));
      removeFouc(); // base palette has taken over
    }
  }

  function refresh() { Settings.load(applyFrom); }

  // Initial application (document_start). Re-run as late content/styles arrive.
  refresh();
  ['DOMContentLoaded', 'load'].forEach(function (ev) {
    window.addEventListener(ev, refresh, { once: true });
  });

  // React to changes made in the options page or other tabs.
  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes[Settings.STORAGE_KEY]) refresh();
    });
  } catch (e) {}

  // Live updates pushed from the popup for instant preview, and state queries.
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || !msg.type) return;
      if (msg.type === 'nocturne:refresh') { refresh(); }
      else if (msg.type === 'nocturne:getState') { sendResponse({ mode: currentMode, host: location.hostname }); }
      return false;
    });
  } catch (e) {}
})();
