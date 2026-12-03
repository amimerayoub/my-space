// Generates the app icons and the Open Graph image as PNGs with no
// dependencies (zlib only), so `npm run icons` works offline and the output is
// deterministic. Run: node scripts/gen_icons.mjs
//
// Art: the emu mark — a rounded gradient tile (electric blue → cyan) on the
// neutral black stage, with a dark "beam" cut through it. Same geometry as
// public/icon.svg, which is what the browser tab uses.

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(width, height, pixelAt) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelAt(x, y, width, height);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
      raw[o++] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const lerp = (a, b, t) => Math.round(a + (b - a) * t);

function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

const BLUE = [45, 107, 255]; // #2D6BFF
const CYAN = [0, 229, 255]; // #00E5FF
const INK = [4, 8, 12];

/** Rounded-square distance: inside the tile? */
function tile(x, y, size, pad, radius) {
  const s = size - pad * 2;
  const cx = x - pad;
  const cy = y - pad;
  if (cx < 0 || cy < 0 || cx >= s || cy >= s) return false;
  const r = Math.min(radius, s / 2);
  const dx = Math.max(r - cx, cx - (s - r), 0);
  const dy = Math.max(r - cy, cy - (s - r), 0);
  return dx * dx + dy * dy <= r * r;
}

function mark(size) {
  const pad = size * 0.08;
  const radius = size * 0.24;
  return (x, y) => {
    if (!tile(x, y, size, pad, radius)) return [0, 0, 0, 255];
    const t = (x + y) / (2 * size);
    let [r, g, b] = mix(BLUE, CYAN, t);
    // the beam: a dark horizontal band, and a dot for the "cursor"
    const bandTop = size * 0.44;
    const bandH = size * 0.1;
    const inBand = y > bandTop && y < bandTop + bandH && x > pad + size * 0.2 && x < size - pad - size * 0.2;
    const dotR = size * 0.075;
    const dx = x - (size * 0.5 + size * 0.16);
    const dy = y - (bandTop + bandH / 2);
    const inDot = dx * dx + dy * dy < dotR * dotR;
    if (inBand || inDot) [r, g, b] = INK;
    return [r, g, b, 255];
  };
}

function out(rel, buf) {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buf);
  console.log('wrote', rel, buf.length, 'bytes');
}

for (const size of [192, 512]) out(`public/icons/icon-${size}.png`, png(size, size, mark(size)));
out('public/icons/maskable-icon-512.png', png(512, 512, mark(512)));
out('public/icons/apple-touch-icon.png', png(180, 180, mark(180)));
out('public/icon-512.png', png(512, 512, mark(512)));

// Open Graph card: 1200×630, black stage, the mark, nothing else (text is
// drawn by the browser from the page title/description).
const W = 1200;
const H = 630;
const tilePx = 240;
const ox = 80;
const oy = (H - tilePx) / 2;
const inner = mark(tilePx);
out(
  'public/og.png',
  png(W, H, (x, y) => {
    if (x >= ox && x < ox + tilePx && y >= oy && y < oy + tilePx) return inner(x - ox, y - oy);
    const t = x / W;
    const [r, g, b] = mix([0, 0, 0], [13, 13, 13], t);
    return [r, g, b, 255];
  }),
);
