import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { bridgePaint } from '#city/bridgePaint.ts';
import { deckSide } from '#city/bridgeEdges.ts';
import { spanMeshes, spanIndex, fitSpans, type Span } from '#city/spans.ts';
import { lowerLevel } from '#city/underpasses.ts';
import { fittedHeight, type Grade } from '#city/grades.ts';
import { streetGroup } from '#city/index.ts';
import { decode, tileAt } from '#city/data.ts';
import { Batch, deckStyle } from '../shared/geometry.ts';
import { contains, edgePoint, type Street, type Edge } from '../shared/tile.ts';
import { cityWeb } from '../tools/paths.ts';
import { recordStreets } from '../tools/street-plan.ts';

await test('An oblique lower road keeps its paint and both approaches terminate at the deck', () => {
  const edges: Edge[] = [
    [40, 0, 100, 0, 90, 91, 32],
    [160, 0, 100, 0, 92, 91, 32],
  ];
  const upper = [0, 0, 200, 0],
    lower = [0, -40, 200, 40];
  const streets: Street[] = [
    ['road', 'tar', 64, 2, [upper]],
    ['road', 'tar', 64, 2, [lower]],
    ['centre', 'tar', 64, 2, [upper]],
    ['centre', 'tar', 64, 2, [lower]],
    ['double', 'tar', 0, 0, [[40, 30, 160, 30]]],
    ['zebra', 'tar', 20, 0, [[100, -20, 100, 20]]],
  ];
  const { ground, decks } = bridgePaint(streets, edges);
  assert.equal(decks.size, 2);
  assert.deepEqual(
    ground.filter((s) => s[0] === 'road').map((s) => s[4][0]),
    [[0, 0, 40, 0], [160, 0, 200, 0], lower],
  );
  assert.equal(
    ground.some((s) => s[0] === 'double'),
    false,
  );
  assert.ok(ground.includes(streets[5]!));
  assert.equal(recordStreets(ground, -10, -10, 50).filter(([c]) => c === 0xe5e3d6).length, 1);
  assert.deepEqual(upper, [0, 0, 200, 0]);
  const m = new Batch();
  spanMeshes(m, edges, undefined, decks);
  const { positions, attributes } = m.finish();
  assert.ok(positions.every(Number.isFinite));
  assert.ok(!attributes.some((v, i) => i % 5 === 2 && v === deckStyle));
  for (const color of [0xe5e3d6, 0x918e86, 0x717d83])
    assert.ok(attributes.some((v, i) => i % 5 === 1 && v === color));
});

await test('Only adjacent roads at the same height share a median, mapped parapets take precedence', () => {
  const a: Edge = [0, 0, 50, 0, 120, 120, 32],
    b: Edge = [50, 84, 0, 84, 120, 120, 32];
  const { decks } = bridgePaint(
    [
      ['road', 'tar', 64, 2, [[0, 0, 50, 0]]],
      ['road', 'tar', 64, 2, [[50, 84, 0, 84]]],
    ],
    [a, b],
  );
  assert.ok(deckSide(a, -1, decks, [])!.shoulder >= 1);
  assert.equal(deckSide(a, 1, decks, [[0, -32, 50, -32, 120, 120, 0]])!.rail, false);
  b[4] = b[5] = 50;
  assert.equal(deckSide(a, -1, decks, [])!.shoulder, deckSide(a, 1, decks, [])!.shoulder);
});

