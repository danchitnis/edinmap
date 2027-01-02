import { quarterWalks } from '#city/streetRoutes.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode } from '#city/data.ts';
import { obstacles, floorAt } from '#city/collision.ts';
import { webBuilding } from '#city/rendering.ts';
import { Batch } from '../shared/geometry.ts';
import { quarterPart } from '#city/survey/quarter.ts';
import { surveyPhotos } from '#city/survey/register.ts';
import { royalSites } from '#city/survey/studySites.ts';
import { campusSites } from '#city/survey/campus.ts';
import inventory from '../cities/edinburgh/pipeline/landmark-inventory.json' with { type: 'json' };
import models from '#city/survey/quarter.json' with { type: 'json' };

const data = await decode(new Response(readFileSync('public/city/v1/385.bin')), 385);
await test('All six St James models fit their mapped slots and keep the crown at both detail levels', () => {
  const parts = data.b.flatMap((b, i) => (quarterPart(b, 385, i) ? [i] : []));
  assert.deepEqual(parts, Object.keys(models).map(Number));
  assert.equal(parts.length, 6);
  for (const i of parts) {
    const b = data.b[i]!;
    assert.ok(!quarterPart(b, 384, i));
    assert.ok(!quarterPart(b, 385, i + 1));
    const stale = structuredClone(b);
    stale[0] = -1;
    assert.ok(!quarterPart(stale, 385, i));
    for (const detail of [false, true]) {
      const m = new Batch();
      assert.ok(webBuilding(385, detail)(m, b, data.f?.[i], i));
      const { positions, attributes } = m.finish();
      assert.ok(positions.every(Number.isFinite) && attributes.every(Number.isFinite));
      let top = -Infinity;
      for (let k = 0; k < positions.length; k += 3) {
        const x = positions[k]!,
          y = positions[k + 1]!,
          z = positions[k + 2]!;
        assert.ok(x > 3260 && x < 3495 && z > -1805 && z < -1570 && y > 40);
        top = Math.max(y, top);
      }
      assert.ok(i === 192 ? top > 125 && top < 129 : top > 90 && top < 98, String(top));
    }
  }
});

await test('St James shopping lanes, cathedral branch and square stay open on foot and at car clearance', () => {
  const cells = new Map([[385, { data, near: obstacles(data) }]]);
  for (const route of Object.values(quarterWalks)) {
    for (let i = 1; i < route.length; i++) {
      const [a, b] = route[i - 1]!,
        [x, z] = route[i]!;
      const count = Math.ceil(Math.hypot(x - a, z - b) * 4);
      for (let j = 0; j <= count; j++)
        for (const clearance of [0, 1.6]) {
          const u = a + ((x - a) * j) / count,
            v = b + ((z - b) * j) / count;
          assert.notEqual(floorAt(cells, u, v, 64, 64, clearance), undefined, u + ',' + v);
        }
    }
  }
  assert.equal(floorAt(cells, 3356, -1682, 66), undefined);
});

await test('The editable Blender inventory covers all registered landmark IDs, campus sites and skyline models', () => {
  const sites = new Set(inventory.map((s) => s.site));
  assert.equal(sites.size, inventory.length);
  for (const p of surveyPhotos())
    if (p.tags.includes('Landmarks') && p.site) assert.ok(sites.has(p.site), p.title);
  for (const id of campusSites.keys()) assert.ok(sites.has(id));
  for (const study of royalSites.values()) assert.ok(sites.has(study.id));
  for (const [i, b] of data.b.entries()) if (quarterPart(b, 385, i)) assert.ok(sites.has(b[0]));
  assert.equal(inventory.filter((x) => x.overlay).length, 22);
  assert.equal(inventory.filter((x) => x.model).length, 20);
  assert.ok(inventory.every((s) => s.objects > 0 && s.faces > 0));
});
