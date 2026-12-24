// Measure the compiled public survey against the complete city grid.
// Output is aggregate only. Camera proximity does not imply a façade match.
import { desktopPack } from './paths.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { city } from '#city/index.ts';
import { centre } from '#city/districts.ts';
import { decode, origin, span } from '#city/data.ts';
import { insideBypass } from '#city/survey/bypass.ts';

type Point = readonly [number, number];
type Photo = { camera?: Point };
type Tile = { buildings: number; streets: number };
function load(folder: string) {
  const manifest = JSON.parse(readFileSync(join(folder, 'city.json'), 'utf8')) as {
    city: string;
    surveyMap: string;
    tiles: Record<string, Tile>;
  };
  const bytes = readFileSync(join(folder, 'survey.bin'));
  assert.equal(manifest.city, city.id);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.surveyMap);
  const { photos } = JSON.parse(gunzipSync(bytes).toString()) as { photos: Photo[] };
  const cameras = photos.flatMap((p) => (p.camera ? [p.camera] : []));
  assert.ok(cameras.length && cameras.every(([x, z]) => city.grid.tileAt(x, z) >= 0));
  assert.equal(Object.keys(manifest.tiles).length, city.grid.count);
  const rows: { cell: number; buildings: number; streets: number; metres: number }[] = [];
  const range = ([x, z]: Point) => {
    let nearest = Infinity;
    for (const c of cameras) {
      const dx = x - c[0],
        dz = z - c[1];
      nearest = Math.min(nearest, dx * dx + dz * dz);
    }
    return Math.sqrt(nearest);
  };
  const distances: number[] = [];
  const inner: number[] = [];
  const positions = new Set(cameras.filter(insideBypass).map(([x, z]) => [x, z].join(',')));
  return {
    folder,
    photos: photos.length,
    cameras: cameras.length,
    tiles: manifest.tiles,
    rows,
    range,
    distances,
    inner,
    distinctInside: positions.size,
  };
}
function proximity(distances: number[]) {
  const ordered = distances.toSorted((a, b) => a - b);
  const percentile = (p: number) => Math.round(ordered[Math.ceil(ordered.length * p) - 1]!);
  return {
    ...summary(distances),
    within100: distances.filter((d) => d <= 100).length,
    within150: distances.filter((d) => d <= 150).length,
    within250: distances.filter((d) => d <= 250).length,
    median: percentile(0.5),
    p90: percentile(0.9),
  };
}
function summary(distances: number[]) {
  return {
    total: distances.length,
    within500: distances.filter((d) => d <= 500).length,
    within1000: distances.filter((d) => d <= 1000).length,
    furthest: Math.ceil(distances.reduce((a, b) => Math.max(a, b), 0)),
  };
}
const packs = (process.argv.length > 2 ? process.argv.slice(2) : [desktopPack]).map(load);
for (let cell = 0; cell < city.grid.count; cell++) {
  const data = await decode(
    new Response(readFileSync(join('public', city.webPath, cell + '.bin'))),
    cell,
  );
  const points = data.b.map(centre);
  const inside = points.map(insideBypass);
  const { x, z } = origin(cell);
  for (const p of packs) {
    const { buildings, streets } = p.tiles[cell]!;
    assert.equal(buildings, points.length);
    for (const [i, pt] of points.entries()) {
      const distance = p.range(pt);
      p.distances.push(distance);
      if (inside[i]) p.inner.push(distance);
    }
    p.rows.push({ cell, buildings, streets, metres: p.range([x + span / 2, z + span / 2]) });
  }
}
for (const { folder, photos, cameras, distances, rows, inner, distinctInside } of packs) {
  const built = rows.filter((t) => t.buildings);
  console.log(
    JSON.stringify({
      folder,
      photos,
      cameras,
      buildings: summary(distances),
      bypass: { distinctCameras: distinctInside, buildings: proximity(inner) },
      all: summary(rows.map((t) => t.metres)),
      mapped: summary(rows.filter((t) => t.buildings || t.streets).map((t) => t.metres)),
      built: summary(built.map((t) => t.metres)),
      gaps: built.filter((t) => t.metres > 1000).map((t) => t.cell),
    }),
  );
}
