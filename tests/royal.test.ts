import { newTownDesigns } from '#city/survey/newtown.ts';
import { squareGardens, squareObstacles } from '#city/survey/square.ts';
import { basin, rossFountain } from '#city/survey/gardens.ts';
import { surveyMap } from '../tools/survey.ts';
import { gunzipSync } from 'node:zlib';
import { city } from '#city/index.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode } from '#city/data.ts';
import { royalBuilding } from '#city/survey/royal.ts';
import { royalSites } from '#city/survey/studySites.ts';
import { cameraSurvey, surveyPhotos } from '#city/survey/register.ts';
import { Batch } from '../shared/geometry.ts';
import validation from '#city/survey/validation.json' with { type: 'json' };
await test('Survey pins preserve credits, omit holdouts and raw image URLs, and cover landmark studies', () => {
  const photos = surveyPhotos();
  assert.equal(new Set(photos.map((p) => p.page)).size, photos.length);
  assert.equal(new Set(photos.map((p) => p.id)).size, photos.length);
  for (const p of photos) {
    assert.ok(!validation.some((v) => v.page === p.page));
    assert.match(
      p.page,
      /^https:\/\/(www\.geograph\.org\.uk\/photo\/\d+$|commons\.wikimedia\.org\/wiki\/File:)/,
    );
    assert.ok(p.author && p.license && p.title && p.tags.length && !('download' in p));
    assert.ok(!('subject' in p));
    if (p.camera) assert.ok(city.grid.tileAt(p.camera[0]!, p.camera[1]!) >= 0);
  }
  for (const s of new Set(royalSites.values())) {
    assert.ok(s.photos.length >= 2);
    assert.deepEqual(
      photos
        .filter((p) => p.site === s.id)
        .map((p) => p.id)
        .sort((a, b) => a - b),
      [...s.photos].sort((a, b) => a - b),
    );
  }
});
await test('Each replacement matches a single real footprint, has finite geometry and fails on changed parts', async () => {
  const ids: number[] = [];
  const mesh = new Batch();
  const galleries = new Batch();
  const monument = new Batch();
  const outskirts = new Batch();
  const airport = new Batch();
  const newTown = new Batch();
  for (const cell of [5, 217, 343, 383, 384, 385, 386, 387, 407, 408, 423, 424, 425, 426, 519]) {
    const t = await decode(new Response(readFileSync('public/city/v1/' + cell + '.bin')), cell);
    for (const [i, b] of t.b.entries()) {
      const target =
        b[5] === 'scott'
          ? monument
          : cell === 519 || cell === 5 || cell === 217
            ? outskirts
            : cell === 407 || cell === 408
              ? airport
              : newTownDesigns.has(b[0])
                ? newTown
                : cell === 384 || cell === 424
                  ? galleries
                  : mesh;
      if (royalBuilding(target, b, cell, i)) {
        ids.push(b[0]);
        assert.throws(() => royalBuilding(mesh, b, cell, i + 1), /Changed/);
      }
    }
  }
  const edge = outskirts.finish();
  assert.ok(edge.positions.every(Number.isFinite) && edge.attributes.every(Number.isFinite));
  assert.ok(edge.positions.length / 9 > 0 && edge.positions.length / 9 < 4000);
  const air = airport.finish();
  assert.ok(air.positions.every(Number.isFinite) && air.attributes.every(Number.isFinite));
  assert.ok(air.positions.length / 9 > 0 && air.positions.length / 9 < 11000);
  const town = newTown.finish();
  assert.ok(town.positions.every(Number.isFinite) && town.attributes.every(Number.isFinite));
  assert.ok(town.positions.length / 9 > 0 && town.positions.length / 9 < 35000);
  assert.deepEqual(
    ids.sort((a, b) => a - b),
    [...royalSites.keys()].sort((a, b) => a - b),
  );
  const scott = monument.finish();
  assert.ok(scott.positions.length / 9 < 12000);
  assert.ok(scott.positions.every(Number.isFinite) && scott.attributes.every(Number.isFinite));
  const heights = scott.positions.filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.max(...heights) - 67.1 - 61) < 0.01);
  assert.ok(scott.attributes.every((v, i) => i % 5 !== 0 || (v >= 64.99 && v <= 67.11)));
  const art = galleries.finish();
  assert.ok(art.positions.every(Number.isFinite) && art.attributes.every(Number.isFinite));
  assert.ok(art.positions.length / 9 > 0 && art.positions.length / 9 < 18000);
  const { positions, attributes } = mesh.finish();
  assert.ok(positions.every(Number.isFinite) && attributes.every(Number.isFinite));
  assert.ok(positions.length / 9 < 45000, String(positions.length / 9));
});

