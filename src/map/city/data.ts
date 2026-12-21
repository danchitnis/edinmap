// Survey coordinates in decimetres relative to EdinMap's origin. Y is absolute.
export type Building = [
  id: number,
  base: number,
  height: number,
  kind: number,
  source: number,
  model: string,
  rings: number[][],
  roof?: [shape: string, material: string, colour: string],
];
export type Street = [
  kind: 'area' | 'plaza' | 'road' | 'walk' | 'steps' | 'zebra',
  surface: 'tar' | 'slab' | 'sett' | 'earth' | 'water' | 'grass',
  width: number,
  lanes: number,
  paths: number[][],
];
export type Tree = [
  x: number,
  z: number,
  y: number,
  h: number,
  r: number,
  dx: number,
  dz: number,
  form: number,
  id: number,
];
export type Edge = [
  x: number,
  z: number,
  u: number,
  v: number,
  y: number,
  h: number,
  width?: number,
];
export type Tile = {
  v: 1;
  b: Building[];
  t: Tree[];
  w: Edge[];
  p: Edge[];
  d: Edge[];
  s?: Street[];
  land: Uint8Array;
};
export const span = 625;
// A footway can overwrite a strip of asphalt in the 1 m cover raster.
// Identify short crossings for shading only. Leave the obstacle grid intact.
export function markCrossings(land: Uint8Array, width: number) {
  const directions = [1, width, width - 1, width + 1];
  function roadDistance(i: number, d: number) {
    for (let step = 1; step <= 3; step++) {
      const cover = land[i + d * step]! & 7;
      if (cover === 3) return step;
      if (cover !== 4 && cover !== 5) break;
    }
    return Infinity;
  }
  for (let i = 0; i < land.length; i++) {
    if ((land[i]! & 7) !== 4) continue;
    const x = i % width;
    if (x < 3 || x >= width - 3 || i < width * 3 || i >= land.length - width * 3) continue;
    for (const d of directions) {
      if (roadDistance(i, -d) + roadDistance(i, d) <= 4) {
        land[i] = land[i]! + 1;
        break;
      }
    }
  }
}
export function tileAt(x: number, z: number) {
  const a = Math.floor((x + 12500) / span),
    b = Math.floor((z + 7500) / span);
  return a < 0 || a >= 40 || b < 0 || b >= 24 ? -1 : a + b * 40;
}
export function origin(id: number) {
  return { x: (id % 40) * span - 12500, z: Math.floor(id / 40) * span - 7500 };
}
export async function decode(response: Response) {
  if (!response.ok || !response.body) throw Error('City tile unavailable');
  const bytes = await new Response(
    response.body.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  const end = 4 + new DataView(bytes).getUint32(0, true);
  const tile = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, end - 4))) as Tile;
  if (tile.v !== 1 || end + span * span !== bytes.byteLength) throw Error('Invalid city tile');
  tile.land = new Uint8Array(bytes, end);
  return tile;
}
export function contains(ring: number[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const a = ring[i]!,
      b = ring[i + 1]!,
      c = ring[j]!,
      d = ring[j + 1]!;
    if (b > z !== d > z && x < ((c - a) * (z - b)) / (d - b) + a) inside = !inside;
  }
  return inside;
}
export function edgePoint(e: Edge, x: number, z: number) {
  const dx = e[2] - e[0],
    dz = e[3] - e[1];
  const t = Math.max(
    0,
    Math.min(1, ((x - e[0]) * dx + (z - e[1]) * dz) / (dx * dx + dz * dz || 1)),
  );
  return {
    dist: Math.hypot(x - e[0] - t * dx, z - e[1] - t * dz),
    height: (e[4] + t * (e[5] - e[4])) / 10,
  };
}
