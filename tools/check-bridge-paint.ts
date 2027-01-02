// Audit the actual decoded scene, after bespoke structures have replaced
// their raw survey strips. This complements the drive-height audit.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { cityWeb } from './paths.ts';
import { city, streetGroup } from '#city/index.ts';
import { decode, type Street, type Edge } from '#city/data.ts';
import { deanCell, localDecks, prepareDecks, type DeanData } from '#city/dean.ts';
import { spanIndex, fitSpans, spanMeshes, type Span } from '#city/spans.ts';
import { bridgePaint } from '#city/bridgePaint.ts';
import { Batch, deckStyle } from '../shared/geometry.ts';

const read = (name: string) => readFileSync(join(cityWeb, name));
const data = <T>(name: string) => JSON.parse(gunzipSync(read(name)).toString()) as T;
const spans = spanIndex(data<Span[]>('spans.dat'));
const groups = new Map<number, Record<number, Street[]>>();
const totals = { tiles: 0, withSpans: 0, segments: 0, roads: 0, paths: 0, steps: 0, unmatched: 0 };
const unmatched: { id: number; edge: Edge }[] = [];
const errors: string[] = [];

// Point samples independent of the interval splitter. A transverse road
// at the same point is expected and must stay on the ground.
function repeats(e: Edge, ground: Street[]) {
  const [x, z, u, v] = e;
  const dx = u - x,
    dz = v - z,
    len = Math.hypot(dx, dz);
  for (const [kind, , , , rings] of ground) {
    if (kind !== 'road' && kind !== 'centre') continue;
    for (const p of rings)
      for (let i = 2; i < p.length; i += 2) {
        const a = p[i - 2]!,
          b = p[i - 1]!,
          du = p[i]! - a,
          dv = p[i + 1]! - b;
        const n = Math.hypot(du, dv);
        if (!n || Math.abs(dx * du + dz * dv) < 0.97 * len * n) continue;
        for (const t of [0.25, 0.5, 0.75]) {
          const mx = x + t * dx - a,
            mz = z + t * dz - b,
            along = (mx * du + mz * dv) / n;
          if (along > 0 && along < n && Math.abs(mx * dv - mz * du) < n * 2) return true;
        }
      }
  }
  return false;
}

for (let id = 0; id < city.grid.count; id++) {
  totals.tiles++;
  const tile = await decode(new Response(read(id + '.bin')), id);
  if (!tile.d.length) continue;
  const key = streetGroup(id);
  if (!groups.has(key)) groups.set(key, data('streets-' + key + '.dat'));
  tile.s = [...(tile.s ?? []), ...(groups.get(key)![id] ?? [])];
  if (groups.size > 12) groups.clear();
  fitSpans(tile.d, spans, tile.w, tile.grade?.street);
  if (localDecks.has(id))
    prepareDecks(tile, id, id === deanCell ? data<DeanData>('dean.dat') : undefined);
  if (!tile.d.length) continue;
  totals.withSpans++;
  const { ground, decks } = bridgePaint(tile.s, tile.d);
  for (const e of tile.d) {
    if (!e[6]) continue;
    totals.segments++;
    const finish = decks.get(e);
    if (!finish) {
      unmatched.push({ id, edge: e });
      if (e[6] >= 25) errors.push('Unclassified wide deck ' + id + ' ' + e.join());
      continue;
    }
    const kind = finish.street[0];
    if (kind === 'road') totals.roads++;
    else if (kind === 'steps') totals.steps++;
    else totals.paths++;
    if (repeats(e, ground)) errors.push('Repeated lower stroke ' + id + ' ' + e.join());
  }
  const batch = new Batch();
  spanMeshes(batch, tile.d, tile.metalWalk, decks, tile.w);
  const { positions, attributes } = batch.finish();
  if (
    !positions.every(Number.isFinite) ||
    !attributes.every(Number.isFinite) ||
    attributes.some((value, i) => i % 5 === 2 && value === deckStyle)
  )
    errors.push('Invalid or ground-sampling deck in ' + id);
}
totals.unmatched = unmatched.length;
const report = JSON.stringify({ totals, unmatched, errors }, null, 2);
if (process.argv[2]) {
  writeFileSync(process.argv[2], report + '\n');
  console.log(totals, errors);
} else console.log(report);
if (errors.length) process.exitCode = 1;
