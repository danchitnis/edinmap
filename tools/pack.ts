import { quarterBuilding } from '#city/survey/quarter.ts';
import { quarterPaint } from '#city/survey/quarterGround.ts';
import { fuelScene, fuelRoof, fuelObstacles, fuelPaint } from '#city/survey/fuel.ts';
import { publicFiles } from './public-files.ts';
import {
  attachStreets,
  type StreetGroup,
  loadSections,
  streetMesh,
  nativeStreets,
} from '#city/streetModel.ts';
import { cityWeb, cityInputs, desktopPack } from './paths.ts';
import { airportScene, airportObstacles } from '#city/survey/airside.ts';
import { airportArrows } from '#city/survey/forecourt.ts';
import { airfield } from '#city/survey/airport.ts';
import { siteObstacles } from '#city/survey/architecture.ts';
import { squareObstacles, squareGardens } from '#city/survey/square.ts';
import { rossFountain, basin } from '#city/survey/gardens.ts';
import { royalBuilding } from '#city/survey/royal.ts';
import { royalSites } from '#city/survey/studySites.ts';
import { surveyMap } from './survey.ts';
import { campusBuilding, campusSites } from '#city/survey/campus.ts';
import {
  StreetSurvey,
  streetSources,
  notes,
  record,
  meadowDivider,
  surfacePass,
  type Changes,
} from '#city/survey/streets.ts';
import { landmark as surveyLandmark } from '#city/survey/landmarks.ts';
import { observations, photoCredits } from '#city/survey/index.ts';
import {
  districtInputs,
  buildKit,
  emptySummary,
  count,
  tally,
  totals,
  type Summary,
} from './districts.ts';
import { streetscape } from '#city/streetscape.ts';
import districtViews from '#city/district-views.json' with { type: 'json' };
// Build-time only. Run from the repository root. A missing manifest means
// a partial export, never a usable pack.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { fromFile } from 'geotiff';
import { city, streetGroup } from '#city/index.ts';
import { tiles } from '#city/grid.ts';
import { bridgePaint } from '#city/bridgePaint.ts';
import { drawCell } from '#city/streets.ts';
import { decode, origin, span } from '#city/data.ts';
import { spanIndex, fitSpans, type Span } from '#city/spans.ts';
import {
  castleCell,
  routeLimits,
  castleBarriers,
  prepareCastle,
  routes,
  type Castle,
} from '#city/castle.ts';
import { deanCell, localDecks, prepareDecks, type DeanData } from '#city/dean.ts';
import { crossings, regent, terraceCell, terraceEdges } from '#city/oldTown.ts';
import { crossings as forth, road } from '#city/forth.ts';
import { bridgeModel } from '#city/bridges.ts';
import { geometry } from '#city/mesh.ts';
import { monument } from '#city/collision.ts';
import { buildStreetPlan } from './street-plan.ts';
import { buildNavigation } from './navigation.ts';
import { buildHorizon } from './horizon.ts';
import { measure } from './measure.ts';
import views from '#city/views.json' with { type: 'json' };
import { castleRelief, facade, enhancements } from '#city/facades.ts';
import { vertices } from '../shared/vertices.ts';
import {
  mileCells,
  mileViews,
  mileInventory,
  frontageMesh,
  mileCredits,
} from '#city/mile/index.ts';
import { loadCorridor } from './mile.ts';
import { planMile } from '#city/mile/index.ts';
import { census, pilotTrees, streetFurniture } from '#city/mile/street.ts';
import { loadRelief } from './relief.ts';
import { anchors } from '#city/grounding.ts';
import { fittedHeight } from '#city/grades.ts';

const input = cityWeb,
  cache = cityInputs;
const pilot = process.argv.includes('--pilot');
const output =
  process.argv.slice(2).find((arg) => !arg.startsWith('--')) ??
  (pilot ? join('build', 'staging', 'desktop', 'pilot') : desktopPack);
const detail = !process.argv.includes('--base');
const corridorTiles =
  detail && !pilot && !process.argv.includes('--no-mile') ? await loadCorridor() : undefined;
const mile = corridorTiles && planMile(corridorTiles);
const corridorStats = corridorTiles && {
  footprints: census(corridorTiles).length,
  trees: 0,
  lamps: 0,
  bollards: 0,
};
const cacheFile = process.argv.find((a) => a.startsWith('--relief='))?.slice('--relief='.length);
if (cacheFile && (!detail || process.argv.includes('--castle-photo')))
  throw Error('Choose one source of façade geometry');
