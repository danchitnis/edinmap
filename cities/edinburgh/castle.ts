import type { V } from '../../shared/geometry.ts';
import type { Tile, Edge } from './data.ts';

// Metres east, south, above datum and half-width. All routes run uphill
// from their lower junction. A single centreline drives grading and walking.
export type Station = [number, number, number, number];
export type Castle = {
  road: Station[];
  stairs: Station[];
  chapel: Station[];
  square: Station[];
  foog: [number, number, number, number];
  portcullis: number;
};
export const castleCell = 424;
export const castleBuildings = new Set([
  82599984, 82599974, 82599970, 581223964, 82588694, 82599968, 935007690, 935007692, 1022687842,
]);
export function routes(c: Castle) {
  return [c.road, c.stairs, c.chapel, c.square];
}

function project(a: Station, b: Station, x: number, z: number) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  const dist = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
  return { dist, y: a[2] + (b[2] - a[2]) * t, r: a[3] + (b[3] - a[3]) * t };
}

// Clearance for each route and segment, in the same order as routes().
function clearance(c: Castle, path: Station[], index: number) {
  return path === c.stairs ? 0.74 : path === c.road && index === 0 ? 1.94 : 1.25;
}
export function routeLimits(c: Castle) {
  return routes(c).map((path) => path.slice(1).map((_, i) => clearance(c, path, i)));
}
export function castleFloor(c: Castle, x: number, z: number) {
  if (x < 2598 || x > 2762 || z < -1040 || z > -949) return;
  let best = Infinity,
    height;
  for (const path of routes(c)) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!,
        b = path[i]!;
      if (
        x < Math.min(a[0], b[0]) - 2 ||
        x > Math.max(a[0], b[0]) + 2 ||
        z < Math.min(a[1], b[1]) - 2 ||
        z > Math.max(a[1], b[1]) + 2
      )
        continue;
      const { dist, y, r } = project(a, b, x, z);
      // Leave room for jambs, rails and stair walls. Interpolate the
      // stair rise for the camera so each tread doesn't jolt the view.
      const clear = clearance(c, path, i - 1);
      if (dist <= Math.min(clear, r - 0.2) && dist < best) {
        height = y;
        best = dist;
      }
    }
  }
  return height;
}

export function prepareCastle(tile: Tile, c: Castle) {
  if (
    c.portcullis < 4 ||
    !c.road[c.portcullis + 1] ||
    !c.foog.every(Number.isFinite) ||
    c.foog.length !== 4 ||
    routes(c).some(
      (path) =>
        path.length < 2 ||
        path.some(
          (p, i) =>
            p.length !== 4 ||
            !p.every(Number.isFinite) ||
            p[3] <= 0 ||
            (i > 0 && p[0] === path[i - 1]![0] && p[1] === path[i - 1]![1]),
        ),
    )
  )
    throw Error('Invalid castle routes');
  const x = 2596,
    z = -1041,
    cols = 341,
    rows = 191,
    step = 0.5;
  const nodes = new Int32Array(cols * rows);
  const nearest = new Float32Array(nodes.length).fill(Infinity);
  for (const path of routes(c)) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!,
        b = path[i]!;
      const deck = path === c.road && i === 1;
      const margin = deck ? 10 : 4;
      const left = Math.max(0, Math.floor((Math.min(a[0], b[0]) - margin - x) / step));
      const top = Math.max(0, Math.floor((Math.min(a[1], b[1]) - margin - z) / step));
      for (let j = top; j < rows && z + j * step <= Math.max(a[1], b[1]) + margin; j++)
        for (let k = left; k < cols && x + k * step <= Math.max(a[0], b[0]) + margin; k++) {
          const px = x + k * step,
            pz = z + j * step;
          const { dist, y, r } = project(a, b, px, pz);
          const n = j * cols + k;
          // The 0.5 m surface either side of the drawbridge puts the
          // dry ditch at 104 m. Keep the ground below the separate deck.
          if (deck) {
            const along = (px - b[0]) * 0.992 - (pz - b[1]) * 0.125;
            if (along > 0.7 && along < 13.4 && dist < 8.5) nodes[n] = (10400 << 7) | 100;
            if (along >= 13.4 && dist < 4.5) {
              const blend = Math.min(1, (4.5 - dist) / 1.5);
              nodes[n] =
                (Math.round((a[2] - 0.07 - 0.06 * Math.max(0, along - 14)) * 100) << 7) |
                Math.round(100 * blend);
            }
            continue;
          }
          if (dist >= nearest[n]! || dist >= r + 1.65) continue;
          const blend = Math.min(1, (r + 1.65 - dist) / 1.2);
          const level = y - (path === c.stairs ? 0.25 : 0.09);
          nodes[n] = (Math.round(level * 100) << 7) | Math.round(blend * 100);
          nearest[n] = dist;
        }
    }
  }
  const street = tile.grade?.street;
  tile.grade = { x, z, cols, rows, step, nodes };
  if (street) tile.grade.street = street;
  tile.castle = c;
  tile.d = tile.d.filter(([u, v]) => !(u > 27449 && u < 27590 && v > -9870 && v < -9840));
  // Some wall ends turn across a threshold, even though their midpoints
  // are outside the road. Also remove the strips replaced by the ramparts.
  tile.w = tile.w.filter(([u, v, s, t]) => {
    const x = (u + s) / 20,
      z = (v + t) / 20;
    if (x < 2598 || x > 2765 || z < -1040 || z > -942) return true;
    if (
      (x > 2710 && x < 2730 && z > -997 && z < -969) ||
      (x > 2740 && z > -998 && z < -973) ||
      (x > 2674 && x < 2711 && z > -1015 && z < -986)
    )
      return false;
    for (let j = 0; j <= 5; j++)
      if (castleFloor(c, (u + ((s - u) * j) / 5) / 10, (v + ((t - v) * j) / 5) / 10) !== undefined)
        return false;
    return true;
  });
}

export function crossSections(path: Station[]) {
  // Miter the edges at bends. Share each cross-section with the next
  // segment so the paving, treads and parapets meet at the landings.
  return path.map(([x, z, y, r], i) => {
    const angle = (j: number) => {
      const a = path[j - 1]!,
        b = path[j]!;
      return Math.atan2(b[1] - a[1], b[0] - a[0]);
    };
    const a = angle(Math.max(1, i)),
      b = angle(Math.min(path.length - 1, i + 1));
    const scale = r / Math.max(0.55, 1 + Math.cos(b - a));
    const dx = -(Math.sin(a) + Math.sin(b)) * scale,
      dz = (Math.cos(a) + Math.cos(b)) * scale;
    return (side: number, h = y): V => [x + dx * side, h, z + dz * side];
  });
}

export function castleBarriers(c: Castle) {
  const edges: Edge[] = [];
  const add = ([x, y, z]: V, [u, h, v]: V) =>
    edges.push([10 * x, 10 * z, 10 * u, 10 * v, 10 * y, 10 * h]);
  const stairs = crossSections(c.stairs);
  const bridge = crossSections(c.road.slice(0, 2));
  const [x, z, y] = c.foog;
  for (const side of [-1, 1]) {
    for (let i = 3; i < stairs.length - 1; i++) add(stairs[i - 1]!(side), stairs[i]!(side));
    add(bridge[0]!(side), bridge[1]!(side));
    const jamb = (u: number): V => [x - Math.sin(2.18) * u, y, z + Math.cos(2.18) * u];
    add(jamb(side * 1.72), jamb(side < 0 ? -6.7 : 3.6));
  }
  return edges;
}
