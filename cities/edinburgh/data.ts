import { prepareShore } from './survey/shore.ts';
import { validateStreets, type Section, type StreetModel } from './streetModel.ts';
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
  power?: StreetModel;
  sections?: Section[];
  streetModel?: StreetModel;
  id?: number; // Set on decode for cells with stacked streets.
  castle?: Castle;
  boardwalk?: Edge[];
  retaining?: Edge[];
  metalWalk?: Edge[];
  g?: number[][]; // Sparse grade runs on disk
  streetGround?: [number, number][]; // Local 50 cm sample index and replacement metres
  grade?: Grade; // Local corrections to the displayed ground
};
export const { span, tileAt, origin } = city.grid;
export async function decode(response: Response, id?: number) {
  const tile: Tile = await readTile(response, span);
  if (
    tile.sections &&
    (tile.streetModel ||
      tile.sections.length > 25 ||
      tile.sections.some(
        ([n, sha]) =>
          !Number.isInteger(n) ||
          n < 0 ||
          n >= 24000 ||
          (id !== undefined && Math.floor(n / 25) !== id) ||
          !/^[0-9a-f]{64}$/.test(sha),
      ))
  )
    throw Error('Invalid street section');
  if (tile.power) tile.streetModel = tile.power;
  if (tile.streetModel) validateStreets(tile.streetModel);
  if (id !== undefined) {
    if (tile.g) prepareGrade(tile, origin(id));
    if (id === 384 && tile.b[1]?.[0] === 78089638 && tile.b[1][5] === 'scott' && !tile.grade)
      tile.grade = scottGrade(tile.b[1][1] / 10);
    prepareOldTown(tile, id);
    if (tile.streetGround) {
      const grid: Grade = (tile.grade ??= { ...origin(id), nodes: new Int32Array(0) });
      const width = span * 2;
      if (
        tile.streetGround.some(
          ([k, y]) =>
            !Number.isInteger(k) ||
            k < 0 ||
            k >= width * width ||
            !Number.isFinite(y) ||
            y < -100 ||
            y > 555,
        )
      )
        throw Error('Invalid street ground correction');
      grid.street = { ...origin(id), width, samples: new Map(tile.streetGround) };
      delete tile.streetGround;
    }
    if (id === 227) prepareShore(tile.d);
    // Omit the generic strips sampled from the tops of cables and towers.
    if (id < city.grid.cols * 3 && id % city.grid.cols < 7)
      tile.d = tile.d.filter(([x, z, u, v]) => !crossingAt((x + u) / 20, (z + v) / 20, 3));
  }
  return tile;
}
