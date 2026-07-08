/* Options controller. */
(function () {
  'use strict';
  var Settings = globalThis.NocturneSettings;
  var settings = null;
  var el = function (id) { return document.getElementById(id); };

  function flashSaved() {
    var s = el('saved'); s.classList.add('show');
    clearTimeout(flashSaved._t);
    flashSaved._t = setTimeout(function () { s.classList.remove('show'); }, 900);
  }

  function persist() { Settings.save(settings, flashSaved); }

  function renderMode() {
    var btns = document.querySelectorAll('#globalMode button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].dataset.mode === settings.globalMode);
    }
  }

  function renderSliders() {
    ['warmth', 'brightness', 'contrast', 'dimImages'].forEach(function (k) {
      el(k).value = settings[k];
      el(k + 'Out').textContent = settings[k] + (k === 'contrast' ? '' : '%');
    });
  }

  function renderSchedule() {
    el('schedEnabled').checked = settings.schedule.enabled;
    el('schedFrom').value = settings.schedule.from;
    el('schedTo').value = settings.schedule.to;
  }

  function renderSites() {
    var list = el('siteList');
    list.innerHTML = '';
    var hosts = Object.keys(settings.sites);
    el('noSites').style.display = hosts.length ? 'none' : 'block';
    hosts.sort().forEach(function (h) {
      var li = document.createElement('li');
      var name = document.createElement('span'); name.className = 'name'; name.textContent = h;
      var mode = document.createElement('span'); mode.className = 'mode'; mode.textContent = settings.sites[h].mode;
      var rm = document.createElement('button'); rm.textContent = '×'; rm.title = 'Remove override';
      rm.addEventListener('click', function () { delete settings.sites[h]; persist(); renderSites(); });
      li.appendChild(name); li.appendChild(mode); li.appendChild(rm);
      list.appendChild(li);
    });
  }

  function renderAll() { renderMode(); renderSliders(); renderSchedule(); renderSites(); }

  // events
  document.querySelector('#globalMode').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    settings.globalMode = b.dataset.mode; renderMode(); persist();
  });
  ['warmth', 'brightness', 'contrast', 'dimImages'].forEach(function (k) {
    el(k).addEventListener('input', function () {
      settings[k] = parseInt(el(k).value, 10);
      el(k + 'Out').textContent = settings[k] + (k === 'contrast' ? '' : '%');
      persist();
    });
  });
  el('schedEnabled').addEventListener('change', function () { settings.schedule.enabled = el('schedEnabled').checked; persist(); });
  el('schedFrom').addEventListener('change', function () { settings.schedule.from = el('schedFrom').value; persist(); });
  el('schedTo').addEventListener('change', function () { settings.schedule.to = el('schedTo').value; persist(); });
  el('reset').addEventListener('click', function () {
    if (!confirm('Reset all Nocturne settings to defaults?')) return;
    settings = Settings.clone(Settings.DEFAULTS); persist(); renderAll();
  });

  Settings.load(function (s) { settings = s; renderAll(); });
})();
