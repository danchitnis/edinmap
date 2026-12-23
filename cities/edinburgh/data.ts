import { scottGrade } from './survey/scottSite.ts';
import { city } from './index.ts';
import type { Castle } from './castle.ts';
import { crossingAt } from './forth.ts';
import { prepareGrade, type Grade } from './grades.ts';
import { prepareOldTown } from './oldTown.ts';
import { readTile, type BaseTile, type Edge } from '../../shared/tile.ts';
export {
  contains,
  edgePoint,
  markCrossings,
  type Building,
  type Profile,
  type Detail,
  type Street,
  type Tree,
  type Edge,
} from '../../shared/tile.ts';
export type Tile = BaseTile & {
  id?: number; // Set on decode for cells with stacked streets.
  castle?: Castle;
  boardwalk?: Edge[];
  retaining?: Edge[];
  metalWalk?: Edge[];
  g?: number[][]; // Sparse grade runs on disk
  grade?: Grade; // Local corrections to the displayed ground
};
export const { span, tileAt, origin } = city.grid;
export async function decode(response: Response, id?: number) {
  const tile: Tile = await readTile(response, span);
  if (id !== undefined) {
    if (tile.g) prepareGrade(tile, origin(id));
    if (id === 384 && tile.b[1]?.[0] === 78089638 && tile.b[1][5] === 'scott' && !tile.grade)
      tile.grade = scottGrade(tile.b[1][1] / 10);
    prepareOldTown(tile, id);
    // Omit the generic strips sampled from the tops of cables and towers.
    if (id < city.grid.cols * 3 && id % city.grid.cols < 7)
      tile.d = tile.d.filter(([x, z, u, v]) => !crossingAt((x + u) / 20, (z + v) / 20, 3));
  }
  return tile;
}