const saved = cacheFile ? await loadRelief(cacheFile) : undefined;
const photo =
  saved?.photo ??
  (detail && process.argv.includes('--castle-photo')
    ? await measure(join(cache, 'Edinburgh_Castle_Exterior.jpg'))
    : undefined);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const read = (file: string) => readFileSync(join(input, file));
const manifest = read('manifest.json');
const inventory = JSON.parse(manifest.toString()) as Record<string, string>;
const sources = JSON.parse(read('sources.json').toString()) as {
  files: Record<string, { url: string; license: string; sha256: string }>;
};
const catalog = JSON.parse(
  readFileSync(new URL(import.meta.resolve('#city/sources.json')), 'utf8'),
) as {
  prefix: string;
  license: string;
  processing: string;
  allowSourceInPack: boolean;
  outputs: string[];
  credit: string;
  conditions: string;
}[];
if (
  catalog.some(
    (c) =>
      c.processing !== 'derived-data' ||
      c.allowSourceInPack !== false ||
      !c.outputs?.length ||
      !c.credit ||
      !c.conditions,
  )
)
  throw Error('Incomplete processing or attribution record');
if (!Object.keys(sources.files).length) throw Error('Missing source inventory');
for (const [name, record] of Object.entries(sources.files)) {
  if (
    !/^[a-f0-9]{64}$/.test(record.sha256) ||
    !catalog.some((c) => record.url.startsWith(c.prefix) && c.license === record.license)
  )
    throw Error('Unreviewed input: ' + name);
}
for (const [name, hash] of Object.entries(inventory))
  if (sha(read(name)) !== hash) throw Error('Wrong input: ' + name);
if (existsSync(join(output, 'city.json'))) throw Error('Choose a fresh output directory');
mkdirSync(output, { recursive: true });
const publicLayers = publicFiles(manifest, read);
for (const name of Object.keys(publicLayers ?? {}))
  copyFileSync(join(input, name), join(output, name));
const district =
  mile && !process.argv.includes('--no-districts')
    ? await districtInputs(sources.files['scotland.osm.pbf']!.sha256)
    : undefined;
const context = district ? new StreetSurvey([...observations, ...streetSources], notes) : undefined;
const kit = district ? buildKit() : undefined;
if (kit) writeFileSync(join(output, 'kit.bin'), kit);
const compressed = <T>(name: string) => JSON.parse(gunzipSync(read(name)).toString()) as T;
const spans = spanIndex(compressed<Span[]>('spans.dat'));
const portals = [...crossings, regent].map((c) => ({
  ...c,
  low: c.lower(0),
  rise: c.lower(1) - c.lower(0),
  high: c.upper(0),
  grade: c.upper(1) - c.upper(0),
}));
const decks = [...localDecks.values()].flat().map((b) => ({
  half: b.half - 0.12,
  road: b.road,
  points: Array.from({ length: Math.ceil(b.length) + 1 }, (_, i) => {
    const s = Math.min(b.length, i);
    return b.point(s, 0, b.level(s));
  }),
}));
decks.push({
  half: road.width / 2 - 0.4,
  road: road.width,
  points: Array.from({ length: Math.ceil(road.length / 4) + 1 }, (_, i) =>
    road.point(Math.min(road.length, i * 4), 0),
  ),
});
const format = 1,
  raster = span * 2;
const records: Record<
  string,
  {
    hash: string;
    buildings: number;
    streets: number;
    ids: string;
    facades: number[];
    summary?: Summary;
    streetscape?: number[][];
    evidenceDigest?: string;
    fixtures?: string;
    grounding?: string;
  }
