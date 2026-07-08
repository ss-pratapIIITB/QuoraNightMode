/*
 * Shared settings model. Loaded as a classic script in the content world and
 * imported by the service worker (importScripts). Defines defaults, storage
 * access, and per-site resolution. No DOM.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'nocturne.settings.v1';

  // mode: 'dark'  -> warm night-read (color transform engine + warmth)
  //       'warm'  -> blue-light layer only, no inversion (good on light pages)
  //       'off'   -> do nothing
  var DEFAULTS = {
    globalMode: 'dark',        // default mode applied to sites with no override
    enabledEverywhere: true,   // master switch
    warmth: 45,                // 0..100 blue-light reduction strength
    brightness: 100,           // 50..100 overall brightness (page filter)
    contrast: 100,             // 85..115 text/bg contrast
    dimImages: 10,             // 0..40 how much to dim images/video at night
    schedule: {                // auto-enable window (local clock, 24h)
      enabled: false,
      from: '20:00',
      to: '07:00'
    },
    sites: {}                  // hostname -> { mode: 'dark'|'warm'|'off' }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function merge(base, over) {
    var out = clone(base);
    if (!over) return out;
    Object.keys(over).forEach(function (k) {
      if (k === 'schedule' && over.schedule) out.schedule = Object.assign({}, base.schedule, over.schedule);
      else if (k === 'sites' && over.sites) out.sites = over.sites;
      else out[k] = over[k];
    });
    return out;
  }

  /** Resolve the effective mode for a hostname given full settings. */
  function resolveMode(settings, hostname) {
    if (!settings.enabledEverywhere) return 'off';
    var site = settings.sites && settings.sites[hostname];
    if (site && site.mode) return site.mode;
    if (settings.schedule && settings.schedule.enabled && !isWithinSchedule(settings.schedule)) {
      return 'off';
    }
    return settings.globalMode;
  }

  function isWithinSchedule(sched, now) {
    now = now || new Date();
    var cur = now.getHours() * 60 + now.getMinutes();
    var from = toMinutes(sched.from), to = toMinutes(sched.to);
    if (from === to) return true;
    if (from < to) return cur >= from && cur < to;          // same-day window
    return cur >= from || cur < to;                          // overnight window
  }

  function toMinutes(hhmm) {
    var p = String(hhmm || '0:0').split(':');
    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  }

  function load(cb) {
    try {
      chrome.storage.local.get(STORAGE_KEY, function (res) {
        cb(merge(DEFAULTS, res && res[STORAGE_KEY]));
      });
    } catch (e) {
      cb(clone(DEFAULTS));
    }
  }

  function save(settings, cb) {
    var obj = {};
    obj[STORAGE_KEY] = settings;
    chrome.storage.local.set(obj, cb || function () {});
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: DEFAULTS,
    merge: merge,
    resolveMode: resolveMode,
    isWithinSchedule: isWithinSchedule,
    load: load,
    save: save,
    clone: clone
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NocturneSettings = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
