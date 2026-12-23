import { basin, rossFountain } from '#city/survey/gardens.ts';
import { surveyMap } from '../tools/survey.ts';
import { gunzipSync } from 'node:zlib';
import { city } from '#city/index.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode } from '#city/data.ts';
import { royalBuilding, royalSites } from '#city/survey/royal.ts';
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
  for (const [id, s] of royalSites) {
    assert.ok(s.photos.length >= 2);
    assert.deepEqual(
      photos
        .filter((p) => p.site === id)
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
  for (const cell of [384, 386, 387, 424, 425, 426]) {
    const t = await decode(new Response(readFileSync('public/city/v1/' + cell + '.bin')), cell);
    for (const [i, b] of t.b.entries())
      if (royalBuilding(cell === 384 || cell === 424 ? galleries : mesh, b, cell, i)) {
        ids.push(b[0]);
        assert.throws(() => royalBuilding(mesh, b, cell, i + 1), /Changed/);
      }
  }
  assert.deepEqual(
    ids.sort((a, b) => a - b),
    [...royalSites.keys()].sort((a, b) => a - b),
  );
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