> = {};
// The additive pass reads a matching procedural build. The removal pass
// rebuilds every cell containing relief. Both leave the original intact.
const grounding = (id: number) => sha(Buffer.from(JSON.stringify(anchors[id] ?? null)));
const reuse = process.env.CITY_BASE_PACK ?? process.env.CASTLE_BASE_PACK;
const rebuild = new Set([castleCell, ...localDecks.keys(), ...mileCells]);
let copied = 0;
if (reuse) {
  const previous = JSON.parse(readFileSync(join(reuse, 'city.json'), 'utf8')) as {
    pilot: boolean;
    format: number;
    city: string;
    revision: string;
    photo?: unknown;
    tiles: typeof records;
    districts?: { algorithm: string };
  };
  if (
    (detail && !photo) ||
    pilot ||
    previous.pilot ||
    previous.format !== format ||
    previous.city !== city.id ||
    previous.revision !== sha(manifest) ||
    (detail && previous.photo && JSON.stringify(previous.photo) !== JSON.stringify(photo))
  )
    throw Error('Wrong base export');
  for (let id = 0; id < city.grid.count; id++) {
    const entry = previous.tiles[id];
    if (!entry || !Array.isArray(entry.facades)) throw Error('Incomplete base export');
    if (
      entry.grounding !== grounding(id) ||
      district?.algorithm !== previous.districts?.algorithm ||
      (district &&
        entry.fixtures !== sha(Buffer.from(JSON.stringify(district.fixtures.get(id) ?? []))))
    )
      rebuild.add(id);
    if (!detail && entry.facades.length) rebuild.add(id);
    if (rebuild.has(id)) continue;
    const source = join(reuse, id + '.tile');
    if (sha(readFileSync(source)) !== previous.tiles[id]!.hash)
      throw Error('Damaged base tile ' + id);
    copyFileSync(source, join(output, id + '.tile'));
    records[id] = previous.tiles[id]!;
    copied++;
  }
}
const canvas = createCanvas(raster, raster),
  ctx = canvas.getContext('2d');
