import { fuelObstacles } from './survey/fuel.ts';
import { airportObstacles } from './survey/airside.ts';
import { streetHeight, streetBlocked } from './streetModel.ts';
import { castleBarriers, castleFloor } from './castle.ts';
import { bridgeFloor, bernardCell, stationCell } from './dean.ts';
import { bridgeCell, regent, oldTownFloor, terraceCell, terraceEdges } from './oldTown.ts';
import { origin, span, tileAt, type Tile } from './data.ts';
import { basin } from './survey/gardens.ts';
import { siteObstacles } from './survey/architecture.ts';
import { squareObstacles } from './survey/square.ts';
import { city } from './index.ts';
import { spatialIndex, surfaceHeight } from '../../shared/surface.ts';

export { monument } from './survey/scottSite.ts';
import { monument } from './survey/scottSite.ts';
const landmarks = new Map([['scott', monument]]);
const fixtures = [basin, ...squareObstacles, ...siteObstacles];
export function obstacles(tile: Tile, id = tile.id) {
  return spatialIndex(
    {
      ...tile,
      w: tile.castle ? [...tile.w, ...castleBarriers(tile.castle)] : tile.w,
      d: tile.id === terraceCell ? [...tile.d, ...(tile.boardwalk ?? []), ...terraceEdges] : tile.d,
    },
    landmarks,
    [
      ...fixtures.filter(([x, z]) => tileAt(x / 10, z / 10) === id),
      ...airportObstacles(id),
      ...fuelObstacles(id),
    ],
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
  headroom = 0,
) {
  const y = surfaceAt(cells, x, z, ground, previous, headroom);
  if (y === undefined) return;
  for (const cell of cells.values()) if (streetBlocked(cell.data.streetModel, x, z, y)) return;
  return y;
}
function surfaceAt(
  cells: Map<number, Cell>,
  x: number,
  z: number,
  ground: number | undefined,
  previous?: number,
  headroom = 0,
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
  const road = streetHeight(centre.data.streetModel, x, z) ?? ground;
  const h = surfaceHeight(
    cells.values(),
    centre.data.land,
    span,
    o,
    x,
    z,
    ground,
    previous,
    headroom,
    road,
  );
  if (h === undefined) return;
  return h === ground ? road : h;
}
