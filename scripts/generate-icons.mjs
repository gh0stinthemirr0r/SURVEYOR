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

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.6 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(u, v);
      const angle = Math.atan2(v, u); // -pi..pi

      const px = [0, 0, 0, 0];
      const boxDist = sdRoundedBox(u, v, 0.9, 0.9, 0.38);
      const mask = 1 - smoothstep(-aa, aa, boxDist);

      if (mask > 0.001) {
        // Obsidian radial gradient background
        const bgGlow = Math.exp(-r * r * 2.2);
        const br = Math.round(5 + bgGlow * 8);
        const bg = Math.round(9 + bgGlow * 28);
        const bb = Math.round(16 + bgGlow * 34);
        blend(px, br, bg, bb, mask);

        // Subtle border ring
        const border = 1 - smoothstep(0.0, aa * 1.4, Math.abs(boxDist + 0.025) - 0.018);
        blend(px, 0, 245, 180, border * 0.42 * mask);

        // Radar sweep wedge pointing upper-right (-1.1 to -0.1 rad)
        const sweepStart = -1.25;
        const sweepDiff = ((angle - sweepStart + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        if (r < 0.72) {
          const wedge = Math.exp(-Math.pow(Math.max(0, -sweepDiff), 1.4) * 3.2);
          if (angle > sweepStart - 0.95 && angle < sweepStart + 0.06) {
            const fade = smoothstep(0.72, 0.1, r);
            blend(px, 0, 245, 180, (1 - smoothstep(sweepStart - 0.95, sweepStart, angle)) * 0.0 + (angle <= sweepStart ? smoothstep(sweepStart - 0.95, sweepStart, angle) * 0.28 : 0) * fade * mask);
          }
          // Bright leading sweep line
          const perp = Math.abs(Math.sin(angle - sweepStart) * r);
          const along = Math.cos(angle - sweepStart) * r;
          if (along > 0 && along < 0.72) {
            const lineA = (1 - smoothstep(0.0, 0.028 + aa, perp)) * 0.9;
            blend(px, 0, 245, 180, lineA * mask);
          }
          void wedge;
        }

        // Concentric orbital rings
        const ringRadii = [0.68, 0.46, 0.24];
        const ringAlphas = [0.78, 0.52, 0.42];
        for (let i = 0; i < ringRadii.length; i++) {
          const d = Math.abs(r - ringRadii[i]);
          const w = i === 0 ? 0.022 : 0.015;
          const a = (1 - smoothstep(0, aa * 1.4, d - w)) * ringAlphas[i];
          const col = i === 1 ? [0, 212, 255] : [0, 245, 180];
          blend(px, col[0], col[1], col[2], a * mask);
        }

        // Crosshair axes
        const axD = Math.min(Math.abs(u), Math.abs(v));
        if (r > 0.12 && r < 0.78) {
          const cross = (1 - smoothstep(0, aa * 1.3, axD - 0.008)) * 0.35;
          blend(px, 0, 212, 255, cross * mask);
        }

        // Central glowing diamond core
        const diamond = Math.abs(u) + Math.abs(v);
        const coreGlow = Math.exp(-diamond * diamond * 52) * 0.85;
        blend(px, 0, 245, 180, coreGlow * mask);
        const core = 1 - smoothstep(0.11 - aa, 0.11 + aa, diamond);
        blend(px, 215, 255, 244, core * mask);

        // Orbiting satellite nodes
        const nodes = [
          { x: 0.46 * Math.cos(-0.6), y: 0.46 * Math.sin(-0.6), r: 0.075, c: [0, 245, 180] },
          { x: 0.68 * Math.cos(2.3), y: 0.68 * Math.sin(2.3), r: 0.068, c: [0, 212, 255] },
          { x: 0.46 * Math.cos(0.95), y: 0.46 * Math.sin(0.95), r: 0.058, c: [157, 108, 255] },
        ];
        for (const n of nodes) {
          const nd = Math.hypot(u - n.x, v - n.y);
          const ng = Math.exp(-nd * nd * 120) * 0.65;
          blend(px, n.c[0], n.c[1], n.c[2], ng * mask);
          const na = 1 - smoothstep(n.r - aa, n.r + aa, nd);
          blend(px, 235, 255, 250, na * mask);
        }
      }

      rgba[idx] = px[0];
      rgba[idx + 1] = px[1];
      rgba[idx + 2] = px[2];
      rgba[idx + 3] = px[3];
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