Object.assign(globalThis, { Path2D });
function landmark(name: string) {
  const b = gunzipSync(read(name + '.mesh')),
    n = b.length / 32;
  if (n % 3) throw Error('Invalid landmark ' + name);
  return vertices({
    positions: new Float32Array(b.buffer, b.byteOffset, n * 3),
    attributes: new Float32Array(b.buffer, b.byteOffset + n * 12, n * 5),
  });
}
const groups = new Map<number, StreetGroup>();
let compiled = copied;
for (const [area, tileName] of tiles.entries()) {
  const ids = Array.from(
    { length: 64 },
    (_, k) =>
      (Math.floor(area / 5) * 8 + Math.floor(k / 8)) * city.grid.cols + (area % 5) * 8 + (k % 8),
  )
    .filter((id) => !reuse || rebuild.has(id))
    .filter((id) => !pilot || [384, 385, 424, 425].includes(id));
  if (!ids.length) continue;
  const file = tileName + '_50CM_DTM_PHASE5.tif',
    path = join(cache, file);
  if (sha(readFileSync(path)) !== sources.files[file]?.sha256)
    throw Error('Survey checksum mismatch ' + file);
  const tif = await fromFile(path);
  const image = await tif.getImage();
  // Each survey file consists of eight by eight city cells.
  const heights = await image.readRasters({ interleave: true });
  if (heights.length !== 10000 ** 2) throw Error('Invalid height raster');
  for (const id of ids) {
    const tile = await decode(new Response(read(id + '.bin')), id);
    if (tile.sections)
      tile.streetModel = await loadSections(
        tile.sections,
        async (file) => Uint8Array.from(read(file)).buffer,
        tile.power,
      );
    const trees = tile.t;
    tile.t = mile ? pilotTrees(tile, id) : [];
    const group = streetGroup(id);
    if (!groups.has(group)) groups.set(group, compressed('streets-' + group + '.dat'));
    attachStreets(tile, id, groups.get(group)!);
    fitSpans(tile.d, spans, tile.w, tile.grade?.street);
    if (localDecks.has(id))
      prepareDecks(tile, id, id === deanCell ? compressed<DeanData>('dean.dat') : undefined);
    if (id === castleCell) prepareCastle(tile, compressed<Castle>('castle.dat'));
    const streets = tile.s!;
    if (tile.streetModel) tile.streetModel.streetPaint = streets;
    const { x, z } = origin(id);
    ctx.setTransform(2, 0, 0, 2, -2 * x, -2 * z);
    ctx.clearRect(x, z, span, span);
    if (district) airfield(ctx as unknown as CanvasRenderingContext2D, x, z, span);
    drawCell(
      ctx as unknown as CanvasRenderingContext2D,
      bridgePaint(streets, tile.d).ground,
      x,
      z,
      span,
    );
    if (district) quarterPaint(ctx as unknown as CanvasRenderingContext2D, x, z, span);
    if (district) fuelPaint(ctx as unknown as CanvasRenderingContext2D, x, z, span);
    if (district) airportArrows(ctx as unknown as CanvasRenderingContext2D, x, z, span);
    const pixels = ctx.getImageData(0, 0, raster, raster).data;
    // Centimetres modulo 65536, valid range -100 m to 555.35 m.
    // Encode scanline deltas with the same modular arithmetic.
    const samples = new Int16Array(raster * raster),
      map = new Uint16Array(samples.length);
    const ox = (id % 8) * raster,
      oz = (Math.floor(id / city.grid.cols) % 8) * raster;
    const cover = [0x9b9c83, 0x809451, 0x53768b, 0x53575c, 0xb4a999, 0x55575c, 0x908678, 0x988977];
    for (let j = 0, k = 0; j < raster; j++) {
      let last = 0;
      for (let i = 0; i < raster; i++, k++) {
        const raw = heights[(oz + j) * 10000 + ox + i]!;
        const h =
          raw < -100
            ? 0
            : Math.round(
                100 *
                  (tile.grade
                    ? fittedHeight(tile.grade, x + i / 2 + 0.25, z + j / 2 + 0.25, raw)
                    : raw),
              );
        if (!Number.isFinite(h) || h < -10000 || h > 55535)
          throw Error('Height outside format 1 range in tile ' + id);
        samples[k] = h - last;
        last = h;
        const c =
          pixels[k * 4 + 3]! > 96
            ? (pixels[k * 4]! << 16) | (pixels[k * 4 + 1]! << 8) | pixels[k * 4 + 2]!
            : cover[tile.land[(j >> 1) * span + (i >> 1)]! & 7]!;
        map[k] = ((c >> 8) & 0xf800) | ((c >> 5) & 0x7e0) | ((c >> 3) & 31);
      }
    }
    // The survey sampler uses the same fitted grade as the collision layer.
    const ground = (u: number, v: number) => {
      const i = Math.floor(2 * (u - x)),
        j = Math.floor(2 * (v - z));
      if (i < 0 || i >= raster || j < 0 || j >= raster) return NaN;
      const raw = heights[(oz + j) * 10000 + ox + i]!;
      return tile.grade ? fittedHeight(tile.grade, u, v, raw) : raw;
    };
    const furniture =
      corridorStats && mileCells.includes(id)
        ? streetFurniture(tile, id, ground, (u, v) => {
            // Prefer the final adopted pavement over the nominal road width.
            // Reject blended edges, kerbs, lane markings and cobbled roadways.
            const k = 4 * (Math.floor(2 * (v - z)) * raster + Math.floor(2 * (u - x)));
            if (pixels[k + 3] !== 255) return false;
            const rgb = (pixels[k]! << 16) | (pixels[k + 1]! << 8) | pixels[k + 2]!;
            return rgb === 0xb6ad9e || rgb === 0x777a79;
          })
        : undefined;
    if (corridorStats && furniture) {
      corridorStats.trees += tile.t.filter((t) => t[9] !== 0).length;
      corridorStats.lamps += furniture.lamps;
      corridorStats.bollards += furniture.bollards;
    }
    const edges = new Map<number, Set<number>>();
    for (const [part, b] of tile.b.entries()) {
      const plans = mile?.get(b[0])?.filter((plan) => plan.cell === id && plan.part === part);
      if (plans?.length) edges.set(part, new Set(plans.map((plan) => plan.face.edge)));
    }
    const changes: Changes = new Map();
    const surveyArea = context?.active(id) ? context : undefined;
    if (surveyArea) surfacePass(surveyArea, changes, map, pixels, x, z, raster);
    if (surveyArea && id === 465) meadowDivider(streets, map, pixels, x, z, raster);
    const scene = district ? streetscape(tile, id, surveyArea, changes) : undefined;
    const summary = emptySummary();
    const housing: [number, string][] = [];
    const survey: [number, number, number[], number][] = [];
    const fixtures = district?.fixtures.get(id) ?? [];
    // The council layer replaces all raw district lamp instances.
    // Fitted litter bins likewise have one owner, even when shifted.
    const remaining = groups.get(group)!.fixtures
      ? fixtures.filter(([, , kind]) => kind !== 'lamp' && kind !== 'bin')
      : fixtures;
    scene?.populate(trees, remaining, ground, (u, v) => {
      const k = 4 * (Math.floor(2 * (v - z)) * raster + Math.floor(2 * (u - x)));
      const rgb = (pixels[k]! << 16) | (pixels[k + 1]! << 8) | pixels[k + 2]!;
      return [0x50555a, 0x53768b, 0x88786a, 0x373a3d, 0xd5b954, 0xe5e3d6].includes(rgb);
    });
    const gardens = district && squareGardens(tile, id, ground);
    const facades: number[] = [],
      chunks = [
        vertices(
          geometry(
            gardens?.tile ?? tile,
            true,
            edges,
            (b, part) => {
              if (
                !district ||
                !scene ||
                enhancements.has(b[0]) ||
                b[0] === photo?.recipe.id ||
                edges.has(part)
              )
                return;
              const arch = district.colours.describe(b, tile.f?.[part], id, part);
              if (!arch) return;
              if (arch.evidence?.cluster) housing.push([part, arch.evidence.cluster]);
              if (arch.evidence)
                survey.push([part, b[0], arch.evidence.refs, arch.evidence.edge ?? -1]);
              count(summary.families, arch.family);
              count(summary.colours, arch.source);
              return scene.facade(b, part, arch);
            },
            district
              ? (m, b, info, part, openings) => {
                  if (quarterBuilding(m, b, id, part)) return true;
                  if (fuelRoof(b[0])) return true;
                  if (royalBuilding(m, b, id, part, openings)) {
                    if (!royalSites.has(b[0])) throw Error('Missing study for ' + b[0]);
                    return true;
                  }
                  const note = context?.campus(b, id, part);
                  // User-supplied references have no public street photo record.
                  if (!note?.campus) {
                    const campus = campusSites.get(b[0]);
                    if (!campus || campus.cell !== id || campus.part !== part || b[5])
                      return surveyLandmark(m, b, info);
                    campusBuilding(m, b, info, campus);
                    return true;
                  }
                  campusBuilding(m, b, info, note.campus);
                  record(changes, note.id, 'campus');
                  return true;
                }
              : undefined,
          ),
        ),
      ];
    if (tile.streetModel) chunks.push(vertices(streetMesh(tile.streetModel)));
    const station = district && fuelScene(id, true);
    if (station) chunks.push(vertices(station));
    const airport = district && airportScene(id, true);
    if (airport) chunks.push(vertices(airport));
    if (gardens) chunks.push(vertices(gardens.mesh));
    if (district && id === city.grid.tileAt(basin[0] / 10, basin[1] / 10)) {
      chunks.push(vertices(rossFountain(ground)));
    }
    if (scene) summary.items = tally(scene.items);
    if (furniture) chunks.push(vertices(furniture.mesh));
    for (const [index, b] of tile.b.entries()) {
      if (district && royalSites.has(b[0])) continue;
      if (b[5] && !(tile.castle && ['castle', 'gate'].includes(b[5]))) chunks.push(landmark(b[5]));
      const plans = mile?.get(b[0])?.filter((p) => p.cell === id && p.part === index);
      if (plans?.length) {
        for (const plan of plans) chunks.push(vertices(frontageMesh(tile, plan)));
        facades.push(b[0]);
      }
      if (photo && b[0] === photo.recipe.id) {
        chunks.push(saved?.mesh ?? vertices(castleRelief(tile, index, photo.rows)));
        facades.push(b[0]);
      }
      if (detail && enhancements.has(b[0])) {
        const m = facade(tile, index);
        if (m?.positions.length) {
          chunks.push(vertices(m));
          facades.push(b[0]);
        }
      }
    }
    const buildings: number[][][] = [];
    const openings: Record<number, [number[], number][]> = {};
    for (const [part, b] of tile.b.entries()) {
      if (b[5] === 'scott') continue;
      const cuts = tile.openings?.[part];
      if (cuts) openings[buildings.length] = cuts.map(([ring, , top]) => [ring, top]);
      buildings.push(b[6]);
    }
    const meta = Buffer.from(
      JSON.stringify({
        streetModel: tile.streetModel && nativeStreets(tile.streetModel),
        instances: scene?.items,
        districtObstacles: scene
          ? [...scene.circles, ...airportObstacles(id), ...fuelObstacles(id)]
          : undefined,
        circles: furniture
          ? [
              ...tile.t.map(([x, z, , h]) => [x, z, Math.min(5.3, h * 0.021) + 3]),
              ...furniture.obstacles,
            ]
          : undefined,
        buildings,
        openings: tile.openings ? openings : undefined,
        walls: tile.w.concat(tile.castle ? castleBarriers(tile.castle) : []),
        passages: tile.p,
        decks: tile.d.concat(tile.boardwalk ?? [], id === terraceCell ? terraceEdges : []),
        routes: tile.castle ? routes(tile.castle) : [],
      }),
    );
    const header = Buffer.alloc(8);
    header.write('EDM1');
    header.writeUInt32LE(meta.length, 4);
    const bytes = gzipSync(
      Buffer.concat([
        header,
        meta,
        Buffer.from(samples.buffer),
        Buffer.from(map.buffer),
        tile.land,
        ...chunks,
      ]),
      { level: 2 },
    );
    writeFileSync(join(output, id + '.tile'), bytes);
    records[id] = {
      hash: sha(bytes),
      grounding: grounding(id),
      buildings: tile.b.length,
      streets: streets.length,
      ids: sha(Buffer.from(JSON.stringify([tile.b.map((b) => b[0]), streets]))),
      facades: [...new Set(facades)],
      ...(scene
        ? {
            summary,
            evidenceDigest: sha(Buffer.from(JSON.stringify([survey, housing]))),
            ...(changes.size
              ? {
                  streetscape: Array.from(changes, ([ref, c]) => [ref, ...c]).sort(
                    (a, b) => a[0]! - b[0]!,
                  ),
                }
              : {}),
            fixtures: sha(Buffer.from(JSON.stringify(fixtures))),
          }
        : {}),
    };
    compiled++;
  }
  await tif.close();
  groups.clear();
  console.log(tileName, compiled, 'cells');
}
if (compiled !== (pilot ? 4 : city.grid.count)) throw Error('Incomplete export');
const bridges = gzipSync(Buffer.concat(forth.map((a) => vertices(bridgeModel(a)))));
writeFileSync(join(output, 'bridges.bin'), bridges);
if (!pilot) {
  const built = new Set(Object.values(records).flatMap((record) => record.facades));
  if (detail && [...enhancements.keys()].some((id) => !built.has(id)))
    throw Error(
      'Missing procedural façade. Use a matching procedural build or omit CITY_BASE_PACK.',
    );
  if (!detail && built.size) throw Error('Unexpected relief in base pack');
}
if (photo && !records[castleCell]?.facades.includes(photo.recipe.id))
  throw Error('Missing castle façade');
