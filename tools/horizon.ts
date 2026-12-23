// Derive the distant scene from the exact native tiles. It has no collision
// data, textures or imagery. Each independently compressed chunk is one cell.
import { createHash } from 'node:crypto';
import { openSync, closeSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { city } from '#city/index.ts';

type Tiles = Record<number, { hash: string }>;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const words = (...values: number[]) => {
  const buf = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => buf.writeUInt32LE(v, i * 4));
  return buf;
};

function mesh(raw: Buffer, id: number, coast: Buffer) {
  const { grid, northExtension } = city;
  const { x, z } = grid.origin(id);
  const width = grid.span * 2,
    pixels = width * width;
  const start = 8 + raw.readUInt32LE(4);
  const map = start + 2 * pixels,
    geometry = map + 2 * pixels + grid.span ** 2;
  if (
    raw.toString('ascii', 0, 4) !== 'EDM1' ||
    geometry > raw.length ||
    (raw.length - geometry) % 72 !== 0
  )
    throw Error('Invalid tile ' + id);
  // Reuse corners of adjacent walls and roofs. Keep the original footprint
  // and roof silhouette while omitting decorative trim and small props.
  const data: number[] = [],
    indices: number[] = [];
  const dict = new Map<string, number>();
  for (let i = geometry; i < raw.length; i += 72) {
    const style = raw.readInt8(i + 15);
    if (style === -11 || style === -12) continue;
    if (style === 0 || style === 65) {
      const ax = raw.readFloatLE(i),
        ay = raw.readFloatLE(i + 4),
        az = raw.readFloatLE(i + 8);
      const dx = raw.readFloatLE(i + 24) - ax,
        dy = raw.readFloatLE(i + 28) - ay,
        dz = raw.readFloatLE(i + 32) - az;
      const ex = raw.readFloatLE(i + 48) - ax,
        ey = raw.readFloatLE(i + 52) - ay,
        ez = raw.readFloatLE(i + 56) - az;
      if ((dy * ez - dz * ey) ** 2 + (dz * ex - dx * ez) ** 2 + (dx * ey - dy * ex) ** 2 < 36)
        continue;
    }
    for (let p = i; p < i + 72; p += 24) {
      const a = raw.readUInt32LE(p),
        b = raw.readUInt32LE(p + 4),
        c = raw.readUInt32LE(p + 8),
        color = raw.readUInt32LE(p + 12) & 0xffffff;
      const key = a + ',' + b + ',' + c + ',' + color;
      let k = dict.get(key);
      if (k === undefined) {
        k = data.length / 4;
        dict.set(key, k);
        data.push(a, b, c, color);
      }
      indices.push(k);
    }
  }
  // Lower-resolution terrain with antialiased land colours. Sampling windows
  // within the tile avoid retaining any survey rasters during gameplay.
  const n = 50;
  const base = data.length / 4;
  const float = new Float32Array(1),
    bits = new Uint32Array(float.buffer);
  const word = (v: number) => {
    float[0] = v;
    return bits[0]!;
  };
  const coastWidth = Math.floor((grid.cols * grid.span) / 4);
  for (let j = 0; j <= n; j++) {
    const row = Math.min(width - 1, Math.floor((j * width) / n));
    let prev = 0,
      h = 0;
    for (let i = 0; i <= n; i++) {
      const col = Math.min(width - 1, Math.floor((i * width) / n));
      while (prev <= col) h = (h + raw.readUInt16LE(start + 2 * (row * width + prev++))) & 65535;
      const px = x + (i * grid.span) / n,
        pz = z + (j * grid.span) / n;
      const water =
        coast[
          Math.floor((pz - grid.north + northExtension) / 4) * coastWidth +
            Math.min(coastWidth - 1, Math.floor((px - grid.west) / 4))
        ] ?? 0;
      let r = 0,
        g = 0,
        b = 0;
      for (let v = -10; v <= 10; v += 4)
        for (let u = -10; u <= 10; u += 4) {
          const sx = Math.max(0, Math.min(width - 1, col + u)),
            sz = Math.max(0, Math.min(width - 1, row + v));
          const rgb = raw.readUInt16LE(map + 2 * (sz * width + sx));
          r += rgb >> 11;
          g += (rgb >> 5) & 63;
          b += rgb & 31;
        }
      const color =
        water >= 208
          ? 0x65306b87
          : 0x64000000 |
            (Math.round((r * 255) / (31 * 36)) << 16) |
            (Math.round((g * 255) / (63 * 36)) << 8) |
            Math.round((b * 255) / (31 * 36));
      data.push(
        word(px),
        word(water >= 208 ? 0 : (h > 55535 ? h - 65536 : h) * 0.01),
        word(pz),
        color,
      );
      if (i < n && j < n) {
        const a = base + j * (n + 1) + i;
        indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    }
  }
  // Extend boundary edges downwards to seal seams against the finer mesh.
  for (let i = 0; i <= n; i++) {
    for (const k of [i, n * (n + 1) + i, i * (n + 1), i * (n + 1) + n]) {
      const a = base + k,
        p = a * 4,
        b = data.length / 4;
      bits[0] = data[p + 1]!;
      data.push(data[p]!, word(float[0]! - 30), data[p + 2]!, data[p + 3]!);
      if (i > 0) {
        const step = (b - (base + (n + 1) ** 2)) % 4 < 2 ? 1 : n + 1;
        indices.push(a - step, a, b, b, b - 4, a - step);
      }
    }
  }
  return Buffer.concat([
    words(data.length / 4, indices.length),
    Buffer.from(new Uint32Array(data).buffer),
    Buffer.from(new Uint32Array(indices).buffer),
  ]);
}

export function buildHorizon(folder: string, tiles: Tiles) {
  const dest = join(folder, 'horizon.bin');
  if (existsSync(dest)) throw Error('Use a fresh horizon destination');
  const coast = gunzipSync(readFileSync(join(folder, 'water.dat')));
  const out = openSync(dest + '.part', 'wx');
  const hash = createHash('sha256');
  const write = (b: Buffer) => {
    hash.update(b);
    writeFileSync(out, b);
  };
  try {
    write(Buffer.concat([Buffer.from('HZN1'), words(city.grid.count)]));
    for (let i = 0; i < city.grid.count; i++) {
      const src = readFileSync(join(folder, i + '.tile'));
      if (sha(src) !== tiles[i]?.hash) throw Error('Wrong source cell ' + i);
      const cell = gzipSync(mesh(gunzipSync(src), i, coast), { level: 2 });
      write(words(i, cell.length));
      write(cell);
      if ((i + 1) % 160 === 0) console.log('Horizon cells', i + 1);
    }
  } finally {
    closeSync(out);
  }
  renameSync(dest + '.part', dest);
  return hash.digest('hex');
}
