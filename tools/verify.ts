import recipe from '#city/castle-photo.json' with { type: 'json' };
import { monument } from '#city/collision.ts';
import { routeLimits, type Castle } from '#city/castle.ts';
import { localDecks, prepareDecks, deanCell, type DeanData } from '#city/dean.ts';
// Cross-check the compiled index against the web release and the individual
// building and street records. Run the native --verify for geometry decoding.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { city, streetGroup } from '#city/index.ts';
import { decode, type Street } from '#city/data.ts';
import { validatePhoto } from './validate-photo.ts';
import { mileViews, mileInventory, mileCredits } from '#city/mile/index.ts';
import { loadMile } from './mile.ts';
import views from '#city/views.json' with { type: 'json' };
import { enhancements } from '#city/facades.ts';
import { crossings, regent } from '#city/oldTown.ts';

const folder = process.argv[2] ?? '.review/edinburgh';
const web = (name: string) => readFileSync(join('public', city.webPath, name));
const pack = (name: string) => {
  const path = join(folder, name);
  assert.ok(lstatSync(path).isFile(), name);
  return readFileSync(path);
};
const sha = (v: Uint8Array) => createHash('sha256').update(v).digest('hex');
type Entry = { hash: string; ids: string; streets: number; buildings: number; facades: number[] };
const index = JSON.parse(pack('city.json').toString()) as {
  city: string;
  obstacles: unknown;
  clearances: unknown;
  format: number;
  revision: string;
  pilot: boolean;
  tiles: Record<number, Entry>;
  grid: unknown;
  centre: number[];
  extension: number;
  crs: string;
  views: unknown;
  mile?: ReturnType<typeof mileInventory>;
  navigation?: Awaited<ReturnType<typeof import('./navigation.ts').buildNavigation>>;
  horizon?: string;
  streetPlan?: string;
  water: string;
  sources: string;
  credits: string;
  bridges: string;
  portals: { x: number; z: number; low: number; high: number }[];
  photo?: { recipe: unknown; rows: { offset: number; width: number }[][] };
};
assert.equal(index.city, city.id);
assert.deepEqual(index.obstacles, monument);
assert.deepEqual(
  index.clearances,
  routeLimits(JSON.parse(gunzipSync(web('castle.dat')).toString()) as Castle),
);
assert.equal(index.format, 1);
assert.equal(index.pilot, false);
assert.equal(index.revision, sha(web('manifest.json')));
assert.deepEqual(index.grid, JSON.parse(JSON.stringify(city.grid)) as unknown);
assert.deepEqual(index.centre, city.centre);
assert.equal(index.extension, city.northExtension);
assert.equal(index.crs, city.crs);
assert.deepEqual(index.views, index.mile ? [...views, ...mileViews] : views);
const mile = index.mile && (await loadMile());
if (mile) {
  assert.deepEqual(index.mile, mileInventory(mile));
  assert.ok(pack('credits.txt').toString().includes(mileCredits()));
}
assert.equal(index.sources, sha(web('sources.json')));
assert.equal(index.water, sha(web('water.dat')));
assert.equal(index.sources, sha(pack('sources.json')));
assert.equal(index.water, sha(pack('water.dat')));
assert.equal(index.credits, sha(pack('credits.txt')));
assert.equal(index.bridges, sha(pack('bridges.bin')));
const expected = ['city.json', 'sources.json', 'water.dat', 'credits.txt', 'bridges.bin'];
if (index.horizon !== undefined) {
  assert.equal(index.horizon, sha(pack('horizon.bin')));
  expected.push('horizon.bin');
}
if (index.streetPlan !== undefined) {
  assert.equal(index.streetPlan, sha(pack('streets.bin')));
  expected.push('streets.bin');
}
if (index.navigation) {
  const nav = index.navigation;
  const tracks = web('tracks.dat');
  assert.equal(nav.source, sha(tracks));
  const paths = JSON.parse(gunzipSync(tracks).toString()) as number[][];
  assert.equal(nav.sections, paths.length);
  assert.equal(
    nav.segments,
    paths.reduce((n, path) => n + (path.length - 4) / 3, 0),
  );
  assert.ok(nav.labels > 0);
  assert.equal(nav.map, sha(pack('map.bin')));
  assert.equal(nav.rails, sha(pack('rails.bin')));
  expected.push('map.bin', 'rails.bin');
  console.log({ sections: nav.sections, segments: nav.segments, labels: nav.labels });
}
for (const c of [...crossings, regent]) {
  const p = index.portals.find((v) => v.x === c.x && v.z === c.z);
  assert.equal(p?.low, c.lower(0));
  assert.equal(p?.high, c.upper(0));
}
if (index.photo) validatePhoto(index.photo);
assert.equal(Object.keys(index.tiles).length, city.grid.count);
let features = 0,
  buildings = 0;
const seen = new Set<number>();
const groups = new Map<number, Record<number, Street[]>>();
for (let i = 0; i < city.grid.count; i++) {
  const record = index.tiles[i]!;
  const file = i + '.tile';
  expected.push(file);
  assert.equal(sha(pack(file)), record.hash, file);
  const tile = await decode(new Response(web(i + '.bin')), i);
  const group = streetGroup(i);
  if (!groups.has(group))
    groups.set(
      group,
      JSON.parse(gunzipSync(web('streets-' + group + '.dat')).toString()) as Record<
        number,
        Street[]
      >,
    );
  tile.s = [...(tile.s ?? []), ...(groups.get(group)![i] ?? [])];
  if (localDecks.has(i))
    prepareDecks(
      tile,
      i,
      i === deanCell ? (JSON.parse(gunzipSync(web('dean.dat')).toString()) as DeanData) : undefined,
    );
  const streets = tile.s;
  const ids = tile.b.map((b) => b[0]);
  assert.equal(record.buildings, ids.length);
  assert.equal(record.streets, streets.length);
  assert.equal(record.ids, sha(Buffer.from(JSON.stringify([ids, streets]))), file);
  for (const id of record.facades) {
    assert.ok(ids.includes(id) && (enhancements.has(id) || mile?.has(id) || id === recipe.id));
    assert.ok(!seen.has(id));
    seen.add(id);
  }
  features += streets.length;
  buildings += ids.length;
  if ((i + 1) % (city.grid.cols * city.streetGroup) === 0) groups.clear();
}
if (mile) for (const id of mile.keys()) assert.ok(seen.has(id));
assert.equal(seen.has(recipe.id), !!index.photo);
if (seen.size) for (const id of enhancements.keys()) assert.ok(seen.has(id));
assert.deepEqual(readdirSync(folder).sort(), expected.sort());
console.log({
  cells: city.grid.count,
  buildings,
  features,
  enhanced: seen.size,
  revision: index.revision,
});
