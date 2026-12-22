import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(process.argv[2] || 'src-tauri/icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function blend(dst, r, g, b, a) {
  const sa = clamp01(a);
  const da = dst[3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[0] = Math.round((r * sa + dst[0] * da * (1 - sa)) / outA);
  dst[1] = Math.round((g * sa + dst[1] * da * (1 - sa)) / outA);
  dst[2] = Math.round((b * sa + dst[2] * da * (1 - sa)) / outA);
  dst[3] = Math.round(outA * 255);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

/** Distance from a point to the segment a-b. */
function sdSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

/**
 * The map symbol for a triangulation station, a triangle around a dot: the fixed point a survey is
 * measured from. Same mark as in the app header.
 */
function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.1 / size;
  const small = size <= 32;
  const half = small ? 0.96 : 0.9;
  const stroke = small ? 0.105 : 0.075;
  const dot = small ? 0.13 : 0.115;
  const top = [0, -0.52];
  const left = [-0.6, 0.48];
  const right = [0.6, 0.48];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const px = [0, 0, 0, 0];

      const tile = 1 - smoothstep(-aa, aa, sdRoundedBox(u, v, half, half, 0.3));
      if (tile > 0) {
        blend(px, 15, 108, 160, tile);
        const edge = Math.min(sdSegment(u, v, top, left), sdSegment(u, v, left, right), sdSegment(u, v, right, top));
        blend(px, 255, 255, 255, 1 - smoothstep(stroke - aa, stroke + aa, edge));
        blend(px, 255, 255, 255, 1 - smoothstep(dot - aa, dot + aa, Math.hypot(u, v - 0.15)));
      }
      rgba.set(px, (y * size + x) * 4);
    }
  }
  return encodePng(size, rgba);
}

function buildIco(pngBuffers) {
  // Modern Windows ICO supports embedded PNG streams directly
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type icon
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  for (let i = 0; i < count; i++) {
    const { size, data } = pngBuffers[i];
    const e = i * 16;
    dir[e] = size >= 256 ? 0 : size;
    dir[e + 1] = size >= 256 ? 0 : size;
    dir[e + 2] = 0;
    dir[e + 3] = 0;
    dir.writeUInt16LE(1, e + 4); // planes
    dir.writeUInt16LE(32, e + 6); // bpp
    dir.writeUInt32LE(data.length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += data.length;
  }
  return Buffer.concat([header, dir, ...pngBuffers.map((p) => p.data)]);
}

const p16 = renderIcon(16);
const p32 = renderIcon(32);
const p48 = renderIcon(48);
const p128 = renderIcon(128);
const p256 = renderIcon(256);

fs.writeFileSync(path.join(outDir, '32x32.png'), p32);
fs.writeFileSync(path.join(outDir, '128x128.png'), p128);
fs.writeFileSync(path.join(outDir, '128x128@2x.png'), p256);
fs.writeFileSync(path.join(outDir, 'icon.png'), p256);
fs.writeFileSync(
  path.join(outDir, 'icon.ico'),
  buildIco([
    { size: 16, data: p16 },
    { size: 32, data: p32 },
    { size: 48, data: p48 },
    { size: 128, data: p128 },
    { size: 256, data: p256 },
  ]),
);

console.log('Generated Surveyor icons in', outDir);
