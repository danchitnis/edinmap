// Offline relief based on mapped storeys and the surveyed envelope. Bay spacing
// is inferred, not a measured claim about the individual windows.
import { Batch } from '../../shared/geometry.ts';
import type { Tile } from './data.ts';

export const enhancements = new Map([
  [84523702, 2.65],
  [84804004, 2.55],
  [84876384, 2.45],
  [141741172, 2.6],
]);

export function facade(tile: Tile, index: number) {
  const [id, base, height, , , , rings] = tile.b[index]!;
  const spacing = enhancements.get(id),
    levels = tile.f?.[index]?.l;
  if (!spacing || !levels) return;
  const m = new Batch(),
    ring = rings[0]!,
    storey = (height / 10 - 2) / levels;
  if (storey < 2.3 || storey > 5) return;
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i]! / 10,
      z = ring[i + 1]! / 10,
      dx = ring[(i + 2) % ring.length]! / 10 - x,
      dz = ring[(i + 3) % ring.length]! / 10 - z;
    const length = Math.hypot(dx, dz),
      angle = Math.atan2(dz, dx);
    if (length < 3) continue;
    const bays = Math.max(1, Math.round(length / spacing));
    for (let floor = 1; floor < levels; floor++) {
      const y = base / 10 + floor * storey + 0.62;
      for (let bay = 0; bay < bays; bay++) {
        const t = (bay + 0.5) / bays,
          u = x + dx * t,
          v = z + dz * t;
        const h = Math.min(storey * 0.61, 2.05);
        m.box(u, y, v, 1.22, h, 0.16, 0x354552, angle);
        m.box(u, y - 0.12, v, 1.52, 0.14, 0.39, 0xd0c1a5, angle);
        m.box(u, y + h, v, 1.46, 0.17, 0.31, 0xb29e82, angle);
        m.box(u, y + h * 0.48, v, 1.22, 0.055, 0.19, 0xd6cfbd, angle);
        m.box(u, y, v, 0.055, h, 0.19, 0xd6cfbd, angle);
      }
    }
  }
  return m.finish();
}

// The northern wall of the former ordnance store. Project the measured
// horizontal openings onto the two mapped wall segments either side of the
// projecting stair. The height, recess depth and mouldings remain estimates.
export function castleRelief(
  tile: Tile,
  index: number,
  rows: { offset: number; width: number }[][],
) {
  const [id, base, height, , , , rings] = tile.b[index]!;
  const ring = rings[0]!;
  if (id !== 82599952 || ring[36] !== 25665 || ring[0] !== 25313)
    throw Error('Castle footprint changed');
  const m = new Batch();
  const eave = (base + height) / 10 - 3.2;
  const length = Math.hypot(35.2, 4.2);
  for (const [start, end, first, last] of [
    [18, 19, 0, 2],
    [24, 0, 2, 6],
  ] as const) {
    const x = ring[start * 2]! / 10,
      z = ring[start * 2 + 1]! / 10;
    const dx = ring[end * 2]! / 10 - x,
      dz = ring[end * 2 + 1]! / 10 - z;
    const w = Math.hypot(dx, dz),
      angle = Math.atan2(dz, dx);
    const box = (u: number, y: number, d: number, b: number, h: number, t: number, c: number) => {
      m.box(x + (dx * u - dz * d) / w, y, z + (dz * u + dx * d) / w, b, h, t, c, angle);
    };
    box(w / 2, eave - 8.6, 0.05, w, 8.65, 0.16, 0x9e8a76);
    box(w / 2, eave, 0.12, w, 0.24, 0.36, 0xc9b399);
    for (const [r, row] of rows.entries())
      for (const bay of row.slice(first, last)) {
        const u = bay.offset * length - Math.hypot(x - 2566.5, z + 1050.6);
        const width = bay.width * length,
          h = r === 0 ? 2.42 : 1.56,
          y = eave - (r === 0 ? 2.03 : 5.8);
        if (u < width / 2 || u > w - width / 2) throw Error('Opening outside surveyed wall');
        box(u, y - 0.17, 0.18, width + 0.44, h + 0.34, 0.26, 0xcab398);
        box(u, y, 0.31, width, h, 0.05, 0x445666);
        box(u, y - 0.18, 0.29, width + 0.56, 0.16, 0.5, 0xdeceb4);
        for (const k of [1, 2, 3]) box(u, y + (k * h) / 4, 0.35, width, 0.045, 0.06, 0xefe3cb);
        box(u, y, 0.35, 0.05, h, 0.055, 0xefe3cb);
        if (r === 0) {
          const point = (a: number, b: number, d: number): [number, number, number] => [
            x + (dx * (u + a) - dz * d) / w,
            y + h + b,
            z + (dz * (u + a) + dx * d) / w,
          ];
          m.tri(point(-1, 0, 0.34), point(1, 0, 0.34), point(0, 1.32, 0.34), 0x947a61);
          for (const s of [-1, 1])
            m.quad(
              point(s * 1.12, 0, 0.45),
              point(0, 1.43, 0.45),
              point(0, 1.43, -2.6),
              point(s * 1.12, 0, -2.6),
              0x474a50,
            );
        }
      }
  }
  return m.finish();
}
