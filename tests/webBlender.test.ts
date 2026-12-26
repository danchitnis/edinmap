import { joinery, openingSurvey } from '#city/survey/joinery.ts';
import { observations, type Evidence } from '#city/survey/index.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { blenderRoot } from '../tools/paths.ts';
import { decode } from '#city/data.ts';
import { webBuilding, webGeometry } from '#city/rendering.ts';
import { skyline } from '#city/skyline.ts';
import { fitSpans, spanIndex, spanMeshes, type Span } from '#city/spans.ts';
import { frontageGroup, type Frontages } from '#city/frontages.ts';
import { Batch } from '../shared/geometry.ts';
import { placements, crown } from '../apps/web/map/gpu/placements.ts';
import { geometryDigest, webBlender } from '../tools/web-blender.ts';

await test('Blender profiles follow complete rotated walls and leave entrances clear', () => {
  const mesh = new Batch();
  mesh.quad(
    [128, 22, -800],
    [128, 22, -794.2],
    [128, 48.5, -794.2],
    [128, 48.5, -800],
    0xaa9988,
    1,
    5.8,
    6.5,
    -20,
  );
  const { positions: p, attributes: a } = mesh.finish();
  const { groups, data } = placements(p, a, []);
  assert.equal(groups.find((g) => g.slot === 4)?.count, 3);
  assert.equal(groups.find((g) => g.slot === 5)?.count, 1);
  assert.deepEqual(
    [...data.slice(3, 8)].map((x) => +x.toFixed(3)),
    [0, 5.8, 1, 1, 1],
  );
  assert.equal(placements(p.slice(0, 9), a, []).groups.length, 0);
  p[16] = 55;
  assert.equal(placements(p, a, []).groups.length, 0);
});

await test('tree placement preserves lean, crown aspect and duplicate suppression', () => {
  const { groups, data } = placements(
    [],
    [],
    [
      [200, 300, 740, 170, 42, 8, -9, 1, 1, 12],
      [0, 0, 0, 120, 35, 0, 0, 2, 2, 0],
    ],
  );
  assert.equal(groups.length, 1);
  assert.deepEqual(
    [...data].map((x) => +x.toFixed(2)),
    [20, 74, 30, 0.8, 5.04, 17, 3.5, -0.9],
  );
  for (const pine of [false, true]) {
    const v = crown(pine);
    assert.equal(v.filter((x, i) => i % 6 === 5 && Math.abs(x) > 1).length, 18 * 6);
    assert.ok(v.every(Number.isFinite));
  }
});

await test('Netherbank View keeps the crown over the surveyed stem', () => {
  const { data } = placements([], [], [[42020, 38500, 1361, 55, 22, 35, 5, 1, 37086]]);
  assert.equal(data[0], 4202);
  assert.equal(data[2], 3850);
  assert.ok(Math.abs(Math.hypot(data[3]!, data[7]!) - 0.66) < 1e-5);
});

await test('The Shore gangways meet vessel decks before and after applying the span table', async () => {
  const tile = await decode(new Response(readFileSync('public/city/v1/227.bin')), 227);
  const check = () => {
    for (const [start, deck, count] of [
      [46059, 54, 4],
      [46023, 54, 3],
      [46220, 43, 4],
      [46204, 43, 3],
    ] as const) {
      let edge = tile.d.find(([x]) => x === start)!;
      assert.equal(edge[4], deck);
      for (let j = 0; j < count; j++) {
        assert.ok(Math.abs(edge[4] - edge[5]) <= 5);
        if (j + 1 < count) {
          const next = tile.d.find(([x, z]) => x === edge[2] && z === edge[3])!;
          assert.equal(edge[5], next[4]);
          edge = next;
        }
      }
    }
  };
  check();
  fitSpans(
    tile.d,
    spanIndex(
      JSON.parse(gunzipSync(readFileSync('public/city/v1/spans.dat')).toString()) as Span[],
    ),
  );
  check();
  const approach = tile.d.filter(([x, z]) => x >= 46059 && x < 46211 && z >= -40991 && z <= -40973);
  const deck = new Batch();
  spanMeshes(deck, approach);
  const { positions: p, attributes: a } = deck.finish();
  const railing = Array.from(p.filter((_, i) => i % 3 === 0 && a[(i / 3) * 5 + 1] === 0xe1ded4));
  assert.ok(railing.length && Math.max(...railing) < 4610);
  for (const part of [26, 27, 28]) {
    const mesh = new Batch();
    assert.ok(webBuilding(227)(mesh, tile.b[part]!, tile.f?.[part], part));
    const { attributes, positions } = mesh.finish();
    assert.ok(positions.length && positions.every(Number.isFinite));
    assert.ok(attributes.every((v, i) => i % 5 !== 2 || v <= 0));
  }
});

