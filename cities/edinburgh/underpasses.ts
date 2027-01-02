// Local metres. The two viewers use the same horizontal fit for the road
// triangles, kerb rims and the half-metre terrain below them.
import { contains } from '../../shared/tile.ts';
import { city } from './index.ts';
import type { Tile } from './data.ts';
import type { StreetModel } from './streetModel.ts';
import records from './survey/underpasses.json' with { type: 'json' };

type Cut = [
  x: number,
  z: number,
  dx: number,
  dz: number,
  base: number,
  slope: number,
  reach: number,
  half: number,
  motor: number,
  rail: number,
  upper: number,
  lower: number,
];
const cells = new Map<number, Cut[]>();
const { span, origin, tileAt } = city.grid;
for (const row of records as Cut[]) {
  const [x, z, , , , , reach, half] = row;
  const r = reach + half + 6;
  const ids = new Set([
    tileAt(x - r, z - r),
    tileAt(x + r, z - r),
    tileAt(x - r, z + r),
    tileAt(x + r, z + r),
  ]);
  for (const id of ids) {
    if (id < 0) continue;
    const list = cells.get(id) ?? [];
    list.push(row);
    cells.set(id, list);
  }
}
export function lowerLevel(rows: Cut[], x: number, z: number) {
  let left = 0,
    right = 0;
  let best = 0,
    y = 0,
    strength = 0;
  for (const [a, b, dx, dz, base, slope, reach, half, motor] of rows) {
    const u = (x - a) * dx + (z - b) * dz;
    const v = Math.abs((z - b) * dx - (x - a) * dz);
    const w = Math.min(1, (reach + 3 - Math.abs(u)) / 3, (half + 1.2 - v) / 1.2);
    if (w <= 0) continue;
    // A sidewalk may be mapped separately and two tracks can share one
    // bridge. Prioritise the through road and interpolate overlapping fits.
    // Taper overlapping fits along their full length. A short fade at the
    // end of a second rail span can otherwise introduce a sudden step.
    const along = (reach + 3 - Math.abs(u)) / (reach + 3);
    const across = (half + 1.2 - v) / (half + 1.2);
    const mix = along * across;
    const weight = mix * mix * (motor ? 8 : 1);
    y += (base + u * slope) * weight;
    best += weight;
    // When two carriageways share a cutting their inner tapers
    // overlap. Do not interpolate back up to the deck in the median.
    if (motor && Math.abs(u) < reach) {
      const side = (z - b) * dx - (x - a) * dz;
      if ((dx < 0 ? -side : side) > 0) left = Math.max(left, w);
      else right = Math.max(right, w);
    }
    strength = Math.max(w, strength, Math.min(1, left + right));
  }
  return best ? { y: y / best, strength } : undefined;
}
// The adopted street polygons describe a plan view. Inside a motor
// cutting its road centre lines give the unambiguous lower alignment.
export function motorCuts(x: number, z: number) {
  return (
    cells
      .get(tileAt(x, z))
      ?.filter(
        ([a, b, dx, dz, , , reach, half, motor]) =>
          motor &&
          Math.abs((x - a) * dx + (z - b) * dz) < reach + 2 &&
          Math.abs((z - b) * dx - (x - a) * dz) < half + 3,
      ) ?? []
  );
}
export function lowerAt(x: number, z: number) {
  const rows = cells.get(tileAt(x, z));
  return rows && lowerLevel(rows, x, z);
}
export function lowerGround(t: Tile, id: number) {
  const rows = cells.get(id);
  if (!rows) return;
  const { x, z } = origin(id),
    size = span * 2;
  // The station footprint encloses the track bed as well as the glass
  // roof. Keep mapped concourse walks beneath it open, leaving the outer
  // shell and the other buildings intact.
  const hall = t.b?.find((b) => b[5] === 'waverley');
  if (hall)
    for (const [a, b, dx, dz, h, slope, reach, , motor, , , lower] of rows) {
      if (motor || lower < 0 || Math.abs(h - hall[1] / 10) > 1) continue;
      const x1 = (a - reach * dx) * 10,
        z1 = (b - reach * dz) * 10,
        x2 = (a + reach * dx) * 10,
        z2 = (b + reach * dz) * 10;
      if (contains(hall[6][0]!, x1, z1) && contains(hall[6][0]!, x2, z2))
        t.p.push([x1, z1, x2, z2, (h - slope * reach) * 10, (h + slope * reach) * 10]);
    }
  const samples = (t.streetGround ??= []);
  const done = new Set<number>();
  for (const [a, b, , , , , reach, half] of rows) {
    const r = reach + half + 4;
    for (let j = Math.max(0, Math.floor((b - z - r) * 2)); j < Math.min(size, (b - z + r) * 2); j++)
      for (
        let i = Math.max(0, Math.floor((a - x - r) * 2));
        i < Math.min(size, (a - x + r) * 2);
        i++
      ) {
        const k = j * size + i;
        if (done.has(k)) continue;
        const level = lowerLevel(rows, x + i * 0.5 + 0.25, z + j * 0.5 + 0.25);
        if (level && level.strength > 0.49) {
          samples.push([k, level.y - 0.045]);
          done.add(k);
        }
      }
  }
}
export function lowerStreets(s: StreetModel, id: number) {
  const rows = cells.get(id);
  if (!rows) return;
  refine(s, rows);
  const pavement = new Set<number>();
  const surface = new Set<number>();
  const rims = new Map<string, number>();
  for (const [kind, a, b, c] of s.faces) {
    if (kind !== 4) for (const k of [a, b, c]) surface.add(k);
    if (kind === 2) for (const k of [a, b, c]) pavement.add(k);
    if (kind === 4)
      for (const k of [a, b, c]) {
        const [x, y, z] = s.vertices[k]!,
          key = x + ',' + z;
        rims.set(key, Math.max(y, rims.get(key) ?? y));
      }
  }
  for (const [i, p] of s.vertices.entries()) {
    const [x, y, z] = p,
      l = lowerLevel(rows, x, z);
    if (!l) continue;
    const top = rims.get(x + ',' + z);
    // Coincident x/z vertices can come from different levels. Only the
    // vertical kerb face inherits a drop from its own rim. A road or
    // pavement top must never inherit the old deck-to-road separation.
    const offset = surface.has(i)
      ? pavement.has(i)
        ? 0.12
        : 0
      : 0.12 + Math.max(-0.18, Math.min(0, y - (top ?? y)));
    p[1] += (l.y + offset - y) * l.strength;
  }
}

