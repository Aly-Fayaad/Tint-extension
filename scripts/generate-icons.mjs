import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { resolve } from 'node:path';

// Pure-Node PNG encoder for crisp extension icons with zero external dependencies.
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Rounded-square SDF
function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

// Teardrop / tint droplet SDF in normalized [-1, 1] coords
function dropletSdf(px, py) {
  const y = py - 0.14;
  const r = 0.42;
  if (y >= 0) {
    return Math.hypot(px, y) - r;
  }
  // Upper pointed cone smoothly meeting the circle
  const topY = -0.66;
  const t = clamp((y - topY) / (0 - topY), 0, 1);
  const halfW = r * Math.pow(t, 0.86);
  const dx = Math.abs(px) - halfW;
  const dy = topY - y;
  if (dy > 0) return Math.hypot(px, dy);
  return dx * 0.86;
}

function blendPixel(dst, idx, r, g, b, a) {
  const sa = clamp(a, 0, 1);
  const da = dst[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  dst[idx] = Math.round((r * sa + dst[idx] * da * (1 - sa)) / outA);
  dst[idx + 1] = Math.round((g * sa + dst[idx + 1] * da * (1 - sa)) / outA);
  dst[idx + 2] = Math.round((b * sa + dst[idx + 2] * da * (1 - sa)) / outA);
  dst[idx + 3] = Math.round(outA * 255);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.5 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      // Soft rounded squircle tile
      const tileDist = roundedRectSdf(nx, ny, 0, 0, 0.88, 0.88, 0.42);
      const tileAlpha = 1 - smoothstep(-aa, aa, tileDist);
      if (tileAlpha <= 0) continue;

      // Deep midnight indigo-slate gradient
      const gT = clamp((nx + ny + 1.8) / 3.6, 0, 1);
      let r = lerp(24, 34, gT);
      let g = lerp(31, 46, gT);
      let b = lerp(58, 79, gT);

      // Subtle glow top-left
      const glow = Math.exp(-((nx + 0.35) ** 2 + (ny + 0.45) ** 2) * 2.1);
      r = lerp(r, 99, glow * 0.38);
      g = lerp(g, 130, glow * 0.35);
      b = lerp(b, 246, glow * 0.42);

      blendPixel(buf, idx, r, g, b, tileAlpha);

      // Droplet filled with vibrant split tint swatch (indigo -> warm amber/teal glint)
      const dropDist = dropletSdf(nx, ny);
      const dropAlpha = 1 - smoothstep(-aa * 1.4, aa * 1.4, dropDist);
      if (dropAlpha > 0) {
        const dt = clamp((ny + 0.65) / 1.2, 0, 1);
        const side = smoothstep(-0.08, 0.08, nx + ny * 0.15);
        // Left half: bright sky/indigo; Right half: soft warm gold/cream (representing light <-> dark remap)
        const lr = lerp(110, 129, dt);
        const lg = lerp(231, 140, dt);
        const lb = lerp(183, 248, dt);

        const rr = lerp(253, 248, dt);
        const rg = lerp(230, 250, dt);
        const rb = lerp(138, 252, dt);

        let dr = lerp(lr, rr, side);
        let dg = lerp(lg, rg, side);
        let db = lerp(lb, rb, side);

        // Soft highlight sheen
        const sheen = Math.exp(-((nx + 0.16) ** 2 + (ny - 0.05) ** 2) * 14);
        dr = lerp(dr, 255, sheen * 0.25);
        dg = lerp(dg, 255, sheen * 0.25);
        db = lerp(db, 255, sheen * 0.25);

        blendPixel(buf, idx, dr, dg, db, dropAlpha * tileAlpha);
      }

      // Subtle crisp inner border
      const rim = Math.exp(-Math.pow((tileDist + 0.03) / 0.025, 2));
      blendPixel(buf, idx, 255, 255, 255, rim * 0.12 * tileAlpha);
    }
  }
  return encodePng(size, size, buf);
}

const outDir = resolve(process.cwd(), 'public/icons');
mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  writeFileSync(resolve(outDir, `icon-${size}.png`), renderIcon(size));
}
console.log('Generated Tint icons in public/icons/');
