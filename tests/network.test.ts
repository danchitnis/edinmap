import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { crossings, crossingAt, road, roadFloor } from '../src/map/city/forth.ts';
import { bridgeModel } from '../src/map/city/bridges.ts';
import { track } from '../src/map/city/track.ts';
import { Batch, ballastStyle } from '../src/map/city/geometry.ts';

const water = gunzipSync(readFileSync('public/city/v1/water.dat'));
const sample = (east: number, north: number) =>
  water[Math.floor((681400 - north) / 4) * 6250 + Math.floor((east - 310000) / 4)]!;

await test('The Forth surrounds islands, stops at the shore and stays separate from lochs', () => {
  assert.equal(water.length, 6250 * 4100);
  assert.ok(sample(312547, 679607) >= 208);
  assert.ok(sample(313486, 679540) >= 208);
  assert.equal(sample(319650, 678450), 0);
  assert.equal(sample(312448, 678120), 0);
  assert.equal(sample(328210, 672456), 128);
});

await test('All three bridges span the survey cut and reach the north bank', () => {
  for (const axis of crossings) {
    const [x, h, z] = axis.point(axis.length, 0);
    assert.ok(z < -7500);
    assert.ok(Math.abs(sample(322500 + x, 672500 - z) - h) < 1);
    const model = bridgeModel(axis);
    assert.ok(model.positions.every(Number.isFinite));
    assert.ok(model.attributes.every(Number.isFinite));
    assert.ok(model.positions.some((v, i) => i % 3 === 1 && v > 105));
    const [u, y, v] = axis.point(axis.length * 0.75, 0);
    assert.equal(crossingAt(u, v), axis);
    if (axis === road) assert.ok(Math.abs(roadFloor(u, v)! - y) < 0.001);
    else assert.equal(roadFloor(u, v), undefined);
    assert.equal(roadFloor(u, v, 0), undefined);
  }
});

await test('Tracks retain sleeper spacing and model both steel rails at standard gauge', () => {
  const paths = JSON.parse(
    gunzipSync(readFileSync('public/city/v1/tracks.dat')).toString(),
  ) as number[][];
  assert.ok(paths.length > 750);
  const approaches: number[] = [];
  for (const line of paths) {
    assert.equal(line.length % 3, 1);
    assert.ok(line.length >= 7 && line.every(Number.isFinite));
    for (let i = 1; i < line.length; i += 3) {
      const x = line[i]!,
        z = line[i + 1]!,
        h = line[i + 2]!;
      if (Math.hypot(x + 86995, z + 57505) < 30) approaches.push(h);
      if (i === 1) continue;
      const distance = Math.hypot(x - line[i - 3]!, z - line[i - 2]!) / 10;
      // Allow one centimetre of combined rounding error.
      assert.ok(Math.abs(h - line[i - 1]!) <= distance * 5.5 + 1);
    }
  }
  assert.deepEqual(approaches, [5050, 5050]);
  const m = new Batch();
  const end = track(m, [0, 0, 0], [3, 0, 0], 9, true);
  assert.equal(end, 12);
  const { positions, attributes } = m.finish();
  assert.equal(attributes[2], ballastStyle);
  assert.equal(attributes[3], 9);
  assert.equal(attributes[8], 12);
  for (const edge of [-0.7175, 0.7175])
    assert.ok(positions.some((n, i) => i % 3 === 2 && Math.abs(n - edge) < 0.0001));
});
