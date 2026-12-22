import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paceFactor, walkProfile } from '../modes/walking/walkProfile.ts';
import { oldTownFloor, crossings } from '../cities/edinburgh/oldTown.ts';

const here = { x: 0, y: 20, z: 0 };
await test('The walking profile centres the walker and measures signed grade along travel', () => {
  const street = (x: number) => 20 + 0.1 * x;
  const { grade, points } = walkProfile(here, 1, 0, street);
  assert.equal(points.length, 21);
  assert.deepEqual(points[0], { distance: -5, rise: -0.5 });
  assert.deepEqual(points[10], { distance: 0, rise: 0 });
  assert.deepEqual(points[20], { distance: 5, rise: 0.5 });
  assert.ok(Math.abs(grade! - 0.1) < 1e-10);
  assert.ok(Math.abs(walkProfile(here, -1, 0, street).grade! + 0.1) < 1e-10);
  assert.equal(walkProfile(here, 0, 1, street).grade, 0);
});

await test('Kerb noise and distant hills do not distort the local gradient', () => {
  const profile = walkProfile(
    here,
    1,
    0,
    (x) => 20 + x * 0.05 + (x === 1 ? 0.14 : 0) + Math.max(0, x - 2) * 0.3,
  );
  assert.ok(Math.abs(profile.grade! - 0.05) < 1e-10);
  assert.ok(profile.points.at(-1)!.rise > 1);
});

await test('The gradient stops at barriers, rejects sudden drops and handles gaps', () => {
  const half = walkProfile(here, 1, 0, (x) => (x < 0 ? undefined : 20 + x * 0.08));
  assert.equal(half.points[0]!.distance, 0);
  assert.ok(Math.abs(half.grade! - 0.08) < 1e-10);
  const short = walkProfile(here, 1, 0, (x) => (x < 0 ? NaN : x < 1 ? 20 : 6));
  assert.equal(short.points.length, 2);
  assert.equal(short.grade, undefined);
  assert.equal(paceFactor(short.grade), 1);
});

await test('The same spot on South Bridge and Cowgate follows the approached level', () => {
  const c = crossings[2]!;
  const sample = (x: number, z: number, previous: number) => oldTownFloor(x, z, previous);
  for (const [y, dx, dz, grade] of [
    [c.upper(0), -c.sin, c.cos, -0.015],
    [c.lower(0), c.cos, c.sin, -0.8 / 42],
  ] as const) {
    const result = walkProfile({ x: c.x, y, z: c.z }, dx, dz, sample);
    assert.equal(result.points.length, 21);
    assert.ok(Math.abs(result.grade! - grade) < 1e-10);
  }
});

await test('Pace is bounded uphill and downhill, with a modest boost on gentle descents', () => {
  assert.equal(paceFactor(0), 1);
  assert.ok(paceFactor(0.2) < paceFactor(0.1) && paceFactor(0.1) < 1);
  assert.ok(paceFactor(-0.05) > 1 && paceFactor(-0.2) < 1);
  for (let i = -100; i <= 100; i++) {
    const factor = paceFactor(i / 100);
    assert.ok(factor >= 0.32 && factor <= 1.15);
  }
});
