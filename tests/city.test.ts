import { crossings, terraceEdges } from '../cities/edinburgh/oldTown.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  decode,
  origin,
  span,
  tileAt,
  markCrossings,
  type Tile,
} from '../cities/edinburgh/data.ts';
import { foliageStyle, roofStyle, flatRoofStyle, timberStyle } from '../shared/geometry.ts';
import { floorAt, obstacles } from '../cities/edinburgh/collision.ts';
import { geometry } from '../cities/edinburgh/mesh.ts';

function cell(data: Tile) {
  return { data, near: obstacles(data) };
}
function empty(): Tile {
  return { v: 1, b: [], t: [], p: [], d: [], w: [], land: new Uint8Array(span * span) };
}
await test('suppressed roadside trees leave no invisible walking obstacle', () => {
  const tile = empty();
  tile.t.push([50, 50, 0, 120, 28, 0, 0, 0, 0, 0]);
  assert.deepEqual(obstacles(tile)(50, 50), []);
  tile.t[0]![9] = 10;
  assert.equal(obstacles(tile)(50, 50).length, 1);
});
const dir = 'public/city/v1/';
async function load(id: number) {
  return decode(new Response(readFileSync(dir + id + '.bin')), id);
}
await test('all 960 cells decode and the 15 survey areas agree with the coverage report', async () => {
  const report = JSON.parse(readFileSync(dir + 'coverage.json', 'utf8')) as Record<
    string,
    Record<string, number>
  >;
  const totals = Object.values(report);
  assert.equal(totals.length, 15);
  let buildings = 0,
    trees = 0;
  let grids = 0,
    points = 0,
    duplicates = 0,
    coveredLane = 0,
    parts = 0;
  const landmarks = new Set<string>();
  for (let id = 0; id < 960; id++) {
    const { x, z } = origin(id);
    assert.equal(tileAt(x, z), id);
    assert.equal(tileAt(x + span - 0.01, z + span - 0.01), id);
    assert.ok(statSync(dir + id + '.bin').size < 25 * 1024 * 1024);
    const tile = await load(id);
    assert.ok(Array.isArray(tile.s));
    for (const [, , width, , rings] of tile.s) {
      assert.ok(rings.length > 0);
      for (const ring of rings)
        assert.ok(
          ring.length >= (width ? 4 : 8) && ring.length % 2 === 0 && ring.every(Number.isFinite),
        );
    }
    for (const [key, extra] of Object.entries(tile.f ?? {})) {
      assert.equal(tile.b[Number(key)]?.[5], '');
      if (extra.r?.[0] === 1) grids++;
      if (extra.r?.[0] === 2) points++;
      if (extra.parts) parts++;
    }
    for (const tree of tile.t) {
      // The reviewed St James roof suppresses one additional return at
      // decode time, outside the original tile coverage statistics.
      if (id === 385 && tree[0] === 33165 && tree[1] === -17325) {
        assert.equal(tree[9], 0);
        coveredLane++;
      } else if (tree[9] === 0) duplicates++;
      else if (tree[9] !== undefined) assert.ok(tree[9] >= 8 && tree[9] <= 13);
    }
    buildings += tile.b.length;
    trees += tile.t.length;
    for (const [, , , height, , , , ,] of tile.t) assert.ok(height > 0);
    for (const [, base, h, , , , rings] of tile.b) {
      assert.ok(base > -1000 && h > 0);
      assert.ok(rings.length && rings.every((r) => r.length >= 6 && r.length % 2 === 0));
    }
    for (const [, , , , , model] of tile.b) {
      if (!model) continue;
      assert.ok(!landmarks.has(model), model);
      landmarks.add(model);
      const data = gunzipSync(readFileSync(dir + model + '.mesh'));
      assert.ok(data.length > 0 && data.length % 96 === 0);
      assert.ok(
        new Float32Array(data.buffer, data.byteOffset, data.length / 4).every(Number.isFinite),
      );
    }
  }
  assert.equal(
    buildings,
    totals.reduce((sum, t) => sum + (t.survey ?? 0) + (t.approximate ?? 0) + (t.mapped ?? 0), 0),
  );
  assert.equal(
    trees,
    totals.reduce((sum, t) => sum + (t.recorded ?? 0) + (t.inferred ?? 0), 0),
  );
  assert.equal(landmarks.size, 20);
  assert.equal(coveredLane, 1);
  for (const [key, count] of Object.entries({ grid: grids, points, duplicates, parts }))
    assert.equal(
      count,
      totals.reduce(
        (sum, t) =>
          sum + (t['detail_' + key] ?? 0) + (key === 'duplicates' ? (t.street_suppressed ?? 0) : 0),
        0,
      ),
    );
  assert.equal(tileAt(12500, 0), -1);
  assert.equal(tileAt(-12501, 0), -1);
});
await test('Gibb’s Entry changes from asphalt to paving and Davie Street keeps its setts', async () => {
  const streets = (await load(tileAt(3683, -570))).s!;
  const from = (x: number, z: number) =>
    streets.filter((s) => s[4][0]![0] === x && s[4][0]![1] === z);
  const entry = from(36928, -5345);
  assert.ok(entry.some(([k, s, w]) => k === 'road' && s === 'tar' && w === 41));
  assert.ok(entry.some(([k, s, w]) => k === 'walk' && s === 'slab' && w === 18));
  assert.ok(from(37256, -5820).some(([k, s]) => k === 'road' && s === 'sett'));
  assert.ok(from(36374, -5866).some(([k, s, , n]) => k === 'road' && s === 'tar' && n === 2));
});
await test('a mapped flat roof keeps one interior image probe and its material across all faces', () => {
  const t = empty();
  t.b.push([
    1,
    100,
    90,
    1,
    1,
    '',
    [[0, 0, 150, 0, 150, 70, 70, 70, 70, 120, 0, 120]],
    ['flat', 'metal', ''],
  ]);
  const { positions, attributes } = geometry(t, true);
  const probes = new Set<string>();
  for (let i = 0; i < attributes.length; i += 5) {
    const style = Math.ceil(attributes[i + 2]!);
    assert.notEqual(style, roofStyle);
    if (style !== flatRoofStyle) continue;
    assert.equal(positions[(i / 5) * 3 + 1], 19);
    assert.equal(attributes[i + 1], 0x82898b);
    const u = attributes[i + 3]!,
      v = attributes[i + 4]!;
    assert.ok(u > 0 && v > 0 && u < 15 && v < 12 && (u < 7 || v < 7));
    probes.add([u, v].join(','));
  }
  assert.equal(probes.size, 1);
});
await test('a sloping passage, roof, wall and overhanging tree cross a tile edge', () => {
  const a = empty(),
    b = empty();
  a.b.push([
    1,
    100,
    145,
    2,
    1,
    '',
    [
      [-100, 0, 20, 0, 20, 110, -100, 110],
      [-60, 30, -30, 30, -30, 60, -60, 60],
    ],
  ]);
  b.t.push([44, 80, 101, 130, 50, -15, 0, 1, 123]);
  a.p.push([-110, 20, 35, 20, 98, 101]);
  a.w.push([-76, 130, 80, 130, 98, 101]);
  const tiles = new Map([
    [tileAt(-1, 0), cell(a)],
    [tileAt(1, 0), cell(b)],
  ]);
  assert.equal(floorAt(tiles, 1, 2, 10), 10);
  assert.equal(floorAt(tiles, 1, 8, 10), undefined);
  assert.equal(floorAt(tiles, -4, 5, 10), 10);
  assert.equal(floorAt(tiles, 3, 8, 10.1), 10.1);
  assert.equal(floorAt(tiles, 4.4, 8, 10), undefined);
  assert.equal(floorAt(tiles, 3, 13, 10), undefined);
  assert.equal(floorAt(tiles, 3, 8, undefined), undefined);
  for (const t of [a, b])
    for (const detail of [false, true]) {
      const mesh = geometry(t, detail);
      assert.ok(mesh.positions.length > 0 && mesh.positions.every(Number.isFinite));
      assert.ok(mesh.attributes.every(Number.isFinite));
      assert.equal(mesh.positions.length * 5, mesh.attributes.length * 3);
      let tagged = 0;
      for (let i = 2; i < mesh.attributes.length; i += 5) {
        if (Math.ceil(mesh.attributes[i]!) === (t === a ? roofStyle : foliageStyle)) {
          tagged++;
          if (t === b) {
            assert.equal(mesh.attributes[i + 1], Math.fround(2.9));
            assert.equal(mesh.attributes[i + 2], 8);
          }
        }
      }
      assert.ok(tagged > 0);
    }
});
await test('crossing material keeps shadows, paths next to water and isolated paths', () => {
  const raster = new Uint8Array(12 * 12);
  raster.set([3, 4, 12, 4, 3], 50);
  raster.set([3, 4, 2, 4, 3], 86);
  raster[66] = 4;
  markCrossings(raster, 12);
  assert.deepEqual([...raster.slice(50, 55)], [3, 5, 13, 5, 3]);
  assert.deepEqual([...raster.slice(86, 91)], [3, 4, 2, 4, 3]);
  assert.equal(raster[66], 4);
});
await test('North Bridge keeps the deck separate from the ground below', async () => {
  const data = await load(385);
  const edge = data.d.find((e) => e[0] === 33670 && e[1] === -14331);
  assert.ok(edge);
  const tile = empty();
  tile.d = data.d.filter((e) => e[6] === 95);
  const cells = new Map([[385, cell(tile)]]);
  let y = edge[4] / 10;
  for (const e of tile.d.filter((e) => e[0] >= 33670 && e[0] < 34100)) {
    const x = (e[0] + e[2]) / 20,
      z = (e[1] + e[3]) / 20;
    const value = floorAt(cells, x, z, 48, y);
    assert.ok(value !== undefined && Math.abs(value - y) < 0.8);
    y = value;
    assert.equal(floorAt(cells, x, z, 48, 48), 48);
  }
  assert.ok(y > 73);
});
await test('the Scott Monument has open arches and solid piers', async () => {
  const data = await load(384);
  const cells = new Map([[384, cell(data)]]);
  assert.equal(floorAt(cells, 3085.8, -1402.2, 67), undefined);
  assert.equal(floorAt(cells, 3089.2, -1403.05, 67), 67);
  assert.equal(floorAt(cells, 3092, -1398.45, 67), undefined);
});

