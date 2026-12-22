import { castleBarriers, castleFloor } from './castle.ts';
import { bridgeFloor, bernardCell, stationCell } from './dean.ts';
import { bridgeCell, regent, oldTownFloor, terraceCell, terraceEdges } from './oldTown.ts';
import { origin, span, tileAt, type Tile } from './data.ts';
import { city } from './index.ts';
import { spatialIndex, surfaceHeight } from '../../shared/surface.ts';

export const monument: [number, number, number][] = [[30858, -14022, 21]];
for (const i of [-1, 1])
  for (const j of [-1, 1])
    monument.push([30858 + i * 50 + j * 12.5, -14022 + j * 50 - i * 12.5, 30]);
const landmarks = new Map([['scott', monument]]);
export function obstacles(tile: Tile) {
  return spatialIndex(
    {
      ...tile,
      w: tile.castle ? [...tile.w, ...castleBarriers(tile.castle)] : tile.w,
      d: tile.id === terraceCell ? [...tile.d, ...(tile.boardwalk ?? []), ...terraceEdges] : tile.d,
    },
    landmarks,
  );
}
export type Cell = { data: Tile; near: ReturnType<typeof obstacles> };
// Resolve crossings on the level approached by the walker, never the top of a tree.
export function floorAt(
  cells: Map<number, Cell>,
  x: number,
  z: number,
  ground: number | undefined,
  previous?: number,
) {
  const id = tileAt(x, z),
    centre = cells.get(id);
  if (!centre || ground === undefined || ground < -100) return;
  if (centre.data.castle) {
    const level = castleFloor(centre.data.castle, x, z);
    if (level !== undefined) return level;
  }
  // The last four metres of St Bernard's lie across the cell boundary.
  const deckId =
    id === bernardCell - city.grid.cols ? cells.get(bernardCell)?.data.id : centre.data.id;
  if (deckId !== undefined) {
    const y =
      bridgeFloor(deckId, x, z, previous) ??
      (deckId === stationCell ? oldTownFloor(x, z, previous, [regent]) : undefined);
    if (y !== undefined) return y;
  }
  if (cells.get(bridgeCell)?.data.id === bridgeCell) {
    const street = oldTownFloor(x, z, previous);
    if (street !== undefined) return street;
  }
  const o = origin(id);
  return surfaceHeight(cells.values(), centre.data.land, span, o, x, z, ground, previous);
}
