import { Batch } from '../../../shared/geometry.ts';
import { inCorridor, projectRoute } from '../../../shared/corridor.ts';
import { contains, edgePoint, tileAt, type Tile } from '../data.ts';
import { corridor, radius, mileCells } from './index.ts';

// All features use horizontal map distance. Preserve separate walking levels.
export function pilotTrees(t: Tile, id: number) {
  return mileCells.includes(id)
    ? t.t.filter(
        (tree) =>
          tree[9] !== 0 && projectRoute(tree[0] / 10, tree[1] / 10, corridor).distance <= radius,
      )
    : [];
}
export function census(tiles: Map<number, Tile>) {
  return [...tiles.entries()].flatMap(([cell, t]) =>
    t.b.flatMap(([id, , , , , model, rings], part) =>
      inCorridor(rings[0]!, corridor, radius) ? [{ cell, part, id, model }] : [],
    ),
  );
}
// Illustrative cast iron lamps and bollards. The road source does not
// identify actual fixtures. Reject intersections, slopes, doorways and decks.
export function streetFurniture(
  tile: Tile,
  id: number,
  height: (x: number, z: number) => number,
  pavement: (x: number, z: number) => boolean,
) {
  const batch = new Batch(),
    obstacles: number[][] = [];
  const roads = (tile.s ?? []).filter((s) => s[0] === 'road' && s[2] >= 40);
  const paths = roads.flatMap(([, , width, , lines]) =>
    lines.flatMap((line) => {
      const segments: [number, number, number, number, number][] = [];
      for (let j = 2; j < line.length; j += 2)
        segments.push([line[j - 2]!, line[j - 1]!, line[j]!, line[j + 1]!, width]);
      return segments;
    }),
  );
  let candidates = 0,
    lamps = 0,
    bollards = 0;
  if (mileCells.includes(id))
    for (const [a, b, c, d, width] of paths) {
      const len = Math.hypot(c - a, d - b);
      if (len < 95) continue;
      const nx = (b - d) / len,
        nz = (c - a) / len;
      for (let m = 50; m < len - 30; m += 235) {
        const k = m / len,
          side = Math.floor((a + b + m) / 10) % 2 === 0 ? 1 : -1;
        const px = a + (c - a) * k + side * nx * (width / 2 + 6),
          pz = b + (d - b) * k + side * nz * (width / 2 + 6);
        const x = px / 10,
          z = pz / 10;
        if (
          tileAt(x, z) !== id ||
          projectRoute(x, z, corridor).distance > radius ||
          !pavement(x, z)
        )
          continue;
        if (
          paths.some(([u, v, w, t, r]) => edgePoint([u, v, w, t, 0, 0], px, pz).dist < r / 2 + 3) ||
          tile.p.some((e) => edgePoint(e, px, pz).dist < 29) ||
          tile.d.some((e) => edgePoint(e, px, pz).dist < e[6]! + 25) ||
          tile.t.some(([u, v]) => Math.hypot(px - u, pz - v) < 36) ||
          obstacles.some(([u, v]) => Math.hypot(px - u!, pz - v!) < 100)
        )
          continue;
        if (
          tile.b.some((b) => {
            const r = b[6][0]!;
            if (contains(r, px, pz)) return true;
            for (let i = 0; i < r.length; i += 2)
              if (
                edgePoint(
                  [r[i]!, r[i + 1]!, r[(i + 2) % r.length]!, r[(i + 3) % r.length]!, 0, 0],
                  px,
                  pz,
                ).dist < 16
              )
                return true;
            return false;
          })
        )
          continue;
        const y = height(x, z);
        if (
          !Number.isFinite(y) ||
          [height(x + 0.4, z), height(x - 0.4, z), height(x, z + 0.4), height(x, z - 0.4)].some(
            (h) => !(Math.abs(h - y) < 0.13),
          )
        )
          continue;
        const lamp = candidates++ % 3 !== 2;
        // The fitted edition already includes every council column on the Mile.
        if (lamp && tile.streetModel?.columns) continue;
        obstacles.push([px, pz, 4.6]);
        batch.tower(x, y - 0.22, z, 0.16, 0.11, 0.9, 0x303934, 8);
        batch.tower(x, y + 0.63, z, 0.13, 0.13, 0.07, 0xa38b54, 8);
        if (lamp) {
          lamps++;
          batch.tower(x, y + 0.64, z, 0.092, 0.055, 3.02, 0x293932, 8);
          batch.tower(x, y + 3.6, z, 0.066, 0.265, 0.2, 0x293932, 8);
          batch.tower(x, y + 3.8, z, 0.21, 0.275, 0.43, 0xf7dfac, 6);
          batch.tower(x, y + 4.23, z, 0.35, 0.04, 0.32, 0x34423e, 8);
          for (const sign of [-1, 1])
            batch.box(x + 0.213 * sign, y + 3.8, z, 0.026, 0.45, 0.027, 0x343734);
        } else {
          bollards++;
          batch.tower(x, y + 0.7, z, 0.125, 0.035, 0.13, 0x303934, 8);
        }
      }
    }
  return { mesh: batch.finish(), obstacles, lamps, bollards };
}
