/*
 * Generates the extension icons (a warm crescent moon on a dark rounded tile)
 * with no image libraries -- just a hand-rolled PNG encoder over zlib.
 * Run: node tools/generate-icons.js
 */
var zlib = require('zlib');
var fs = require('fs');
var path = require('path');

var CRC = (function () {
  var t = [];
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return function (buf) {
    var c = 0xffffffff;
    for (var i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function chunk(type, data) {
  var len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  var typeBuf = Buffer.from(type, 'ascii');
  var body = Buffer.concat([typeBuf, data]);
  var crc = Buffer.alloc(4); crc.writeUInt32BE(CRC(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, pixels /* RGBA Uint8 length size*size*4 */) {
  var sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  var ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  var stride = size * 4;
  var raw = Buffer.alloc((stride + 1) * size);
  for (var y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  var idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function mix(a, b, t) { return Math.round(a + (b - a) * t); }

function drawMoon(size) {
  var px = Buffer.alloc(size * size * 4);
  var bg = [27, 27, 29];      // dark tile
  var moon = [224, 168, 102]; // warm amber
  var radius = size * 0.22;    // corner radius
  var cx = size * 0.56, cy = size * 0.46, mr = size * 0.30; // moon
  var ox = size * 0.72, oy = size * 0.36, orr = size * 0.27; // carve circle
  function aa(d) { return Math.max(0, Math.min(1, 0.5 - d)); } // 1px antialias band

  for (var y = 0; y < size; y++) {
    for (var x = 0; x < size; x++) {
      var i = (y * size + x) * 4;
      // rounded-rect coverage
      var dx = Math.max(radius - x, x - (size - radius), 0);
      var dy = Math.max(radius - y, y - (size - radius), 0);
      var corner = Math.sqrt(dx * dx + dy * dy) - radius;
      var tileA = aa(corner);
      if (tileA <= 0) { px[i + 3] = 0; continue; }

      var r = bg[0], g = bg[1], b = bg[2];
      // moon disc minus carve disc -> crescent
      var dm = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) - mr;
      var dc = Math.sqrt((x - ox) * (x - ox) + (y - oy) * (y - oy)) - orr;
      var moonA = Math.min(aa(dm), 1 - aa(dc));
      if (moonA > 0) {
        r = mix(r, moon[0], moonA); g = mix(g, moon[1], moonA); b = mix(b, moon[2], moonA);
      }
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = Math.round(255 * tileA);
    }
  }
  return px;
}

var outDir = path.join(__dirname, '..', 'icons');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
[16, 32, 48, 128].forEach(function (s) {
  var png = encodePng(s, drawMoon(s));
  fs.writeFileSync(path.join(outDir, 'icon' + s + '.png'), png);
  console.log('wrote icons/icon' + s + '.png (' + png.length + ' bytes)');
});
