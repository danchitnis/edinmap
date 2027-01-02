import { createCanvas } from '@napi-rs/canvas';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Batch } from '../shared/geometry.ts';
import { airfield } from '#city/survey/airport.ts';
import { airportScene, airportObstacles } from '#city/survey/airside.ts';
import { airportApproaches } from '#city/streetRoutes.ts';
import { stands } from '#city/survey/aircraft.ts';
import lights from '#city/survey/airfieldLights.json' with { type: 'json' };
import { obstacles, floorAt, type Cell } from '#city/collision.ts';
import { decode, tileAt } from '#city/data.ts';
import { royalBuilding } from '#city/survey/royal.ts';

await test('The runway surface and centre line continue through the tile seam', () => {
  function paint(x: number, width: number) {
    const ctx = createCanvas(width * 2, 600).getContext('2d');
    ctx.setTransform(2, 0, 0, 2, -2 * x, 3000);
    airfield(ctx as unknown as CanvasRenderingContext2D, x, -1500, 625);
    return ctx;
  }
  const strip = paint(-8250, 250);
  const left = paint(-8250, 125),
    right = paint(-8125, 125);
  // Compare the width of the painted strip independently on both sides.
  for (const [part, offset] of [
    [left, 0],
    [right, 250],
  ] as const) {
    const test = part.getImageData(0, 0, 250, 600).data;
    const ref = strip.getImageData(offset, 0, 250, 600).data;
    // Clipping a vector stroke changes antialiasing at its edges. Measure
    // its integrated opacity per column to within one raster sample.
    for (let x = 0; x < 250; x++) {
      let delta = 0;
      for (let i = x * 4 + 3; i < test.length; i += 250 * 4) delta += test[i]! - ref[i]!;
      assert.ok(Math.abs(delta) <= 255, String(delta));
    }
  }
  const line = strip.getImageData(250, 0, 1, 600).data;
  const asphalt = line.filter((value, i) => i % 4 === 0 && value === 83).length;
  assert.ok(asphalt > 80 && asphalt < 110);
  assert.ok(line.some((value, i) => i % 4 === 0 && value > 200));
  assert.ok(!paint(1500, 125).getImageData(0, 0, 250, 600).data.some(Boolean));
});

await test('The tower cab and kirk spire reach the heights missing from the averaged roofs', async () => {
  for (const [cell, part, top] of [
    [407, 0, 62.11],
    [519, 0, 41.24],
    [5, 3, 7.7],
  ] as const) {
    const t = await decode(new Response(readFileSync('public/city/v1/' + cell + '.bin')), cell);
    const b = t.b[part]!;
    const mesh = new Batch();
    assert.ok(royalBuilding(mesh, b, cell, part));
    const heights = mesh.finish().positions.filter((_, j) => j % 3 === 1);
    assert.ok(Math.abs(Math.max(...heights) - b[1] / 10 - top) < 0.05);
  }
});

await test('Each surveyed airfield light has one lens at both detail levels', () => {
  const points = new Set<string>(),
    colours = new Set<number>();
  for (const [key, lamps] of Object.entries(lights)) {
    const id = Number(key);
    assert.equal(lamps.length % 4, 0);
    for (let k = 0; k < lamps.length; k += 4) {
      const x = lamps[k]! / 10,
        z = lamps[k + 1]! / 10;
      assert.equal(tileAt(x, z), id);
      assert.ok(lamps[k + 2]! > 2000 && lamps[k + 2]! < 4500);
      const point = x + ',' + z;
      assert.ok(!points.has(point));
      points.add(point);
      colours.add(lamps[k + 3]!);
    }
    for (const detail of [true, false]) {
      const mesh = airportScene(id, detail)!;
      assert.ok(mesh.positions.every(Number.isFinite));
      assert.ok(mesh.attributes.every(Number.isFinite));
      const lens = mesh.attributes.filter((a, i) => i % 5 === 2 && a === -25);
      assert.equal(lens.length, (lamps.length / 4) * 6);
    }
  }
  assert.deepEqual(colours, new Set([0, 1, 2, 3, 4]));
  assert.ok(points.size > 1500);
  assert.equal(airportScene(384, true), undefined);
  assert.deepEqual(airportObstacles(384), []);
});

await test('Airport vehicles occupy their stands but leave room for cars on the approaches', async () => {
  const cells = new Map<number, Cell>();
  for (const id of [367, 368, 407, 408]) {
    const data = await decode(new Response(readFileSync('public/city/v1/' + id + '.bin')), id);
    cells.set(id, { data, near: obstacles(data, id) });
  }
  const floor = (x: number, z: number) => floorAt(cells, x, z, 30, 30, 1.5);
  assert.equal(stands.length, 6);
  for (const [n, x, , z] of stands) {
    assert.equal(floor(x, z), undefined);
    for (const [other, u, , v] of stands) if (other !== n) assert.ok(Math.hypot(x - u, z - v) > 36);
  }
  assert.equal(floor(-7590, -1122.4), undefined);
  assert.equal(floor(-7327, -1082), undefined);
  // Short chords follow the mapped bend at Jubilee Road. Exercise a
  // 1.84 m vehicle footprint at half-metre intervals through each turn.
  for (const route of Object.values(airportApproaches)) {
    for (let j = 1; j < route.length; j++) {
      const [x, z] = route[j - 1]!,
        [u, v] = route[j]!,
        d = Math.hypot(u - x, v - z),
        steps = Math.ceil(d * 2);
      for (let i = 0; i <= steps; i++)
        for (const offset of [-0.92, 0, 0.92]) {
          const a = x + ((u - x) * i) / steps - ((v - z) * offset) / d,
            b = z + ((v - z) * i) / steps + ((u - x) * offset) / d;
          assert.equal(floor(a, b), 30, 'Blocked approach at ' + a + ',' + b);
        }
    }
  }
});