await test('a timetable change preserves the landmark match, a geometry change invalidates it', () => {
  const manifest = { '425.bin': 'a', 'layers.dat': 'b' };
  assert.equal(geometryDigest(manifest), geometryDigest({ 'calendar.dat': 'c', '425.bin': 'a' }));
  assert.notEqual(geometryDigest(manifest), geometryDigest({ ...manifest, '425.bin': 'd' }));
});

await test('reviewed web export preserves every mip level and all 22 landmarks', async (t) => {
  const path = blenderRoot + '/materials.bin';
  const models = blenderRoot + '/landmarks.bin';
  if (!existsSync(path) || !existsSync(models)) return t.skip('Requires local Blender bakes');
  const raw = readFileSync(path);
  const manifest = JSON.parse(readFileSync('public/city/v1/manifest.json', 'utf8')) as Record<
    string,
    string
  >;
  const { files, inventory } = webBlender(manifest);
  const get = (name: string) => gunzipSync(files.get(inventory[name]!)!);
  if (existsSync(blenderRoot + '/facades.bin')) {
    const group = (id: number) =>
      JSON.parse(get('district' + frontageGroup(id)).toString()) as Record<number, Frontages>;
    const plans = group(746)[746]!;
    assert.deepEqual(plans[80]!.slice(0, 2), [15, 10920090]);
    assert.equal(plans[80]![5] >> 2, 6);
    for (const part of [26, 27, 28]) assert.equal(group(227)[227]![part], undefined);
    const tile = await decode(new Response(readFileSync('public/city/v1/746.bin')), 746);
    const sample = { ...tile, b: [tile.b[80]!], f: {}, t: [] };
    const single = { 0: plans[80]! };
    const near = webGeometry(746, sample, true, single)[0]!;
    assert.ok(
      near.attributes.some(
        (v, i) => i % 5 === 2 && v === 615 && near.attributes[i - 1] === 10920090,
      ),
    );
    assert.ok(
      skyline(746, sample, [], webBuilding(746), single).facades.some(
        (v, i) => i % 7 === 4 && v === 615,
      ),
    );
  }
  const base = get('base'),
    fine = get('fine');
  let offset = 0,
    source = 4;
  for (let side = 512; side >= 1; side /= 2) {
    const n = side * side * 4;
    for (let layer = 0; layer < 28; layer++) {
      const p = source + layer * 1398100;
      const start = offset + layer * n;
      assert.ok(
        raw.subarray(p, p + n).equals((side === 512 ? fine : base).subarray(start, start + n)),
      );
    }
    source += n;
    if (side !== 512) offset += 28 * n;
  }
  assert.equal(base.toString('ascii', offset, offset + 4), 'KIT1');
  let sites = 0,
    triangles = 0;
  for (const key of Object.keys(inventory).filter((k) => /^\d+$/.test(k))) {
    const data = get(key);
    let i = 0;
    while (i < data.length) {
      const n = data.readUInt32LE(i);
      assert.ok(n > 0 && n % 3 === 0);
      sites++;
      triangles += n / 3;
      i += 28 + n * 16;
    }
    assert.equal(i, data.length);
  }
  assert.equal(sites, 22);
  assert.equal(triangles, 153940);
});

await test('the joinery register covers each façade photo once and excludes validation photos', () => {
  assert.deepEqual(new Set(openingSurvey.keys()), new Set(observations.map((p) => p.id)));
  const evidence: Evidence = {
    kind: 'local',
    refs: [153062034],
    family: 'harling',
    floors: 2,
    feature: 'plain',
    colour: (c) => c,
  };
  assert.equal(joinery(evidence, [8]), 0);
  const housing = observations.find((p) => p.id === 153062034)!.housing!;
  const nearby = { ...evidence, housing, cluster: 'Alnwickhill/746/80' };
  assert.equal(joinery(nearby, [18]), 86);
  assert.equal(joinery(nearby, [97]), 6);
  assert.equal(joinery(nearby, [116]), 0);
  assert.equal(joinery({ ...evidence, refs: [13171526, 106533212] }, [12, 15]), 0);
  assert.equal(joinery({ ...evidence, kind: 'observed', edge: 2, refs: [165092705] }, [0]), 9);
  assert.equal(joinery(undefined, []), 0);
});
