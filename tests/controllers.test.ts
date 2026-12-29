import { travelRuntime } from '../modes/runtime.ts';
import { walkingInput } from '../controllers/keyboard.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPad, neutral } from '../controllers/gamepad.ts';
import { advanceFlight } from '../modes/drone/flight.ts';

const buttons = (values: number[]) =>
  values.map((value) => ({ value, pressed: value > 0.5, touched: value > 0 }));
await test('gamepad centres noisy sticks and tolerates missing axes and buttons', () => {
  assert.deepEqual(readPad({ axes: [-0.09, 0.11], buttons: [] }), neutral);
  assert.deepEqual(
    readPad({ axes: [NaN, 0, 0, -0.06], buttons: buttons([0, 0, 0, 0, 0, 0, 0.02, 0.02]) }),
    neutral,
  );
});
await test('controller retains analogue movement, limits diagonals and supports a D-pad', () => {
  const axis = readPad({
    axes: [1, -1, -0.58, -0.58],
    buttons: buttons([0, 0, 0, 0, 0, 0, 0, 0.52]),
  });
  assert.ok(Math.abs(Math.hypot(axis.x, axis.y) - 1) < 1e-8);
  assert.ok(Math.abs(axis.triggers - 0.5) < 1e-8);
  assert.ok(axis.turn < 0 && axis.pitch > 0);
  const values = Array<number>(16).fill(0);
  values[14] = values[12] = values[1] = values[4] = 1;
  assert.deepEqual(readPad({ axes: [], buttons: buttons(values) }), {
    ...neutral,
    x: -1,
    y: 1,
    east: true,
    fast: true,
    leftBumper: true,
  });
});
await test('drone accepts partial trigger lift and right-stick rotation', () => {
  const pad = readPad({ axes: [0, 0, 0.58, -0.58], buttons: buttons([0, 0, 0, 0, 0, 0, 0, 0.52]) });
  const step = advanceFlight(0, new Set(), 0, 0, 1, pad);
  assert.equal(step.dy, 12);
  assert.ok(step.turn < 0 && step.pitch > 0);
});

await test('motorbike steering keys shift the rider without triggering a sideways glance', () => {
  function turn(key: string) {
    const mode = travelRuntime(() => 0);
    mode.enter('motorbike');
    mode.view();
    const keys = new Set(['KeyW']);
    const at = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 90; i++) mode.tick(at, 0, 0, 1 / 60, 1, 0, keys);
    keys.add(key);
    const { f, s } = walkingInput(keys);
    let yaw = 0;
    const trace = [];
    for (let i = 0; i < 15; i++) {
      const frame = mode.tick(at, yaw, 0, 1 / 60, f, s, keys);
      yaw = frame.yaw;
      assert.equal(frame.eyeYaw, yaw);
      assert.ok(s * yaw > 0 && s * frame.suspension[0]! > 0 && s * frame.suspension[3]! > 0);
      trace.push([yaw, ...frame.eye, ...frame.suspension]);
    }
    return trace;
  }
  assert.deepEqual(turn('KeyA'), turn('ArrowLeft'));
  assert.deepEqual(turn('KeyD'), turn('ArrowRight'));
});

await test('a half-stick correction turns the car less at speed and never offsets the chase camera', () => {
  const keys = new Set<string>();
  const pad = readPad({ axes: [0.58, 0], buttons: buttons([0, 0, 0, 0, 0, 0, 0, 1]) });
  function correction(seconds: number) {
    const car = travelRuntime(() => 0);
    car.enter('car');
    const origin = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < seconds * 60; i++) car.tick(origin, 0, 0, 1 / 60, pad.triggers, 0, keys);
    let yaw = 0;
    for (let i = 0; i < 30; i++) {
      const frame = car.tick(origin, yaw, 0, 1 / 60, 0, pad.x, keys);
      yaw = frame.yaw;
      assert.equal(frame.eyeYaw, yaw);
      const lateral =
        (frame.eye[0]! - frame.position[0]!) * Math.cos(yaw) +
        (frame.eye[2]! - frame.position[2]!) * Math.sin(yaw);
      assert.ok(Math.abs(lateral) < 1e-5);
    }
    return yaw;
  }
  const parking = correction(1);
  const fast = correction(10);
  assert.ok(fast > 0 && fast < parking / 3);
});
