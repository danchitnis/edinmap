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
for (const id of ['walk', 'drone', 'car'] as const) {
  const start = { walk, drone, car }[id];
  let [x, y, z, yaw, pitch] = start as [number, number, number, number, number];
  const mode = travelRuntime((x, z) => {
    const f = Math.fround;
    const dz = f(z - f(start[2]!));
    const hill = f(f(start[1]!) - f(dz * f(0.04)));
    const bank = f(f(x - f(start[0]!)) * f(0.03));
    const bump = f(Math.max(0, 1 - Math.abs(dz - 15)) * f(0.06));
    return id === 'car' ? f(hill + bank) + bump : hill;
  });
  mode.enter(id);
  const keys = new Set(['KeyE', 'ArrowRight']);
  for (let i = 0; i < (id === 'car' ? 420 : 120); i++) {
    if (i === 30) keys.clear();
    if (i === 60 && id === 'car') mode.view();
    const brake = id === 'car' && i >= 300;
    const f = mode.tick(
      { x, y, z },
      yaw,
      pitch,
      1 / 60,
      brake ? 0 : 1,
      i < 30 ? 0.25 : 0,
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
    if (id !== 'car' && i % 60 !== 59) continue;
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
console.log(
  'Walking, drone and car replayed on native and WASM. Largest absolute difference',
  error,
);
