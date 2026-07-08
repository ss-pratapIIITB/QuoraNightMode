/* Popup controller: reads/writes settings and live-updates the active tab. */
(function () {
  'use strict';
  var Settings = globalThis.NocturneSettings;
  var settings = null;
  var host = null;

  var el = function (id) { return document.getElementById(id); };
  var master = el('master');

  function currentHost(cb) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      var url = tabs[0] && tabs[0].url;
      try { cb(url ? new URL(url).hostname : null); } catch (e) { cb(null); }
    });
  }

  function siteMode() {
    var s = settings.sites[host];
    return s && s.mode ? s.mode : 'auto';
  }

  function render() {
    document.body.classList.toggle('disabled', !settings.enabledEverywhere);
    master.checked = settings.enabledEverywhere;
    el('site').textContent = host || 'this page';

    var mode = siteMode();
    var buttons = document.querySelectorAll('.mode');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('active', buttons[i].dataset.mode === mode);
    }
    bindSlider('warmth'); bindSlider('brightness'); bindSlider('dimImages');
  }

  function bindSlider(key) {
    el(key).value = settings[key];
    el(key + 'Out').textContent = key === 'warmth' || key === 'dimImages'
      ? settings[key] + '%' : settings[key] + '%';
  }

  function persist(pushLive) {
    Settings.save(settings, function () {
      if (pushLive) poke();
    });
  }

  function poke() {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (tabs[0]) { try { chrome.tabs.sendMessage(tabs[0].id, { type: 'nocturne:refresh' }); } catch (e) {} }
    });
  }

  // --- events ---
  master.addEventListener('change', function () {
    settings.enabledEverywhere = master.checked;
    render(); persist(true);
  });

  document.querySelector('.modes').addEventListener('click', function (e) {
    var btn = e.target.closest('.mode');
    if (!btn || !host) return;
    var mode = btn.dataset.mode;
    if (mode === 'auto') delete settings.sites[host];
    else settings.sites[host] = { mode: mode };
    render(); persist(true);
  });

  ['warmth', 'brightness', 'dimImages'].forEach(function (key) {
    el(key).addEventListener('input', function () {
      settings[key] = parseInt(el(key).value, 10);
      el(key + 'Out').textContent = settings[key] + '%';
      persist(true);
    });
  });

  el('options').addEventListener('click', function () { chrome.runtime.openOptionsPage(); });

  // --- init ---
  currentHost(function (h) {
    host = h;
    Settings.load(function (s) { settings = s; render(); });
  });
})();
