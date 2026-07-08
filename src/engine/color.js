/*
 * Nocturne color engine.
 *
 * Pure, dependency-free color math. Parses any CSS color string and produces a
 * night-friendly replacement by transforming *lightness* (dark background /
 * light text) while preserving hue, and optionally shifting the result toward
 * warm tones to cut blue light.
 *
 * This is the correctness-critical heart of the extension, so it is written to
 * run both in the browser (attaches to `globalThis.NocturneColor`) and under
 * Node for unit testing (`module.exports`). No DOM access here.
 */
(function (root) {
  'use strict';

  // A small map of the CSS named colors we actually encounter often. Anything
  // not here that isn't a hex/rgb/hsl string is treated as "leave alone".
  var NAMED = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000',
    blue: '#0000ff', gray: '#808080', grey: '#808080', silver: '#c0c0c0',
    maroon: '#800000', olive: '#808000', lime: '#00ff00', aqua: '#00ffff',
    teal: '#008080', navy: '#000080', fuchsia: '#ff00ff', purple: '#800080',
    orange: '#ffa500', gold: '#ffd700', pink: '#ffc0cb', brown: '#a52a2a',
    darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3',
    lightgrey: '#d3d3d3', whitesmoke: '#f5f5f5', gainsboro: '#dcdcdc',
    ghostwhite: '#f8f8ff', ivory: '#fffff0', beige: '#f5f5dc'
  };

  // Colors we must never transform: they are context-dependent or non-visual.
  var PASSTHROUGH = {
    transparent: true, currentcolor: true, inherit: true, initial: true,
    unset: true, revert: true, none: true, auto: true
  };

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  function round(x) { return Math.round(x); }

  /**
   * Parse a CSS color into {r,g,b,a} with channels 0-255 and alpha 0-1.
   * Returns null for anything we can't/shouldn't touch (keywords, gradients,
   * var() references, unknown named colors).
   */
  function parse(input) {
    if (input == null) return null;
    var s = String(input).trim().toLowerCase();
    if (!s || PASSTHROUGH[s]) return null;
    if (NAMED[s]) s = NAMED[s];

    // #rgb / #rgba / #rrggbb / #rrggbbaa
    if (s[0] === '#') {
      var hex = s.slice(1);
      if (hex.length === 3 || hex.length === 4) {
        hex = hex.split('').map(function (c) { return c + c; }).join('');
      }
      if (hex.length !== 6 && hex.length !== 8) return null;
      if (!/^[0-9a-f]+$/.test(hex)) return null;
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
      };
    }

    // rgb()/rgba() — supports comma and space (slash-alpha) syntaxes.
    var m = s.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      var parts = m[1].split(/[\s,\/]+/).filter(Boolean);
      if (parts.length < 3) return null;
      var ch = function (v) {
        return v.indexOf('%') >= 0 ? round(clamp(parseFloat(v) * 2.55, 0, 255)) : clamp(parseFloat(v), 0, 255);
      };
      return {
        r: ch(parts[0]), g: ch(parts[1]), b: ch(parts[2]),
        a: parts[3] != null ? clamp(parseFloat(parts[3]), 0, 1) : 1
      };
    }

    // hsl()/hsla()
    var h = s.match(/^hsla?\(([^)]+)\)$/);
    if (h) {
      var hp = h[1].split(/[\s,\/]+/).filter(Boolean);
      if (hp.length < 3) return null;
      var rgb = hslToRgb(
        parseFloat(hp[0]) / 360,
        parseFloat(hp[1]) / 100,
        parseFloat(hp[2]) / 100
      );
      rgb.a = hp[3] != null ? clamp(parseFloat(hp[3]), 0, 1) : 1;
      return rgb;
    }

    return null;
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2, hue = 0, sat = 0;
    if (max !== min) {
      var d = max - min;
      sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) hue = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) hue = (b - r) / d + 2;
      else hue = (r - g) / d + 4;
      hue /= 6;
    }
    return { h: hue, s: sat, l: l };
  }

  function hslToRgb(h, s, l) {
    h = ((h % 1) + 1) % 1;
    var r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      var p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return { r: round(r * 255), g: round(g * 255), b: round(b * 255), a: 1 };
  }

  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  /**
   * Apply a warm shift to an {r,g,b} color. `amount` is 0..1. We pull the blue
   * channel down and green slightly, which reads as candle/amber warmth without
   * a muddy full sepia. Used both inside the dark transform and, more strongly,
   * for the standalone blue-light layer.
   */
  function warmShift(c, amount) {
    if (!amount) return c;
    var a = clamp(amount, 0, 1);
    return {
      r: c.r,
      g: clamp(c.g * (1 - 0.06 * a), 0, 255),
      b: clamp(c.b * (1 - 0.22 * a), 0, 255),
      a: c.a
    };
  }

  /**
   * The core transform. Given a parsed color and its role, return a new
   * {r,g,b,a}. Roles: 'background' | 'text' | 'border'.
   *
   * Backgrounds get their lightness inverted into a dark band; already-dark
   * backgrounds are left dark (so we never blow a dark site out to white).
   * Text/borders are pushed light. Hue is preserved throughout.
   *
   * opts: { warmth: 0..1, contrast: 0.5..1.5 }
   */
  function transform(c, role, opts) {
    if (!c) return null;
    opts = opts || {};
    var warmth = opts.warmth || 0;
    var hsl = rgbToHsl(c.r, c.g, c.b);
    var L = hsl.l, S = hsl.s, outL, outS = S;

    if (role === 'background') {
      if (L > 0.5) {
        // Light background -> dark. Map [0.5..1] lightness to a dark band.
        outL = (1 - L) * 0.42 + 0.06;      // white -> 0.06, mid -> 0.27
      } else {
        // Already dark-ish -> keep dark, nudge a touch darker for consistency.
        outL = L * 0.85;
      }
      outS = S * 0.55;                       // desaturate bg to avoid neon tints
    } else {
      // text / border / icon foreground
      if (L < 0.5) {
        outL = 0.92 - L * 0.55;             // black -> 0.92, mid -> 0.65
      } else {
        outL = 0.62 + L * 0.33;             // already light -> keep light
      }
      if (role === 'border') outL = clamp(outL * 0.7, 0, 1); // borders subtler
      outS = clamp(S * 0.9, 0, 1);
    }

    var contrast = opts.contrast == null ? 1 : opts.contrast;
    if (contrast !== 1) {
      outL = clamp((outL - 0.5) * contrast + 0.5, 0, 1);
    }
    outL = clamp(outL, 0, 1);

    var out = hslToRgb(hsl.h, clamp(outS, 0, 1), outL);
    out = warmShift(out, warmth);
    out.a = c.a;
    return out;
  }

  function toCss(c) {
    if (!c) return null;
    var r = round(clamp(c.r, 0, 255)), g = round(clamp(c.g, 0, 255)), b = round(clamp(c.b, 0, 255));
    if (c.a >= 1) return '#' + [r, g, b].map(function (x) {
      return (x < 16 ? '0' : '') + x.toString(16);
    }).join('');
    return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + (Math.round(c.a * 1000) / 1000) + ')';
  }

  /** Relative luminance (WCAG-ish), 0..1. Used to detect already-dark colors. */
  function luminance(c) {
    if (!c) return 0;
    var f = function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }

  /**
   * Convenience: take a CSS color string + role + opts, return a transformed
   * CSS string, or null if the input should be left untouched.
   */
  function modify(cssColor, role, opts) {
    var parsed = parse(cssColor);
    if (!parsed) return null;
    return toCss(transform(parsed, role, opts));
  }

  var api = {
    parse: parse, transform: transform, toCss: toCss, modify: modify,
    warmShift: warmShift, luminance: luminance,
    rgbToHsl: rgbToHsl, hslToRgb: hslToRgb, clamp: clamp
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NocturneColor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
