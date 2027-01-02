import { quarterPart } from '#city/survey/quarter.ts';
import { fuelRoof, fuelObstacles } from '#city/survey/fuel.ts';
import { airportObstacles } from '#city/survey/airside.ts';
import { publicFiles } from './public-files.ts';
import { attachStreets, type StreetGroup, loadSections, nativeStreets } from '#city/streetModel.ts';
import { webForPack, desktopPack } from './paths.ts';
import { siteObstacles } from '#city/survey/architecture.ts';
import { squareObstacles } from '#city/survey/square.ts';
import { basin } from '#city/survey/gardens.ts';
import { royalSites } from '#city/survey/studySites.ts';
import { surveyMap } from './survey.ts';
import { StreetSurvey, streetSources, notes } from '#city/survey/streets.ts';
import { observations, photoCredits } from '#city/survey/index.ts';
import { landmark } from '#city/survey/landmarks.ts';
import { Batch } from '../shared/geometry.ts';
import { districtColours } from './districts.ts';
import { castleBuildings } from '#city/castle.ts';
import { isFurnitureOrTree } from '#city/kit.ts';
import { checkKit, totals, tally, type Summary } from './districts.ts';
import type { Instance } from '#city/streetscape.ts';
import districtViews from '#city/district-views.json' with { type: 'json' };
import recipe from '#city/castle-photo.json' with { type: 'json' };
import { monument } from '#city/collision.ts';
import { routeLimits, type Castle } from '#city/castle.ts';
import { campusSites } from '#city/survey/campus.ts';
import { localDecks, prepareDecks, deanCell, type DeanData } from '#city/dean.ts';
// Cross-check the compiled index against the web release and the individual
// building and street records. Run the native --verify for geometry decoding.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { city, streetGroup } from '#city/index.ts';
import { decode } from '#city/data.ts';
import { validatePhoto } from './validate-photo.ts';
import { mileViews, mileInventory, mileCredits } from '#city/mile/index.ts';
import { loadCorridor } from './mile.ts';
import { planMile, mileCells } from '#city/mile/index.ts';
import { census, pilotTrees } from '#city/mile/street.ts';
import views from '#city/views.json' with { type: 'json' };
import { enhancements } from '#city/facades.ts';
import { crossings, regent } from '#city/oldTown.ts';

const folder = process.argv[2] ?? desktopPack;
const cityWeb = webForPack(folder);
const web = (name: string) => readFileSync(join(cityWeb, name));
const pack = (name: string) => {
  const path = join(folder, name);
  assert.ok(lstatSync(path).isFile(), name);
  return readFileSync(path);
};
const sha = (v: Uint8Array) => createHash('sha256').update(v).digest('hex');
type Entry = {
  hash: string;
  ids: string;
  streets: number;
  buildings: number;
  facades: number[];
  summary?: Summary;
  streetscape?: number[][];
  evidenceDigest?: string;
};
const index = JSON.parse(pack('city.json').toString()) as {
  city: string;
  obstacles: unknown;
  clearances: unknown;
  format: number;
  kit?: string;
  districts?: {
    summary: Summary;
    source: string;
    observations: number;
    photographs: number;
    algorithm: string;
  };
  publicLayers?: Record<string, string>;
  revision: string;
  pilot: boolean;
  tiles: Record<number, Entry>;
  grid: unknown;
  centre: number[];
  extension: number;
  crs: string;
  views: unknown;
  mile?: ReturnType<typeof mileInventory>;
  corridorStats?: { footprints: number; trees: number; lamps: number; bollards: number };
  navigation?: Awaited<ReturnType<typeof import('./navigation.ts').buildNavigation>>;
  horizon?: string;
  surveyMap?: string;
  streetPlan?: string;
  water: string;
  sources: string;
  credits: string;
  bridges: string;
  portals: { x: number; z: number; low: number; high: number }[];
  photo?: { recipe: unknown; rows: { offset: number; width: number }[][] };
};
assert.equal(index.city, city.id);
assert.deepEqual(
  index.obstacles,
  index.districts ? [...monument, basin, ...squareObstacles, ...siteObstacles] : monument,
);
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
assert.deepEqual(
  index.views,
  index.mile ? [...views, ...mileViews, ...(index.districts ? districtViews : [])] : views,
);
const district = index.mile && (await loadCorridor());
const mile = district && planMile(district);
const stats = {
  footprints: district ? census(district).length : 0,
  trees: 0,
  lamps: 0,
  bollards: 0,
};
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
assert.deepEqual(index.publicLayers, publicFiles(web('manifest.json'), web));
for (const [name, hash] of Object.entries(index.publicLayers ?? {})) {
  expected.push(name);
  assert.equal(hash, sha(pack(name)), name);
  assert.equal(hash, sha(web(name)), name);
}
assert.equal(!!index.kit, !!index.districts);
if (index.districts) {
  expected.push('survey.bin');
  assert.equal(index.surveyMap, sha(pack('survey.bin')));
  assert.ok(
    gunzipSync(pack('survey.bin')).equals(gunzipSync(surveyMap(!!index.photo))),
    'This pack predates the current survey or contains different readings. Rebuild it from the matching source and city data.',
  );
}
const context = new StreetSurvey([...observations, ...streetSources], notes);
const expectedCampus = new Set(notes.filter((n) => n.campus).map((n) => n.id));
const colours = index.districts ? await districtColours() : undefined;
const used = new Set<number>(),
  direct = new Set<number>();
