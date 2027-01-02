import { contains, edgePoint, type BaseTile, type Edge } from './tile.ts';
type Circle = [number, number, number];
// Index obstacle bounds once. Coordinates inside the index are decimetres.
type Shape = {
  rings?: number[][];
  openings?: [number[], number[], number, number, number[]?][] | undefined;
  edge?: Edge;
  passage?: boolean;
  tree?: [number, number, number];
};
export function spatialIndex(
  tile: BaseTile & { openings?: Record<number, NonNullable<Shape['openings']>> },
  landmarks: ReadonlyMap<string, Circle[]> = new Map(),
  fixtures: readonly Circle[] = [],
) {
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
  for (const point of fixtures) circle(...point);
  for (const [x, z, , h, , , , , , aspect] of tile.t)
    if (aspect !== 0) circle(x, z, Math.min(5.3, h * 0.021) + 3);
  for (const [index, [, , , , , name, rings]] of tile.b.entries()) {
    const circles = landmarks.get(name);
    if (circles) for (const point of circles) circle(...point);
    else insert({ rings, openings: tile.openings?.[index] }, 0, rings[0]!);
  }
  const walls = tile.w,
    decks = tile.d;
  for (const e of walls) insert({ edge: e }, 4, [e[0], e[1], e[2], e[3]]);
  for (const e of tile.p) insert({ edge: e, passage: true }, 15, [e[0], e[1], e[2], e[3]]);
  for (const e of decks) insert({ edge: e }, e[6]!, [e[0], e[1], e[2], e[3]]);
  return (x: number, z: number) =>
    cells.get(Math.floor(x / 250) + Math.floor(z / 250) * 2048) ?? [];
}
export function surfaceHeight(
  cells: Iterable<{ near: ReturnType<typeof spatialIndex> }>,
  cover: Uint8Array,
  span: number,
  o: { x: number; z: number },
  x: number,
  z: number,
  ground: number,
  previous?: number,
  headroom = 0,
  street = ground,
) {
  const land = cover[Math.floor(z - o.z) * span + Math.floor(x - o.x)];
  const px = x * 10,
    pz = z * 10;
  let wall = false,
    building = false,
    opening = false,
    trunk = false,
    deck: number | undefined;
  for (const cell of cells) {
    for (const s of cell.near(px, pz)) {
      if (s.tree) {
        const [a, b, r] = s.tree;
        if (Math.hypot(px - a, pz - b) < r) trunk = true;
      } else if (s.rings) {
        if (!s.rings.reduce((inRing, ring) => inRing !== contains(ring, px, pz), false)) continue;
        if (s.openings) {
          // Only this building can grant access through its own shell.
          if (
            !s.openings.some(
              ([outline, , top]) => contains(outline, px, pz) && top / 10 >= street + headroom,
            )
          )
            wall = true;
        } else building = true;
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
        } else if (dist < 3.5) {
          if (s.edge[6] === 0 && previous !== undefined && Math.abs(previous - height) < 0.8)
            return;
          if (s.edge[6] !== 0 || height < street + Math.max(1.9, headroom)) wall = true;
        }
      }
    }
  }
  if (deck !== undefined && deck > ground + 0.1) return deck;
  if ((land !== undefined && land % 8 === 2) || trunk || wall || (building && !opening)) return;
  return ground;
}
