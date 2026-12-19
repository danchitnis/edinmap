import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  along,
  closest,
  profile,
  reverse,
  shift,
  type Line,
  type Selection,
} from '../src/map/slope.ts';

const road: Line = {
  name: 'Test path',
  path: [
    [0, 0],
    [6, 0],
    [6, 30],
  ],
};
const s: Selection = { line: road, start: 0, sign: 1 };

await test('measures 10 horizontal metres around a corner, ignoring the crossfall', () => {
  const run = profile(s, (x, z) => x * 0.1 + z * 0.05)!;
  assert.equal(run.points.length, 21);
  assert.deepEqual(along(road.path, 10), [6, 4]);
  assert.ok(Math.abs(run.grade - 8) < 1e-8);
  assert.equal(profile(reverse(s), (x, z) => x * 0.1 + z * 0.05)?.rise, -run.rise);
  assert.deepEqual(reverse(reverse(s)), s);
});

await test('missing measurements stay unknown and flat ground is a real zero', () => {
  assert.equal(
    profile(s, (x) => (x === 3 ? undefined : 20)),
    undefined,
  );
  assert.equal(
    profile(s, () => NaN),
    undefined,
  );
  assert.equal(profile(s, () => 20)?.grade, 0);
  assert.equal(shift(s, -10), undefined);
  assert.equal(shift(s, 30), undefined);
  assert.deepEqual(shift(s, 10)?.start, 10);
});

await test('selects nearby paths and avoids extending a route past the end', () => {
  const picked = closest([road], [5, 29], 2)!;
  assert.equal(picked.sign, -1);
  assert.equal(picked.start, 35);
  assert.equal(closest([road], [50, 50], 2), undefined);
});
