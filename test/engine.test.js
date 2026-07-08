/* Tests for the pure string helpers in the theming engine. Run: node test/engine.test.js */
require('../src/engine/color.js');            // populates globalThis.NocturneColor
var E = require('../src/engine/css.js');
var C = globalThis.NocturneColor;

var pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.error('  FAIL: ' + msg); } }

var opts = { warmth: 40, brightness: 100, contrast: 1, dimImages: 10 };

// role mapping
ok(E.roleFor('background-color') === 'background', 'background-color -> background');
ok(E.roleFor('color') === 'text', 'color -> text');
ok(E.roleFor('border-top-color') === 'border', 'border side -> border');
ok(E.roleFor('font-size') === null, 'non-color prop -> null');
ok(E.roleFor('box-shadow') === 'border', 'box-shadow -> border role');

// rewriteValue: plain color
var bg = E.rewriteValue('#ffffff', 'background', opts);
ok(C.luminance(C.parse(bg)) < 0.1, 'white bg value rewritten dark');
var txt = E.rewriteValue('#000000', 'text', opts);
ok(C.luminance(C.parse(txt)) > 0.6, 'black text value rewritten light');

// rewriteValue: leaves url() alone
ok(E.rewriteValue('url(https://x/y-red-rgb.png)', 'background', opts) === 'url(https://x/y-red-rgb.png)',
  'url() left untouched');
// SVG refs whose id looks like hex must NOT be rewritten
ok(E.rewriteValue('url(#abcdef)', 'text', opts) === 'url(#abcdef)', 'fill:url(#abcdef) preserved');
ok(E.rewriteValue('url(#fade)', 'text', opts) === 'url(#fade)', 'clip-path:url(#fade) preserved');
// but a real hex sitting next to a url() is still transformed
var mixv = E.rewriteValue('url(#grad) #ffffff', 'background', opts);
ok(mixv.indexOf('url(#grad)') === 0 && mixv.indexOf('#ffffff') < 0, 'url ref kept, adjacent color rewritten');

// rewriteValue: gradient with multiple stops -> all transformed, structure kept
var grad = E.rewriteValue('linear-gradient(90deg, #ffffff 0%, #eeeeee 100%)', 'background', opts);
ok(grad.indexOf('linear-gradient(90deg,') === 0, 'gradient keyword/structure preserved');
ok(grad.indexOf('#ffffff') < 0 && grad.indexOf('#eeeeee') < 0, 'both gradient stops rewritten');
ok(grad.indexOf('0%') > 0 && grad.indexOf('100%') > 0, 'gradient stop positions preserved');

// rewriteValue: box-shadow with color + lengths
var sh = E.rewriteValue('0 2px 8px rgba(0,0,0,0.4)', 'border', opts);
ok(sh.indexOf('0 2px 8px') === 0, 'shadow offsets/blur preserved');
ok(sh.indexOf('rgba(0, 0, 0, 0.4)') < 0, 'shadow color rewritten');

// rewriteValue: no color -> value returned unchanged (identity)
ok(E.rewriteValue('12px', 'text', opts) === '12px', 'value with no color unchanged');

// var role inference by name and by value
ok(E.roleForVar('--surface-1', '#ffffff') === 'background', 'name hints surface -> background');
ok(E.roleForVar('--text-primary', '#111111') === 'text', 'name hints text -> text');
ok(E.roleForVar('--brand-x', '#ffffff') === 'background', 'unknown light var -> background');
ok(E.roleForVar('--brand-x', '#111111') === 'text', 'unknown dark var -> text');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
