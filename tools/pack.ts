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
import { drawCell } from '#city/streets.ts';
import { decode, origin, span, type Street } from '#city/data.ts';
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
import { loadMile } from './mile.ts';
import { loadRelief } from './relief.ts';
import { fittedHeight } from '#city/grades.ts';

const input = join('public', city.webPath),
  cache = process.env.CITY_CACHE ?? '.city-cache';
const output = process.argv[2] ?? '.review/edinburgh';
const pilot = process.argv.includes('--pilot');
const detail = !process.argv.includes('--base');
const mile = detail && !pilot && !process.argv.includes('--no-mile') ? await loadMile() : undefined;
const edges = new Map(Array.from(mile ?? [], ([id, plans]) => [id, plans[0]!.face.edge] as const));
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
  { hash: string; buildings: number; streets: number; ids: string; facades: number[] }
> = {};
// The additive pass reads a matching procedural build. The removal pass
// rebuilds every cell containing relief. Both leave the original intact.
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
  };
  if (
    (detail && !photo) ||
    pilot ||
    previous.pilot ||
    previous.format !== format ||
    previous.city !== city.id ||
    previous.revision !== sha(manifest) ||
    (detail && previous.photo)
  )
    throw Error('Wrong base export');
  for (let id = 0; id < city.grid.count; id++) {
    const entry = previous.tiles[id];
    if (!entry || !Array.isArray(entry.facades)) throw Error('Incomplete base export');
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
const groups = new Map<number, Record<number, Street[]>>();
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
    tile.t = [];
    const group = streetGroup(id);
    if (!groups.has(group)) groups.set(group, compressed('streets-' + group + '.dat'));
    tile.s = [...(tile.s ?? []), ...(groups.get(group)![id] ?? [])];
    fitSpans(tile.d, spans);
    if (localDecks.has(id))
      prepareDecks(tile, id, id === deanCell ? compressed<DeanData>('dean.dat') : undefined);
    if (id === castleCell) prepareCastle(tile, compressed<Castle>('castle.dat'));
    const streets = tile.s;
    const { x, z } = origin(id);
    ctx.setTransform(2, 0, 0, 2, -2 * x, -2 * z);
    ctx.clearRect(x, z, span, span);
    drawCell(ctx as unknown as CanvasRenderingContext2D, streets, x, z, span);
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
    const facades: number[] = [],
      chunks = [vertices(geometry(tile, true, edges))];
    for (const [index, b] of tile.b.entries()) {
      if (b[5] && !(tile.castle && ['castle', 'gate'].includes(b[5]))) chunks.push(landmark(b[5]));
      const plans = mile?.get(b[0]);
      if (plans) {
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
    const meta = Buffer.from(
      JSON.stringify({
        buildings: tile.b.filter((b) => b[5] !== 'scott').map((b) => b[6]),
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
      buildings: tile.b.length,
      streets: streets.length,
      ids: sha(Buffer.from(JSON.stringify([tile.b.map((b) => b[0]), streets]))),
      facades,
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
const credits = readFileSync(join(input, '../credits.txt'), 'utf8');
writeFileSync(
  join(output, 'credits.txt'),
  'Edinmap offline edition · derived database under ODbL 1.0\nWeb paths below refer to the accompanying web-v1 database archive.\nNo live imagery, tree layer or photographs are included in this edition.\n' +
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
      views: mile ? [...views, ...mileViews] : views,
      mile: mile && mileInventory(mile),
      photo,
      sources: sha(read('sources.json')),
      credits: sha(readFileSync(join(output, 'credits.txt'))),
      revision: sha(manifest),
      pilot,
      grid: city.grid,
      extension: city.northExtension,
      obstacles: monument,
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
