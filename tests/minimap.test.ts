import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { mapScene, paintMap, projectMap, type Streets } from '../apps/web/map/minimap.ts';
import ui from '../shared/interface.json' with { type: 'json' };

const { width, height, markerY, cellSize } = ui.minimap;
const data = JSON.parse(readFileSync('cities/edinburgh/minimap.json', 'utf8')) as Streets;

await test('more than twice as much road ahead as behind, even across north', () => {
  assert.ok(markerY > (height - markerY) * 2);
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, -0.575, 2 * Math.PI + 0.3]) {
    const view = projectMap(20, -33, yaw, ui.minimap.drive);
    const [x, y] = view.project(
      20 + Math.sin(yaw) * ui.minimap.drive,
      -33 - Math.cos(yaw) * ui.minimap.drive,
    );
    assert.ok(Math.abs(x - width / 2) < 1e-6 && Math.abs(y) < 1e-6);
    const [nx, ny] = view.project(20, -34);
    assert.ok(Math.abs(nx - width / 2 - view.north[0] * view.scale) < 1e-6);
    assert.ok(Math.abs(ny - markerY - view.north[1] * view.scale) < 1e-6);
  }
  const east = projectMap(0, 0, Math.PI / 2, 100);
  assert.equal(east.heading, 'E 090°');
  assert.equal(east.north[0], -1);
  assert.equal(projectMap(0, 0, -0.001, 100).heading, 'N 000°');
});

await test('Edinburgh street names follow the road in both directions', () => {
  const street = (angle: number) => mapScene(data, 3280.596, -2125.237, angle, ui.minimap.drive);
  const forward = street(-0.575);
  const reverse = street(Math.PI - 0.575);
  assert.equal(forward.street, 'Broughton Street');
  assert.equal(reverse.street, forward.street);
  assert.equal(forward.heading, 'NW 327°');
  assert.equal(reverse.heading, 'SE 147°');
  assert.ok(forward.labels.length && forward.labels.every((l) => l.name !== forward.street));
  assert.equal(mapScene(data, 3355, -1263, 2, ui.minimap.walk).street, 'Fleshmarket Close');
  const outside = mapScene(data, 100000, 100000, 0, ui.minimap.drone);
  assert.equal(outside.street, '');
  assert.equal(outside.lines.length, 0);
});

await test('every segment fits its cell index and the renderer search radius', (t) => {
  const span = cellSize * 10;
  let count = 0;
  assert.equal(data.names[0], '');
  for (const [key, runs] of Object.entries(data.cells)) {
    assert.match(key, /^-?\d+,-?\d+$/);
    for (const run of runs) {
      assert.ok(run.length >= 6 && run.length % 2 === 0 && run.every(Number.isInteger));
      assert.ok(run[0]! >= 0 && run[0]! <= 4);
      assert.equal(typeof data.names[run[1]!], 'string');
      for (let j = 4; j < run.length; j += 2) {
        const x = run[j]!,
          z = run[j + 1]!,
          a = run[j - 2]!,
          b = run[j - 1]!;
        assert.ok(Math.hypot(x - a, z - b) <= 1002);
        assert.ok(x + a >= 0 && x + a < 2 * span && z + b >= 0 && z + b < 2 * span);
        count++;
      }
    }
  }
  t.diagnostic(count + ' segments in ' + Object.keys(data.cells).length + ' cells');
  assert.ok(count > 200000);
});

await test('the travel map feathers into the scene and highlights a confirmed cycling route', () => {
  const canvas = createCanvas(width, height + 34);
  const ctx = canvas.getContext('2d');
  const scene = mapScene({ names: [], cells: {} }, 0, 0, 0, markerY);
  const route = new Float32Array([0, 0, 0, 0, -140, 0]);
  paintMap(ctx as unknown as CanvasRenderingContext2D, scene, route);
  const alpha = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3]!;
  assert.equal(alpha(10, 10), 0);
  assert.equal(alpha(10, height + 25), 0);
  assert.ok(alpha(85, 75) > 0 && alpha(85, 75) < 26);
  assert.ok(alpha(width / 2, 0) < 10);
  assert.ok(alpha(width / 2, 10) < alpha(width / 2, 20));
  assert.ok(alpha(width / 2, 20) < alpha(width / 2, 40));
  assert.deepEqual([...ctx.getImageData(width / 2, 70, 1, 1).data], [118, 230, 255, 255]);
});
