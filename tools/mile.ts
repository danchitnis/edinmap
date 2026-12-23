import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { city } from '#city/index.ts';
import { decode, type Tile } from '#city/data.ts';
import { mileCells, planMile } from '#city/mile/index.ts';

export async function loadCorridor() {
  const tiles = new Map<number, Tile>();
  for (const id of mileCells)
    tiles.set(
      id,
      await decode(new Response(readFileSync(join('public', city.webPath, id + '.bin'))), id),
    );
  return tiles;
}
export async function loadMile() {
  return planMile(await loadCorridor());
}
