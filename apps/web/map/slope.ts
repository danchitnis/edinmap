import { city } from '#city/index.ts';
import { key, patchAt, widths, type Patch } from '#city/grid.ts';

export type Point = [number, number];
export type Ground = (x: number, z: number, depth: number) => number | undefined;
export const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// Interpolate between cell centres, including across patch and survey tile edges.
// The same weights determine which patches to stream and which samples to read.
export function interpolate(x: number, z: number, depth: number, sample: Ground) {
  const spacing = 5000 / widths[5 - depth]!;
  const left = (Math.floor((x - city.grid.west) / spacing - 0.5) + 0.5) * spacing + city.grid.west;
  const top = (Math.floor((z - city.grid.north) / spacing - 0.5) + 0.5) * spacing + city.grid.north;
  let value = 0;
  for (const px of [left, left + spacing])
    for (const pz of [top, top + spacing]) {
      const weight = (1 - Math.abs(px - x) / spacing) * (1 - Math.abs(pz - z) / spacing);
      if (weight <= 0) continue;
      const h = sample(px, pz, depth);
      if (h === undefined || !Number.isFinite(h)) return;
      value += h * weight;
    }
  return value;
}

// Only the chart uses overviews for long lines. Both endpoints always use
// the native 50 cm DTM, regardless of the camera or visible surface layer.
export function transect(a: Point, b?: Point) {
  const patches = new Map<string, Patch>();
  const points: { pos: Point; depth: number }[] = [];
  function add(pos: Point, depth: number) {
    points.push({ pos, depth });
    interpolate(...pos, depth, (x, z) => {
      const patch = patchAt('dtm', x, z, depth);
      if (patch) patches.set(key(patch), patch);
      return 0;
    });
  }
  add(a, 5);
  const run = b ? distance(a, b) : 0;
  if (b && run >= 0.5) {
    const steps = Math.min(384, Math.ceil(run * 2));
    const depth = Math.max(0, 5 - Math.max(0, Math.ceil(Math.log2(run / 384))));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      add([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], depth);
    }
    add(b, 5);
  }
  return { points, patches: [...patches.values()], run };
}

export function profile(line: ReturnType<typeof transect>, sample: Ground) {
  const heights = line.points.map(({ pos, depth }) => interpolate(...pos, depth, sample));
  const a = heights[0],
    b = heights.at(-1);
  if (line.points.length < 2 || a === undefined || b === undefined) return;
  const rise = b - a;
  return { heights, rise, grade: (100 * rise) / line.run };
}

// Sample the actual model, not the terrain interpolation grid. Reversing a
// transect must not switch from the selected street to the deck above it.
export type StreetSampler = (x: number, z: number, lower: boolean) => number | undefined;
export function streetProfile(
  line: ReturnType<typeof transect>,
  sample: StreetSampler,
  lower: boolean,
) {
  const heights = line.points.map(({ pos }) => sample(...pos, lower));
  const a = heights[0],
    b = heights.at(-1);
  if (a === undefined || b === undefined || line.run < 0.5) return;
  let broken = false;
  for (let i = 1; i < heights.length; i++) {
    const h = heights[i],
      prev = heights[i - 1];
    if (h === undefined || prev === undefined) broken = true;
    else if (Math.abs(h - prev) > 0.5 + line.run / (heights.length - 1)) {
      heights[i] = undefined;
      broken = true;
    }
  }
  const rise = broken ? Number.NaN : b - a;
  return { heights, rise, grade: (100 * rise) / line.run };
}
