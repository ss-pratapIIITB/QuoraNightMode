/*
 * Service worker (classic). Two jobs:
 *  1. Fetch cross-origin stylesheets on behalf of content scripts. Pages can't
 *     read cssRules from a cross-origin <link>, but the extension can refetch
 *     the text (host_permissions: <all_urls>) so the engine can theme it.
 *  2. Handle the toolbar/hotkey toggle that cycles the global mode.
 */
importScripts('../common/settings.js');
var Settings = globalThis.NocturneSettings;

// --- cross-origin CSS proxy -------------------------------------------------
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === 'nocturne:fetchCss' && msg.url) {
    fetch(msg.url, { credentials: 'omit', cache: 'force-cache' })
      .then(function (r) { return r.ok ? r.text() : Promise.reject(r.status); })
      .then(function (text) { sendResponse({ ok: true, text: text }); })
      .catch(function () { sendResponse({ ok: false }); });
    return true; // async response
  }
  return false;
});

// --- global toggle (hotkey + action click fallback) -------------------------
var CYCLE = { dark: 'warm', warm: 'off', off: 'dark' };

function cycleGlobalMode() {
  Settings.load(function (s) {
    if (!s.enabledEverywhere) { s.enabledEverywhere = true; }
    else { s.globalMode = CYCLE[s.globalMode] || 'dark'; }
    Settings.save(s, function () { pokeActiveTab(); updateBadge(s); });
  });
}

function pokeActiveTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    if (tabs[0]) { try { chrome.tabs.sendMessage(tabs[0].id, { type: 'nocturne:refresh' }); } catch (e) {} }
  });
}

function updateBadge(s) {
  var label = !s.enabledEverywhere ? 'off' : (s.globalMode === 'off' ? 'off' : s.globalMode === 'warm' ? '~' : '');
  try {
    chrome.action.setBadgeText({ text: label === '~' ? '' : label });
    chrome.action.setBadgeBackgroundColor({ color: '#8a6a3a' });
  } catch (e) {}
}

try {
  chrome.commands.onCommand.addListener(function (cmd) {
    if (cmd === 'toggle-nocturne') cycleGlobalMode();
  });
} catch (e) {}

chrome.runtime.onInstalled.addListener(function () {
  Settings.load(function (s) { Settings.save(s); updateBadge(s); });
});
