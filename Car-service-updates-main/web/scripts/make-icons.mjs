/**
 * Generates the PWA icons (PNG) with zero dependencies.
 * Run: npm run icons -w web
 *
 * The mark: a white car silhouette on a teal gradient tile.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------- PNG writer
let crcTable = null;
function makeCrcTable() {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
}
function crc32(buf) {
  if (!crcTable) crcTable = makeCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // no filter
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- shapes
function inRoundedRect(nx, ny, x0, y0, x1, y1, r) {
  if (nx < x0 || nx > x1 || ny < y0 || ny > y1) return false;
  if ((nx >= x0 + r && nx <= x1 - r) || (ny >= y0 + r && ny <= y1 - r)) return true;
  const cx = nx < x0 + r ? x0 + r : x1 - r;
  const cy = ny < y0 + r ? y0 + r : y1 - r;
  const dx = nx - cx;
  const dy = ny - cy;
  return dx * dx + dy * dy <= r * r;
}
function inCircle(nx, ny, cx, cy, r) {
  const dx = nx - cx;
  const dy = ny - cy;
  return dx * dx + dy * dy <= r * r;
}
function inTrapezoid(nx, ny, topY, bottomY, topLeft, topRight, bottomLeft, bottomRight) {
  if (ny < topY || ny > bottomY) return false;
  const t = (ny - topY) / (bottomY - topY);
  const l = topLeft + (bottomLeft - topLeft) * t;
  const r = topRight + (bottomRight - topRight) * t;
  return nx >= l && nx <= r;
}

const BG_A = [13, 148, 136]; // teal-600
const BG_B = [15, 99, 94]; // darker teal
const INK = [12, 74, 70];

function colorAt(nx, ny) {
  const t = (nx + ny) / 2;
  let r = BG_A[0] + (BG_B[0] - BG_A[0]) * t;
  let g = BG_A[1] + (BG_B[1] - BG_A[1]) * t;
  let b = BG_A[2] + (BG_B[2] - BG_A[2]) * t;

  const body = inRoundedRect(nx, ny, 0.09, 0.5, 0.91, 0.73, 0.06);
  const cabin = inTrapezoid(nx, ny, 0.37, 0.53, 0.34, 0.66, 0.22, 0.78);
  const window = inTrapezoid(nx, ny, 0.415, 0.505, 0.353, 0.647, 0.28, 0.72);
  const wheelL = inCircle(nx, ny, 0.255, 0.71, 0.115);
  const wheelR = inCircle(nx, ny, 0.745, 0.71, 0.115);
  const hubL = inCircle(nx, ny, 0.255, 0.71, 0.05);
  const hubR = inCircle(nx, ny, 0.745, 0.71, 0.05);
  const ground = ny > 0.845 && ny < 0.885 && nx > 0.14 && nx < 0.86;
  const shine = inCircle(nx, ny, 0.78, 0.575, 0.022);

  if (wheelL || wheelR) {
    if (hubL || hubR) return INK;
    return [255, 255, 255];
  }
  if (body || cabin) {
    if (window && !shine) return INK;
    return [255, 255, 255];
  }
  if (ground) return [8, 60, 57];
  return [r, g, b];
}

function render(size) {
  const px = Buffer.alloc(size * size * 4);
  const S = 3; // supersampling
  const samples = S * S;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const nx = (x + (sx + 0.5) / S) / size;
          const ny = (y + (sy + 0.5) / S) / size;
          const c = colorAt(nx, ny);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const i = (y * size + x) * 4;
      px[i] = Math.round(r / samples);
      px[i + 1] = Math.round(g / samples);
      px[i + 2] = Math.round(b / samples);
      px[i + 3] = 255;
    }
  }
  return encodePng(size, size, px);
}

for (const [size, name] of [
  [192, 'icon-192.png'],
  [512, 'icon-512.png'],
  [180, 'apple-touch-icon.png'],
]) {
  fs.writeFileSync(path.join(outDir, name), render(size));
  console.log('wrote', path.join(outDir, name));
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0d9488"/><stop offset="1" stop-color="#0f635e"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#g)"/>
  <g fill="#ffffff">
    <rect x="46" y="256" width="420" height="118" rx="30"/>
    <path d="M174 190 h164 l58 66 h-280 z"/>
    <circle cx="131" cy="364" r="59"/>
    <circle cx="381" cy="364" r="59"/>
  </g>
  <g fill="#0c4a46">
    <path d="M187 214 h138 l40 42 h-218 z" opacity="0.9"/>
    <circle cx="131" cy="364" r="26"/>
    <circle cx="381" cy="364" r="26"/>
  </g>
</svg>
`;
fs.writeFileSync(path.resolve(here, '..', 'public', 'favicon.svg'), favicon);
console.log('wrote favicon.svg');
