import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { spatialIndex, surfaceHeight } from '../shared/surface.ts';
import { fitSpans, spanIndex } from '#city/spans.ts';
import type { Edge } from '#city/data.ts';
import { barrier, prepareAccess } from '#city/access.ts';
import { origin, span, tileAt, type Tile } from '#city/data.ts';
import { city } from '#city/index.ts';
import { bridgeFloor, stationCell, stationRamps, waverley } from '#city/dean.ts';
import { surfaceAt, type StreetModel } from '#city/streetModel.ts';
import { lowerAt, lowerGround, lowerStreets } from '#city/underpasses.ts';
import cuts from '#city/survey/underpasses.json' with { type: 'json' };
import { Batch, foliageStyle, masonryStyle } from '../shared/geometry.ts';

await test('Every mapped boundary resolves to a construction and a nonzero height', () => {
  const totals = new Map<number, number>();
  let count = 0;
  for (let id = 0; id < city.grid.count; id++) {
    const bytes = gunzipSync(readFileSync('public/city/v1/' + id + '.bin'));
    const t = JSON.parse(bytes.toString('utf8', 4, 4 + bytes.readUInt32LE(0))) as Tile;
    prepareAccess(t, id);
    assert.equal(t.barriers?.size ?? 0, t.w.length, 'cell ' + id);
    for (const e of t.w) {
      const h = t.barriers!.get(e)!;
      const band = Math.floor(h / 200);
      assert.ok(Number.isInteger(h) && h % 200 !== 0 && band >= -2 && band <= 7, 'cell ' + id);
      totals.set(band, 1 + (totals.get(band) ?? 0));
      count++;
    }
  }
  assert.equal(count, 672269);
  assert.equal(totals.size, 10);
});

await test('Wood, iron, masonry, hedge and planted wall retain their materials at both detail levels', () => {
  for (const detail of [true, false]) {
    const mesh = (height: number) => {
      const m = new Batch();
      barrier(m, [0, 0, 40, 20, 420, 425], height, detail);
      const { positions, attributes } = m.finish();
      assert.ok(
        positions.length > 0 &&
          positions.every(Number.isFinite) &&
          attributes.every(Number.isFinite),
      );
      return {
        has: (style: number) => attributes.some((v, i) => i % 5 === 2 && v === style),
        v: attributes[4]!,
      };
    };
    const metal = mesh(12);
    assert.ok(metal.has(-14) && metal.v < 1);
    for (const h of [210, 415]) {
      const fence = mesh(h);
      assert.ok(fence.has(-14) && fence.v > 1.25);
    }
    for (const h of [612, 812, 1212, 1414]) assert.ok(mesh(h).has(masonryStyle));
    for (const h of [-13, -216, 1414]) assert.ok(mesh(h).has(foliageStyle));
    assert.ok(!mesh(1014).has(foliageStyle));
  }
});

await test('All fitted underpasses cover their through line on the half-metre grid', () => {
  const cells = new Map<number, number[]>();
  for (const row of cuts) {
    const [x, z, dx, dz, , , reach] = row as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    assert.ok(Math.abs(Math.hypot(dx, dz) - 1) < 0.001);
    for (let i = -Math.floor(reach); i <= reach; i++) {
      const a = x + i * dx,
        b = z + i * dz;
      const id = tileAt(a, b);
      const at = origin(id);
      const list = cells.get(id) ?? [];
      list.push(Math.floor((b - at.z) * 2) * span * 2 + Math.floor((a - at.x) * 2));
      cells.set(id, list);
    }
  }
  for (const [id, list] of cells) {
    const t = { streetGround: [] } as unknown as Tile;
    lowerGround(t, id);
    const ground = new Map(t.streetGround);
    for (const k of list) assert.ok(Number.isFinite(ground.get(k)), 'cell ' + id + ' sample ' + k);
  }
  assert.equal(cuts.length, 1017);
  // Each candidate can contain several chords. Require actual coverage,
  // including crossings previously rejected for steep or low approaches.
  for (const [name, x, z, h] of [
    ['Dalkeith', 11003.37, 3023.54, 34.6],
    ['Seafield Place', 5699.83, -3440.38, 4.37],
    ['Second narrow deck', -4107.97, 1902.62, 65.34],
    ['King’s Stables Road', 2555.32, -868.79, 56.4],
    ['Murrayburn Drive', -2919.8, 2344.8, 66.4],
    ['Paired tracks', -10321.99, -1059.62, 34.1],
  ] as const) {
    const level = lowerAt(x, z);
    assert.ok(level && level.strength === 1 && Math.abs(level.y - h) < 0.5, name);
  }
});

