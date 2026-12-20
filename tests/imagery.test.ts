import assert from 'node:assert/strict';
import { test } from 'node:test';
import proj4 from 'proj4';
import { atlas, blocks, imagePoint } from '../src/map/imagery.ts';
import { twoFinger } from '../src/map/gestures.ts';

await test('satellite pixels match the full grid conversion within one metre throughout Edinburgh', () => {
  const utm = proj4(
    '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.150,0.247,0.842,-20.489 +units=m',
    '+proj=utm +zone=30 +datum=WGS84 +units=m',
  );
  for (let x = -12500; x <= 12500; x += 500)
    for (let z = -7500; z <= 7500; z += 500) {
      const [u, v] = imagePoint(x, z);
      const [e, n] = utm.forward<[number, number]>([322500 + x, 672500 - z]);
      const error = Math.hypot(
        (u + atlas.left) * 10 + 399960 - e,
        6300000 - (v + atlas.top) * 10 - n,
      );
      assert.ok(error < 1, 'Projection error in metres: ' + error);
      assert.equal(
        blocks.filter((b) => u >= b.x && u < b.x + b.width && v >= b.y && v < b.y + b.height)
          .length,
        1,
      );
    }
});
await test('two-finger motion distinguishes twist, pinch and vertical tilt', () => {
  const a = twoFinger({ x: 0, y: 0 }, { x: 20, y: 0 });
  const b = twoFinger({ x: 10, y: -10 }, { x: 10, y: 10 });
  assert.equal(b.angle - a.angle, Math.PI / 2);
  assert.equal(a.distance, b.distance);
  const c = twoFinger({ x: -10, y: 5 }, { x: 30, y: 5 });
  assert.equal(c.angle, a.angle);
  assert.equal(c.y - a.y, 5);
  assert.equal(c.distance / a.distance, 2);
});
