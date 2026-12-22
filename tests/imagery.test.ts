import assert from 'node:assert/strict';
import { test } from 'node:test';
import proj4 from 'proj4';
import { atlas, blocks, imagePoint } from '../apps/web/map/imagery.ts';
import { twoFinger } from '../apps/web/map/gestures.ts';
import { mosaicPoint, mosaicUrl, mosaicView } from '../apps/web/map/vhr.ts';

await test('2 m views use easting then northing and track the full LAEA transform', () => {
  const laea = proj4(
    '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.150,0.247,0.842,-20.489 +units=m',
    '+proj=laea +lat_0=52 +lon_0=10 +x_0=4321000 +y_0=3210000 +ellps=GRS80 +towgs84=0,0,0 +units=m',
  );
  for (let x = -12500; x <= 12500; x += 500)
    for (let z = -7500; z <= 7500; z += 500) {
      const [e, n] = laea.forward<[number, number]>([322500 + x, 672500 - z]);
      const [u, v] = mosaicPoint(x, z);
      const view = mosaicView(u, v, 0);
      const params = new URL(mosaicUrl(view)).searchParams;
      const [left, bottom, right, top] = params.get('BBOX')!.split(',').map(Number) as [
        number,
        number,
        number,
        number,
      ];
      assert.equal(params.get('SRS'), 'EPSG:3035');
      assert.equal(right - left, 2 * Number(params.get('WIDTH')));
      assert.equal(top - bottom, 2 * Number(params.get('HEIGHT')));
      const mappedE = (left + right) / 2 + u - view.u;
      const mappedN = (bottom + top) / 2 - (v - view.v);
      assert.ok(Math.hypot(mappedE - e, mappedN - n) < 0.02);
      assert.ok(e > left && e < right && n > bottom && n < top);
    }
});

await test('walking reuses a loaded neighbourhood and requests a new view before reaching its edge', () => {
  const a = mosaicView(0, 0, 2212);
  const walk = mosaicView(0, 0, 0);
  assert.equal(a.pixels, 2048);
  assert.equal(walk.pixels, 512);
  assert.equal(mosaicView(85, -115, 0, a), a);
  assert.equal(mosaicView(85, -115, 0, walk), walk);
  assert.notEqual(mosaicView(220, 0, 0, walk), walk);
  assert.equal(mosaicView(220, 0, 2200, walk).pixels, 2048);
});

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
