import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector2 } from 'three';
import { decode, span, tileAt, type Tile } from '#city/data.ts';
import { obstacles, floorAt } from '#city/collision.ts';
import { fuelRoof } from '#city/survey/fuel.ts';
import { faceCuts } from '#city/access.ts';
import { geometry } from '#city/mesh.ts';
import { webBuilding } from '#city/rendering.ts';
import { Batch, underpassStyle } from '../shared/geometry.ts';

async function load(id: number) {
  return decode(new Response(readFileSync('public/city/v1/' + id + '.bin')), id);
}
function cell(data: Tile) {
  return { data, near: obstacles(data) };
}

await test('Homeross House uses the crossing in the adjacent tile at Mount Grange', async () => {
  const shell = await load(544),
    path = await load(504);
  assert.equal(shell.b[61]?.[0], 504355406);
  const cuts = shell.openings?.[61];
  assert.ok(cuts);
  const cells = new Map([
    [504, cell(path)],
    [544, cell(shell)],
  ]);
  const start = new Vector2(2907.35, 614.85),
    end = new Vector2(2904.33, 600.99);
  assert.equal(tileAt(start.x, start.y), 504);
  for (let k = -4; k <= 64; k++) {
    const at = start.clone().lerp(end, k / 60);
    for (const offset of [-0.8, 0, 0.8])
      assert.equal(floorAt(cells, at.x + offset, at.y, 94.9, 94.9, 1.38), 94.9);
  }
  const ring = shell.b[61]![6][0]!;
  const v = (i: number) =>
    new Vector2(ring[i % ring.length]! / 10, ring[(i + 1) % ring.length]! / 10);
  const sides = ring.flatMap((_, i) => (i % 2 ? [] : faceCuts(cuts, v(i), v(i + 2))));
  assert.equal(sides.length, 2);
  assert.ok(sides.every((f) => f.hi > f.lo && f.top > 96.28));
});

await test('A fitted passage only clears its own shell and respects the ceiling and walls', () => {
  const t: Tile = {
    v: 1,
    b: [[9, 100, 90, 1, 1, '', [[0, 0, 100, 0, 100, 100, 0, 100]]]],
    w: [],
    d: [],
    p: [[0, 50, 100, 50, 100, 100]],
    t: [],
    land: new Uint8Array(span * span),
    openings: { 0: [[[0, 39, 100, 39, 100, 61, 0, 61], [1, 3], 123, 0]] },
  };
  const walk = (z: number, ground = 10, room = 0) =>
    floorAt(new Map([[tileAt(5, z), cell(t)]]), 5, z, ground, ground, room);
  assert.equal(walk(5), 10);
  assert.equal(walk(6.2), undefined);
  assert.equal(walk(5, 11, 1.38), undefined);
  assert.equal(walk(5, 10.8, 1.38), 10.8);
  const mesh = geometry(t, true);
  assert.ok(mesh.positions.every(Number.isFinite));
  assert.ok(mesh.attributes.some((n, i) => i % 5 === 2 && n === underpassStyle));
  t.w.push([50, 40, 50, 60, 100, 100]);
  assert.equal(walk(5), undefined);
});

await test('Raeburn Mews and the narrow path beyond it have continuous openings', async () => {
  const data = await load(342),
    cells = new Map([[342, cell(data)]]);
  for (const [x, z, u, v, h] of [
    [1808.56, -2196.96, 1810.59, -2209.26, 16.2],
    [1835.12, -2063.04, 1834.47, -2073.14, 18.2],
  ] as const) {
    for (let s = 0; s <= 80; s++)
      assert.equal(floorAt(cells, x + ((u - x) * s) / 80, z + ((v - z) * s) / 80, h, h, 1.38), h);
  }
});

await test('King’s Buildings fence keeps its collision even when rendered as open ironwork', async () => {
  const t = await load(586);
  const fence = t.w.find((e) => e[0] === 40679 && e[1] === 17560)!;
  assert.ok((t.barriers?.get(fence) ?? 0) > 0);
  const mesh = geometry({ ...t, t: [], w: [fence], b: [] }, true);
  assert.ok(mesh.attributes.some((v, i) => i % 5 === 2 && v === -14));
  assert.equal(floorAt(new Map([[586, cell(t)]]), 4068, 1756, 79.6), undefined);
});

