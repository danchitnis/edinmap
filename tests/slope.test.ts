import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpolate, profile, transect, type Point } from '../apps/web/map/slope.ts';

await test('measures arbitrary off-road segments in horizontal metres and reverses the grade', () => {
  const a: Point = [13.2, -8.5],
    b: Point = [28.2, 11.5];
  const ground = (x: number, z: number) => x * 0.1 + z * 0.05;
  const line = transect(a, b);
  const run = profile(line, ground)!;
  assert.equal(line.run, 25);
  assert.equal(run.heights.length, 51);
  assert.ok(Math.abs(run.grade - 10) < 1e-8);
  assert.equal(profile(transect(b, a), ground)?.rise, -run.rise);
  assert.equal(profile(transect([0, 0], [0, 10]), ground)?.grade, 5);
});

await test('rejects missing endpoints and sub-cell distances without inventing zero grades', () => {
  const line = transect([0, 0], [7, 0]);
  assert.equal(
    profile(line, (x) => (x > 6 ? undefined : 20)),
    undefined,
  );
  assert.equal(
    profile(line, () => NaN),
    undefined,
  );
  assert.equal(profile(line, () => 20)?.grade, 0);
  assert.equal(
    profile(transect([0, 0]), () => 20),
    undefined,
  );
  assert.equal(
    profile(transect([0, 0], [0.49, 0]), () => 20),
    undefined,
  );
  assert.equal(profile(transect([0, 0], [0.5, 0]), () => 20)?.grade, 0);
  assert.equal(profile(line, (x) => (x === 3.25 ? undefined : 20))?.heights[6], undefined);
});

await test('streams the native DTM across survey boundaries including bilinear neighbours', () => {
  const line = transect([2500, -2500]);
  assert.deepEqual(
    line.patches.map((p) => p.tile).sort((a, b) => a - b),
    [2, 3, 7, 8],
  );
  assert.ok(line.patches.every((p) => p.depth === 5 && p.layer === 'dtm'));
  assert.equal(
    interpolate(2500, -2500, 5, (x, z) => x + z),
    0,
  );
  assert.equal(
    interpolate(2500, -2500, 5, (x) => (x > 2500 ? undefined : 3)),
    undefined,
  );
});

await test('long profiles limit the working set and retain native endpoint measurements', () => {
  const line = transect([-12000, -7000], [12000, 7000]);
  assert.ok(line.patches.length < 25);
  assert.ok(line.points.length <= 385);
  const run = profile(line, (x, _z, depth) => (depth === 5 ? x / 1000 : 0))!;
  assert.equal(run.rise, 24);
  assert.equal(run.heights[100], 0);
});

await test('8 m overview samples align with the survey origin', () => {
  const value = interpolate(0, 0, 1, (x, z) => (x === 0 && z === 0 ? 10 : undefined));
  assert.equal(value, 10);
});
