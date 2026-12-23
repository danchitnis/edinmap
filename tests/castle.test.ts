import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Box3, Ray, Vector3 } from 'three';
import { castleCell, prepareCastle, routes, type Castle } from '../cities/edinburgh/castle.ts';
import { Batch, cragStyle, weatheredStoneStyle } from '../shared/geometry.ts';
import { vertices } from '../shared/vertices.ts';
import { castleRock } from '../cities/edinburgh/castleRock.ts';
import { castleCourt } from '../cities/edinburgh/castleCourt.ts';
import { cameraSurvey } from '../cities/edinburgh/survey/register.ts';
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

await test('Both castle detail levels keep the surveyed silhouette and a bounded mesh', () => {
  const shader = readFileSync('apps/desktop/src/scene.wgsl', 'utf8');
  for (const detail of [false, true]) {
    const m = new Batch();
    castleRock(m, detail);
    const cliff = m.finish();
    assert.ok(!m.followElevation);
    castleCourt(m, detail);
    const mesh = m.finish();
    const count = mesh.positions.length / 9;
    assert.ok(count < (detail ? 12000 : 6500), 'Castle detail exceeds its triangle budget');
    const packed = vertices(mesh);
    const materials = new Set<number>();
    const summit = new Box3();
    const palace = new Box3();
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const pt = new Vector3().fromArray(mesh.positions, i);
      const style = packed.readInt8(i * 8 + 15);
      materials.add(style);
      if (i < cliff.positions.length) {
        assert.equal(style, cragStyle);
        assert.equal(mesh.attributes[(i / 3) * 5], pt.y);
        assert.ok(pt.z < -880 && pt.y < 130 && pt.y > 40);
      } else {
        summit.expandByPoint(pt);
        if (pt.x > 2689 && pt.z > -920 && pt.y > 136) palace.expandByPoint(pt);
      }
    }
    // -11 already means glass to the native viewer.
    assert.ok(!materials.has(-11));
    for (const style of [cragStyle, weatheredStoneStyle]) {
      assert.ok(materials.has(style));
      assert.ok(shader.includes('v.kind == ' + style + ' {'));
    }
    assert.equal(summit.max.y, 163.25);
    assert.ok(palace.max.x < 2716 && palace.min.x < 2694 && palace.max.y > 146);
    const repeat = new Batch();
    castleRock(repeat, detail);
    assert.deepEqual(repeat.finish(), cliff);
  }
});

await test('Castle references are shared, including unpinned views without a reliable camera', () => {
  const study = (relief: boolean) =>
    cameraSurvey(relief).filter((p) => p.detail.startsWith('Edinburgh Castle ·'));
  const views = study(false);
  assert.deepEqual(study(true), views);
  assert.ok(views.length >= 14);
  assert.ok(views.some((p) => p.camera && p.detail.includes('crags')));
  assert.ok(views.some((p) => !p.camera && p.detail.includes('New Barracks')));
});