let local = 0,
  walls = 0,
  cells = 0;
if (index.districts) {
  assert.equal(index.districts.photographs, observations.length + streetSources.length);
  assert.ok(pack('credits.txt').toString().includes(photoCredits()));
  const data = pack('kit.bin');
  assert.equal(sha(data), index.kit);
  checkKit(data);
  expected.push('kit.bin');
  assert.match(index.districts.algorithm, /^[0-9a-f]{64}$/);
  assert.match(index.districts.source, /^[0-9a-f]{64}$/);
  assert.deepEqual(totals(Object.values(index.tiles)), index.districts.summary);
  console.log(index.districts.summary);
}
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
const groups = new Map<number, StreetGroup>();
for (let i = 0; i < city.grid.count; i++) {
  const record = index.tiles[i]!;
  const file = i + '.tile';
  expected.push(file);
  const packed = pack(file);
  assert.equal(sha(packed), record.hash, file);
  const tile = await decode(new Response(web(i + '.bin')), i);
  if (tile.sections)
    tile.streetModel = await loadSections(
      tile.sections,
      async (file) => Uint8Array.from(web(file)).buffer,
      tile.power,
    );
  const group = streetGroup(i);
  if (!groups.has(group))
    groups.set(
      group,
      JSON.parse(gunzipSync(web('streets-' + group + '.dat')).toString()) as StreetGroup,
    );
  attachStreets(tile, i, groups.get(group)!);
  if (colours) {
    // Recompute all eligible matches, including empty cells. Neighbouring
    // mapped paint can change the tint but never the photographic references.
    const effects = new Map<number, number[]>();
    for (const row of record.streetscape ?? []) {
      const [ref, ...counts] = row;
      const obs = notes.find((n) => n.id === ref);
      assert.ok(obs && !effects.has(obs.id) && counts.length === 6 && counts.some(Boolean));
      for (const [j, field] of (
        ['surface', 'trees', 'lamp', 'bench', 'bin', 'campus'] as const
      ).entries()) {
        const n = counts[j]!;
        assert.ok(Number.isSafeInteger(n) && n >= 0 && (!n || obs[field]));
      }
      if (obs.campus && counts[5]) {
        assert.equal(obs.campus.cell, i);
        assert.equal(counts[5], 1);
        assert.ok(expectedCampus.delete(obs.id));
      }
      effects.set(obs.id, counts);
    }
    const housing: [number, string][] = [];
    const survey: [number, number, number[], number][] = [];
    // The pack bypasses district façades for custom models, including
    // vessels at The Shore that have no entry in the façade photo register.
    const custom = new Batch();
    for (const [part, b] of tile.b.entries()) {
      const campus = context.campus(b, i, part);
      if (campus) {
        assert.equal(effects.get(campus.id)?.[5], 1);
        continue;
      }
      if (
        (campusSites.get(b[0])?.cell === i && campusSites.get(b[0])?.part === part) ||
        quarterPart(b, i, part) ||
        fuelRoof(b[0]) ||
        royalSites.has(b[0]) ||
        landmark(custom, b, tile.f?.[part]) ||
        enhancements.has(b[0]) ||
        (index.photo && b[0] === recipe.id) ||
        (tile.castle && castleBuildings.has(b[0])) ||
        mile?.get(b[0])?.some((p) => p.cell === i && p.part === part)
      )
        continue;
      const e = colours.describe(b, tile.f?.[part], i, part)?.evidence;
      if (!e) continue;
      if (e.cluster) housing.push([part, e.cluster]);
      survey.push([part, b[0], e.refs, e.edge ?? -1]);
      if (e.kind === 'observed') {
        walls++;
        for (const ref of e.refs) direct.add(ref);
      } else local++;
      for (const ref of e.refs) used.add(ref);
    }
    assert.ok(
      !('housing' in record || 'survey' in record),
      'Exposed residential matches in ' + file,
    );
    assert.equal(
      record.evidenceDigest,
      sha(Buffer.from(JSON.stringify([survey, housing]))),
      'Incorrect survey matches in ' + file,
    );
    if (survey.length) cells++;
    const raw = gunzipSync(pack(file), { maxOutputLength: 128 << 20 });
    const { instances, districtObstacles } = JSON.parse(
      raw.toString('utf8', 8, 8 + raw.readUInt32LE(4)),
    ) as { instances: Instance[]; districtObstacles: number[][] };
    assert.deepEqual(tally(instances), record.summary?.items);
    const furniture = instances.filter((q) => isFurnitureOrTree(q[0]));
    const extras = [...airportObstacles(i), ...fuelObstacles(i)];
    assert.deepEqual(districtObstacles.slice(furniture.length), extras);
    assert.equal(furniture.length + extras.length, districtObstacles.length);
    // Each district tree must come from a visible root in the web tile,
    // with its collision circle at that same root in decimetres.
    const roots = new Set(tile.t.filter((t) => t[9] !== 0).map(([x, z]) => x + ',' + z));
    for (const [k, [model, x, , z]] of furniture.entries()) {
      if (model > 2) continue;
      const [a, b] = districtObstacles[k]!;
      assert.ok(
        a === Math.round(x * 10) && b === Math.round(z * 10) && roots.has(a + ',' + b),
        'Unexpected tree or collision at ' + x + ',' + z + ' in ' + file,
      );
    }
    assert.ok(
      districtObstacles.every(([x, z, r]) => Number.isFinite(x) && Number.isFinite(z) && r! > 0),
    );
  }
  if (mile && mileCells.includes(i)) {
    const raw = gunzipSync(pack(file), { maxOutputLength: 128 << 20 });
    const { circles } = JSON.parse(raw.toString('utf8', 8, 8 + raw.readUInt32LE(4))) as {
      circles: number[][];
    };
    const trees = pilotTrees(tile, i);
    assert.deepEqual(
      circles.slice(0, trees.length),
      trees.map(([x, z, , h]) => [x, z, Math.min(5.3, h * 0.021) + 3]),
    );
    stats.trees += trees.filter((v) => v[9] !== 0).length;
    const fixtures = circles.slice(trees.length);
    assert.ok(fixtures.every(([x, z, r]) => Number.isFinite(x) && Number.isFinite(z) && r === 4.6));
    const posts = tile.streetModel?.columns ? 0 : fixtures.length - Math.floor(fixtures.length / 3);
    stats.bollards += fixtures.length - posts;
    stats.lamps += posts;
    for (const f of index.mile!.filter((f) => f.cell === i)) {
      assert.equal(tile.b[f.part]?.[0], f.id, 'Unmatched footprint part');
      assert.ok(record.facades.includes(f.id), 'Wall missing from cell');
    }
  }
  if (localDecks.has(i))
    prepareDecks(
      tile,
      i,
      i === deanCell ? (JSON.parse(gunzipSync(web('dean.dat')).toString()) as DeanData) : undefined,
    );
  const streets = tile.s!;
  if (tile.streetModel) {
    tile.streetModel.streetPaint = streets;
    const raw = gunzipSync(packed);
    const m = JSON.parse(raw.subarray(8, 8 + raw.readUInt32LE(4)).toString()) as {
      streetModel: unknown;
    };
    assert.deepEqual(m.streetModel, nativeStreets(tile.streetModel), file);
  }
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
if (colours) {
  assert.equal(expectedCampus.size, 0);
  assert.deepEqual(direct, new Set(observations.filter((p) => p.wall).map((p) => p.id)));
  console.log({
    photographsUsed: used.size,
    directPhotos: direct.size,
    directWalls: walls,
    localEstimates: local,
    cellsWithPhotos: cells,
  });
}
if (mile) {
  for (const id of mile.keys()) assert.ok(seen.has(id));
  assert.deepEqual(index.corridorStats, stats);
  console.log({
    ...stats,
    walls: index.mile!.length,
    observed: index.mile!.filter((f) => f.source === 'observed').length,
  });
}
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
