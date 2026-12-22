// A frontage is an exterior edge. All dimensions are metres. The route is a
// polyline in the same east/south coordinate system as the building outlines.
import { contains, type Building } from './tile.ts';
export type Point = [number, number];
export type Face = {
  id: number;
  edge: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  length: number;
  station: number;
  setback: number;
  kind: number;
  side: number;
};
export type Anchor = { face: Face; bays: number };
export function facing(b: Building, edge: number, route: Point[]): Face | undefined {
  const ring = b[6][0]!;
  const i = 2 * edge,
    j = (i + 2) % ring.length;
  const x = ring[i]! / 10,
    z = ring[i + 1]! / 10;
  const dx = ring[j]! / 10 - x,
    dz = ring[j + 1]! / 10 - z;
  const length = Math.hypot(dx, dz);
  if (!(length >= 3.5)) return;
  const mx = x + dx / 2,
    mz = z + dz / 2;
  let station = 0,
    setback = Infinity,
    side = 0,
    along = 0;
  for (let k = 1; k < route.length; k++) {
    const [a, c] = route[k - 1]!,
      [u, v] = route[k]!;
    const w = u - a,
      h = v - c,
      l = Math.hypot(w, h);
    if (l === 0) continue;
    const t = Math.max(0, Math.min(1, ((mx - a) * w + (mz - c) * h) / (l * l)));
    const rx = a + w * t - mx,
      rz = c + h * t - mz;
    const distance = Math.hypot(rx, rz);
    if (distance < setback) {
      station = along + t * l;
      setback = distance;
      side = Math.sign(dx * rz - dz * rx);
      if (
        Math.abs(dx * rx + dz * rz) > distance * length * 0.5 ||
        contains(ring, (mx + rx * 0.04) * 10, (mz + rz * 0.04) * 10)
      )
        side = 0;
    }
    along += l;
  }
  if (!side || setback < 2 || setback > 18) return;
  return { id: b[0], kind: b[3], edge, x, z, dx, dz, length, station, setback, side };
}

// Only transfer bay spacing. Storey heights, doors and materials remain local.
// A measured frontage can never recursively train another estimate.
export function estimate(face: Face, examples: Anchor[], radius = 230) {
  const neighbors = examples
    .filter(
      ({ face: f }) =>
        f.id !== face.id && f.kind === face.kind && Math.abs(f.station - face.station) <= radius,
    )
    .sort(
      (a, b) =>
        Math.abs(a.face.station - face.station) - Math.abs(b.face.station - face.station) ||
        a.face.id - b.face.id,
    )
    .slice(0, 3);
  if (!neighbors.length) return;
  let sum = 0,
    total = 0;
  for (const { face: f, bays } of neighbors) {
    const weight = 1 / (30 + Math.abs(f.station - face.station));
    sum += weight * Math.max(1.9, Math.min(3.35, f.length / bays));
    total += weight;
  }
  return {
    bays: Math.max(2, Math.round((face.length * total) / sum)),
    neighbors: neighbors.map((n) => n.face.id),
  };
}
