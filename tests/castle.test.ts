import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Box3, Ray, Vector3 } from 'three';
import { castleCell, prepareCastle, routes, type Castle } from '../cities/edinburgh/castle.ts';
import { decode } from '../cities/edinburgh/data.ts';
import { fittedHeight } from '../cities/edinburgh/grades.ts';
import { geometry } from '../cities/edinburgh/mesh.ts';
import { floorAt, obstacles } from '../cities/edinburgh/collision.ts';

const base = 'public/city/v1/';
const castle = JSON.parse(gunzipSync(readFileSync(base + 'castle.dat')).toString()) as Castle;
const data = await decode(new Response(readFileSync(base + castleCell + '.bin')), castleCell);
prepareCastle(data, castle);
const cells = new Map([[castleCell, { data, near: obstacles(data) }]]);

await test('The drawbridge spans the dry ditch and the 70 Lang Stairs join both levels', () => {
  assert.equal(fittedHeight(data.grade!, 2752, -985.4, 111), 104);
  assert.ok(Math.abs(floorAt(cells, 2752, -985.4, 104)! - 110.5) < 0.1);
  assert.equal(fittedHeight(data.grade!, 3069, -900, 71), 71);
  assert.equal(floorAt(cells, 2741, -980, 111), undefined);
  assert.equal(
    castle.stairs.filter((p, i) => i > 2 && p[2] > castle.stairs[i - 1]![2] + 0.1).length,
    70,
  );
  for (const path of routes(castle)) {
    let prev = path[0]![2];
    for (let i = 1; i < path.length; i++) {
      const [x, z, y] = path[i - 1]!,
        [u, v, h] = path[i]!;
      const n = Math.ceil(Math.hypot(u - x, v - z) / 0.25);
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const level = floorAt(cells, x + t * (u - x), z + t * (v - z), 100, prev);
        assert.ok(
          level !== undefined &&
            Math.abs(level - prev) < 0.25 &&
            Math.abs(level - (y + (h - y) * t)) < 0.03,
        );
        prev = level;
      }
    }
  }
});

await test('Castle paths clear the rendered walls, treads and arches at both detail levels', () => {
  const rays = routes(castle).flatMap((path) =>
    path.slice(1).flatMap(([x, z, y], i) => {
      const [u, v, h] = path[i]!;
      return [0.35, 1.7].map((height) => {
        const a = new Vector3(u, h + height, v),
          b = new Vector3(x, y + height, z);
        return {
          ray: new Ray(a, b.clone().sub(a).normalize()),
          bounds: new Box3().setFromPoints([a, b]),
          length: a.distanceTo(b),
        };
      });
    }),
  );
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  const bounds = new Box3(),
    area = new Box3(new Vector3(2598, 109, -1040), new Vector3(2762, 137, -949));
  for (const detail of [false, true]) {
    const { positions } = geometry(data, detail);
    assert.ok(positions.every(Number.isFinite));
    for (let i = 0; i < positions.length; i += 9) {
      a.fromArray(positions, i);
      b.fromArray(positions, i + 3);
      c.fromArray(positions, i + 6);
      bounds.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
      if (!bounds.intersectsBox(area)) continue;
      for (const r of rays) {
        if (r.bounds.intersectsBox(bounds) && r.ray.intersectTriangle(a, b, c, false, hit))
          assert.ok(
            hit.distanceTo(r.ray.origin) > r.length,
            'Blocked at ' + hit.toArray().join(', '),
          );
      }
    }
  }
});
