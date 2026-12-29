// Final pass against the viewer's joined surfaces. A horizontal council
// position alone cannot tell a bridge deck from the street beneath it.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Triangle, Vector3 } from 'three';
import { Batch } from '../shared/geometry.ts';
import { decode, edgePoint, type Tile, type Street, type Tree } from '#city/data.ts';
import { building } from '#city/mesh.ts';
import { localDecks } from '#city/dean.ts';
import { city, streetGroup, streetGroupCount } from '#city/index.ts';
import {
  loadSections,
  streetHeight,
  surfaceAt,
  trafficPaint,
  type StreetGroup,
} from '#city/streetModel.ts';

const stage = process.argv[2]!;
const root = join(stage, 'public/city/v1');
const read = (file: string) => readFileSync(join(root, file));
const manifest = JSON.parse(read('manifest.json').toString()) as Record<string, string>;
const report = join(stage, 'fixture-report.json');
const summary = JSON.parse(readFileSync(report, 'utf8')) as {
  source: { file: string; count: number; source: string; name: string };
  placements: [number, string, string, number, number, number | null, number?, string?][];
  edges?: Record<string, number>;
};
const audit = process.argv.includes('--audit');
if (summary.edges && !audit) throw Error('Already checked street fixtures');
// Roof profiles and passages can remove masonry even on a valid footprint.
// Check the plate against the same facade triangles used by both viewers.
function supportsPlate(tile: Tile, plate: Vector3) {
  const { x, z } = plate;
  for (const [i, b] of tile.b.entries()) {
    const ring = b[6][0]!;
    for (let j = 0; j < ring.length; j += 2) {
      const k = (j + 2) % ring.length;
      if (
        edgePoint([ring[j]!, ring[j + 1]!, ring[k]!, ring[k + 1]!, 0, 0], x * 10, z * 10).dist > 1
      )
        continue;
      const mesh = new Batch();
      building(mesh, b, tile.p, true, tile.f?.[i], tile.grade);
      const { positions } = mesh.finish();
      const face = new Triangle(),
        hit = new Vector3();
      for (let n = 0; n < positions.length; n += 9) {
        face.a.fromArray(positions, n);
        face.b.fromArray(positions, n + 3);
        face.c.fromArray(positions, n + 6);
        if (face.closestPointToPoint(plate, hit).distanceTo(plate) <= 0.07) return true;
      }
      break;
    }
  }
  return false;
}

// Limit the paint probes to streets near this footprint, in decimetres.
function paintIndex(streets: Street[]) {
  const grid = new Map<number, Street[]>();
  const cell = (x: number) => Math.floor(x / 160);
  for (const street of streets) {
    const [kind, , width, , rings] = street;
    if (!['carriageway', 'pavement', 'verge', 'road', 'cycle_track', 'cycle_lane'].includes(kind))
      continue;
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (const ring of rings)
      for (let j = 0; j < ring.length; j += 2) {
        left = Math.min(left, ring[j]!);
        right = Math.max(right, ring[j]!);
        top = Math.min(top, ring[j + 1]!);
        bottom = Math.max(bottom, ring[j + 1]!);
      }
    const margin = width / 2 + 10;
    for (let u = cell(left - margin); u <= cell(right + margin); u++)
      for (let v = cell(top - margin); v <= cell(bottom + margin); v++) {
        const key = u + 4096 * v;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key)!.push(street);
      }
  }
  return (x: number, z: number) => grid.get(cell(x * 10) + 4096 * cell(z * 10));
}
// Retain the original council anchor even for inferred brackets and
// unresolved sites. Coincident observations share the first council ID.
const { source, placements } = summary;
if (source.name !== 'Lighting columns' || source.source !== 'City of Edinburgh Council')
  throw Error('Expected the council lighting inventory');
const observations = JSON.parse(gunzipSync(read(source.file)).toString()) as [
  number,
  number,
  string,
  string,
  unknown,
  string,
][];
const sources = new Map(placements.map((row) => [row[1] + '/' + row[0], row]));
const locations = new Set<string>();
const expected = new Set<number>();
for (const [x, z, , , , key] of observations) {
  const site = x + '/' + z;
  if (locations.has(site)) continue;
  locations.add(site);
  const entry = sources.get('street_lamp/' + key);
  if (!entry || entry[3] !== x || entry[4] !== z)
    throw Error('Missing or displaced council observation ' + key);
  if (entry[5] !== null) expected.add(Number(key));
}
if (
  observations.length !== source.count ||
  locations.size !== placements.filter((row) => row[1] === 'street_lamp').length
)
  throw Error('Lighting inventory count mismatch');
