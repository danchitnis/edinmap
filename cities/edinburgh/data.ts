import { anchors, groundTile } from './grounding.ts';
import proposed from './survey/proposedSpans.json' with { type: 'json' };
import { lowerGround } from './underpasses.ts';
import { openFuelRoofs } from './survey/fuel.ts';
import { prepareAccess, type Opening } from './access.ts';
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
  barriers?: Map<Edge, number>;
  openings?: Record<number, Opening[]>;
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
const planned = new Set(proposed.map((e) => e.join()));
export async function decode(response: Response, id?: number, survey = anchors) {
  const tile: Tile = await readTile(response, span);
  if (tile.d.length) tile.d = tile.d.filter((e) => !planned.has(e.slice(0, 4).join()));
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
    prepareAccess(tile, id);
    // A survey canopy return inside the covered St James shopping lane.
    if (id === 385 && tile.b[190]?.[0] === 1525307856)
      for (const tree of tile.t) if (tree[0] === 33165 && tree[1] === -17325) tree[9] = 0;
    openFuelRoofs(tile, id);
    prepareOldTown(tile, id);
    if (id === 586 && tile.b[4]?.[0] === 47629886) {
      // The DTM already contains the old stairs. Fit the walking surface
      // just below the modelled nosings and curved approaches instead.
      const { x, z } = origin(id);
      const samples = (tile.streetGround ??= []);
      for (let i = 4308.25; i < 4328; i += 0.5)
        for (let j = 1766.25; j < 1782; j += 0.5) {
          const dx = i - 4317.5,
            dz = j - 1776.9;
          const u = Math.abs(0.85749 * dx + 0.5145 * dz),
            v = 0.5145 * dx - 0.85749 * dz;
          if (v < 0) continue;
          const r = Math.hypot(u, v);
          const bend = Math.hypot(u - 2.13, 5.9 - v);
          const index = Math.round((j - z - 0.25) * 2) * span * 2 + Math.round((i - x - 0.25) * 2);
          if (r < 5.1 || (u < 3.8 && v >= 4 && v < 7.4))
            samples.push([index, Math.max(74.54, Math.min(75.39, 75.39 - (r - 2.45) * 0.39))]);
          else if (u >= 2.13 && bend >= 3.2 && bend <= 5.86 && v < 5.9)
            samples.push([index, 75.39 - 0.6 * Math.atan2(u - 2.13, 5.9 - v)]);
        }
      // The adjacent cycle shelter was assigned a two-storey envelope.
      const shelter = tile.b[210];
      if (shelter?.[0] === 518890100) shelter[2] = 25;
    }
    const firstLower = tile.streetGround?.length ?? 0;
    lowerGround(tile, id);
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
      const lower = new Set<number>();
      for (let i = firstLower; i < tile.streetGround.length; i++)
        lower.add(tile.streetGround[i]![0]);
      grid.street = { ...origin(id), width, samples: new Map(tile.streetGround), lower };
      delete tile.streetGround;
    }
    const levels = survey[id];
    if (levels) groundTile(tile, levels);
    if (id === 227) prepareShore(tile.d);
    // Omit the generic strips sampled from the tops of cables and towers.
    if (id < city.grid.cols * 3 && id % city.grid.cols < 7)
      tile.d = tile.d.filter(([x, z, u, v]) => !crossingAt((x + u) / 20, (z + v) / 20, 3));
  }
  return tile;
}