await test('Both levels of the six detailed sites use finite geometry on their surveyed shells', async () => {
  for (const [id, indices] of [
    [385, [102]],
    [425, [548, 592]],
    [586, [4]],
    [626, [0, 2, 7, 9, 17]],
  ] as const) {
    const t = await load(id);
    for (const index of indices) {
      const b = t.b[index]!;
      const before = JSON.stringify(b);
      for (const detail of [false, true]) {
        const m = new Batch();
        assert.ok(webBuilding(id, detail)(m, b, t.f?.[index], index), String(b[0]));
        const { positions, attributes } = m.finish();
        assert.ok(
          positions.length > 0 &&
            positions.every(Number.isFinite) &&
            attributes.every(Number.isFinite),
        );
        if (detail) assert.ok(positions.length > 900);
        if (b[0] === 12351298)
          assert.ok(positions.some((y, i) => i % 3 === 1 && y > b[1] / 10 + 19));
      }
      assert.equal(JSON.stringify(b), before);
    }
  }
});

await test('All recorded entrances coincide with real wall segments across the base edition', async () => {
  const survey = JSON.parse(readFileSync('cities/edinburgh/survey/access.json', 'utf8')) as Record<
    string,
    [number, unknown, [number, number, unknown[]][]]
  >;
  let hosts = 0,
    portals = 0;
  for (const [id, [, , plans]] of Object.entries(survey)) {
    if (!plans.length) continue;
    const t = await load(Number(id));
    // A fully open pump canopy supersedes any narrow passage under it.
    const expected = new Set(
      plans.map(([index, building]) => {
        assert.equal(t.b[index]?.[0], building);
        return String(index);
      }),
    );
    for (const [index, b] of t.b.entries()) if (fuelRoof(b[0])) expected.add(String(index));
    assert.deepEqual(
      new Set(Object.keys(t.openings ?? {})),
      expected,
      'stale openings in cell ' + id,
    );
    for (const [part, openings] of Object.entries(t.openings ?? {})) {
      const b = t.b[Number(part)]!;
      if (fuelRoof(b[0])) {
        assert.equal(openings.length, 1);
        assert.deepEqual(openings[0]![0], b[6][0]);
        assert.deepEqual(openings[0]![1], []);
        continue;
      }
      const count = openings.reduce((sum, opening) => sum + opening[1].length, 0);
      let matched = 0;
      for (const ring of b[6]) {
        const v = (i: number) =>
          new Vector2(ring[i % ring.length]! / 10, ring[(i + 1) % ring.length]! / 10);
        for (let k = 0; k < ring.length; k += 2)
          matched += faceCuts(openings, v(k), v(k + 2)).length;
      }
      assert.equal(matched, count, 'building ' + b[0]);
      hosts++;
      portals += count;
    }
  }
  assert.ok(hosts > 900 && portals > 2500);
});

await test('Airport façades and the lower City Chambers route retain their passage linings', async () => {
  for (const [id, index] of [
    [407, 59],
    [408, 4],
    [425, 136],
  ] as const) {
    const t = await load(id);
    const b = t.b[index]!;
    const openings = t.openings?.[index];
    assert.ok(openings);
    const mesh = new Batch();
    assert.ok(webBuilding(id)(mesh, b, t.f?.[index], index, openings));
    const { attributes, positions } = mesh.finish();
    assert.ok(positions.every(Number.isFinite));
    assert.ok(attributes.some((n, i) => i % 5 === 2 && n === underpassStyle));
    if (id === 425) {
      const heads = openings.flatMap((o) => o[4] ?? []);
      assert.ok(Math.min(...heads) < 720 && Math.max(...heads) > 890);
    }
  }
});

await test('Sloping ironwork stops walkers on each side of its actual gate', async () => {
  const t = await load(425);
  const cells = new Map([[425, cell(t)]]);
  for (const [x, z] of [
    [3394.7, -764.5],
    [3394.9, -761.8],
  ] as const)
    assert.equal(floorAt(cells, x, z, 87), undefined);
  for (let s = -1.6; s <= 1.6; s += 0.1)
    assert.equal(floorAt(cells, 3394.81 + s, -763.15 - 0.083 * s, 87), 87);
});