await test('surveyed hip and gable faces cover the same footprint at both detail levels', () => {
  const t = empty();
  t.b.push([42, 100, 88, 1, 1, '', [[0, 0, 160, 0, 160, 80, 0, 80]]]);
  for (const hip of [0, 40]) {
    t.f = { 0: { r: [2, 120, 40, 90, hip], l: 2, d: [[0, 80]], c: 0xaabbcc } };
    for (const detail of [false, true]) {
      const { positions: p, attributes: a } = geometry(t, detail);
      let area = 0,
        peaks = 0,
        painted = false;
      for (let i = 0; i < p.length; i += 9) {
        const j = (i / 9) * 15;
        if (a[j + 2] === 21 && a[j + 1] === 0xaabbcc) painted = true;
        if (Math.ceil(a[j + 2]!) !== roofStyle) continue;
        area +=
          Math.abs(
            (p[i + 3]! - p[i]!) * (p[i + 8]! - p[i + 2]!) -
              (p[i + 5]! - p[i + 2]!) * (p[i + 6]! - p[i]!),
          ) / 2;
        for (const k of [i, i + 3, i + 6]) {
          assert.ok(p[k + 1]! >= 18 && p[k + 1]! <= 22);
          if (p[k + 1] === 22) {
            peaks++;
            assert.equal(p[k + 2], 4);
            if (hip) assert.ok(p[k]! >= 4 && p[k]! <= 12);
          }
        }
      }
      assert.ok(painted && peaks);
      assert.ok(Math.abs(area - 128) < 1e-4);
    }
  }
  t.f = { 0: { r: [1, 80, 120, 90, 0] } };
  assert.deepEqual(geometry(t, true), geometry({ ...t, f: {} }, true));
});

