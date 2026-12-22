import { castleCell, prepareCastle, type Castle } from './castle.ts';
import { deanCell, prepareDecks, localDecks, type DeanData } from './dean.ts';
import type { Tile, Building } from './data.ts';
import { openModels } from './mesh.ts';
import { Batch } from '../../shared/geometry.ts';
export async function prepareLocal(
  id: number,
  data: Tile,
  signal: AbortSignal,
  missing: string[],
  compressed: <T>(file: string, signal?: AbortSignal) => Promise<T>,
) {
  if (localDecks.has(id)) {
    try {
      prepareDecks(
        data,
        id,
        id === deanCell ? await compressed<DeanData>('dean.dat', signal) : undefined,
      );
    } catch {
      if (signal.aborted) return;
      missing.push('dean.dat');
    }
  }
  if (id === castleCell) {
    try {
      prepareCastle(data, await compressed<Castle>('castle.dat', signal));
    } catch {
      if (signal.aborted) return;
      missing.push('castle.dat');
    }
  }
}
export function landmarkNeeded(data: Tile, b: Building) {
  return b[5] && !(data.castle && (b[5] === 'castle' || b[5] === 'gate'));
}
export function landmarkFallback(b: Building) {
  const name = b[5];
  const m = new Batch();
  if (openModels.includes(name)) {
    const ring = b[6][0]!;
    m.anchor = b[1] / 10;
    const xs = ring.filter((_, i) => i % 2 === 0),
      zs = ring.filter((_, i) => i % 2);
    m.tower(
      (Math.max(...xs) + Math.min(...xs)) / 20,
      m.anchor,
      (Math.max(...zs) + Math.min(...zs)) / 20,
      3,
      0.5,
      name === 'scott' ? 61 : b[2] / 10,
      0x968876,
    );
  }
  return m.finish();
}
