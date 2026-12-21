import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decode, origin, span, tileAt, markCrossings, type Tile } from '../src/map/city/data.ts';
import { foliageStyle, roofStyle, flatRoofStyle } from '../src/map/city/geometry.ts';
import { floorAt, obstacles } from '../src/map/city/collision.ts';
import { geometry } from '../src/map/city/mesh.ts';

function cell(data: Tile) {
  return { data, near: obstacles(data) };
}
function empty(): Tile {
  return { v: 1, b: [], t: [], p: [], d: [], w: [], land: new Uint8Array(span * span) };
}
const dir = 'public/city/v1/';
async function load(id: number) {
  return decode(new Response(readFileSync(dir + id + '.bin')));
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
  assert.ok(landmarks.size >= 15 && landmarks.size <= 25);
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
