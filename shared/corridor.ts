// Distances are horizontal metres. A polyline's end caps are circles.
// A wall can enter a corridor even when neither of its corners is inside.
import { contains, type Building, type Street } from './tile.ts';
import type { Face, Point } from './frontages.ts';
export function projectRoute(x: number, z: number, path: Point[]) {
  let distance = Infinity,
    station = 0,
    length = 0;
  for (let j = 1; j < path.length; j++) {
    const [a, b] = path[j - 1]!,
      [c, d] = path[j]!,
      u = c - a,
      v = d - b,
      n = Math.hypot(u, v);
    if (!n) continue;
    const t = Math.min(1, Math.max(0, ((x - a) * u + (z - b) * v) / (n * n)));
    const r = Math.hypot(a + t * u - x, b + t * v - z);
    if (r < distance) {
      distance = r;
      station = length + t * n;
    }
    length += n;
  }
  return { distance, station };
}
function side(a: Point, b: Point, c: Point) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
export function inCorridor(ring: number[], path: Point[], radius: number) {
  const points: Point[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const p: Point = [ring[i]! / 10, ring[i + 1]! / 10];
    if (projectRoute(...p, path).distance <= radius) return true;
    points.push(p);
  }
  if (!points.length || !path.length) return false;
  if (contains(ring, path[0]![0] * 10, path[0]![1] * 10)) return true;
  points.push(points[0]!);
  for (const p of path) if (projectRoute(...p, points).distance <= radius) return true;
  for (let i = 1; i < points.length; i++)
    for (let j = 1; j < path.length; j++) {
      const a = points[i - 1]!,
        b = points[i]!,
        c = path[j - 1]!,
        d = path[j]!;
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  return false;
}
// Buffered tiles can repeat a street. Index only segments usable as view points.
type Segment = [number, number, number, number];
export function streetSegments(streets: Street[], path: Point[], radius: number) {
  const result = new Map<string, Segment>();
  for (const [kind, , , , paths] of streets) {
    if (!['road', 'walk', 'steps', 'pavement', 'carriageway'].includes(kind)) continue;
    for (const line of paths)
      for (let i = 2; i < line.length; i += 2) {
        const a = line[i - 2]! / 10,
          b = line[i - 1]! / 10,
          c = line[i]! / 10,
          d = line[i + 1]! / 10;
        const len = Math.hypot(c - a, d - b);
        if (!len || projectRoute((a + c) / 2, (b + d) / 2, path).distance > radius + len / 2 + 25)
          continue;
        const seg: Segment = a < c || (a === c && b < d) ? [a, b, c, d] : [c, d, a, b];
        result.set(seg.join(), seg);
      }
  }
  return [...result.values()];
}
export function visibleFace(
  b: Building,
  edge: number,
  path: Point[],
  streets: Segment[],
  blocked: (x: number, z: number) => boolean,
): Face | undefined {
  const r = b[6][0]!,
    i = 2 * edge,
    j = (i + 2) % r.length,
    x = r[i]! / 10,
    z = r[i + 1]! / 10,
    dx = r[j]! / 10 - x,
    dz = r[j + 1]! / 10 - z;
  const length = Math.hypot(dx, dz);
  if (length < 4.8 || length > 34) return;
  const mx = x + dx / 2,
    mz = z + dz / 2;
  const sign = contains(r, (mx - (dz * 0.1) / length) * 10, (mz + (dx * 0.1) / length) * 10)
    ? -1
    : 1;
  const nx = (-sign * dz) / length,
    nz = (sign * dx) / length;
  let setback = Infinity;
  for (const [a, c, u, v] of streets) {
    const l = u - a,
      h = v - c,
      t = Math.min(1, Math.max(0, ((mx - a) * l + (mz - c) * h) / (l * l + h * h)));
    const px = a + l * t - mx,
      pz = c + h * t - mz,
      dist = Math.hypot(px, pz);
    if (dist < 1.3 || dist > 18 || dist >= setback || px * nx + pz * nz < dist * 0.73) continue;
    let clear = true;
    for (let m = 0.55; m < dist; m += 0.6)
      if (blocked(mx + (m * px) / dist, mz + (m * pz) / dist)) {
        clear = false;
        break;
      }
    if (clear) setback = dist;
  }
  if (!Number.isFinite(setback)) return;
  // Avoid putting openings into party walls at either end.
  for (const f of [0.08, 0.25, 0.5, 0.75, 0.92])
    if (blocked(x + dx * f + nx * 0.5, z + dz * f + nz * 0.5)) return;
  const { station } = projectRoute(mx, mz, path);
  return { id: b[0], kind: b[3], x, z, dx, dz, length, station, setback, side: sign, edge };
}
