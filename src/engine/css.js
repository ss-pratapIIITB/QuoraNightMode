/*
 * Nocturne theming engine.
 *
 * Quality-first, non-inverting approach: instead of flipping the whole page
 * with filter:invert (which wrecks photos, logos and gradients), we read the
 * colors the site actually declares and rewrite each one -- darkening
 * backgrounds, lightening text, preserving hue, warming toward amber. Images,
 * SVGs and videos are left untouched, so they render correctly.
 *
 * Runs in the content isolated world. Pure string helpers avoid DOM access at
 * load time so they can be unit-tested under Node.
 */
(function (root) {
  'use strict';

  var Color = root.NocturneColor;

  // ---- pure helpers (unit-tested; no DOM) ---------------------------------

  // Match a url(...) span OR a hex / rgb() / hsl() color token. url() is matched
  // first so we can pass it through untouched -- otherwise a reference like
  // fill:url(#abcdef) or clip-path:url(#fade) (both valid hex sequences) would
  // be corrupted. Bare named colors are intentionally not matched here, to
  // avoid mangling font names; exact-named values are handled by callers.
  var COLOR_TOKEN = /url\([^)]*\)|#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;

  /**
   * Rewrite every color token in a CSS value for the given role. Handles plain
   * colors, gradients (linear/radial), box-shadow and text-shadow uniformly,
   * because they are all just "a value that contains some color tokens".
   * Returns the new value, or the original if nothing changed.
   */
  function rewriteValue(value, role, opts) {
    if (!value) return value;
    var changed = false;
    var out = value.replace(COLOR_TOKEN, function (tok) {
      if (tok.charCodeAt(0) === 117 /* 'u' -> url(...) */) return tok;
      var mod = Color.modify(tok, role, opts);
      if (mod && mod.toLowerCase() !== tok.toLowerCase()) { changed = true; return mod; }
      return tok;
    });
    return changed ? out : value;
  }

  // Map a CSS property name to a transform role, or null to skip it.
  function roleFor(prop) {
    switch (prop) {
      case 'color':
      case 'caret-color':
      case 'text-decoration-color':
      case '-webkit-text-fill-color':
      case 'fill':
      case 'stroke':
      case 'flood-color':
      case 'stop-color':
        return 'text';
      case 'background':
      case 'background-color':
      case 'background-image':
        return 'background';
      case 'border-color':
      case 'border-top-color':
      case 'border-right-color':
      case 'border-bottom-color':
      case 'border-left-color':
      case 'outline-color':
      case 'column-rule-color':
      case 'box-shadow':
      case 'text-shadow':
      case '-webkit-box-shadow':
        return 'border';
      default:
        return null;
    }
  }

  // Role guess for a custom property (--foo) from its name, then its lightness.
  function roleForVar(name, cssColor) {
    var n = name.toLowerCase();
    if (/(^|[-_])(bg|background|surface|fill|paper|card|panel|body)($|[-_0-9])/.test(n)) return 'background';
    if (/(^|[-_])(text|fg|foreground|ink|label|title|heading|content)($|[-_0-9])/.test(n)) return 'text';
    if (/(^|[-_])(border|line|divider|outline|stroke|shadow)($|[-_0-9])/.test(n)) return 'border';
    // Unknown: infer from the value. Light values are usually surfaces.
    var c = Color.parse(cssColor);
    if (c && Color.luminance(c) > 0.45) return 'background';
    return 'text';
  }

  // ---- engine state -------------------------------------------------------

  var state = {
    active: false,
    opts: null,
    styleEl: null,       // our injected <style> holding derived overrides
    baseEl: null,        // base palette rules
    overlayEl: null,     // warm/dim overlay container
    observer: null,
    inlineOriginals: null, // Map: element -> original style attr text
    inlineWritten: null,   // WeakMap: element -> style attr string we last wrote (echo guard)
    shadowSheets: null,    // Set of shadow roots we've themed
    fetched: null,         // Set of cross-origin hrefs already requested
    sheetSignature: '',
    rebuildTimer: 0
  };

  function px(n) { return n; }

  // Build the base palette (safety net for elements with no explicit color).
  function basePalette(opts) {
    var warm = function (r, g, b) { return Color.toCss(Color.warmShift({ r: r, g: g, b: b, a: 1 }, opts.warmth)); };
    return {
      bg: warm(27, 27, 29),
      surface: warm(38, 38, 42),
      text: warm(214, 211, 205),
      dim: warm(143, 139, 132),
      border: warm(58, 58, 62),
      sel: warm(69, 64, 58)
    };
  }

  function baseRules(opts) {
    var p = basePalette(opts);
    return [
      'html{background-color:' + p.bg + ' !important;}',
      'body{background-color:' + p.bg + ' !important;color:' + p.text + ' !important;}',
      'input,textarea,select,button{background-color:' + p.surface + ' !important;color:' + p.text +
        ' !important;border-color:' + p.border + ' !important;}',
      '::placeholder{color:' + p.dim + ' !important;}',
      '::selection{background-color:' + p.sel + ' !important;color:' + p.text + ' !important;}',
      'a{color:' + Color.modify('#2563eb', 'text', opts) + ' !important;}',
      '::-webkit-scrollbar{background-color:' + p.bg + ';width:12px;height:12px;}',
      '::-webkit-scrollbar-thumb{background-color:' + p.border + ';border-radius:6px;}',
      'html{scrollbar-color:' + p.border + ' ' + p.bg + ';}',
      opts.dimImages > 0
        ? 'img,video,canvas{filter:brightness(' + (1 - opts.dimImages / 100).toFixed(2) + ');}'
        : ''
    ].join('\n');
  }

  // ---- stylesheet transform ----------------------------------------------

  function collectFromRules(rules, sink, opts) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      try {
        if (rule.type === 1 /* STYLE_RULE */) {
          processStyleRule(rule, sink, opts);
        } else if (rule.cssRules) {
          // @media, @supports, @layer, @container -> recurse, preserve wrapper
          var inner = [];
          collectFromRules(rule.cssRules, inner, opts);
          if (inner.length && rule.conditionText != null) {
            var kw = rule.type === 4 ? '@media' : rule.type === 12 ? '@supports' : '@media';
            sink.push(kw + ' ' + rule.conditionText + '{' + inner.join('') + '}');
          } else {
            for (var k = 0; k < inner.length; k++) sink.push(inner[k]);
          }
        }
      } catch (e) { /* opaque or exotic rule; skip */ }
    }
  }

  function processStyleRule(rule, sink, opts) {
    var style = rule.style;
    if (!style || !style.length) return;
    var decls = [];
    for (var i = 0; i < style.length; i++) {
      var prop = style[i];
      var value = style.getPropertyValue(prop);
      if (!value) continue;

      if (prop.indexOf('--') === 0) {
        // custom property: rewrite if it holds a color
        var vrole = roleForVar(prop, value);
        var nv = rewriteValue(value, vrole, opts);
        if (nv !== value) decls.push(prop + ':' + nv + ' !important');
        continue;
      }
      var role = roleFor(prop);
      if (!role) continue;
      var newVal = rewriteValue(value, role, opts);
      if (newVal !== value) decls.push(prop + ':' + newVal + ' !important');
    }
    if (decls.length) sink.push(escapeSelector(rule.selectorText) + '{' + decls.join(';') + '}');
  }

  // Guard against selectors that would break our injected sheet.
  function escapeSelector(sel) {
    return sel && sel.indexOf('{') < 0 && sel.indexOf('}') < 0 ? sel : ':not(*)';
  }

  function eachSheet(cb) {
    var sheets = document.styleSheets;
    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i];
      if (sheet.ownerNode &&
          (sheet.ownerNode.id === 'nocturne-theme' ||
           sheet.ownerNode.id === 'nocturne-base' ||
           sheet.ownerNode.id === 'nocturne-fouc')) continue;
      cb(sheet);
    }
  }

  function buildStyleOverrides(opts) {
    var sink = [];
    eachSheet(function (sheet) {
      var rules = null;
      try { rules = sheet.cssRules; } catch (e) { rules = null; }
      if (rules) {
        collectFromRules(rules, sink, opts);
      } else if (sheet.href) {
        requestCrossOrigin(sheet.href, opts); // async; triggers a rebuild later
      }
    });
    return sink.join('\n');
  }

  function requestCrossOrigin(href, opts) {
    if (!state.fetched) state.fetched = {};
    if (state.fetched[href]) return;
    state.fetched[href] = 'pending';
    try {
      chrome.runtime.sendMessage({ type: 'nocturne:fetchCss', url: href }, function (resp) {
        if (!state.active) return;
        if (resp && resp.ok && resp.text) {
          state.fetched[href] = parseCssText(resp.text, opts);
        } else {
          state.fetched[href] = '';
        }
        scheduleRebuild();
      });
    } catch (e) { state.fetched[href] = ''; }
  }

  function parseCssText(text, opts) {
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      var sink = [];
      collectFromRules(sheet.cssRules, sink, opts);
      return sink.join('\n');
    } catch (e) {
      return '';
    }
  }

  function crossOriginCss() {
    if (!state.fetched) return '';
    var out = [];
    Object.keys(state.fetched).forEach(function (k) {
      var v = state.fetched[k];
      if (typeof v === 'string' && v && v !== 'pending') out.push(v);
    });
    return out.join('\n');
  }

  // ---- inline styles ------------------------------------------------------

  function themeInline(rootNode, opts) {
    var els = rootNode.querySelectorAll('[style]');
    for (var i = 0; i < els.length; i++) themeInlineEl(els[i], opts);
  }

  function themeInlineEl(el, opts) {
    var style = el.style;
    if (!style || !style.length) return;
    var current = el.getAttribute('style');
    // Skip our own echo: the MutationObserver fires on the style writes we make
    // below. Without this guard we'd re-transform already-transformed colors on
    // every pass and darken them into oblivion.
    if (state.inlineWritten.get(el) === current) return;
    if (!state.inlineOriginals.has(el)) {
      state.inlineOriginals.set(el, current);
    }
    for (var i = 0; i < style.length; i++) {
      var prop = style[i];
      var role = prop.indexOf('--') === 0 ? roleForVar(prop, style.getPropertyValue(prop)) : roleFor(prop);
      if (!role) continue;
      var val = style.getPropertyValue(prop);
      var nv = rewriteValue(val, role, opts);
      if (nv !== val) style.setProperty(prop, nv, 'important');
    }
    state.inlineWritten.set(el, el.getAttribute('style'));
  }

  function restoreInline() {
    if (!state.inlineOriginals) return;
    state.inlineOriginals.forEach(function (orig, el) {
      if (orig == null) el.removeAttribute('style');
      else el.setAttribute('style', orig);
    });
    state.inlineOriginals = new Map();
  }

  // ---- shadow DOM ---------------------------------------------------------

  function themeShadowRoots(rootNode, sheetText) {
    var all = rootNode.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var sr = all[i].shadowRoot;
      if (sr && !state.shadowSheets.has(sr)) applyShadowSheet(sr, sheetText);
    }
  }

  function applyShadowSheet(sr, sheetText) {
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(sheetText);
      sr.adoptedStyleSheets = sr.adoptedStyleSheets.concat(sheet);
      state.shadowSheets.add(sr);
    } catch (e) { /* older engines: ignore */ }
  }

  // ---- overlay (warmth + dim) --------------------------------------------

  function buildOverlay(mode, opts) {
    removeOverlay();
    var layers = [];
    var w = opts.warmth; // already normalized 0..1
    var dim = Math.max(0, (100 - opts.brightness) / 100);
    if (mode === 'warm' && w > 0) {
      layers.push({ bg: 'rgba(255,182,92,' + (w * 0.45).toFixed(3) + ')', blend: 'multiply' });
    }
    if (dim > 0) {
      layers.push({ bg: 'rgba(0,0,0,' + (dim * 0.7).toFixed(3) + ')', blend: 'multiply' });
    }
    if (!layers.length) return;
    var box = document.createElement('div');
    box.id = 'nocturne-overlay';
    box.setAttribute('style', 'position:fixed !important;inset:0 !important;pointer-events:none !important;z-index:2147483647 !important;');
    layers.forEach(function (l) {
      var d = document.createElement('div');
      d.setAttribute('style', 'position:absolute;inset:0;background:' + l.bg + ';mix-blend-mode:' + l.blend + ';');
      box.appendChild(d);
    });
    (document.documentElement || document.body).appendChild(box);
    state.overlayEl = box;
  }

  function removeOverlay() {
    if (state.overlayEl && state.overlayEl.parentNode) state.overlayEl.parentNode.removeChild(state.overlayEl);
    state.overlayEl = null;
  }

  // ---- rebuild / lifecycle ------------------------------------------------

  function ensureStyleEls() {
    if (!state.baseEl) {
      state.baseEl = document.createElement('style');
      state.baseEl.id = 'nocturne-base';
    }
    if (!state.styleEl) {
      state.styleEl = document.createElement('style');
      state.styleEl.id = 'nocturne-theme';
    }
    var head = document.head || document.documentElement;
    if (!state.baseEl.parentNode) head.appendChild(state.baseEl);
    if (!state.styleEl.parentNode) head.appendChild(state.styleEl);
  }

  function rebuild() {
    if (!state.active) return;
    var opts = state.opts;
    if (state.mode === 'dark') {
      ensureStyleEls();
      state.baseEl.textContent = baseRules(opts);
      var derived = buildStyleOverrides(opts) + '\n' + crossOriginCss();
      state.styleEl.textContent = derived;
      themeInline(document, opts);
      themeShadowRoots(document, baseRules(opts) + '\n' + derived);
    }
    buildOverlay(state.mode, opts);
  }

  function scheduleRebuild() {
    if (state.rebuildTimer) return;
    state.rebuildTimer = setTimeout(function () {
      state.rebuildTimer = 0;
      rebuild();
    }, 180);
  }

  function startObserver() {
    if (state.observer) return;
    state.observer = new MutationObserver(function (mutations) {
      var needsRebuild = false;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'attributes' && m.attributeName === 'style' && m.target && m.target.style) {
          themeInlineEl(m.target, state.opts);
        } else if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n.nodeType !== 1) continue;
            if (n.tagName === 'STYLE' || n.tagName === 'LINK') { needsRebuild = true; }
            if (n.hasAttribute && n.hasAttribute('style')) themeInlineEl(n, state.opts);
            if (n.querySelectorAll) themeInline(n, state.opts);
            if (n.shadowRoot || (n.querySelector && n.querySelector('*'))) needsRebuild = true;
          }
        }
      }
      if (needsRebuild && state.mode === 'dark') scheduleRebuild();
    });
    state.observer.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['style']
    });
  }

  // ---- public API ---------------------------------------------------------

  function apply(mode, opts) {
    if (mode === 'off') { disable(); return; }
    state.active = true;
    state.mode = mode;
    state.opts = {
      // warmth normalized to 0..1 for the color math; brightness/dimImages stay
      // on their raw slider scales (used directly by the overlay/base rules).
      warmth: (opts && opts.warmth != null ? opts.warmth : 45) / 100,
      brightness: opts && opts.brightness != null ? opts.brightness : 100,
      contrast: 1 + ((opts && opts.contrast != null ? opts.contrast : 100) - 100) / 100,
      dimImages: opts && opts.dimImages != null ? opts.dimImages : 10
    };
    if (!state.inlineOriginals) state.inlineOriginals = new Map();
    if (!state.inlineWritten) state.inlineWritten = new WeakMap();
    if (!state.shadowSheets) state.shadowSheets = new Set();
    rebuild();
    startObserver();
  }

  function disable() {
    state.active = false;
    if (state.observer) { state.observer.disconnect(); state.observer = null; }
    if (state.styleEl && state.styleEl.parentNode) state.styleEl.parentNode.removeChild(state.styleEl);
    if (state.baseEl && state.baseEl.parentNode) state.baseEl.parentNode.removeChild(state.baseEl);
    state.styleEl = state.baseEl = null;
    removeOverlay();
    restoreInline();
    state.inlineWritten = new WeakMap();
    if (state.shadowSheets) state.shadowSheets = new Set();
    state.fetched = null;
  }

  var api = {
    apply: apply,
    disable: disable,
    // exposed for tests:
    rewriteValue: rewriteValue,
    roleFor: roleFor,
    roleForVar: roleForVar
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NocturneEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
