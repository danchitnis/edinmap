import type { Batch } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { campusBuilding } from './campus.ts';
import { local } from './frame.ts';

// The two lawn views constrain the south elevation. Preserve the mapped
// projecting bays and use the shared stone window layout on unseen walls.
export function muirhouse(m: Batch, b: Building, y: number) {
  const stone = 0xa69a84,
    trim = 0xbfb098,
    slate = 0x494b4c,
    dark = 0x373b40;
  const shell: Building = [...b];
  shell[2] = 82;
  campusBuilding(
    m,
    shell,
    { c: stone },
    { cell: 217, part: 1, id: b[0], facade: 'stone', floors: 2 },
  );
  const f = local(m, -1392.3, y, -4360.1, 0.072);
  f.box(0, 8.2, -6, 28.5, 0.44, 11.9, slate);
  for (const [u, v, w, top] of [
    [-11, -3, 6.3, 14.6],
    [12, -2, 4.2, 9.6],
  ] as const) {
    f.box(u, 0, v, w, top, w, stone);
    for (const h of [3.85, 8, top - 0.72]) f.box(u, h, v, w + 0.33, 0.29, w + 0.33, trim);
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        f.box(u + s * (w / 2 - 0.33), top - 0.8, v + t * (w / 2 - 0.33), 0.81, 1.53, 0.81, stone);
        f.box(u + s * (w / 2 - 0.33), top + 0.73, v + t * (w / 2 - 0.33), 0.96, 0.2, 0.96, trim);
      }
    for (let i = 0; i < 4; i++) {
      const face = local(m, ...f.p(u, 0, v), 0.072 + (i * Math.PI) / 2);
      for (let j = 0; j < 5; j++)
        face.box(((j - 2) * w) / 5, top, w / 2 - 0.21, 0.56, 0.37, 0.45, stone);
      for (const h of top > 12 ? [1, 5, 10] : [1, 5]) {
        face.box(0, h, w / 2, 1.28, 2.27, 0.18, dark);
        face.box(0, h, w / 2 + 0.11, 0.11, 2.27, 0.12, trim);
        face.box(0, h + 1.4, w / 2 + 0.11, 1.3, 0.1, 0.15, trim);
      }
    }
  }
  for (const [u, v] of [
    [-6, 0.1],
    [-0.2, 3.98],
    [6, 1.55],
  ] as const) {
    f.box(u, 0, v - 0.84, 4.25, 8.3, 2, stone);
    for (const h of [1, 5]) {
      f.box(u, h, v + 0.18, 1.81, 2.44, 0.18, dark);
      f.box(u, h + 1.38, v + 0.3, 1.8, 0.14, 0.12, trim);
      for (const dx of [-0.31, 0.31]) f.box(u + dx, h, v + 0.3, 0.1, 2.44, 0.11, trim);
    }
    const peak = f.p(u, 10.55, v + 0.16);
    m.tri(f.p(u - 2.21, 8.3, v + 0.16), f.p(u + 2.21, 8.3, v + 0.16), peak, stone);
    for (const side of [-1, 1]) {
      const dx = u + side * 2.21;
      m.quad(f.p(dx, 8.3, v + 0.16), peak, f.p(u, 10.55, -9), f.p(dx, 8.3, -9), slate);
      f.bar([dx, 8.3, v + 0.16], [u, 10.55, v + 0.16], 0.15, trim);
    }
  }
  f.box(-6, 0, 0.43, 2, 3.12, 0.21, 0x372a20);
  for (const u of [-7, -3, 2.5, 8.8]) {
    f.box(u, 8, -5, 0.89, 3.55, 0.89, stone);
    f.box(u, 11.4, -5, 1.08, 0.32, 1.08, trim);
  }
}
