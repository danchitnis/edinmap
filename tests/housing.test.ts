import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Batch } from '../shared/geometry.ts';
import { type Building, decode } from '#city/data.ts';
import { Colours } from '#city/districts.ts';
import { observations, PhotoIndex, type Observation } from '#city/survey/index.ts';
import { landmark } from '#city/survey/landmarks.ts';
import validation from '#city/survey/validation.json' with { type: 'json' };
function house(id: number, x: number): Building {
  const a = x * 10;
  return [id, 0, 77, 1, 1, '', [[a - 30, -50, a + 30, -50, a + 30, 50, a - 30, 50]]];
}
const ref: Observation = {
  ...observations.find((o) => o.housing)!,
  id: 77,
  x: 0,
  z: 0,
  floors: 2,
  family: 'brick',
  housing: { group: 'pilot', form: 'terrace', roof: 'tile' },
};
await test('Only connected, compatible homes share a finish across tile boundaries', () => {
  const p = new PhotoIndex([ref]),
    c = new Colours(p);
  const row = [0, 19, 40, 70, 98, 119].map((x, i) => house(i, x));
  const tower = house(50, 8);
  tower[2] = 415;
  tower[3] = 4;
  row.push(tower, house(51, -81));
  row.forEach((b, i) => c.add(b, undefined, i, 0));
  p.housing.fit();
  const arch = row.map((b, i) => c.describe(b, undefined, i, 0));
  assert.equal(arch[0]?.family, 'brick');
  assert.equal(arch[0]?.roof, 0x985641);
  assert.equal(c.describe(row[0]!, { c: 0x123456 }, 0, 0)?.color, 0x123456);
  assert.ok(arch[0]?.evidence?.cluster);
  assert.equal(arch[0]?.evidence?.cluster, arch[4]?.evidence?.cluster);
  assert.ok(arch.slice(5).every((v) => !v?.evidence?.cluster));
  assert.throws(() => p.housing.match(0, 0, 99), /footprint/);
});
await test('Different adjacent estates keep distinct finishes and ambiguous houses abstain', () => {
  const other: Observation = {
    ...ref,
    id: 78,
    x: 90,
    family: 'harling',
    housing: { group: 'neighbour', form: 'terrace', roof: 'grey' },
  };
  for (const refs of [
    [ref, other],
    [other, ref],
  ]) {
    const p = new PhotoIndex(refs),
      c = new Colours(p);
    const row = [0, 12, 45, 81, 93].map((x, i) => house(i, x));
    row.forEach((b, i) => c.add(b, undefined, 0, i));
    p.housing.fit();
    assert.deepEqual(
      row.map((b, i) => c.describe(b, undefined, 0, i)?.evidence?.family),
      ['brick', 'brick', undefined, 'harling', 'harling'],
    );
  }
  assert.throws(() => new PhotoIndex([ref, { ...ref, floors: 4 }]), /Inconsistent/);
});
await test('Validation photos are disjoint and all group definitions are named', () => {
  for (const field of ['page', 'id', 'sha256'] as const) {
    const all = [...observations, ...validation];
    assert.equal(new Set(all.map((p) => p[field])).size, all.length);
  }
  for (const o of observations)
    if (o.housing) {
      assert.match(o.housing.group, /^[\w-]+$/);
      assert.ok(!o.wall && !o.landmark);
    }
});
await test('Three credited landmarks stay under a small geometry budget and ordinary buildings pass through', async () => {
  const m = new Batch();
  assert.equal(landmark(m, house(1, 0)), false);
  const seen = new Set<number>();
  for (const [cell, part] of [
    [666, 0],
    [668, 1],
    [588, 5],
  ] as const) {
    const t = await decode(new Response(readFileSync('public/city/v1/' + cell + '.bin')), cell);
    const b = t.b[part]!;
    assert.equal(landmark(m, b, t.f?.[part]), true);
    assert.ok(observations.filter((o) => o.landmark === b[0]).length >= 2);
    seen.add(b[0]);
  }
  assert.deepEqual(seen, new Set(observations.flatMap((o) => (o.landmark ? [o.landmark] : []))));
  const { positions, attributes } = m.finish();
  assert.ok(positions.every(Number.isFinite) && attributes.every(Number.isFinite));
  assert.ok(positions.length > 0 && positions.length / 9 < 1800, String(positions.length / 9));
});
