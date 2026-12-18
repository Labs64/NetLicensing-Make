// Writes assets/icon.png (512 × 512) from the official NetLicensing mark, assets/netlicensing.svg.
// Make recolors app logos: black is shown white, transparent is shown in the theme color and half
// transparent a shade between. So the background is left out, white becomes black and the orange
// square a shade.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const SIZE = 512;
const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
/** Fill color of the SVG to the alpha of the black pixel; the theme color is left transparent. */
const ALPHA = { '#8d2f12': null, '#fff': 255, '#f19518': 120 };

// The mark consists of rectangles on a 200 × 200 grid: `M x y h width v height H x z`.
const svg = readFileSync(join(ASSETS, 'netlicensing.svg'), 'utf8');
const rectangles = [...svg.matchAll(/<path fill="(#[0-9a-f]+)" d="M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)H[\d.]+z"/g)]
  .map(([, fill, ...numbers]) => ({ fill, box: numbers.map(Number) }));
if (rectangles.length !== svg.split('<path').length - 1 || rectangles.some((r) => !(r.fill in ALPHA))) {
  throw new Error('assets/netlicensing.svg has a shape or color this script does not know.');
}

const pixels = Buffer.alloc(SIZE * (SIZE * 4 + 1));
for (const { fill, box: [x, y, width, height] } of rectangles) {
  if (ALPHA[fill] === null) continue;
  const scale = (v) => Math.round((v * SIZE) / 200);
  for (let row = scale(y); row < scale(y + height); row++) {
    for (let column = scale(x); column < scale(x + width); column++) {
      pixels.set([0, 0, 0, ALPHA[fill]], row * (SIZE * 4 + 1) + 1 + column * 4);
    }
  }
}

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header.set([8, 6, 0, 0, 0], 8); // 8 bit RGBA

writeFileSync(join(ASSETS, 'icon.png'), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))
]));