const surveyData = district ? surveyMap(!!photo) : undefined;
if (surveyData) writeFileSync(join(output, 'survey.bin'), surveyData);
const credits = readFileSync(join(input, '../credits.txt'), 'utf8');
writeFileSync(
  join(output, 'credits.txt'),
  'Edinmap offline edition · derived database under ODbL 1.0\nWeb paths below refer to the accompanying web-v1 database archive.\nNo live imagery or photographs are included in this edition.\n' +
    (district
      ? 'District architecture and fixture designs are estimates. Positions derive from OpenStreetMap and the credited tree survey.\n'
      : '') +
    (district ? photoCredits() : '') +
    (mile ? mileCredits() : '') +
    (photo
      ? 'North wall opening estimates · ' +
        photo.recipe.title +
        ' · ' +
        photo.recipe.author +
        ' · CC0 1.0\n' +
        photo.recipe.page +
        '\n'
      : '') +
    '\n' +
    credits,
);
copyFileSync(join(input, 'water.dat'), join(output, 'water.dat'));
copyFileSync(join(input, 'sources.json'), join(output, 'sources.json'));
writeFileSync(
  join(output, 'city.json'),
  JSON.stringify(
    {
      format,
      city: city.id,
      name: city.name,
      water: sha(read('water.dat')),
      crs: city.crs,
      centre: city.centre,
      views: mile ? [...views, ...mileViews, ...(district ? districtViews : [])] : views,
      kit: kit && sha(kit),
      surveyMap: surveyData && sha(surveyData),
      districts: district && {
        algorithm: district.algorithm,
        source: district.source,
        observations: district.observations,
        photographs: observations.length + streetSources.length,
        summary: totals(Object.values(records)),
      },
      mile: mile && mileInventory(mile),
      corridorStats,
      photo,
      sources: sha(read('sources.json')),
      credits: sha(readFileSync(join(output, 'credits.txt'))),
      publicLayers,
      revision: sha(manifest),
      pilot,
      grid: city.grid,
      extension: city.northExtension,
      obstacles: district ? [...monument, basin, ...squareObstacles, ...siteObstacles] : monument,
      clearances: routeLimits(compressed<Castle>('castle.dat')),
      portals,
      decks,
      bridges: sha(bridges),
      tiles: records,
      horizon: pilot ? undefined : buildHorizon(output, records),
      streetPlan: pilot ? undefined : await buildStreetPlan(output, records),
      navigation: pilot ? undefined : buildNavigation(output),
    },
    null,
    2,
  ) + '\n',
);
