// Sparse exceptions to the survey's original elevations. Coordinates and
// levels are decimetres, keyed by geometry so a reordered tile stays valid.
import survey from './survey/grounding.json' with { type: 'json' };
import type { Tile, Edge } from './data.ts';
import type { Building } from '../../shared/tile.ts';

type Point = [number, number, number];
export type Walk = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number | null,
  number | null,
];
export type Anchors = {
  walls: Point[];
  panels?: number[][];
  enclosed?: number[][];
  trees: Point[];
  faces: [number, number, number, number][];
  walks: Walk[];
  stairs: Edge[];
};
export const anchors = survey as unknown as Record<number, Anchors>;
const facades = new WeakMap<Building, Map<number, number>>();
export const walkway = new WeakMap<Edge, Walk>();
export const panels = new WeakMap<Edge, number[]>();
export const stair = new WeakSet<Edge>();
const key = (x: number, z: number) => x * 1000000 + z;

export function faceLevel(b: Building, i: number) {
  return facades.get(b)?.get(i);
}
export function groundTile(t: Tile, data: Anchors) {
  const walls = new Map(data.walls.map(([x, z, y]) => [key(x, z), y]));
  for (const e of t.w) {
    e[4] = walls.get(key(e[0], e[1])) ?? e[4];
    e[5] = walls.get(key(e[2], e[3])) ?? e[5];
  }
  if (data.panels) {
    const rows = new Map(data.panels.map((row) => [row.slice(0, 4).join(), row.slice(4)]));
    for (const e of t.w) {
      const heights = rows.get(e.slice(0, 4).join());
      if (heights) panels.set(e, heights);
    }
  }
  const trees = new Map(data.trees.map(([x, z, y]) => [key(x, z), y]));
  for (const e of t.t) e[2] = trees.get(key(e[0], e[1])) ?? e[2];
  const buildings = new Map(t.b.map((b) => [b[0], b]));
  for (const [id, x, z, y] of data.faces) {
    const b = buildings.get(id);
    if (!b) continue;
    const ring = b[6][0]!;
    const j = ring.findIndex((v, i) => !(i % 2) && v === x && ring[i + 1] === z);
    if (j < 0) continue;
    const levels = facades.get(b) ?? new Map<number, number>();
    levels.set(j / 2, y / 10);
    facades.set(b, levels);
  }
  if (data.enclosed) {
    const skip = new Set(data.enclosed.map((line) => line.join()));
    t.d = t.d.filter((e) => !skip.has(e.slice(0, 4).join()));
  }
  const walks = new Map(data.walks.map((row) => [row.slice(0, 4).join(), row]));
  for (const e of t.d) {
    const row = walks.get(e.slice(0, 4).join());
    if (row) walkway.set(e, row);
  }
  for (const row of data.stairs) {
    const e: Edge = [...row];
    t.d.push(e);
    stair.add(e);
  }
}