const directions = Array.from(
  { length: 32 },
  (_, i) => [Math.sin((i * Math.PI) / 16), Math.cos((i * Math.PI) / 16)] as const,
);
const counts = {
  cells: 0,
  trees: 0,
  hidden: 0,
  treeConflicts: 0,
  columns: 0,
  near: 0,
  wall: 0,
  bins: 0,
  deckCorrections: 0,
  unresolved: 0,
};
const extraTrees: number[][] = [];
for (let n = 0; n < streetGroupCount; n++) {
  const file = 'streets-' + n + '.dat';
  const group = JSON.parse(gunzipSync(read(file)).toString()) as StreetGroup;
  if (!group.fixtures) throw Error('Missing council fitting pass');
  let changed = false;
  for (let id = 0; id < city.grid.count; id++) {
    if (streetGroup(id) !== n) continue;
    counts.cells++;
    const rows = group.fixtures[id] ?? [];
    const tile = await decode(new Response(read(id + '.bin')), id);
    const model = await loadSections(
      tile.sections ?? [],
      async (f) => Uint8Array.from(read(f)).buffer,
    );
    // Only the walkable triangles are needed for this check.
    model.objects = [];
    const nearby = paintIndex([...(tile.s ?? []), ...(group[id] ?? [])]);
    function blocked(x: number, z: number, radius: number) {
      const streets = nearby(x, z);
      const hit = (u: number, v: number) => {
        const face = surfaceAt(model, u, v);
        return face
          ? face.kind === 1 || face.kind === 5
          : streets && trafficPaint(streets, u * 10, v * 10);
      };
      return hit(x, z) || directions.some(([a, b]) => hit(x + a * radius, z + b * radius));
    }
    const conflicts: number[] = [];
    for (const [index, tree] of tile.t.entries()) {
      counts.trees++;
      if (tree[9] === 0) {
        counts.hidden++;
        continue;
      }
      const [a, b, y, h] = tree;
      const x = a / 10,
        z = b / 10,
        radius = Math.min(0.53, h * 0.0021) + 0.3;
      const deckHit = localDecks.get(id)?.some((deck) => {
        const [s, t] = deck.local(x, z);
        return (
          s >= 0 &&
          s <= deck.length &&
          Math.abs(t) <= deck.road + radius &&
          y / 10 <= deck.level(s) + 0.5 &&
          (y + h) / 10 >= deck.level(s)
        );
      });
      if (deckHit || blocked(x, z, radius)) {
        counts.treeConflicts++;
        conflicts.push(index);
        extraTrees.push([id, index, tree[8], x, z]);
      }
    }
    if (!audit && conflicts.length) {
      const file = id + '.bin',
        raw = gunzipSync(read(file)),
        end = 4 + raw.readUInt32LE();
      const meta = JSON.parse(raw.toString('utf8', 4, end)) as { t: Tree[] };
      for (const index of conflicts) meta.t[index]![9] = 0;
      const header = Buffer.from(JSON.stringify(meta));
      const size = Buffer.alloc(4);
      size.writeUInt32LE(header.length);
      const buf = gzipSync(Buffer.concat([size, header, raw.subarray(end)]));
      writeFileSync(join(root, file), buf);
      manifest[file] = createHash('sha256').update(buf).digest('hex');
    }
    if (!rows.length) continue;
    const unsupported = new Set<number>();
    for (const row of rows) {
      if (row[9] !== 'wall') continue;
      const x = row[2],
        z = row[3];
      const plate = new Vector3(x, (streetHeight(model, x, z) ?? row[7]) + 5.25, z);
      if (supportsPlate(tile, plate)) continue;
      // Buildings are stored in the tile containing their centre.
      unsupported.add(row[0]);
      const { cols, count } = city.grid;
      for (const delta of [-1, 1, -cols, cols, -cols - 1, -cols + 1, cols - 1, cols + 1]) {
        const j = id + delta;
        if (j < 0 || j >= count || Math.abs((j % cols) - (id % cols)) > 1) continue;
        if (supportsPlate(await decode(new Response(read(j + '.bin')), j), plate)) {
          unsupported.delete(row[0]);
          break;
        }
      }
    }
    group.fixtures[id] = rows.filter((row) => {
      const [key, kind, x, z, , solid, , height, , support] = row;
      const observation = sources.get(kind + '/' + key);
      if (kind === 'street_lamp' && !expected.delete(key))
        throw Error('Duplicate or unknown council lamp ' + key);
      if (
        !observation ||
        observation[5] !== x ||
        observation[6] !== z ||
        Math.hypot(x - observation[3], z - observation[4]) >
          (kind === 'street_lamp' ? 5.501 : 4.001)
      )
        throw Error('Fixture detached from survey ' + key);
      const lamp = kind === 'street_lamp';
      const radius = lamp ? 0.15 : 0.27;
      const reject = () => {
        observation.splice(5, observation.length - 5, null);
        counts.unresolved++;
        changed = true;
        return false;
      };
      if (unsupported.has(key)) return reject();
      for (const deck of localDecks.get(id) ?? []) {
        const [s, t] = deck.local(x, z);
        if (
          s < 0 ||
          s > deck.length ||
          Math.abs(t) > deck.half ||
          Math.abs(deck.level(s) - height) > 1.5
        )
          continue;
        if (support === 'wall') return reject();
        const offset = lamp ? deck.half - 0.32 : deck.road + 0.39;
        if (lamp && offset - deck.road < 0.8) return reject();
        const side = t < 0 ? -1 : 1;
        const [u, y, v] = deck.point(s, side * offset, deck.level(s) + 0.12);
        // Don't drag a lower street observation across several traffic lanes.
        if (Math.hypot(u - observation[3], v - observation[4]) > (lamp ? 5.5 : 4)) return reject();
        if (audit) {
          if (Math.hypot(x - u, z - v) > 0.01) return reject();
          break;
        }
        const [cx, , cz] = deck.point(s, 0, 0);
        row[2] = observation[5] = u;
        row[3] = observation[6] = v;
        row[4] = Math.atan2(u - cx, cz - v);
        row[7] = y;
        row[8] = 1.05;
        row.length = 9;
        observation[7] = 'bridge';
        changed = true;
        counts.deckCorrections++;
        break;
      }
      const at = (dx: number, dz: number) => surfaceAt(model, row[2] + dx, row[3] + dz)?.kind;
      const wall = row[9] === 'wall';
      const near = row[9] === 'near';
      if (wall && (solid || !lamp || observation[7] !== 'wall'))
        throw Error('Invalid wall bracket ' + key);
      if (near && (!lamp || observation[7] !== 'near')) throw Error('Invalid near edge ' + key);
      if (!wall && blocked(row[2], row[3], near ? 0.37 : lamp ? 0.8 : radius)) return reject();
      // Tolerate paint rounding, but never accept an interior seam of a
      // continuous footway as an edge. Probe both sides of the base.
      if (
        !wall &&
        at(0, 0) === 2 &&
        [radius + 0.07, radius + 0.18, radius + 0.29].every((d) =>
          directions.every(([a, b]) => at(a * d, b * d) === 2),
        )
      )
        return reject();
      if (city.grid.tileAt(row[2], row[3]) !== id) throw Error('Fixture outside owner cell');
      if (wall) counts.wall++;
      if (near) counts.near++;
      if (lamp) counts.columns++;
      else counts.bins++;
      return true;
    });
  }
  if (changed && !audit) {
    const data = gzipSync(JSON.stringify(group));
    writeFileSync(join(root, file), data);
    manifest[file] = createHash('sha256').update(data).digest('hex');
  }
}
if (expected.size) throw Error('Missing fitted council lamps ' + expected.size);
console.log(counts);
if (audit) {
  if (counts.unresolved || counts.treeConflicts)
    throw Error('Unresolved street clearance conflicts');
} else {
  summary.edges = counts;
  writeFileSync(join(stage, 'tree-edge-conflicts.json'), JSON.stringify(extraTrees));
  writeFileSync(report, JSON.stringify(summary));
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest));
}
