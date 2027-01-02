import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decode, tileAt, type Edge, type Street } from '#city/data.ts';
import { barrier } from '#city/access.ts';
import { anchors, faceLevel, panels, stair } from '#city/grounding.ts';
import { bridgePaint } from '#city/bridgePaint.ts';
import { fitSpans, spanIndex, spanMeshes, type Span } from '#city/spans.ts';
import { Batch } from '../shared/geometry.ts';
import { cityWeb } from '../tools/paths.ts';
const spans = spanIndex(
  JSON.parse(gunzipSync(readFileSync(join(cityWeb, 'spans.dat'))).toString()) as Span[],
);
async function survey(x: number, z: number) {
  const id = tileAt(x, z);
  const t = await decode(new Response(readFileSync(join(cityWeb, id + '.bin'))), id);
  fitSpans(t.d, spans, t.w, t.grade?.street);
  return t;
}
await test('A narrow walkway cannot pull a fence across its unsupported end', () => {
  const d: Edge = [0, 0, 45, 0, 127, 127, 9];
  const fence: Edge = [-27, 13, 13, 13, 92, 92];
  fitSpans([d], spanIndex([]), [fence]);
  assert.deepEqual(fence, [-27, 13, 13, 13, 92, 92]);
  assert.equal(d[6], 9);
});
await test('Calton courtyard retains its fence, local façade, lower walk and raised stair', async () => {
  const t = await survey(3478, -1472);
  const fence = t.w.find((e) => e[0] === 34780 && e[1] === -14701)!;
  assert.deepEqual(fence.slice(4), [513, 516]);
  assert.equal(t.barriers!.get(fence), 210);
  const building = t.b.find((b) => b[0] === 124130014)!;
  assert.equal(faceLevel(building, 3), 51.1);
  assert.equal(building[1], 576);
  const path = t.d.filter(
    (e) => (e[0] === 34617 && e[1] === -14481) || (e[2] === 34617 && e[3] === -14481),
  );
  assert.equal(path.length, 2);
  assert.equal(path[0]![4], path[1]![5]);
  const flight = t.d.find((e) => stair.has(e) && e[2] === 34785)!;
  const deck = t.d.find((e) => e[0] === 34785 && e[1] === -14727)!;
  assert.equal(flight[5], deck[4]);
  assert.equal(deck[6], 9);
  const streets: Street[] = [
    ['walk', 'slab', 18, 0, [[deck[0], deck[1], deck[2], deck[3]]]],
    ['steps', 'slab', 18, 0, [[flight[0], flight[1], flight[2], flight[3]]]],
  ];
  const edges = [flight, deck];
  const paint = bridgePaint(streets, edges);
  const batch = new Batch();
  spanMeshes(batch, edges, undefined, paint.decks);
  const { positions, attributes } = batch.finish();
  assert.ok(positions.every(Number.isFinite));
  for (const colour of [0x85817a, 0x717d83, 0xb2afa7]) assert.ok(attributes.includes(colour));
});
await test('West Approach Road has both stair landings and an unobstructed cutting', async () => {
  const t = await survey(1230, 14);
  const deck = t.d.find((e) => e[0] === 12301 && e[1] === 141)!;
  assert.ok(t.d.some((e) => stair.has(e) && e[2] === deck[0] && e[5] === deck[4]));
  assert.ok(t.d.some((e) => stair.has(e) && e[2] === 12233 && e[5] === 691));
  assert.ok(t.w.some((e) => e[0] === 12228 && e[1] === 217 && e[4] === 630 && e[5] === 630));
});
await test('All surveyed walkway joins agree across tiles and all supports reach below deck', () => {
  const nodes = new Map<string, number>();
  for (const data of Object.values(anchors))
    for (const e of data.walks) {
      for (const i of [0, 1]) {
        const k = e.slice(i * 2, i * 2 + 2).join(),
          level = e[4 + i]!,
          foot = e[7 + i];
        assert.equal(nodes.get(k) ?? level, level, k);
        nodes.set(k, level);
        if (foot != null) assert.ok(foot < level, k);
      }
    }
});

await test('A low point between two posts is grounded at both detail levels without moving a parapet', () => {
  const panel: Edge = [0, 0, 40, 0, 400, 400];
  panels.set(panel, [398, 389, 398]);
  for (const detail of [true, false]) {
    const mesh = new Batch();
    barrier(mesh, panel, 210, detail);
    assert.ok(mesh.finish().positions.some((v, i) => i % 3 === 1 && v < 39));
    panel[6] = 0;
    const rail = new Batch();
    barrier(rail, panel, 210, detail);
    assert.ok(rail.finish().positions.every((v, i) => i % 3 !== 1 || v > 39));
    panel.length = 6;
  }
});
await test('Hill elevations stay representable above signed centimetre range', () => {
  const levels = Object.values(anchors).flatMap((cell) =>
    [...cell.walls, ...cell.trees].map((p) => p[2]),
  );
  assert.ok(levels.every((y) => y > -1000));
  assert.ok(levels.some((y) => y > 3277));
});

await test('Enclosed corridors keep the building shell without duplicate roof strips', async () => {
  for (const [id, data] of Object.entries(anchors)) {
    if (!data.enclosed) continue;
    const bytes = readFileSync(join(cityWeb, id + '.bin'));
    const t = await decode(new Response(bytes), Number(id));
    const raw = await decode(new Response(bytes), Number(id), {});
    assert.equal(t.b.length, raw.b.length);
    assert.equal(raw.d.length - t.d.length + data.stairs.length, data.enclosed.length);
    for (const edge of data.enclosed)
      assert.ok(!t.d.some((e) => e.slice(0, 4).join() === edge.join()));
  }
});
