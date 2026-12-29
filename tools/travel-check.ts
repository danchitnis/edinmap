// Replay identical inputs through a native binary and the production WASM adapter.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { travelRuntime } from '../modes/runtime.ts';
import walk from '../modes/walking/demo.json' with { type: 'json' };
import drone from '../modes/drone/demo.json' with { type: 'json' };
import car from '../modes/car/demo.json' with { type: 'json' };

const native = execFileSync(
  'tools/cargo.sh',
  [
    'run',
    '--offline',
    '--locked',
    '--release',
    '--manifest-path',
    '../../modes/Cargo.toml',
    '--example',
    'trace',
  ],
  { encoding: 'utf8' },
)
  .trim()
  .split('\n');
let error = 0;
for (const id of ['walk', 'drone', 'car', 'motorbike'] as const) {
  const driving = id === 'car' || id === 'motorbike';
  const start = { walk, drone, car, motorbike: car }[id];
  let [x, y, z, yaw, pitch] = start as [number, number, number, number, number];
  const mode = travelRuntime((x, z) => {
    const f = Math.fround;
    const dz = f(z - f(start[2]!));
    const hill = f(f(start[1]!) - f(dz * f(0.04)));
    const bank = f(f(x - f(start[0]!)) * f(0.03));
    const bump = f(Math.max(0, 1 - Math.abs(dz - 15)) * f(0.06));
    return driving ? f(hill + bank) + bump : hill;
  });
  mode.enter(id);
  const keys = new Set(['KeyE', 'ArrowRight']);
  for (let i = 0; i < (driving ? 420 : 120); i++) {
    if (i === 30) keys.clear();
    if (i === 60 && driving) mode.view();
    const brake = driving && i >= 300;
    const f = mode.tick(
      { x, y, z },
      yaw,
      pitch,
      1 / 60,
      brake ? 0 : 1,
      i < 30 ? 0.25 : id === 'motorbike' && i >= 100 && i < 124 ? (i < 112 ? 1 : -1) : 0,
      keys,
      2.6,
      brake,
      undefined,
      14,
      270,
    );
    assert.equal(f.blocked, false);
    x = f.position[0]!;
    y = f.position[1]!;
    z = f.position[2]!;
    yaw = f.yaw;
    pitch = f.pitch;
    if (!driving && i % 60 !== 59) continue;
    const [name, tick, ...numbers] = JSON.parse(native.shift()!) as [
      string,
      number,
      ...(number[] | number)[],
    ];
    assert.equal(name, id);
    assert.equal(tick, i);
    const actual = [
      x,
      y,
      z,
      yaw,
      ...f.eye,
      f.speed,
      f.grade,
      f.hz,
      f.gain,
      f.gear,
      f.rpm,
      f.eyeYaw,
      ...f.suspension,
      ...f.wheels,
      ...f.animation,
      +f.settling,
    ];
    const expected = numbers.flat();
    assert.equal(actual.length, expected.length);
    actual.forEach((value, j) => {
      const delta = Math.abs(value - expected[j]!);
      assert.ok(delta < 0.01, id + ' frame ' + i + ' field ' + j + ' differed by ' + delta);
      error = Math.max(error, delta);
    });
  }
  mode.leave();
}
const ride = travelRuntime((_, z) => Math.fround(-z * Math.fround(0.04)));
const { bike } = ride;
bike.street(0, 0, 0, -20, 6);
bike.street(0, -20, 50, -20, 6);
assert.ok(bike.edit(0, 0, -1));
assert.ok(bike.edit(0, -20, -1));
assert.ok(bike.edit(50, -20, -1));
bike.confirm();
assert.equal(bike.state().erg, true);
assert.deepEqual([...bike.state().rings], [22, 36, 52]);
assert.equal(bike.state().cogs[0], 54);
assert.equal(bike.state().cogs.at(-1), 11);
assert.ok(bike.erg(false));
bike.cadence(80);
assert.ok(bike.resume(false));
for (let i = 0; i < 540; i++) {
  if (i === 320 || i === 460) assert.ok(bike.erg(i === 320));
  if (i === 340) bike.shift(1);
  if (i === 220 || i === 390) bike.automatic(i === 220);
  if (i === 120) bike.shift(1);
  const f = ride.bikeFrame(1 / 60, 0)!;
  const state = bike.state();
  const expected = (JSON.parse(native.shift()!) as (number | number[])[]).flat();
  const actual = [
    ...f.position,
    f.yaw,
    ...f.eye,
    f.eyeYaw,
    f.speed,
    f.grade,
    ...f.animation,
    f.rpm,
    state.watts,
    state.distance,
    +state.automatic,
    +state.erg,
    state.target,
    state.front,
    state.rear,
    state.chainPhase,
    state.rearAngle,
    ...state.profile.map((rise) => (Number.isFinite(rise) ? rise : -99)),
  ];
  assert.equal(actual.length, expected.length);
  actual.forEach((value, j) => {
    const delta = Math.abs(value - expected[j]!);
    assert.ok(delta < 0.01, 'cycling frame ' + i + ' field ' + j + ' differed by ' + delta);
    error = Math.max(error, delta);
  });
}
assert.equal(native.length, 0);
console.log(
  'Walking, drone, car, motorbike and cycling replayed on native and WASM. Largest absolute difference',
  error,
);