// A street triangle can span an entire cutting with all three corners on
// the upper level. Split long edges near the lower route before fitting.
// The edge test is symmetric so neighbours share their new boundary.
function refine(s: StreetModel, rows: Cut[]) {
  const faces: StreetModel['faces'] = [];
  const points = s.vertices;
  const splits = new Map<number, Map<number, number>>();
  const edge = (a: number, b: number) => {
    const [x, , z] = points[a]!,
      [u, , v] = points[b]!;
    const length = Math.hypot(u - x, v - z);
    if (length <= 1.15) return 0;
    const mx = (x + u) / 2,
      mz = (z + v) / 2;
    for (const [cx, cz, dx, dz, , , reach, half] of rows) {
      const along = Math.abs((mx - cx) * dx + (mz - cz) * dz);
      if (along > reach + length / 2 + 1.5) continue;
      const across = Math.abs((mz - cz) * dx - (mx - cx) * dz);
      if (across <= half + length / 2 + 0.6) return length;
    }
    return 0;
  };
  const bisect = (i: number, j: number) => {
    const a = Math.min(i, j),
      b = Math.max(i, j);
    const neighbours = splits.get(a) ?? new Map<number, number>();
    const known = neighbours.get(b);
    if (known !== undefined) return known;
    const [x, y, z] = points[a]!,
      [u, h, v] = points[b]!;
    const k = points.push([(x + u) * 0.5, (y + h) * 0.5, (z + v) * 0.5]) - 1;
    neighbours.set(b, k);
    splits.set(a, neighbours);
    return k;
  };
  function split(kind: number, a: number, b: number, c: number) {
    const ab = edge(a, b),
      bc = edge(b, c),
      ca = edge(c, a);
    if (!ab && !bc && !ca) {
      faces.push([kind, a, b, c]);
      return;
    }
    if (bc > ab && bc >= ca) [a, b, c] = [b, c, a];
    else if (ca > ab && ca > bc) [a, b, c] = [c, a, b];
    const k = bisect(a, b);
    split(kind, a, k, c);
    split(kind, k, b, c);
  }
  for (const [kind, a, b, c] of s.faces) split(kind, a, b, c);
  s.faces = faces;
}
