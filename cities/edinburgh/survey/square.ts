// St Andrew Square. OS-grid metres from the same OpenStreetMap extract as
// the web tiles. Keep the existing walking boundaries for both garden fences.
import { Batch, type V } from '../../../shared/geometry.ts';
import type { Tile } from '../data.ts';
import { local } from './frame.ts';

const iron = 0x2c3834;
// The worker has no terrain sampler. Use the same Phase 5 LiDAR levels in metres.
const kiosks = [
  [3014.1, -1574.4, 69.54],
  [3015.2, -1574.7, 69.54],
  [3123.8, -1693.3, 67.03],
] as const;
export const squareObstacles: [number, number, number][] = [
  ...kiosks.map(([x, z]): [number, number, number] => [Math.round(x * 10), Math.round(z * 10), 5]),
  [30804, -15951, 19],
  [30834, -15904, 36],
  [30876, -15885, 31],
  [30918, -15883, 22],
  [30954, -15890, 16],
];
function kiosk(m: Batch, x: number, y: number, z: number) {
  const red = 0xb4211f;
  const f = local(m, x, y, z, -0.27);
  f.box(0, -0.18, 0, 0.94, 0.44, 0.94, 0x282829);
  f.box(0, 0.26, 0, 0.87, 1.86, 0.87, 0x435462);
  for (let j = 0; j < 4; j++) {
    const s = local(m, x, y, z, -0.27 + (j * Math.PI) / 2);
    for (const a of [-0.41, -0.19, 0.19, 0.41]) s.box(a, 0.26, 0.45, 0.049, 1.85, 0.065, red);
    for (let k = 0; k <= 8; k++) s.box(0, 0.26 + k * 0.219, 0.45, 0.92, 0.034, 0.054, red);
    s.box(0, 2.11, 0.498, 0.87, 0.18, 0.04, 0xede3d5);
    s.box(0, 2.16, 0.525, 0.63, 0.063, 0.02, iron);
  }
  f.box(0, 2, 0, 0.98, 0.39, 0.98, red);
  f.box(0, 2.39, 0, 0.81, 0.09, 0.81, red);
  f.box(0, 2.48, 0, 0.55, 0.05, 0.55, red);
}
function pond(m: Batch) {
  // Paired shores of OSM way 24160776. A strip avoids filling the concave
  // edge nearest the monument. The water surface meets the sloping turf.
  const shore = [
    [3080.1, -1601.3, 3077.5, -1600.3],
    [3082.1, -1597.6, 3078.7, -1592.7],
    [3084.7, -1594.9, 3080.1, -1587.7],
    [3087.2, -1593, 3081.6, -1585.6],
    [3089, -1592, 3084.4, -1584.3],
    [3091.3, -1591.3, 3087, -1584.2],
    [3095, -1590.7, 3093.3, -1585.8],
    [3098.9, -1590.8, 3099.8, -1589],
  ] as const;
  const rim = local(m, 0, 0, 0, 0);
  const point = (i: number, bank: 0 | 2): V => [shore[i]![bank], 69.57, shore[i]![bank + 1]!];
  for (let i = 1; i < shore.length; i++) {
    m.quad(point(i - 1, 0), point(i, 0), point(i, 2), point(i - 1, 2), 0x476f77);
    for (const bank of [0, 2] as const) {
      const a = point(i - 1, bank),
        b = point(i, bank);
      rim.bar(a, b, 0.14, 0x756955);
      m.quad(a, b, [b[0], 68.8, b[2]], [a[0], 68.8, a[2]], 0x645b4f);
    }
  }
  for (const i of [0, shore.length - 1]) {
    const a = point(i, 0),
      b = point(i, 2);
    rim.bar(a, b, 0.14, 0x756955);
    m.quad(a, b, [b[0], 68.8, b[2]], [a[0], 68.8, a[2]], 0x645b4f);
  }
}
export function squareGardens(tile: Tile, cell: number, ground?: (x: number, z: number) => number) {
  if (cell !== 384 && cell !== 385) return;
  const m = new Batch();
  if (cell === 384) {
    m.anchor = 69.57;
    pond(m);
    for (const [x, z, base] of kiosks) {
      m.anchor = ground?.(x, z) ?? base;
      kiosk(m, x, m.anchor, z);
    }
  }
  // Segments of ways 78693281 and 81250190 split at cell boundaries.
  // Leave the low curved interior wall intact.
  const w = tile.w.filter(([x, z, u, v, y, h]) => {
    const cx = (x + u) / 20,
      cz = (z + v) / 20;
    if (!(
      (cx > 3035 &&
        cx < 3157 &&
        cz > -1669 &&
        cz < -1547 &&
        Math.hypot(cx - 3095.86, cz + 1608.86) > 48) ||
      (cx > 3170 && cx < 3198 && cz > -1642 && cz < -1620)
    ))
      return true;
    m.anchor = (y + h) / 20;
    const rail = local(m, 0, 0, 0, 0);
    const p = (t: number, k: number): V => [
      (x + (u - x) * t) / 10,
      (y + (h - y) * t) / 10 + k,
      (z + (v - z) * t) / 10,
    ];
    const n = Math.ceil(Math.hypot(x - u, z - v) / 2.35);
    for (const height of [0.16, 1.13]) rail.bar(p(0, height), p(1, height), 0.054, iron);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      if (!i || i === Math.floor(n / 2)) rail.bar(p(t, -0.22), p(t, 1.46), 0.075, iron);
      else m.quad(p(t, 0.02), p(t + 0.16 / n, 0.02), p(t + 0.16 / n, 1.27), p(t, 1.27), iron);
    }
    return false;
  });
  return { tile: { ...tile, w }, mesh: m.finish() };
}
