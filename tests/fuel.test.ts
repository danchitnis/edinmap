import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decode, tileAt } from '#city/data.ts';
import { floorAt, obstacles, type Cell } from '#city/collision.ts';
import { fuelSites, fuelScene, fuelRoof, stationPoint, fuelObstacles } from '#city/survey/fuel.ts';
import { webBuilding } from '#city/rendering.ts';
import { Batch } from '../shared/geometry.ts';

await test('Forecourts keep pump islands solid and allow a car down the service lane', async () => {
  const cells = new Map<number, Cell>();
  assert.equal(fuelSites.length, 48);
  assert.equal(new Set(fuelSites.map((s) => s.id)).size, fuelSites.length);
  for (const s of fuelSites) {
    for (const x of [s.x - 30, s.x + 30])
      for (const z of [s.z - 30, s.z + 30]) {
        const id = tileAt(x, z);
        if (cells.has(id)) continue;
        const data = await decode(new Response(readFileSync('public/city/v1/' + id + '.bin')), id);
        cells.set(id, { data, near: obstacles(data, id) });
        for (const [u, v] of fuelObstacles(id)) assert.equal(tileAt(u / 10, v / 10), id);
      }
    const floor = (u: number, v: number, clearance = 1.38) => {
      const [x, z] = stationPoint(s, u, v);
      return floorAt(cells, x, z, s.y, s.y, clearance);
    };
    for (const [u, v] of s.pumps) assert.equal(floor(u, v), undefined, 'pump at ' + s.id);
    for (let u = -s.half - 2; u <= s.half + 2; u += 0.25)
      for (const v of [-0.8, 0, 0.8]) {
        assert.notEqual(floor(u, s.lane + v), undefined, 'lane at ' + s.id);
      }
    if (s.building) {
      const id = tileAt(s.x, s.z),
        tile = cells.get(id)!.data;
      const part = tile.b.findIndex((b) => b[0] === s.building);
      assert.ok(part >= 0 && fuelRoof(s.building));
      assert.ok(webBuilding(id)(new Batch(), tile.b[part]!, tile.f?.[part], part));
      assert.equal(floor(0, s.lane, 5.5), undefined, 'canopy clearance at ' + s.id);
    }
  }
  assert.equal(fuelSites.filter((s) => s.building).length, 5);
});

await test('Petrol station rendering stays in the owning cell at both detail levels', () => {
  const ids = new Set(fuelSites.map((s) => tileAt(s.x, s.z)));
  for (const id of ids) {
    const near = fuelScene(id, true)!,
      far = fuelScene(id, false)!;
    assert.ok(far.positions.length > 0 && far.positions.length < near.positions.length);
    for (const mesh of [near, far]) {
      assert.ok(mesh.positions.every(Number.isFinite));
      assert.ok(mesh.attributes.every(Number.isFinite));
    }
  }
  assert.equal(fuelScene(0, true), undefined);
});
