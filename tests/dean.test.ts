import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { StreetGroup } from '#city/streetModel.ts';
import { decode } from '../cities/edinburgh/data.ts';
import { floorAt, obstacles } from '../cities/edinburgh/collision.ts';
import { fittedHeight } from '../cities/edinburgh/grades.ts';
import { crossings, regent } from '../cities/edinburgh/oldTown.ts';
import {
  localDecks,
  bernardCell,
  deanCell,
  stationCell,
  prepareDecks,
  type DeanData,
  northBridge,
  bernard,
  belford,
} from '../cities/edinburgh/dean.ts';
import { spanIndex, fitSpans, type Span } from '../cities/edinburgh/spans.ts';
const base = 'public/city/v1/';
function compressed<T>(file: string): T {
  return JSON.parse(gunzipSync(readFileSync(base + file + '.dat')).toString()) as T;
}
const index = spanIndex(compressed<Span[]>('spans'));
async function cell(id: number) {
  const data = await decode(new Response(readFileSync(base + id + '.bin')), id);
  fitSpans(data.d, index);
  prepareDecks(data, id, id === deanCell ? compressed<DeanData>('dean') : undefined);
  return { data, near: obstacles(data) };
}

await test('Street plans group surface rings and cycle paths by area across the city', () => {
  const kinds = new Set<string>();
  const layers = compressed<{ layers: { name: string; source: string; file: string }[] }>('layers');
  const layer = layers.layers.find(
    (l) => l.name === 'Lighting columns' && l.source === 'City of Edinburgh Council',
  )!;
  const council = new Map(
    compressed<[number, number, string, string, unknown, string][]>(layer.file.slice(0, -4)).map(
      ([x, z, , , , id]) => [Number(id), [x, z] as const],
    ),
  );
  const seen = new Set<number>();
  let brackets = 0,
    kerbside = 0;
  for (let i = 0; i < 60; i++) {
    const { fixtures, ...block } = compressed<StreetGroup>('streets-' + i);
    assert.ok(fixtures);
    for (const rows of Object.values(fixtures)) {
      for (const row of rows) {
        const [id, kind, x, z] = row;
        if (kind !== 'street_lamp') continue;
        const original = council.get(id);
        assert.ok(original && !seen.has(id));
        assert.ok(Math.hypot(x - original[0], z - original[1]) <= 5.501);
        if (row[9] === 'wall') {
          assert.ok(!row[5] && row[8] >= 0.5);
          brackets++;
        }
        if (row[9] === 'near') kerbside++;
        seen.add(id);
      }
    }
    for (const [key, rows] of Object.entries(block)) {
      const id = Number(key);
      assert.equal(Math.floor(id / 160) * 10 + Math.floor((id % 40) / 4), i);
      for (const [kind, , width, , rings] of rows) {
        const line = kind === 'centre' || kind === 'hatch';
        const cycle = kind === 'cycle_lane' || kind === 'cycle_track';
        // A painted centreline can be a single segment. Areas need three vertices.
        if (cycle) assert.ok(width > 0);
        kinds.add(kind);
        assert.ok(
          rings.length > 0 &&
            rings.every(
              (r) =>
                r.length >= (cycle || line ? 4 : 6) &&
                r.length % 2 === 0 &&
                r.every(Number.isInteger),
            ),
        );
      }
      if (id === 382 || id === 385 || id === 425) {
        assert.ok(rows.some(([kind]) => kind === 'carriageway'));
        assert.ok(rows.some(([kind]) => kind === 'pavement'));
      }
    }
  }
  // The reviewed survey excludes coincident and unplaceable columns.
  assert.equal(council.size, 58815);
  assert.equal(seen.size, 56015);
  assert.equal(brackets, 161);
  assert.equal(kerbside, 2325);
  assert.ok(kinds.delete('centre'));
  assert.ok(kinds.delete('hatch'));
  assert.deepEqual(
    kinds,
    new Set(['carriageway', 'pavement', 'verge', 'bay', 'cycle_lane', 'cycle_track']),
  );
});

