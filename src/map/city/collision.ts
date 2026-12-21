import { castleBarriers, castleFloor } from './castle.ts';
import { bridgeFloor, bernardCell, stationCell } from './dean.ts';
import { bridgeCell, regent, oldTownFloor, terraceCell, terraceEdges } from './oldTown.ts';
import { contains, edgePoint, origin, span, tileAt, type Tile, type Edge } from './data.ts';

// Index obstacle bounds once. Coordinates inside the index are decimetres.
type Shape = {
  rings?: number[][];
  edge?: Edge;
  passage?: boolean;
  tree?: [number, number, number];
};
export function obstacles(tile: Tile) {
  const cells = new Map<number, Shape[]>();
  function insert(shape: Shape, r: number, points: number[]) {
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
      left = Math.min(left, points[i]! - r);
      right = Math.max(right, points[i]! + r);
      top = Math.min(top, points[i + 1]! - r);
      bottom = Math.max(bottom, points[i + 1]! + r);
    }
    for (let a = Math.floor(left / 250); a <= Math.floor(right / 250); a++)
      for (let b = Math.floor(top / 250); b <= Math.floor(bottom / 250); b++) {
        const id = a + b * 2048;
        let list = cells.get(id);
        if (!list) {
          list = [];
          cells.set(id, list);
        }
        list.push(shape);
      }
  }
  function circle(x: number, z: number, r: number) {
    insert({ tree: [x, z, r] }, r, [x, z]);
  }
  for (const [x, z, , h] of tile.t) circle(x, z, Math.min(5.3, h * 0.021) + 3);
  for (const [, , , , , name, rings] of tile.b) {
    if (name === 'scott') {
      circle(30858, -14022, 21);
      for (const i of [-1, 1])
        for (const j of [-1, 1]) circle(30858 + i * 50 + j * 12.5, -14022 + j * 50 - i * 12.5, 30);
    } else insert({ rings }, 0, rings[0]!);
  }
  const walls = tile.castle ? [...tile.w, ...castleBarriers(tile.castle)] : tile.w;
  for (const e of walls) insert({ edge: e }, 4, [e[0], e[1], e[2], e[3]]);
  for (const e of tile.p) insert({ edge: e, passage: true }, 15, [e[0], e[1], e[2], e[3]]);
  const decks =
    tile.id === terraceCell ? [...tile.d, ...(tile.boardwalk ?? []), ...terraceEdges] : tile.d;
  for (const e of decks) insert({ edge: e }, e[6]!, [e[0], e[1], e[2], e[3]]);
  return (x: number, z: number) =>
    cells.get(Math.floor(x / 250) + Math.floor(z / 250) * 2048) ?? [];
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
  const deckId = id === bernardCell - 40 ? cells.get(bernardCell)?.data.id : centre.data.id;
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
  const land = centre.data.land[Math.floor(z - o.z) * span + Math.floor(x - o.x)];
  const px = x * 10,
    pz = z * 10;
  let wall = false,
    building = false,
    opening = false,
    trunk = false,
    deck: number | undefined;
  for (const cell of cells.values()) {
    for (const s of cell.near(px, pz)) {
      if (s.tree) {
        const [a, b, r] = s.tree;
        if (Math.hypot(px - a, pz - b) < r) trunk = true;
      } else if (s.rings) {
        if (s.rings.reduce((inRing, ring) => inRing !== contains(ring, px, pz), false))
          building = true;
      } else if (s.edge) {
        const { dist, height } = edgePoint(s.edge, px, pz);
        if (s.passage) {
          if (dist < 13) opening = true;
        } else if (s.edge[6]) {
          if (
            dist <= s.edge[6] &&
            height >= ground - 0.45 &&
            (previous === undefined || Math.abs(previous - height) < 0.8)
          )
            deck = Math.max(deck ?? -Infinity, height);
        } else if (dist < 3.5) wall = true;
      }
    }
  }
  if (deck !== undefined && deck > ground + 0.1) return deck;
  if ((land !== undefined && land % 8 === 2) || trunk || wall || (building && !opening)) return;
  return ground;
}