await test('Both Waverley ramps meet the bridge lip and descend continuously to the concourse', () => {
  for (const b of stationRamps) {
    const [x, , z] = b.point(0, 0, 0);
    const [s, t] = waverley.local(x, z);
    assert.ok(t < waverley.half - 0.12);
    let y = waverley.level(s) + 0.12;
    for (let i = -3; i < b.length; i += 0.1) {
      const [u, , v] = b.point(i, 0, 0);
      const h = bridgeFloor(stationCell, u, v, y);
      assert.ok(h !== undefined && Math.abs(h - y) < 0.2);
      y = h;
    }
    assert.ok(Math.abs(y - 50.65) < 0.05);
  }
});

await test('Long triangles cannot carry an upper road across the lower path', () => {
  const fit = cuts.find((c) => c[11] === 5055024 && c[10] === 5043494);
  assert.ok(fit);
  const [x, z, dx, dz, y, slope] = fit as [number, number, number, number, number, number];
  const model: StreetModel = {
    version: 1,
    vertices: [
      [x - 15, y + 15, z - 15],
      [x + 15, y + 15, z - 15],
      [x + 15, y + 15, z + 15],
      [x - 15, y + 15, z + 15],
    ],
    faces: [
      [1, 0, 1, 2],
      [1, 0, 2, 3],
    ],
    objects: [],
  };
  lowerStreets(model, tileAt(x, z));
  assert.equal(model.vertices[0]?.[1], y + 15);
  for (let i = -4; i <= 4; i += 0.25) {
    const hit = surfaceAt(model, x + dx * i, z + dz * i);
    assert.ok(hit && Math.abs(hit.height - y - slope * i) < 0.05);
  }
});

await test('A missing strip of a narrow deck is restored between raised ends only', () => {
  const deck: Edge[] = [
    [56893, -34421, 56939, -34413, 108, 52, 8],
    [56939, -34413, 56985, -34406, 52, 52, 8],
    [56985, -34406, 57030, -34399, 52, 52, 8],
    [57030, -34399, 57076, -34391, 52, 119, 8],
  ];
  const oneEnd = structuredClone(deck.slice(0, 3));
  fitSpans(oneEnd, spanIndex([]));
  assert.deepEqual(oneEnd, deck.slice(0, 3));
  const branch = structuredClone(deck);
  branch.push([56985, -34406, 56985, -34506, 52, 52, 8]);
  fitSpans(branch, spanIndex([]));
  assert.deepEqual(branch.slice(0, 4), deck);
  fitSpans(deck, spanIndex([]));
  assert.deepEqual(
    deck.map((e) => e.slice(4, 6)),
    [
      [103, 102],
      [102, 102],
      [102, 102],
      [102, 101],
    ],
  );
});

await test('Parapets block travel on their own deck only and keep their mapped material', () => {
  const deck: Edge = [-50, 0, 50, 0, 100, 100, 25];
  const rail: Edge = [-20, 30, 20, 30, 40, 40];
  const fence: Edge = [10, 0, 10, 35, 40, 40];
  const t = { b: [], t: [], p: [], d: [deck], w: [rail, fence] } as unknown as Tile;
  fitSpans(t.d, spanIndex([]), t.w);
  assert.deepEqual(rail.slice(4), [100, 100, 0]);
  assert.deepEqual(fence, [10, 0, 10, 35, 40, 40]);
  const near = spatialIndex(t, new Map());
  const floor = (x: number, y: number) =>
    surfaceHeight([{ near }], new Uint8Array(100), 10, { x: 0, z: 0 }, x, 3, 4, y, 1.38);
  assert.equal(floor(0, 4), 4);
  assert.equal(floor(0, 10), undefined);
  assert.equal(floor(1, 4), undefined);
  assert.equal(floor(3, 10), 10);
});

await test('A street top sharing the footprint of an elevated kerb stays on its own grade', () => {
  const x = 11003.37,
    z = 3023.54;
  const model: StreetModel = {
    version: 1,
    vertices: [
      [x, 44, z],
      [x + 0.4, 44, z],
      [x, 44, z + 0.4],
      [x, 35, z],
      [x + 0.4, 35, z],
      [x, 34.82, z],
    ],
    faces: [
      [2, 0, 1, 2],
      [4, 3, 4, 5],
    ],
    objects: [],
  };
  lowerStreets(model, tileAt(x, z));
  const grade = lowerAt(x, z)!.y;
  assert.ok(Math.abs(model.vertices[0]![1] - grade - 0.12) < 0.001);
  assert.ok(Math.abs(model.vertices[5]![1] - grade + 0.06) < 0.001);
});
