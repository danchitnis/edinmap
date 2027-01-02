import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { decode, type Tile } from '../cities/edinburgh/data.ts';
import { fittedHeight, gradePatch, prepareGrade } from '../cities/edinburgh/grades.ts';
import { bounds, patchAt, rasterWindow } from '../cities/edinburgh/grid.ts';

await test('The grade fades to the original ground and keeps the terrain samples for Measure', () => {
  const patch = patchAt('dtm', 36, 10, 5)!;
  const { x, z } = bounds(patch);
  const { left, right, top, bottom } = rasterWindow(patch);
  const samples = new Float32Array((right - left) * (bottom - top)).fill(109);
  const node = 10000 * 128 + 100;
  const tile: Tile = {
    v: 1,
    b: [],
    p: [],
    t: [],
    w: [],
    d: [],
    land: new Uint8Array(),
    g: [
      [0, node, node],
      [251, node, node],
    ],
  };
  prepareGrade(tile, { x, z });
  const grade = tile.grade!;
  assert.equal(fittedHeight(grade, x + 2.5, z, 109), 100);
  assert.equal(fittedHeight(grade, x + 3.75, z, 109), 104.5);
  assert.equal(fittedHeight(grade, x + 5, z, 109), 109);
  assert.equal(fittedHeight(grade, x, z, -9999), -9999);
  const map = new Map([[0, grade]]);
  const display = gradePatch({ patch, samples }, map);
  assert.notEqual(display, samples);
  assert.equal(Math.min(...display), 100);
  assert.ok(samples.every((h) => h === 109));
  assert.equal(gradePatch({ patch, samples }, new Map()), samples);
  assert.equal(gradePatch({ patch: { ...patch, layer: 'dsm' }, samples }, map), samples);
});

await test('a small engineered grade preserves repaired street samples elsewhere in the tile', () => {
  const patch = patchAt('dtm', 0, 0, 5)!;
  const { x, z } = bounds(patch);
  const { left, right, top, bottom, u, v } = rasterWindow(patch);
  const pixels = new Float32Array((right - left) * (bottom - top)).fill(10);
  const grade = {
    x: x + 5,
    z: z + 5,
    cols: 2,
    rows: 2,
    step: 0.5,
    nodes: new Int32Array(4).fill((800 << 7) + 100),
    street: {
      x,
      z,
      width: 1250,
      samples: new Map([
        [0, 9],
        [12510, 7],
      ]),
    },
  };
  const result = gradePatch({ patch, samples: pixels }, new Map([[0, grade]]));
  const index = v * (right - left) + u;
  assert.equal(result[index], 9);
  assert.equal(result[index + 1], 10);
  assert.equal(result[index + 10 * (right - left) + 10], 8);
  assert.equal(pixels[index], 10);
});

await test('a district grade cannot lift a fitted lower path onto the deck', () => {
  const grid = {
    x: 0,
    z: 0,
    cols: 2,
    rows: 2,
    nodes: new Int32Array(4).fill((3500 << 7) + 100),
    street: {
      x: 0,
      z: 0,
      width: 4,
      samples: new Map([
        [0, 27],
        [1, 28],
      ]),
      lower: new Set([0]),
    },
  };
  assert.equal(fittedHeight(grid, 0.25, 0.25, 33), 27);
  assert.equal(fittedHeight(grid, 0.75, 0.25, 33), 35);
  assert.equal(fittedHeight(grid, 0.25, 0.25, -9999), -9999);
});

async function load(id: number) {
  return decode(new Response(readFileSync('public/city/v1/' + id + '.bin')), id);
}
await test('Lochiel Avenue keeps the uphill grade without the old construction ridge', async () => {
  const t = await load(827);
  const grid = t.grade!;
  assert.ok(grid);
  const line = [
    [327159.27, 667357.77],
    [327154.79, 667410.26],
    [327151.5, 667414.16],
    [327148.3, 667468.38],
    [327146.03, 667477.95],
  ];
  const h: number[] = [];
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i - 1] as [number, number],
      [u, v] = line[i] as [number, number];
    const n = Math.ceil(Math.hypot(u - x, v - y) * 2);
    for (let k = 0; k < n; k++) {
      const east = x + ((u - x) * k) / n,
        north = y + ((v - y) * k) / n;
      h.push(
        fittedHeight(
          grid,
          east - 322500,
          672500 - north,
          north > 667425 && north < 667465 ? 135.7 : 130,
        ),
      );
    }
  }
  const rise = h.at(-1)! - h[0]!;
  assert.ok(rise > 4 && rise < 6);
  for (let i = 8; i < h.length; i++) assert.ok(Math.abs(h[i]! - h[i - 8]!) < 0.48);
  const house = t.b.find((b) => b[0] === 2863608200)!;
  assert.ok(Math.abs(house[1] / 10 - fittedHeight(grid, 4640.3, 5042.5, 134.4)) < 0.15);
});

await test('Neighbouring estate grids share every border and leave the castle alone', async () => {
  const { cells, areas } = JSON.parse(readFileSync('public/city/v1/estates.json', 'utf8')) as {
    cells: number[];
    areas: { streets: string[] }[];
  };
  assert.ok(areas.some((a) => a.streets.includes('Lochiel Avenue')));
  // The castle has isolated pavement corrections, but no estate grid.
  const castle = (await load(424)).grade!;
  assert.equal(castle.nodes.length, 0);
  assert.ok(castle.street && castle.street.samples.size > 0);
  const grids = new Map<number, Int32Array>();
  for (const id of cells) grids.set(id, (await load(id)).grade!.nodes);
  for (const [id, g] of grids) {
    const east = grids.get(id + 1),
      south = grids.get(id + 40);
    for (let k = 0; k <= 250; k++) {
      if (id % 40 !== 39) assert.equal(g[251 * k + 250], east?.[251 * k] ?? 0);
      if (id < 920) assert.equal(g[251 * 250 + k], south?.[k] ?? 0);
    }
  }
});