async function survey(x: number, z: number) {
  const read = (file: string) => readFileSync(cityWeb + '/' + file);
  const id = tileAt(x, z);
  const t = await decode(new Response(read(id + '.bin')), id);
  const group = JSON.parse(
    gunzipSync(read('streets-' + streetGroup(id) + '.dat')).toString(),
  ) as Record<number, Street[]>;
  fitSpans(t.d, spanIndex(JSON.parse(gunzipSync(read('spans.dat')).toString()) as Span[]), t.w);
  return bridgePaint([...(t.s ?? []), ...(group[id] ?? [])], t.d);
}
await test('Both Biggar Road decks stay out of the bypass median and the two lower lane paths survive', async () => {
  const { ground, decks } = await survey(2387.88, 4895.59);
  const stripes = ground.filter((s) => s[0] === 'centre');
  for (const [x, z] of [
    [23889, 48983],
    [23950, 48904],
  ] as const) {
    assert.ok([...decks].some(([e, f]) => f.street[0] === 'road' && edgePoint(e, x, z).dist < 1));
    for (const stripe of stripes) {
      const p = stripe[4][0]!;
      for (let i = 2; i < p.length; i += 2) {
        const dx = p[i]! - p[i - 2]!,
          dz = p[i + 1]! - p[i - 1]!;
        if (Math.abs(dx * 0.34 + dz * 0.94) / Math.hypot(dx, dz) > 0.94)
          assert.ok(edgePoint([p[i - 2]!, p[i - 1]!, p[i]!, p[i + 1]!, 0, 0], x, z).dist > 25);
      }
    }
  }
  for (const x of [24449, 23152]) assert.ok(stripes.some((s) => s[4][0]!.includes(x)));
});
await test('The Gogar junction polygon cannot fill the lower central reservation', async () => {
  const { ground } = await survey(-4946.94, -138.17);
  assert.ok(ground.some((s) => s[0] === 'carriageway'));
  assert.ok(!ground.some((s) => s[0] === 'carriageway' && contains(s[4][0]!, -49448, -1328)));
});

await test('A parallel footway moves the guardrail to the outside of the combined deck', () => {
  const road: Edge = [0, 0, 50, 0, 90, 90, 32],
    path: Edge = [50, 48, 0, 48, 91, 91, 9];
  const { decks } = bridgePaint(
    [
      ['road', 'tar', 64, 2, [[0, 0, 50, 0]]],
      ['walk', 'slab', 18, 0, [[50, 48, 0, 48]]],
    ],
    [road, path],
  );
  const m = new Batch();
  spanMeshes(m, [road, path], undefined, decks);
  const { positions, attributes } = m.finish();
  const rails = Array.from(
    positions.filter((_, i) => i % 3 === 2 && attributes[Math.floor(i / 3) * 5 + 1] === 0x717d83),
  );
  assert.ok(rails.some((z) => z > 5.7) && rails.some((z) => z < -3.2));
  assert.ok(rails.every((z) => z < 0 || z > 5.7));
});

await test('Median tapers blend the two lower grades without a ridge from the upper deck', () => {
  const hit = lowerLevel(
    [
      [0, -5.8, 1, 0, 40, 0, 20, 5.55, 1, 0, 1, 2],
      [0, 5.8, -1, 0, 40.2, 0, 20, 5.55, 1, 0, 1, 3],
    ],
    0,
    0,
  );
  assert.ok(hit && hit.strength === 1 && Math.abs(hit.y - 40.1) < 0.001);
});

await test('A bridge end limits protruding soil while lower terrain samples keep their heights', () => {
  const grade: Grade = {
    x: 0,
    z: 0,
    nodes: new Int32Array(),
    street: { x: 0, z: 0, width: 20, samples: new Map([[0, 3]]), lower: new Set([0]) },
  };
  fitSpans([[0, 0, 50, 0, 100, 100, 32]], spanIndex([]), [], grade.street);
  assert.equal(fittedHeight(grade, 0.25, 0.25, 10.3), 3);
  assert.equal(fittedHeight(grade, 0.75, 0.25, 10.3), 9.91);
  assert.equal(fittedHeight(grade, 0.75, 0.25, 5), 5);
  assert.equal(fittedHeight(grade, 9.75, 9.75, 10.3), 10.3);
});

await test('Proposed bridge outlines do not become elevated streets or collision surfaces', async () => {
  const id = tileAt(9269.4, 4532.8);
  const tile = await decode(new Response(readFileSync(cityWeb + '/' + id + '.bin')), id);
  assert.ok(!tile.d.some((e) => e[0] === 92694 && e[1] === 45328));
});

await test('A custom station grade overrides the generic bridge landing above the tracks', () => {
  const grade: Grade = {
    x: 0,
    z: 0,
    step: 0.5,
    cols: 2,
    rows: 2,
    nodes: new Int32Array(4).fill((5040 << 7) | 100),
    street: { x: 0, z: 0, width: 2, samples: new Map(), ceiling: new Map([[0, 59.61]]) },
  };
  assert.ok(Math.abs(fittedHeight(grade, 0.25, 0.25, 60) - 50.4) < 0.001);
});
