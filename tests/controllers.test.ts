import { travelRuntime } from '../modes/runtime.ts';
import { walkingInput } from '../controllers/keyboard.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ControllerVibration, readPad, neutral } from '../controllers/gamepad.ts';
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
await test('Xbox face buttons and shoulder shortcuts keep their standard positions', () => {
  for (const [index, action] of [
    [0, 'south'],
    [1, 'east'],
    [2, 'west'],
    [3, 'north'],
    [5, 'rightBumper'],
  ] as const) {
    const values = Array<number>(17).fill(0);
    values[index] = 1;
    const pad = readPad({ axes: [], buttons: buttons(values) });
    assert.equal(pad[action], true);
    assert.equal(pad.triggers, 0);
    assert.equal(pad.fast, index === 5);
  }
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

await test('vehicle rumble follows accepted shifts, tyre cover and the final stop', () => {
  let cover = 3;
  let samples = 0;
  const runtime = travelRuntime(
    () => 0,
    () => {
      samples++;
      return cover;
    },
  );
  runtime.enter('car');
  const keys = new Set<string>();
  const dt = 1 / 60;
  let gear = 1;
  let shifts = 0;
  const events: number[] = [];
  let stopped = false;
  for (let i = 0; i < 420; i++) {
    if (i === 178) runtime.shift(1);
    if (i === 225) cover = 1;
    const frame = runtime.tick(
      { x: 0, y: 0, z: 0 },
      0,
      0,
      dt,
      i < 160 ? 0.75 : 0,
      0,
      keys,
      0,
      i > 310,
    );
    const update = runtime.driveFeedback(dt, +(i < 160 || i === 178 || i > 310));
    if (frame.speed === 0) {
      assert.equal(update, stopped ? 0 : -1);
      stopped = true;
      continue;
    }
    if (i < 310 && i !== 225 && gear === frame.gear) assert.equal(update, 0);
    if (update) {
      events.push(i);
      assert.ok(update >>> 16 <= 145);
    }
    if (gear !== frame.gear && i < 310) {
      shifts++;
      assert.equal(update >>> 16, 82);
      assert.ok((update & 255) >= 40 && ((update >>> 8) & 255) === 10);
    }
    if (i === 225) assert.equal(update >>> 16, 95);
    if (i === 311) assert.equal(update >>> 16, 105);
    gear = frame.gear;
  }
  assert.ok(events.length <= 7);
  assert.equal(shifts, 2);
  assert.ok(samples > 1000 && stopped);
});
await test('only car and motorbike modes sample the road for feedback', () => {
  let samples = 0;
  const runtime = travelRuntime(
    () => 0,
    () => {
      samples++;
      return 3;
    },
  );
  for (const mode of ['car', 'walk', 'motorbike', 'drone'] as const) {
    runtime.enter(mode);
    samples = 0;
    const driving = mode === 'car' || mode === 'motorbike';
    if (mode !== 'drone') runtime.tick({ x: 0, y: 0, z: 0 }, 0, 0, 1 / 60, 1, 0, new Set(), 2);
    assert.equal(runtime.driveFeedback(1 / 60, 1), 0);
    assert.equal(samples > 0, driving, mode);
    runtime.leave();
    samples = 0;
    assert.equal(runtime.driveFeedback(1 / 60, 1), 0);
    assert.equal(samples, 0);
  }
});
await test('motorbike rumble drives both motors and cancels on controller replacement', async () => {
  let cover = 3;
  const runtime = travelRuntime(
    () => 0,
    () => cover,
  );
  const output = new ControllerVibration(runtime.resetFeedback);
  const calls: unknown[] = [];
  const motor = {
    async playEffect(type: string, params: GamepadEffectParameters) {
      calls.push([type, params]);
    },
    async reset() {
      calls.push('reset');
    },
  };
  output.bind({ vibrationActuator: motor } as unknown as Gamepad);
  runtime.enter('motorbike');
  const tick = () => {
    runtime.tick({ x: 0, y: 0, z: 0 }, 0, 0, 1 / 60, 0.75, 0, new Set());
    return runtime.driveFeedback(1 / 60, 1);
  };
  for (let i = 0; i < 60; i++) output.play(tick());
  assert.equal(calls.length, 0);
  cover = 1;
  const impact = tick();
  output.play(impact);
  output.strength = 80;
  output.test();
  output.bind();
  assert.deepEqual(calls.slice(), [
    ['dual-rumble', { startDelay: 0, duration: 95, strongMagnitude: 0.48, weakMagnitude: 0.48 }],
    ['dual-rumble', { startDelay: 0, duration: 160, strongMagnitude: 0.8, weakMagnitude: 0.536 }],
    'reset',
  ]);
  output.strength = 100;
  assert.equal(output.available, false);
  output.bind({
    hapticActuators: [
      {
        async pulse(strength: number, ms: number) {
          calls.push([strength, ms]);
        },
      },
    ],
  } as unknown as Gamepad);
  output.play(impact);
  output.stop();
  assert.deepEqual(calls.slice(-2), [
    [0.48, 95],
    [0, 0],
  ]);
});
await test('browser motor output caps both channels and duration and respects zero', () => {
  const output = new ControllerVibration(() => {});
  const calls: unknown[] = [];
  output.bind({
    vibrationActuator: {
      async playEffect(_type: string, params: GamepadEffectParameters) {
        calls.push(params);
      },
      async reset() {
        calls.push('reset');
      },
    },
  } as unknown as Gamepad);
  output.strength = 12;
  output.play((800 << 16) | 0xffff);
  output.strength = 0;
  output.play((95 << 16) | 0x2828);
  output.test();
  assert.deepEqual(calls, [
    { startDelay: 0, duration: 200, strongMagnitude: 0.12, weakMagnitude: 0.12 },
    'reset',
  ]);
});
await test('missing and rejected vibration output never interrupts controls', () => {
  const output = new ControllerVibration(() => {});
  output.bind({} as Gamepad);
  assert.equal(output.available, false);
  output.play(1);
  for (const playEffect of [
    () => {
      throw Error('unplugged');
    },
    () => Promise.reject(Error('denied')),
  ]) {
    output.bind({ vibrationActuator: { playEffect, reset: playEffect } } as unknown as Gamepad);
    output.play(1);
    output.stop();
  }
});
