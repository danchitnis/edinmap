import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Batch } from '../shared/geometry.ts';
import { decode, tileAt } from '#city/data.ts';
import { scott } from '#city/survey/scottSite.ts';
import { fittedHeight } from '#city/grades.ts';
import { floorAt, obstacles } from '#city/collision.ts';
import { landmarkNeeded, webBuilding, webGeometry } from '#city/rendering.ts';
import { skyline } from '#city/skyline.ts';
import { royalSites } from '#city/survey/studySites.ts';
import { campusSites } from '#city/survey/campus.ts';
import { basin } from '#city/survey/gardens.ts';
import { squareObstacles } from '#city/survey/square.ts';

function load(id: number) {
  return decode(new Response(readFileSync('public/city/v1/' + id + '.bin')), id);
}

await test('Web models match the surveyed footprints once and retire only matching legacy meshes', async () => {
  const cells = new Set([
    5,
    217,
    343,
    383,
    384,
    385,
    386,
    387,
    407,
    408,
    423,
    424,
    425,
    426,
    519,
    588,
    666,
    668,
    ...Array.from(campusSites.values(), (site) => site.cell),
  ]);
  const expected = new Set([
    ...royalSites.keys(),
    ...campusSites.keys(),
    687800498,
    1525307852,
    1525307854,
    1525307856,
    1708873394,
    2574644776,
    60951780,
    123784434,
    58265424,
    934453366,
    3186066754,
    579457452,
    577848354,
    47629872,
    261399754,
    12351298,
    47629842,
  ]);
  const replaced = new Set<string>();
  for (const id of cells) {
    const tile = await load(id);
    const draw = webBuilding(id);
    const batch = new Batch();
    for (const [part, b] of tile.b.entries()) {
      const custom = draw(batch, b, tile.f?.[part], part);
      assert.equal(custom, expected.delete(b[0]), 'footprint ' + b[0]);
      assert.equal(landmarkNeeded(id, tile, b, part), !!b[5] && !custom);
      if (!custom || !b[5]) continue;
      replaced.add(b[5]);
      // A stale cell must retain its original geometry and download.
      assert.equal(draw(batch, b, tile.f?.[part], part + 1), false);
      assert.ok(landmarkNeeded(id, tile, b, part + 1));
    }
    const { positions, attributes } = batch.finish();
    assert.ok(positions.length && positions.every(Number.isFinite));
    assert.ok(attributes.every(Number.isFinite));
  }
  assert.equal(expected.size, 0);
  assert.deepEqual([...replaced].sort(), [
    'academy',
    'gallery',
    'giles',
    'holyrood',
    'parliament',
    'scott',
  ]);
});

await test('The gallery has one model at both near levels and in the packed phone skyline', async () => {
  const tile = await load(424);
  const b = tile.b[0]!;
  assert.equal(b[5], 'gallery');
  const mesh = new Batch();
  const draw = webBuilding(424);
  assert.ok(draw(mesh, b, tile.f?.[0], 0));
  const model = mesh.finish();
  const only = { ...tile, b: [b], t: [], w: [], d: [] };
  delete only.id; // Remove separate Victoria Terrace meshes from this cell.
  const far = skyline(424, only, [], draw);
  assert.equal(far.plain.length / 4 + far.facades.length / 7, model.positions.length / 3);
  for (const detail of [false, true]) {
    const [near] = webGeometry(424, only, detail);
    assert.equal(near!.positions.length, model.positions.length);
    assert.deepEqual(near, model);
  }
});

await test('Garden models have terrain anchors and walking barriers without changing the mapped walls', async () => {
  for (const id of [384, 385, 423]) {
    const tile = await load(id);
    const walls = tile.w.slice();
    const [, model] = webGeometry(id, tile, true);
    assert.ok(model?.positions.length);
    assert.deepEqual(tile.w, walls);
    for (let i = 0; i < model.attributes.length; i += 5) {
      const level: number = model.attributes[i]!;
      assert.ok(
        id === 423 ? Math.abs(level - 50.86) < 0.001 : level > 55 && level < 80,
        String(level),
      );
    }
    const near = obstacles(tile, id);
    for (const [x, z, r] of [basin, ...squareObstacles]) {
      if (tileAt(x / 10, z / 10) !== id) continue;
      assert.ok(near(x, z).some(({ tree }) => tree?.[0] === x && tree[1] === z && tree[2] === r));
    }
  }
});

await test('The four Scott Monument stairways lead up to a level landing around the statue', async () => {
  const data = await load(384);
  const cells = new Map([[384, { data, near: obstacles(data, 384) }]]);
  const { x, z, axis } = scott;
  assert.ok(data.grade);
  assert.equal(fittedHeight(data.grade, x + 19, z, 65.25), 65.25);
  assert.equal(floorAt(cells, x, z, 67), undefined);
  for (let i = 0; i < 4; i++) {
    const angle = axis + (i * Math.PI) / 2;
    let last = 64.92;
    for (let d = 10; d > 2.3; d -= 0.1) {
      const u = x + d * Math.cos(angle),
        v = z + d * Math.sin(angle);
      const h = fittedHeight(data.grade, u, v, 65);
      assert.ok(Math.abs(h - last) < 0.1);
      assert.equal(floorAt(cells, u, v, h, last), h);
      last = h;
    }
    assert.ok(Math.abs(last - 67.02) < 0.01);
  }
});
