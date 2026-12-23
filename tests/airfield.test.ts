import { createCanvas } from '@napi-rs/canvas';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Batch } from '../shared/geometry.ts';
import { airfield } from '#city/survey/airport.ts';
import { decode } from '#city/data.ts';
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
