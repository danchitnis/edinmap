import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceFlight } from '../modes/drone/flight.ts';
import ui from '../shared/interface.json' with { type: 'json' };
import { openingView } from '#city/view.ts';
import { castleCell } from '#city/castle.ts';
import { tileAt } from '#city/data.ts';

await test('the opening targets Castle Rock with an oblique northward view', () => {
  const {
    target: [x, , z],
    bearing,
    tilt,
    distance,
  } = openingView;
  assert.equal(tileAt(x, z), castleCell);
  assert.ok(Math.cos(bearing) > 0.9 && tilt > 0.75 && tilt < 1.25 && distance < 750);
});
await test('drone travel uses heading, limits diagonal speed and holds altitude', () => {
  const step = (...keys: string[]) => advanceFlight(0, new Set(keys), 0, 0, 1);
  const straight = step('KeyW');
  assert.equal(straight.dx, 0);
  assert.equal(straight.dz, -ui.flight.speed);
  assert.equal(straight.dy, 0);
  const diagonal = step('ShiftLeft', 'KeyW', 'KeyA', 'KeyE');
  assert.ok(Math.abs(Math.hypot(diagonal.dx, diagonal.dy, diagonal.dz) - ui.flight.fast) < 1e-6);
  assert.ok(step('ArrowRight', 'KeyW').dx > 0);
  assert.equal(Math.abs(step('ArrowUp').dz), 0);
});
