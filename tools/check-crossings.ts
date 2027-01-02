// Screen the actual lower ways in a packed city, independently of which
// ones the survey fitter selected. Replaying the same paths on two editions
// catches broken approaches just outside the fitted section.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { tileAt, origin, span } from '#city/data.ts';
import { streetHeight, type StreetModel } from '#city/streetModel.ts';

type Approach = {
  upper: number;
  lower: number;
  inside: number;
  tail: number;
  motor: boolean;
  start: number;
  status: string;
  points: [number, number][];
};
const [pack, source, output] = process.argv.slice(2);
if (!pack || !source || !output)
  throw Error('Supply a pack, a .routes.json survey and a report directory');
const routes = JSON.parse(readFileSync(source, 'utf8')) as Approach[];
const cells = new Map<number, [number, number][]>();
const heights = routes.map(({ points }, i) => {
  for (const [j, [x, z]] of points.entries()) {
    const id = tileAt(x, z);
    if (id < 0) continue;
    const group = cells.get(id) ?? [];
    group.push([i, j]);
    cells.set(id, group);
  }
  return new Float64Array(points.length).fill(NaN);
});
const size = span * 2;
const clamp = (i: number) => Math.max(0, Math.min(size - 1, i));
for (const [id, entries] of cells) {
  const bytes = gunzipSync(readFileSync(join(pack, id + '.tile')));
  if (bytes.toString('ascii', 0, 4) !== 'EDM1') throw Error('Unexpected tile format');
  const offset = 8 + bytes.readUInt32LE(4);
  const { streetModel } = JSON.parse(bytes.toString('utf8', 8, offset)) as {
    streetModel?: StreetModel;
  };
  // Native streets carry precomputed solids instead of the source fixtures.
  if (streetModel) streetModel.objects = [];
  const o = origin(id);
  const cache = new Map<number, Int16Array>();
  function at(i: number, j: number) {
    const k = clamp(j);
    let row = cache.get(k);
    if (!row) {
      row = new Int16Array(size);
      for (let n = 0; n < size; n++)
        row[n] = (row[n - 1] ?? 0) + bytes.readInt16LE(offset + 2 * (k * size + n));
      cache.set(k, row);
    }
    const cm = row[clamp(i)]!;
    return (cm < -10000 ? cm + 65536 : cm) / 100;
  }
  for (const [i, j] of entries) {
    const [x, z] = routes[i]!.points[j]!;
    const u = (x - o.x) * 2 - 0.5,
      v = (z - o.z) * 2 - 0.5;
    const a = Math.floor(u),
      b = Math.floor(v);
    const line = (k: number) => at(a, k) * (1 - u + a) + at(a + 1, k) * (u - a);
    heights[i]![j] =
      streetHeight(streetModel, x, z) ?? line(b) * (1 - v + b) + line(b + 1) * (v - b);
  }
}
mkdirSync(output, { recursive: true });
const csv = ['index,upper_id,lower_id,profile_status,road,coverage,max_step_m,offset_m,review'];
let flagged = 0;
for (const [i, h] of heights.entries()) {
  const r = routes[i]!;
  let worst = 0,
    where = 0;
  for (let j = 1; j < h.length; j++) {
    const step = Math.abs(h[j]! - h[j - 1]!);
    if (step > worst) {
      worst = step;
      where = j + r.start;
    }
  }
  const partial = h.some(Number.isNaN);
  // A large change is a screen. Inspect the actual deck and obstacles
  // before calling it a fault, especially at stairs and bespoke arches.
  const review = r.inside > 1 && r.tail > 5 && r.lower > 0 && worst > 0.5;
  csv.push(
    [
      i,
      r.upper,
      r.lower,
      r.status,
      r.motor,
      partial ? 'partial' : 'full',
      worst.toFixed(3),
      where,
      review,
    ].join(','),
  );
  if (review) {
    flagged++;
    const path = h[0]! > h[h.length - 1]! ? r.points.toReversed() : r.points;
    writeFileSync(join(output, i + '.json'), JSON.stringify(path) + '\n');
  }
}
writeFileSync(join(output, 'crossings.csv'), csv.join('\n') + '\n');
console.log({ crossings: routes.length, cells: cells.size, flagged });