await test('Both survey exports expose credits and cameras only, including records without a usable fix', () => {
  const photos = cameraSurvey();
  const packed: unknown = JSON.parse(gunzipSync(surveyMap(true)).toString());
  assert.deepEqual(packed, { photos });
  for (const p of photos) {
    assert.deepEqual(
      Object.keys(p).sort(),
      [
        'author',
        'detail',
        'license',
        'page',
        'tags',
        'title',
        ...(p.camera ? ['camera'] : []),
      ].sort(),
    );
  }
  assert.ok(photos.some((p) => !p.camera));
  assert.ok(photos.some((p) => p.camera && p.tags.includes('Buildings')));
  for (const name of ['Ross Fountain', 'Central Library', 'National Library'])
    assert.ok(photos.filter((p) => p.detail.includes(name) && p.camera).length >= 2);
});
await test('The standalone Ross Fountain uses its surveyed park base and fits the basin', () => {
  const mesh = rossFountain((x, z) => {
    assert.equal(city.grid.tileAt(x, z), 423);
    return 50.86;
  });
  assert.throws(() => rossFountain(() => NaN));
  assert.ok(mesh.positions.length / 9 < 6000);
  let top = 0;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    assert.ok(
      Math.hypot(mesh.positions[i]! - basin[0] / 10, mesh.positions[i + 2]! - basin[1] / 10) < 11.6,
    );
    top = Math.max(top, mesh.positions[i + 1]!);
  }
  assert.ok(top > 57 && top < 59);
});

await test('The EICC roof follows the surveyed height and its rim extends beyond the drum', async () => {
  const tile = await decode(new Response(readFileSync('public/city/v1/423.bin')), 423);
  const b = tile.b[1]!;
  assert.equal(b[0], 54559562);
  const batch = new Batch();
  assert.ok(royalBuilding(batch, b, 423, 1));
  const { positions } = batch.finish();
  const height = (b[1] + b[2]) / 10;
  let top = -Infinity,
    radius = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1]!;
    top = Math.max(top, y);
    if (y > height - 1)
      radius = Math.max(radius, Math.hypot(positions[i]! - 2055.8, positions[i + 2]! + 730.7));
  }
  assert.ok(Math.abs(top - height) < 0.02);
  assert.ok(radius > 30 && radius < 31);
  assert.ok(positions.length / 9 < 6000);
});

await test('New Town landmarks retain distinct surveyed heights above their street levels', async () => {
  for (const [id, height] of [
    [124130020, 49.7],
    [162487524, 55.7],
    [629194530, 44.3],
    [930447514, 52.1],
    [162250268, 21.8],
    [8529151, 26.5],
  ] as const) {
    const [cell, i] = newTownDesigns.get(id)!;
    const t = await decode(new Response(readFileSync('public/city/v1/' + cell + '.bin')), cell);
    const b = t.b[i]!;
    const mesh = new Batch();
    assert.equal(b[0], id);
    assert.ok(royalBuilding(mesh, b, cell, i));
    const ys = mesh.finish().positions.filter((_, j) => j % 3 === 1);
    assert.ok(Math.abs(Math.max(...ys) - b[1] / 10 - height) < 0.25, String(id));
  }
});
await test('St Andrew Square keeps collision walls while replacing only the two mapped garden fences', async () => {
  for (const [cell, count] of [
    [384, 53],
    [385, 50],
  ] as const) {
    const t = await decode(new Response(readFileSync('public/city/v1/' + cell + '.bin')), cell);
    const original = structuredClone(t.w);
    const gardens = squareGardens(t, cell, () => 69)!;
    assert.deepEqual(t.w, original);
    assert.equal(t.w.length - gardens.tile.w.length, count);
    assert.ok(gardens.mesh.positions.every(Number.isFinite));
    assert.ok(gardens.mesh.positions.length / 9 < 6500);
    assert.equal(
      squareGardens(t, 383, () => 69),
      undefined,
    );
    if (cell === 384) assert.ok(gardens.tile.w.some(([x, z]) => x === 30727 && z === -16044));
  }
  for (const [x, z, r] of squareObstacles) {
    assert.equal(city.grid.tileAt(x / 10, z / 10), 384);
    assert.ok(r > 0 && r <= 36);
  }
});
await test('Landmark and kiosk searches expose the credited cameras without identifying a home', () => {
  const photos = cameraSurvey();
  for (const term of [
    'Charlotte Square',
    'RBS',
    'Melville Monument',
    'The Dome',
    'New Town Church',
    'St Stephen',
    'EICC',
    'Muirhouse Mansion',
    'Telephone kiosk',
  ]) {
    const result = photos.filter((p) => p.detail.includes(term));
    assert.ok(
      result.some((p) => p.camera),
      term,
    );
    assert.ok(
      result.every((p) => p.tags.includes(term === 'Telephone kiosk' ? 'Furniture' : 'Landmarks')),
    );
  }
});