await test('stepped roofs replace the parent visually while the passage remains walkable', () => {
  const t = empty();
  t.b.push([12, 100, 90, 1, 1, '', [[0, 0, 160, 0, 160, 80, 0, 80]]]);
  t.f = {
    0: {
      parts: [
        [[[0, 0, 80, 0, 80, 80, 0, 80]], [3, 60, 0, 0, 0]],
        [[[80, 0, 160, 0, 160, 80, 80, 80]], [1, 120, 0, 0, 0]],
      ],
    },
  };
  t.p.push([-10, 20, 170, 20, 100, 100]);
  const cells = new Map([[tileAt(1, 1), cell(t)]]);
  assert.equal(floorAt(cells, 8, 2, 10), 10);
  assert.equal(floorAt(cells, 8, 6, 10), undefined);
  for (const detail of [true, false]) {
    const { positions, attributes } = geometry(t, detail);
    const heights = new Set<number>();
    for (let i = 0; i < attributes.length; i += 5)
      if (Math.ceil(attributes[i + 2]!) === flatRoofStyle) heights.add(positions[(i / 5) * 3 + 1]!);
    assert.deepEqual(heights, new Set([16, 22]));
  }
});

await test('crown shape and coincident tree suppression leave trunk obstacles alone', () => {
  const t = empty();
  t.t.push([50, 80, 101, 130, 50, -15, 0, 1, 123]);
  const round = geometry(t, true);
  t.t[0]![9] = 12;
  const wide = geometry(t, true);
  assert.notDeepEqual(wide.positions, round.positions);
  t.t.push([50, 80, 101, 120, 30, 0, 0, 1, 124, 0]);
  assert.deepEqual(geometry(t, true), wide);
  assert.equal(floorAt(new Map([[tileAt(5, 8), cell(t)]]), 5, 8, 10.1), undefined);
});

