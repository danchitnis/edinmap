import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode } from '#city/data.ts';
import { obstacles, floorAt } from '#city/collision.ts';
import { gateWalls, kingsParts } from '#city/survey/architecture.ts';
import { webBuilding } from '#city/rendering.ts';
import { Batch } from '../shared/geometry.ts';
import { fittedHeight } from '#city/grades.ts';
import models from '#city/survey/kings.json' with { type: 'json' };

const load = (id: number) =>
  decode(new Response(readFileSync('public/city/v1/' + id + '.bin')), id);
const [ashworth, engineering] = await Promise.all([load(586), load(626)]);

await test('King’s Buildings gate blocks the three walls but keeps the stair and ramp approaches open', () => {
  const cells = new Map([[586, { data: ashworth, near: obstacles(ashworth, 586) }]]);
  function check(x: number, z: number, u: number, v: number, open: boolean) {
    for (let j = 0; j <= 100; j++) {
      const a = x + ((u - x) * j) / 100,
        b = z + ((v - z) * j) / 100;
      assert.equal(floorAt(cells, a, b, 74) !== undefined, open, a + ',' + b);
    }
  }
  for (const [x, z, u, v] of gateWalls) check(x, z, u, v, false);
  check(4343.45, 1759.87, 4337.24, 1763.97, true);
  check(4323, 1745, 4318, 1760, true);
  check(4326.4, 1761.4, 4318.33, 1775.45, true);
  check(4279, 1767.6, 4281, 1767.6, true);
  assert.ok(ashworth.grade);
  const landing = fittedHeight(ashworth.grade, 4318.25, 1775.75, 74);
  const foot = fittedHeight(ashworth.grade, 4319.75, 1772.75, 75.3);
  assert.ok(fittedHeight(ashworth.grade, 4320.75, 1771.75, 75.1) < 74.65);
  assert.ok(landing > 75.3 && landing < 75.46 && foot < 74.71);
});

await test('Blender entrances, tower, slate roof and library stack stay registered at both detail levels', () => {
  assert.deepEqual(Object.keys(models).map(Number), [...kingsParts.values()]);
  for (const [site, part] of kingsParts) {
    const [id, t] = site === 47629886 ? ([586, ashworth] as const) : ([626, engineering] as const);
    const b = t.b[part]!;
    assert.equal(b[0], site);
    for (const detail of [false, true]) {
      const m = new Batch();
      assert.ok(webBuilding(id, detail)(m, b, t.f?.[part], part));
      const { positions: p, attributes: c } = m.finish();
      assert.ok(p.every(Number.isFinite) && c.every(Number.isFinite));
      let doors = 0,
        top = -Infinity,
        stack = 0,
        ridge = 0;
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i]!,
          y = p[i + 1]!,
          z = p[i + 2]!,
          col = c[(i / 3) * 5 + 1]!;
        top = Math.max(y, top);
        if (site === 47629842) {
          if (z < 1982 && x > 3990) assert.ok(y < 91.1, 'wing including vent caps');
          if (z < 1982 && x > 4003)
            assert.ok(y < 88.5, 'cleanroom street elevation should stay below the tower');
          if (col === 0x171b20 && x > 4003 && z < 1960) doors++;
        } else if (site === 47629876) {
          if (y > 84) assert.ok(Math.hypot(x - 4343.18, z - 1896.86) < 4.5);
          if (y > 82.7 && y < 83.2 && col === 0x4e5862) {
            const depth = 0.853 * (x - 4383.38) - 0.522 * (z - 1874.36);
            assert.ok(depth > -8 && depth < -4, 'roof outside Mayfield Road range');
            ridge++;
          }
          if (col === 0x714732 && Math.hypot(x - 4383.38, z - 1874.36) < 2.1) doors++;
        } else if (site === 47629886) {
          if (col === 0x714732 && Math.hypot(x - 4317.5, z - 1776.9) < 1.1) doors++;
        } else if (site === 1994071024) {
          if (col === 0x324562 && y > 89) ridge++;
          if (col === 0xb18c56 && y > 78) doors++;
        } else if (y > 109 && Math.hypot(x - 4184.46, z - 1872.43) < 1.8) stack++;
      }
      if (site === 47629842) assert.ok(doors && top > 99 && top < 101);
      else if (site === 47629876) assert.ok(doors && ridge && top > 92 && top < 93);
      else if (site === 47629886) assert.ok(doors && top > 87 && top < 88);
      else if (site === 1994071024) assert.ok(doors > 200 && ridge > 200 && top > 93 && top < 97);
      else assert.ok(stack && top > 112 && top < 113);
    }
  }
});
