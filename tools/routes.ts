import { cityInputs, checkDir } from './paths.ts';
// Export web surface samples for replay in the native pack. Run after setup.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';
import { pilotTrees } from '#city/mile/street.ts';
import { city } from '#city/index.ts';
import { decode, tileAt } from '#city/data.ts';
import { fittedHeight } from '#city/grades.ts';
import { floorAt, obstacles, type Cell } from '#city/collision.ts';
import { localDecks, deanCell, prepareDecks, type DeanData } from '#city/dean.ts';
import { castleCell, prepareCastle, routes, type Castle } from '#city/castle.ts';
import { spanIndex, fitSpans, type Span } from '#city/spans.ts';
import { crossings, regent } from '#city/oldTown.ts';
import { road, roadFloor } from '#city/forth.ts';
import { walkProfile, paceFactor } from '../modes/walking/walkProfile.ts';

const read = (file: string) => readFileSync(join('public', city.webPath, file));
const load = <T>(file: string) => JSON.parse(gunzipSync(read(file)).toString()) as T;
const castle = load<Castle>('castle.dat');
const cells = new Map<number, Cell>();
const spans = spanIndex(load<Span[]>('spans.dat'));
for (const id of [343, 382, 383, 384, 385, 386, 387, 424, 425, 426]) {
  const data = await decode(new Response(read(id + '.bin')), id);
  data.t = pilotTrees(data, id);
  fitSpans(data.d, spans);
  if (localDecks.has(id))
    prepareDecks(data, id, id === deanCell ? load<DeanData>('dean.dat') : undefined);
  if (id === castleCell) prepareCastle(data, castle);
  cells.set(id, { data, near: obstacles(data) });
}
const checks: {
  label: string;
  x: number;
  z: number;
  previous: number;
  expected: number | null;
  step?: number[];
}[] = [];
function point(label: string, x: number, z: number, previous: number, ground = 0) {
  const expected = roadFloor(x, z, previous) ?? floorAt(cells, x, z, ground, previous);
  assert.ok(expected !== undefined, label + ' ' + [x, z]);
  checks.push({ label, x, z, previous, expected });
}
for (const c of [...crossings, regent]) {
  for (const v of [0, c.curb + 0.5, -c.curb - 0.5])
    for (let u = -20; u <= 20; u += 0.5)
      point('underpass', c.x + c.cos * u - c.sin * v, c.z + c.sin * u + c.cos * v, c.lower(u));
  for (const u of [0, c.carriage + 0.4])
    for (let v = -c.span + 0.25; v < c.span; v += 0.5)
      point('upper road', c.x + c.cos * u - c.sin * v, c.z + c.sin * u + c.cos * v, c.upper(v));
}
for (const bridges of localDecks.values())
  for (const bridge of bridges) {
    for (const t of [0, (bridge.road + bridge.half) / 2])
      for (let s = 0.25; s < bridge.length; s += 0.5) {
        const [x, y, z] = bridge.point(s, t, bridge.level(s));
        point('bridge deck', x, z, y);
      }
  }
for (let s = 0.25; s < road.length; s += 4) {
  const [x, y, z] = road.point(s, 0);
  point('Forth Road Bridge', x, z, y);
}
for (const path of routes(castle)) for (const [x, z, y] of path) point('castle', x, z, y);
for (const [id, cell] of cells) {
  for (const [x, z, y] of cell.data.t) {
    if (tileAt(x / 10, z / 10) === id && floorAt(cells, x / 10, z / 10, y / 10) === undefined)
      checks.push({ label: 'tree', x: x / 10, z: z / 10, previous: y / 10, expected: null });
  }
  const wall = cell.data.w.find(
    (e) =>
      tileAt(e[0] / 10, e[1] / 10) === id && floorAt(cells, e[0] / 10, e[1] / 10, 20) === undefined,
  );
  if (wall)
    checks.push({ label: 'wall', x: wall[0] / 10, z: wall[1] / 10, previous: 20, expected: null });
}
// Sample the local half-metre survey at Bell's Brae, using the same fitted
// corrections and interpolation as the walking surface.
const file = await fromFile(join(cityInputs, 'NT27SW_50CM_DTM_PHASE5.tif'));
const raster = await file.getImage();
const x0 = 1695.83,
  z0 = -1436.63;
const col = Math.floor((x0 + 2500) * 2) - 48,
  row = Math.floor((z0 + 2500) * 2) - 48;
const heights = await raster.readRasters({
  window: [col, row, col + 96, row + 96],
  interleave: true,
});
await file.close();
const grade = cells.get(deanCell)!.data.grade!;
function floor(x: number, z: number, previous: number) {
  const a = (x + 2500) * 2 - col - 0.5,
    b = (z + 2500) * 2 - row - 0.5;
  const i = Math.floor(a),
    j = Math.floor(b);
  const h = (u: number, v: number) =>
    fittedHeight(
      grade,
      (u + col + 0.5) / 2 - 2500,
      (v + row + 0.5) / 2 - 2500,
      heights[v * 96 + u]!,
    );
  const line = (v: number) => h(i, v) * (1 - a + i) + h(i + 1, v) * (a - i);
  return floorAt(cells, x, z, line(j) * (1 - b + j) + line(j + 1) * (b - j), previous);
}
for (let i = -6; i <= 6; i++) {
  const x = x0 + i,
    z = z0 - i * 0.08,
    y = floor(x, z, 40);
  if (y === undefined) continue;
  for (const sign of [1, -1]) {
    const dx = sign * Math.sin(1.49),
      dz = -sign * Math.cos(1.49);
    const profile = walkProfile({ x, y, z }, dx, dz, floor);
    checks.push({
      label: 'hill',
      x,
      z,
      previous: y,
      expected: y,
      step: [dx, dz, paceFactor(profile.grade)],
    });
  }
}
assert.ok(checks.filter((c) => c.step).length >= 10);
if (!process.argv[2]) mkdirSync(checkDir, { recursive: true });
const fileName = process.argv[2] ?? join(checkDir, 'replay.json');
writeFileSync(fileName, JSON.stringify(checks));
console.log('Web surface samples', checks.length);