await test('Old Town bridge decks and streets underneath are continuous at different heights', async () => {
  const cells = new Map([
    [425, cell(await load(425))],
    [465, cell(await load(465))],
  ]);
  for (const [index, c] of crossings.entries()) {
    const expected = [70.2, 75.95, 64][index]!;
    assert.equal(floorAt(cells, c.x, c.z, c.upper(0)), c.upper(0));
    let last = expected;
    for (let i = -200; i <= 200; i++) {
      const u = i / 10;
      // The grid includes the bridge top. A lower approach must stay below it.
      const y = floorAt(cells, c.x + c.cos * u, c.z + c.sin * u, c.upper(0), last);
      assert.ok(y !== undefined && Math.abs(y - last) < 0.55 && Math.abs(y - expected) < 0.5);
      last = y;
    }
    last = c.upper(-c.span);
    for (let i = -Math.floor(c.span * 10); i <= Math.floor(c.span * 10); i++) {
      const v = i / 10;
      const y = floorAt(cells, c.x - c.sin * v, c.z + c.cos * v, c.upper(0), last);
      assert.ok(y !== undefined && Math.abs(y - c.upper(v)) < 0.01);
      last = y;
    }
  }
  const raw = await decode(new Response(readFileSync(dir + '425.bin')));
  assert.deepEqual(cells.get(425)!.data.land, raw.land);
});

await test('the castle boardwalk stays level and the mapped gate passage is open', async () => {
  const t = await load(424);
  const cells = new Map([[424, cell(t)]]);
  assert.equal(t.boardwalk?.length, 7);
  for (const [x, z, u, v, y, h] of t.boardwalk!) {
    assert.equal(y, 833);
    assert.equal(h, 833);
    assert.equal(floorAt(cells, (x + u) / 20, (z + v) / 20, 83, 83.3), 83.3);
  }
  assert.equal(floorAt(cells, 2744.93, -984.51, 111.2, 111.2), 111.2);
  for (const detail of [true, false]) {
    const { positions, attributes } = geometry(t, detail);
    let vertices = 0;
    for (let i = 0; i < attributes.length; i += 5) {
      if (attributes[i + 2] !== timberStyle) continue;
      assert.equal(positions[(i / 5) * 3 + 1], Math.fround(83.3));
      vertices++;
    }
    assert.equal(vertices, 42);
  }
});

await test('Victoria Terrace passes through the covered sections above Victoria Street', async () => {
  const cells = new Map([
    [424, cell(await load(424))],
    [425, cell(await load(425))],
  ]);
  let prev = 85.4;
  for (const [x, z, u, v, y, h] of terraceEdges) {
    for (let s = 0; s <= 20; s++) {
      const a = s / 20,
        target = (y + a * (h - y)) / 10;
      const floor = floorAt(
        cells,
        (x + a * (u - x)) / 10,
        (z + a * (v - z)) / 10,
        target - 3,
        prev,
      );
      assert.ok(floor !== undefined && Math.abs(floor - target) < 0.3);
      prev = floor;
    }
  }
  assert.equal(floorAt(cells, 3026, -978, 79, 79), 79);
});
