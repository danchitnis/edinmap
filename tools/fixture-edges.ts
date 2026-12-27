// Final pass against the viewer's joined surfaces. A horizontal council
// position alone cannot tell a bridge deck from the street beneath it.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { decode } from '#city/data.ts';
import { localDecks } from '#city/dean.ts';
import { city, streetGroupCount } from '#city/index.ts';
import { loadSections, surfaceAt, type StreetGroup } from '#city/streetModel.ts';

const stage = process.argv[2]!;
const root = join(stage, 'public/city/v1');
const read = (file: string) => readFileSync(join(root, file));
const manifest = JSON.parse(read('manifest.json').toString()) as Record<string, string>;
const report = join(stage, 'fixture-report.json');
const summary = JSON.parse(readFileSync(report, 'utf8')) as {
  placements: [number, string, string, number, number, number | null, number?][];
  edges?: Record<string, number>;
};
if (summary.edges) throw Error('Already checked street fixtures');
const sources = new Map(summary.placements.map((row) => [row[0], row]));
const directions = Array.from(
  { length: 32 },
  (_, i) => [Math.sin((i * Math.PI) / 16), Math.cos((i * Math.PI) / 16)] as const,
);
const counts = { columns: 0, bins: 0, deckCorrections: 0, unresolved: 0 };
for (let n = 0; n < streetGroupCount; n++) {
  const file = 'streets-' + n + '.dat';
  const group = JSON.parse(gunzipSync(read(file)).toString()) as StreetGroup;
  if (!group.fixtures) throw Error('Missing council fitting pass');
  let changed = false;
  for (const [owner, rows] of Object.entries(group.fixtures)) {
    const id = Number(owner);
    const tile = await decode(new Response(read(id + '.bin')), id);
    const model = await loadSections(
      tile.sections ?? [],
      async (f) => Uint8Array.from(read(f)).buffer,
    );
    // Only the walkable triangles are needed for this check.
    model.objects = [];
    group.fixtures[id] = rows.filter((row) => {
      const [key, kind, x, z, , , , height] = row;
      const observation = sources.get(key)!;
      const lamp = kind === 'street_lamp';
      const radius = lamp ? 0.15 : 0.27;
      const reject = () => {
        observation.splice(5, 2, null);
        counts.unresolved++;
        changed = true;
        return false;
      };
      for (const deck of localDecks.get(id) ?? []) {
        const [s, t] = deck.local(x, z);
        if (
          s < 0 ||
          s > deck.length ||
          Math.abs(t) > deck.half ||
          Math.abs(deck.level(s) - height) > 1.5
        )
          continue;
        const inset = lamp ? 0.25 : 0.39;
        const side = t < 0 ? -1 : 1;
        const [u, y, v] = deck.point(s, side * (deck.road + inset), deck.level(s) + 0.12);
        // Don't drag a lower street observation across several traffic lanes.
        if (Math.hypot(u - observation[3], v - observation[4]) > (lamp ? 2.5 : 4)) return reject();
        const [cx, , cz] = deck.point(s, 0, 0);
        row[2] = observation[5] = u;
        row[3] = observation[6] = v;
        row[4] = Math.atan2(u - cx, cz - v);
        row[7] = y;
        row[8] = 1.05;
        changed = true;
        counts.deckCorrections++;
        break;
      }
      const at = (dx: number, dz: number) => surfaceAt(model, row[2] + dx, row[3] + dz)?.kind;
      const traffic = (k: number | undefined) => k === 1 || k === 5;
      if (traffic(at(0, 0)) || directions.some(([a, b]) => traffic(at(a * radius, b * radius))))
        return reject();
      // Tolerate paint rounding, but never accept an interior seam of a
      // continuous footway as an edge. Probe both sides of the base.
      if (
        at(0, 0) === 2 &&
        [radius + 0.07, radius + 0.18, radius + 0.29].every((d) =>
          directions.every(([a, b]) => at(a * d, b * d) === 2),
        )
      )
        return reject();
      if (city.grid.tileAt(row[2], row[3]) !== id) throw Error('Fixture outside owner cell');
      if (lamp) counts.columns++;
      else counts.bins++;
      return true;
    });
  }
  if (changed) {
    const data = gzipSync(JSON.stringify(group));
    writeFileSync(join(root, file), data);
    manifest[file] = createHash('sha256').update(data).digest('hex');
  }
}
summary.edges = counts;
writeFileSync(report, JSON.stringify(summary));
writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest));
console.log(counts);
