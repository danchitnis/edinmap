import type { Batch, V } from '../../shared/geometry.ts';
import type { Edge } from '../../shared/tile.ts';
import type { DeckFinish } from './bridgePaint.ts';
import { beam } from './bridges.ts';

// Survey coordinates and widths are decimetres. Compare at the middle
// of a section, independent of the direction of the adjacent way.
export function deckSide(
  edge: Edge,
  sign: number,
  finishes: Map<Edge, DeckFinish>,
  walls: Edge[],
  raised = false,
) {
  const [x, z, u, v, y, h, w] = edge;
  const len = Math.hypot(u - x, v - z);
  const nx = (sign * (v - z)) / len,
    nz = (sign * (x - u)) / len;
  const mx = (x + u) / 2,
    mz = (z + v) / 2;
  function distance(other: Edge) {
    const [a, b, c, d, p, q] = other,
      dx = c - a,
      dz = d - b,
      l = Math.hypot(dx, dz);
    if (!l || Math.abs(dx * nx + dz * nz) > 0.3 * l) return Infinity;
    const t = ((mx - a) * dx + (mz - b) * dz) / (l * l);
    if (t * l < -3 || (t - 1) * l > 3 || Math.abs(p + (q - p) * t - (y + h) / 2) > 7)
      return Infinity;
    return (a + t * dx - mx) * nx + (b + t * dz - mz) * nz;
  }
  const path = finishes.get(edge)?.street[0] === 'walk';
  const mapped = walls.some((e) => Math.abs(distance(e) - w!) < 9);
  let gap = Infinity,
    walk = false;
  for (const [e, { street }] of finishes) {
    if (e === edge || !e[6] || street[0] === 'steps') continue;
    const dist = distance(e);
    if (dist < 5 || dist - e[6] - w! >= gap) continue;
    gap = dist - e[6] - w!;
    walk = street[0] === 'walk';
  }
  // Leave the inside of a shared deck open. A footway gets the
  // parapet on its outside edge, beyond the raised pavement.
  if (path) {
    if (raised) {
      // The caller asks from the opposite side of the path to find
      // its adjoining road. Keep that shared boundary open.
      for (const [other] of finishes) {
        if (other === edge || !other[6]) continue;
        const d = distance(other);
        if (d < -5 && -d < w! + other[6] + 25) return;
      }
    } else if (walk) return;
    if (gap > 25 && !raised) return;
    return {
      shoulder: 0.17,
      rail: !walls.some((e) => Math.abs(distance(e) + w!) < 9),
      footway: false,
    };
  }
  if (!walk && gap < 1) return;
  const shared = gap <= (walk ? 25 : 45);
  const shoulder = shared ? Math.max(0.16, (walk ? gap : gap / 2) * 0.1 + 0.06) : 0.46;
  return { shoulder, rail: !mapped, footway: shared && walk };
}

export function roadEdge(
  m: Batch,
  at: (end: 0 | 1, offset: number, height: number) => V,
  side: NonNullable<ReturnType<typeof deckSide>>,
  detail: boolean,
  path = false,
  caps: [boolean, boolean] = [true, true],
) {
  const { shoulder, rail, footway } = side;
  function strip(a: number, y: number, b: number, h: number, c: number) {
    m.quad(at(0, a, y), at(1, a, y), at(1, b, h), at(0, b, h), c);
  }
  // The edge line, drainage channel, bevel and concrete coping sit
  // outside the surveyed lane width. Finish the soffit and fascia too.
  if (!path) {
    strip(0, 0, 0.09, 0, 0xe3e1d4);
    strip(0.09, 0, 0.14, 0, 0x373b3d);
    strip(0.14, 0, 0.14, 0.115, 0x918e86);
    strip(0.14, 0.115, 0.16, 0.15, 0xd3d0bf);
    strip(0.16, 0.15, shoulder, 0.15, 0xaaa89f);
  } else {
    strip(0, 0, 0, 0.15, 0x918e86);
    strip(0, 0.15, shoulder, 0.15, 0xbebcb2);
  }
  strip(shoulder, 0.15, shoulder, -0.14, 0xbebcb2);
  strip(shoulder, -0.14, shoulder, -0.53, 0x61696c);
  strip(shoulder, -0.53, 0, -0.53, 0x535555);
  for (const end of [0, 1] as const)
    if (caps[end])
      m.quad(
        at(end, 0, -0.53),
        at(end, 0, 0.15),
        at(end, shoulder, 0.15),
        at(end, shoulder, -0.53),
        0x908e86,
      );
  if (!rail || footway) return;
  const offset = Math.min(0.34, shoulder - 0.06);
  const a = at(0, offset, 0.15),
    b = at(1, offset, 0.15);
  const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 1.9));
  for (let j = 0; j < count; j++) {
    const [x, y, z] = a.map((n, k) => n + ((b[k]! - n) * (j + 0.5)) / count) as V;
    m.box(x, y, z, 0.09, 1.02, 0.09, 0x34434a);
    if (detail) m.box(x, y, z, 0.17, 0.06, 0.17, 0x717d83);
  }
  for (const h of [1.14, 0.58])
    beam(m, at(0, offset, h), at(1, offset, h), h > 1 ? 0.084 : 0.125, 0x717d83);
  if (detail) {
    beam(m, at(0, offset, 0.88), at(1, offset, 0.88), 0.05, 0x34434a);
    strip(offset - 0.065, 0.52, offset - 0.065, 0.64, 0xb5bec0);
  }
}
