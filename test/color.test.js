/* Minimal zero-dependency test runner for the color engine. Run: node test/color.test.js */
var C = require('../src/engine/color.js');

var pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.error('  FAIL: ' + msg); } }
function approx(a, b, eps) { return Math.abs(a - b) <= (eps == null ? 1 : eps); }

// --- parse ---
ok(C.parse('#fff').r === 255 && C.parse('#fff').g === 255, '#fff -> white');
ok(C.parse('#000000').r === 0, '#000000 -> black');
ok(approx(C.parse('#ff000080').a, 0.5, 0.01), '8-digit hex alpha');
var rgb = C.parse('rgb(10, 20, 30)');
ok(rgb.r === 10 && rgb.g === 20 && rgb.b === 30, 'rgb() parse');
ok(approx(C.parse('rgba(0,0,0,0.4)').a, 0.4), 'rgba alpha');
ok(C.parse('rgb(50% 0% 100%)').b === 255, 'rgb percent + space syntax');
var hsl = C.parse('hsl(0, 100%, 50%)');
ok(hsl.r === 255 && hsl.g === 0 && hsl.b === 0, 'hsl red');
ok(C.parse('white').r === 255, 'named color white');
ok(C.parse('transparent') === null, 'transparent -> passthrough null');
ok(C.parse('currentColor') === null, 'currentColor -> null');
ok(C.parse('var(--x)') === null, 'var() -> null');
ok(C.parse('linear-gradient(...)') === null, 'gradient string -> null');
ok(C.parse('') === null && C.parse(null) === null, 'empty/null -> null');
ok(C.parse('#12345') === null, 'malformed hex -> null');

// --- round-trip / toCss ---
ok(C.toCss(C.parse('#abcdef')) === '#abcdef', 'hex round-trips');
ok(C.toCss({ r: 0, g: 0, b: 0, a: 0.5 }) === 'rgba(0, 0, 0, 0.5)', 'alpha -> rgba string');

// --- luminance ---
ok(C.luminance(C.parse('#ffffff')) > 0.99, 'white luminance ~1');
ok(C.luminance(C.parse('#000000')) < 0.01, 'black luminance ~0');

// --- transform: backgrounds ---
var whiteBg = C.transform(C.parse('#ffffff'), 'background', {});
ok(C.luminance(whiteBg) < 0.1, 'white background -> dark');
var darkBg = C.transform(C.parse('#111111'), 'background', {});
ok(C.luminance(darkBg) < 0.1, 'already-dark background stays dark (no blow-out)');
ok(C.luminance(darkBg) <= C.luminance(C.parse('#111111')) + 0.02, 'dark bg not lightened');

// --- transform: text ---
var blackText = C.transform(C.parse('#000000'), 'text', {});
ok(C.luminance(blackText) > 0.6, 'black text -> light');
var whiteText = C.transform(C.parse('#ffffff'), 'text', {});
ok(C.luminance(whiteText) > 0.6, 'white text stays light');

// --- hue preservation ---
var blueBg = C.transform(C.parse('#1a54c8'), 'background', {});
var h1 = C.rgbToHsl(blueBg.r, blueBg.g, blueBg.b).h;
var h0 = C.rgbToHsl(0x1a, 0x54, 0xc8).h;
ok(approx(h1 * 360, h0 * 360, 12), 'background hue roughly preserved');

// --- alpha preserved through transform ---
ok(approx(C.transform(C.parse('rgba(255,255,255,0.3)'), 'background', {}).a, 0.3, 0.001), 'alpha preserved');

// --- warmth pulls blue down ---
var cool = C.transform(C.parse('#808080'), 'background', { warmth: 0 });
var warm = C.transform(C.parse('#808080'), 'background', { warmth: 1 });
ok(warm.b < cool.b, 'warmth reduces blue channel');
ok(warm.r >= cool.r - 1, 'warmth keeps red roughly steady');

// --- modify() convenience + passthrough ---
ok(C.modify('#ffffff', 'background', {}) !== null, 'modify returns value for real color');
ok(C.modify('transparent', 'background', {}) === null, 'modify passthrough stays null');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
