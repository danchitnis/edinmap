// Export the fitted city shells to Blender in cell order. Keep survey references,
// street addresses, source IDs and matching decisions out of the runtime asset.
import { openSync, writeSync, closeSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { districtColours, openingDesign } from './districts.ts';
import { city } from '#city/index.ts';
import { decode } from '#city/data.ts';
import { webBuilding } from '#city/rendering.ts';
import { building } from '#city/mesh.ts';
import { Batch } from '../shared/geometry.ts';
import type { Frontage } from '#city/frontages.ts';
const output = openSync(process.argv[2]!, 'wx');
const colours = await districtColours();
const studies: Record<string, number> = {};
const counts: Record<string, number> = {};
const families: Record<string, number> = {};
let parts = 0;
try {
  for (let cell = 0; cell < city.grid.count; cell++) {
    const tile = await decode(
      new Response(readFileSync(join('public', city.webPath, cell + '.bin'))),
      cell,
    );
    const custom = webBuilding(cell);
    const records: Record<number, Frontage> = {};
    const triangles: number[] = [];
    for (const [part, b] of tile.b.entries()) {
      const info = tile.f?.[part];
      const skin = colours.describe(b, info, cell, part);
      if (!skin) continue;
      const m = new Batch();
      if (custom(m, b, info, part)) continue;
      const { color, roof, trim, style, evidence: e, family } = skin;
      const edges: number[] = [];
      building(m, b, tile.p, false, info, tile.grade, undefined, {
        ...skin,
        edge(i, _base, _eave, rows, bays) {
          edges[i] = rows * 65536 + bays;
        },
      });
      const { positions: p, attributes: a } = m.finish();
      if (!p.length) continue;
      const design = openingDesign(b, e);
      const tally = (key: string) => {
        studies[key] = (studies[key] ?? 0) + 1;
      };
      if (design % 10 && design % 10 !== 9)
        tally(e?.kind === 'observed' ? 'directWindow' : 'localWindow');
      if (e?.entrance || design >= 10 || design === 9)
        tally(e?.kind === 'observed' ? 'directDoor' : 'localDoor');
      const flags =
        (e?.housing?.base ? 1 : 0) | (e?.housing?.coping === 'red' ? 2 : 0) | (design << 2);
      const row: Frontage = [style, color, roof, trim, edges, flags];
      if (e?.edge !== undefined && (design || e.entrance || e.feature === 'shop'))
        row[6] = [
          e.edge,
          e.entrance?.bay ?? -1,
          e.entrance?.paint ?? 0,
          Number(e.feature === 'shop'),
        ];
      records[part] = row;
      counts[skin.source] = (counts[skin.source] ?? 0) + 1;
      families[family] = (families[family] ?? 0) + 1;
      parts++;
      for (let i = 0, j = 0; i < p.length; i += 9, j += 15) {
        // Remove the underground skirt in the editable scene only.
        for (let k = i; k < i + 9; k += 3)
          triangles.push(p[k]!, Math.max(p[k + 1]!, b[1] / 10 - 0.6), p[k + 2]!);
        triangles.push(
          part,
          Math.ceil(a[j + 2]!),
          a[j + 1]!,
          a[j + 3]!,
          a[j + 4]!,
          a[j + 8]!,
          a[j + 9]!,
          a[j + 13]!,
          a[j + 14]!,
        );
      }
    }
    const json = Buffer.from(JSON.stringify(records));
    const header = Buffer.alloc(8);
    header.writeUInt32LE(json.length);
    header.writeUInt32LE(triangles.length / 18, 4);
    writeSync(output, header);
    writeSync(output, json);
    writeSync(output, new Float32Array(triangles));
  }
  console.log({ parts, counts, families, studies });
} finally {
  closeSync(output);
}
