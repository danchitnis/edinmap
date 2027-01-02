import { cityPython } from './paths.ts';
import { joinery } from '#city/survey/joinery.ts';
import { observations, PhotoIndex, type Evidence } from '#city/survey/index.ts';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { city } from '#city/index.ts';
import { tileAt, decode, type Building } from '#city/data.ts';
import { centre, Colours } from '#city/districts.ts';
import { catalogue, model } from '#city/kit.ts';
import { type Fixture, type Instance } from '#city/streetscape.ts';
import { vertices } from '../shared/vertices.ts';

export function buildKit() {
  const pieces = catalogue.map((name) => {
    const data = vertices(model(name)),
      count = Buffer.alloc(4);
    count.writeUInt32LE(data.length);
    return Buffer.concat([count, data]);
  });
  return gzipSync(Buffer.concat([Buffer.from('KIT1'), ...pieces]));
}
const photos = new Map(observations.map((p) => [p.id, p]));
export function openingDesign(b: Building, e?: Evidence) {
  if (!e) return 0;
  const [x, z] = centre(b);
  return joinery(
    e,
    e.refs.map((id) => {
      const p = photos.get(id)!;
      return Math.hypot(x - p.x, z - p.z);
    }),
  );
}
export async function districtColours() {
  const survey = new PhotoIndex();
  const colours = new Colours(survey);
  for (let i = 0; i < city.grid.count; i++) {
    const tile = await decode(
      new Response(readFileSync(join('public', city.webPath, i + '.bin'))),
      i,
    );
    tile.b.forEach((b, j) => colours.add(b, tile.f?.[j], i, j));
  }
  survey.housing.fit();
  return colours;
}
export async function districtInputs(osm: string) {
  const path = process.env.CITY_FURNITURE;
  const bytes = path
    ? readFileSync(path)
    : execFileSync(
        cityPython,
        [fileURLToPath(import.meta.resolve('#city/pipeline/furniture.py'))],
        { maxBuffer: 32 << 20 },
      );
  const data = JSON.parse(bytes.toString()) as { osm: string; points: Fixture[] };
  if (data.osm !== osm || !data.points.length) throw Error('Incorrect furniture extract');
  const fixtures = new Map<number, Fixture[]>();
  for (const point of data.points) {
    const [x, z, kind, source] = point,
      id = tileAt(x / 10, z / 10);
    if (
      id < 0 ||
      ![x, z, source].every(Number.isSafeInteger) ||
      !['lamp', 'post', 'bin', 'rack', 'cabinet', 'bench', 'bollard'].includes(kind)
    )
      throw Error('Invalid fixture');
    const group = fixtures.get(id) ?? [];
    group.push(point);
    fixtures.set(id, group);
  }
  const colours = await districtColours();
  const algorithm = createHash('sha256');
  for (const file of [
    '../cities/edinburgh/districts.ts',
    '../cities/edinburgh/survey/index.ts',
    '../cities/edinburgh/survey/register.ts',
    '../cities/edinburgh/survey/joinery.ts',
    '../cities/edinburgh/survey/openings.json',
    '../cities/edinburgh/survey/housing.ts',
    '../cities/edinburgh/survey/landmarks.ts',
    '../cities/edinburgh/survey/shore.ts',
    '../cities/edinburgh/spans.ts',
    '../cities/edinburgh/bridgePaint.ts',
    '../cities/edinburgh/bridgeEdges.ts',
    '../cities/edinburgh/survey/deckLandings.json',
    '../cities/edinburgh/survey/proposedSpans.json',
    '../cities/edinburgh/crown.ts',
    '../cities/edinburgh/survey/streets.ts',
    '../cities/edinburgh/survey/streets.json',
    '../cities/edinburgh/survey/campus.ts',
    '../cities/edinburgh/access.ts',
    '../cities/edinburgh/survey/access.json',
    '../cities/edinburgh/data.ts',
    '../cities/edinburgh/underpasses.ts',
    '../cities/edinburgh/survey/underpasses.json',
    '../cities/edinburgh/dean.ts',
    '../cities/edinburgh/deanMesh.ts',
    '../cities/edinburgh/track.ts',
    '../cities/edinburgh/survey/architecture.ts',
    '../cities/edinburgh/survey/campus.json',
    '../cities/edinburgh/survey/studySites.ts',
    '../cities/edinburgh/survey/royal.ts',
    '../cities/edinburgh/survey/scott.ts',
    '../cities/edinburgh/survey/scottSite.ts',
    '../cities/edinburgh/survey/newtown.ts',
    '../cities/edinburgh/survey/airport.ts',
    '../cities/edinburgh/survey/airside.ts',
    '../cities/edinburgh/survey/aircraft.ts',
    '../cities/edinburgh/survey/forecourt.ts',
    '../cities/edinburgh/survey/blenderMeshes.ts',
    '../cities/edinburgh/survey/kings.json',
    '../cities/edinburgh/survey/quarter.ts',
    '../cities/edinburgh/survey/quarter.json',
    '../cities/edinburgh/survey/quarterGround.ts',
    '../cities/edinburgh/survey/fuel.ts',
    '../cities/edinburgh/survey/fuel.json',
    '../cities/edinburgh/survey/airfieldLights.json',
    '../cities/edinburgh/survey/inveresk.ts',
    '../cities/edinburgh/survey/conference.ts',
    '../cities/edinburgh/survey/muirhouse.ts',
    '../cities/edinburgh/survey/airfield.json',
    '../cities/edinburgh/survey/square.ts',
    '../cities/edinburgh/survey/frame.ts',
    '../cities/edinburgh/survey/libraries.ts',
    '../cities/edinburgh/survey/gardens.ts',
    '../cities/edinburgh/survey/galleries.ts',
    '../cities/edinburgh/survey/studies.json',
    '../cities/edinburgh/survey/observations.json',
    '../shared/photometry.ts',
    '../cities/edinburgh/streetscape.ts',
    '../cities/edinburgh/oldTown.ts',
    '../cities/edinburgh/streets.ts',
    '../cities/edinburgh/streetModel.ts',
    '../cities/edinburgh/kit.ts',
    '../cities/edinburgh/mesh.ts',
    '../shared/spatial.ts',
    './pack.ts',
    './districts.ts',
  ])
    algorithm.update(readFileSync(new URL(file, import.meta.url)));
  return {
    algorithm: algorithm.digest('hex'),
    colours,
    fixtures,
    observations: data.points.length,
    source: createHash('sha256').update(bytes).digest('hex'),
  };
}
export type Summary = {
  families: Record<string, number>;
  colours: Record<string, number>;
  items: Record<string, number>;
};
export const emptySummary = (): Summary => ({ families: {}, colours: {}, items: {} });
export function count(t: Record<string, number>, key: string, n = 1) {
  t[key] = (t[key] ?? 0) + n;
}
export function tally(items: Instance[]) {
  const totals: Record<string, number> = {};
  for (const row of items) {
    const name = catalogue[row[0]];
    if (
      !name ||
      row.length !== 8 ||
      !row.every(Number.isFinite) ||
      row.slice(5).some((n) => n <= 0)
    )
      throw Error('Invalid instance ' + row);
    count(totals, name);
  }
  return totals;
}
export function checkKit(bytes: Buffer) {
  if (!gunzipSync(bytes, { maxOutputLength: 8 << 20 }).equals(gunzipSync(buildKit())))
    throw Error('Unmatched model library');
}
export function totals(entries: { summary?: Summary }[]) {
  const result = emptySummary();
  for (const { summary } of entries) {
    if (!summary) throw Error('Missing cell detail report');
    for (const category of ['families', 'colours', 'items'] as const)
      for (const [key, n] of Object.entries(summary[category])) count(result[category], key, n);
  }
  return result;
}
