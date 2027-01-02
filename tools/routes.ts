import {
  courtyardRoutes,
  merchantStreet,
  streetRoutes,
  streetSamples,
} from '#city/streetRoutes.ts';
import {
  attachStreets,
  type StreetGroup,
  loadSections,
  streetBlocked,
  streetHeight,
  nativeStreets,
} from '#city/streetModel.ts';
import { cityWeb, cityInputs, checkDir } from './paths.ts';
// Export web surface samples for replay in the native pack. Run after setup.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';
import { pilotTrees } from '#city/mile/street.ts';
import { decode, tileAt } from '#city/data.ts';
import { streetGroup } from '#city/index.ts';
import { fittedHeight } from '#city/grades.ts';
import { floorAt, obstacles, type Cell } from '#city/collision.ts';
import { localDecks, northBridge, deanCell, prepareDecks, type DeanData } from '#city/dean.ts';
import { castleCell, prepareCastle, routes, type Castle } from '#city/castle.ts';
import { spanIndex, fitSpans, type Span } from '#city/spans.ts';
import { crossings, regent } from '#city/oldTown.ts';
import { road, roadFloor } from '#city/forth.ts';
import { walkProfile, paceFactor } from '../modes/walking/walkProfile.ts';

const read = (file: string) => readFileSync(join(cityWeb, file));
const load = <T>(file: string) => JSON.parse(gunzipSync(read(file)).toString()) as T;
const castle = load<Castle>('castle.dat');
const cells = new Map<number, Cell>();
const spans = spanIndex(load<Span[]>('spans.dat'));
for (const id of [342, 504, 544, 547, 588, 343, 346, 382, 383, 384, 385, 386, 387, 424, 425, 426]) {
  const data = await decode(new Response(read(id + '.bin')), id);
  if (data.sections)
    data.streetModel = await loadSections(
      data.sections,
      async (file) => Uint8Array.from(read(file)).buffer,
      data.power,
    );
  // Furniture placement uses the same centre lines and footpaths as the worker.
  const group = load<StreetGroup>('streets-' + streetGroup(id) + '.dat');
  attachStreets(data, id, group);
  data.t = pilotTrees(data, id);
  fitSpans(data.d, spans, data.w, data.grade?.street);
  if (localDecks.has(id))
    prepareDecks(data, id, id === deanCell ? load<DeanData>('dean.dat') : undefined);
  if (id === castleCell) prepareCastle(data, castle);
  if (data.streetModel) data.streetModel.streetPaint = data.s!;
  cells.set(id, { data, near: obstacles(data) });
}
const checks: {
  label: string;
  x: number;
  z: number;
  previous: number;
  expected: number | null;
  step?: number[];
  drive?: number[];
}[] = [];
function point(label: string, x: number, z: number, previous: number, ground = 0) {
  const expected = roadFloor(x, z, previous) ?? floorAt(cells, x, z, ground, previous);
  // A mapped post can occupy a former straight-line bridge probe. Require
  // its physical footprint and a walkable bypass on the very same deck.
  if (
    expected === undefined &&
    (label === 'bridge deck' || label === 'upper road') &&
    [...cells.values()].some((c) => streetBlocked(c.data.streetModel, x, z, previous))
  ) {
    checks.push({ label: 'bridge furniture', x, z, previous, expected: null });
    for (const [dx, dz] of [
      [0.45, 0],
      [-0.45, 0],
      [0, 0.45],
      [0, -0.45],
    ] as const) {
      const h = floorAt(cells, x + dx, z + dz, ground, previous);
      if (h !== undefined && Math.abs(h - previous) < 0.25) {
        checks.push({
          label: 'around bridge furniture',
          x: x + dx,
          z: z + dz,
          previous,
          expected: h,
        });
        return;
      }
    }
  }
  assert.ok(expected !== undefined, label + ' ' + [x, z]);
  checks.push({ label, x, z, previous, expected });
}
if ([...cells.values()].some((cell) => cell.data.streetModel)) {
  // Cross the full Princes Street transition, including both wheel tracks.
  for (const t of [-6, -4, -2, 0, 2, 4, 6]) {
    for (const direction of [-1, 1]) {
      let previous = northBridge.level(0);
      const end = direction === 1 ? 8 : -20;
      const [ex, , ez] = northBridge.point(end, t, 0);
      for (let i = 0; i < 280; ++i) {
        const s = end - direction * (27.95 - i / 10);
        const [x, , z] = northBridge.point(s, t, 0);
        const expected = floorAt(cells, x, z, 0, previous);
        assert.ok(
          expected !== undefined && (!i || Math.abs(expected - previous) < 0.1),
          'North Bridge approach at ' + [s, t],
        );
        checks.push({
          label: 'North Bridge approach',
          x,
          z,
          previous,
          expected,
          ...(i ? {} : { drive: [ex, ez] }),
        });
        previous = expected;
      }
    }
  }
  // Test both joins on the actual Merchant Street approach, including
  // ground beyond the footprint occupied by the replacement arch.
  for (const direction of [-1, 1]) {
    let previous = 76;
    for (let i = 0; i <= 500; i++) {
      const d = direction === 1 ? i / 10 : 50 - i / 10;
      const [x, z] = merchantStreet(d);
      const h = streetHeight(cells.get(tileAt(x, z))?.data.streetModel, x, z);
      const y = floorAt(cells, x, z, h ?? previous, previous);
      assert.ok(
        y !== undefined && (!i || Math.abs(y - previous) < 0.3),
        'Merchant Street transition at ' + d,
      );
      if (d < 3 || d > 46) assert.ok(h !== undefined, 'Missing approach at ' + d);
      checks.push({ label: 'Merchant Street transition', x, z, previous, expected: y });
      previous = y;
    }
  }
  for (const route of streetRoutes) {
    const samples = streetSamples(route);
    for (const direction of [samples, samples.toReversed()]) {
      let last: number | undefined;
      for (const [x, z] of direction) {
        const expected = streetHeight(cells.get(tileAt(x, z))?.data.streetModel, x, z);
        assert.ok(expected !== undefined, route.label + ' missing model at ' + x + ', ' + z);
        const previous = last ?? expected;
        const y = floorAt(cells, x, z, expected, previous);
        assert.equal(y, expected, route.label + ' blocked or different level');
        assert.ok(Math.abs(y - previous) < 0.3, route.label + ' discontinuity');
        checks.push({ label: route.label, x, z, previous, expected });
        last = y;
      }
    }
  }
  for (const { data } of cells.values()) {
    if (!data.streetModel) continue;
    for (const [x, z, previous] of nativeStreets(data.streetModel).solids) {
      // A post may stand on a bridge above the bare-earth grid. Use the
      // modelled ground below it when the street surface has been cut away.
      const grade = data.grade;
      let ground = grade ? fittedHeight(grade, x, z, previous) : previous;
      // Sparse lower-corridor samples only exist at half-metre pixel
      // centres. Match the viewer's interpolation at off-grid post locations.
      if (grade?.street?.lower?.size) {
        const a = x * 2 - 0.5,
          b = z * 2 - 0.5;
        const i = Math.floor(a),
          j = Math.floor(b);
        const sample = (u: number, v: number) =>
          fittedHeight(grade, u / 2 + 0.25, v / 2 + 0.25, previous);
        const line = (v: number) => sample(i, v) * (1 - a + i) + sample(i + 1, v) * (a - i);
        ground = line(j) * (1 - b + j) + line(j + 1) * (b - j);
      }
      const otherLevel = floorAt(cells, x, z, ground, previous);
      if (otherLevel !== undefined) {
        assert.ok(
          Math.abs(otherLevel - previous) > 0.55,
          JSON.stringify({ x, z, previous, otherLevel }),
        );
        checks.push({ label: 'different level above post', x, z, previous, expected: otherLevel });
        continue;
      }
      checks.push({ label: 'street furniture', x, z, previous, expected: null });
    }
  }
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
// A small DTM window per route supplies the same half-metre ground and
// street adjustments as interactive travel, including between road sections.
async function localFloor(x0: number, z0: number) {
  const west = x0 >= 2500 ? 2500 : -2500;
  const sheet = west === 2500 ? 'NT27SE' : 'NT27SW';
  const file = await fromFile(join(cityInputs, sheet + '_50CM_DTM_PHASE5.tif'));
  const raster = await file.getImage();
  const col = Math.floor((x0 - west) * 2) - 48,
    row = Math.floor((z0 + 2500) * 2) - 48;
  const heights = await raster.readRasters({
    window: [col, row, col + 96, row + 96],
    interleave: true,
  });
  await file.close();
  return (x: number, z: number, previous: number, headroom = 0) => {
    const a = (x - west) * 2 - col - 0.5,
      b = (z + 2500) * 2 - row - 0.5;
    const i = Math.floor(a),
      j = Math.floor(b);
    const grade = cells.get(tileAt(x, z))!.data.grade;
    const h = (u: number, v: number) => {
      const raw = heights[v * 96 + u]!;
      return grade
        ? fittedHeight(grade, (u + col + 0.5) / 2 + west, (v + row + 0.5) / 2 - 2500, raw)
        : raw;
    };
    const line = (v: number) => h(i, v) * (1 - a + i) + h(i + 1, v) * (a - i);
    return floorAt(cells, x, z, line(j) * (1 - b + j) + line(j + 1) * (b - j), previous, headroom);
  };
}
// Short straight drives through the bridge throats fit in the same
// 48-metre terrain window as the courtyard checks.
const underpasses = [
  { label: 'Cameron Toll west', start: [4971.52, 1228.62], end: [4987.4, 1213.6] },
  { label: 'Cameron Toll east', start: [5068.1, 1250.4], end: [5077.31, 1269.31] },
  { label: 'Market Street', start: [3388.2, -1281.75], end: [3421.1, -1290.28] },
] as const;
const drives = cells.get(385)?.data.streetModel
  ? [...courtyardRoutes, ...underpasses]
  : courtyardRoutes;
for (const { label, start, end } of drives) {
  const sample = await localFloor((start[0] + end[0]) / 2, (start[1] + end[1]) / 2);
  for (const [from, to] of [
    [start, end],
    [end, start],
  ] as const) {
    const dx = to[0] - from[0],
      dz = to[1] - from[1],
      length = Math.hypot(dx, dz);
    let previous = 0;
    for (let k = 0; k <= 100; k++) {
      const x = from[0] + (dx * k) / 100,
        z = from[1] + (dz * k) / 100;
      const expected = sample(x, z, previous, 1.38);
      assert.ok(
        expected !== undefined && (!k || Math.abs(expected - previous) < 0.3),
        label + ' centre ' + k,
      );
      for (const side of [-0.8, 0.8])
        assert.ok(
          sample(x + (dz * side) / length, z - (dx * side) / length, expected, 1.38) !== undefined,
          label + ' flank ' + k,
        );
      checks.push({ label, x, z, previous, expected, ...(k ? {} : { drive: [...to] }) });
      previous = expected;
    }
  }
}
const x0 = 1695.83,
  z0 = -1436.63;
const floor = await localFloor(x0, z0);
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