await test('Continuous footways and carriageways on the Water of Leith and Waverley decks', async () => {
  const cells = new Map<number, Awaited<ReturnType<typeof cell>>>();
  for (const id of [deanCell, bernardCell, bernardCell - 40, stationCell])
    cells.set(id, await cell(id));
  assert.ok(cells.get(deanCell)!.data.retaining!.length > 30);
  for (const [id, bridges] of localDecks) {
    const grid = cells.get(id)!.data.grade!;
    for (const b of bridges) {
      const pavement = (b.road + b.half) / 2;
      for (const t of [-pavement, 0, pavement]) {
        let last = b.level(0);
        for (let s = 0.05; s < b.length; s += 0.25) {
          const [x, , z] = b.point(s, t, 0);
          const ground = fittedHeight(grid, x, z, 20);
          const h = floorAt(cells, x, z, ground, last);
          assert.ok(h !== undefined && Math.abs(h - last) < 0.2, [id, s, t, h].join());
          assert.ok(Math.abs(h - b.level(s) - (t ? 0.12 : 0)) < 1e-6);
          last = h;
        }
      }
    }
  }
  for (const [id, b, s, h] of [
    [stationCell, northBridge, 80, 50.56],
    [bernardCell, bernard, 30, 17.05],
    [deanCell, belford, 39, 34.25],
  ] as const) {
    const [x, , z] = b.point(s, 0, 0);
    const ground = fittedHeight(cells.get(id)!.data.grade!, x, z, b.level(s));
    assert.ok(Math.abs(ground - h) < 0.15);
    if (b !== northBridge)
      assert.equal(floorAt(cells, x, z, ground, h), b === belford ? 34.6 : ground);
  }
  for (const b of cells.get(stationCell)!.data.b)
    if ([451995424, 2503374298].includes(b[0])) assert.ok(b[1] + b[2] < 650);
});

await test('Calton Road and Cowgate pass under the upper road and retain their own pavement levels', async () => {
  const cells = new Map([
    [stationCell, await cell(stationCell)],
    [425, await cell(425)],
  ]);
  for (const c of [regent, ...crossings]) {
    for (const v of [0, c.curb + 0.55, -c.curb - 0.55]) {
      let last = c.lower(-20);
      for (let u = -20; u < 21; u += 0.25) {
        const y = floorAt(
          cells,
          c.x + c.cos * u - c.sin * v,
          c.z + c.sin * u + c.cos * v,
          c.upper(v),
          last,
        );
        assert.ok(y !== undefined && Math.abs(y - last) < 0.2);
        assert.ok(Math.abs(y - c.lower(u) - (v ? 0.1 : 0)) < 1e-5);
        last = y;
      }
    }
    assert.equal(floorAt(cells, c.x, c.z, 50), c.upper(0));
  }
  assert.equal(crossings[2]!.carriage * 2, 11.6);
  assert.equal(northBridge.road * 2, 16.1);
});

await test('Middle Footbridge has a continuous pedestrian deck over the railway', async () => {
  const { data } = await cell(424);
  const pieces = data.d.filter(([x, z]) => Math.abs(x - 26632) < 50 && Math.abs(z + 11664) < 154);
  assert.equal(pieces.length, 6);
  for (const [i, e] of pieces.entries()) {
    assert.ok(e[6]! <= 15 && e[6]! >= 7);
    if (i) assert.equal(pieces[i - 1]![5], e[4]);
  }
});

await test('The metal walkway passes under Belford Bridge without following the road or tree canopy', async () => {
  const loaded = await cell(deanCell);
  const cells = new Map([[deanCell, loaded]]);
  const { walkway } = compressed<DeanData>('dean');
  let previous = 34.6;
  for (let i = 1; i < walkway.length; i++) {
    const [x, z] = walkway[i - 1]!,
      [u, v] = walkway[i]!;
    for (let j = 0; j <= 25; j++) {
      const px = (x + ((u - x) * j) / 25) / 10,
        pz = (z + ((v - z) * j) / 25) / 10;
      const ground = fittedHeight(loaded.data.grade!, px, pz, 46.7);
      const y = floorAt(cells, px, pz, ground, previous);
      assert.ok(y !== undefined && Math.abs(y - 34.6) < 0.05);
      previous = y;
    }
  }
});
