import type { Tile } from './data.ts';
import { bounds, rasterWindow, type Raster } from '../grid.ts';

const intervals = 250;
const stride = intervals + 1;
const spacing = 2.5;
type Grid = { x: number; z: number; cols?: number; rows?: number; step?: number };
export type Grade = Grid & { nodes: Int32Array };
export type Grades = ReadonlyMap<number, Grade>;

// Each grid node stores signed centimetres and a 0–100% blend with the
// original survey. Interpolate the weighted heights so an empty neighbour
// fades towards the raw ground instead of pulling the street to sea level.
export function fittedHeight(grid: Grade, x: number, z: number, raw: number) {
  const { step = spacing, cols = stride, rows = stride } = grid;
  const u = (x - grid.x) / step,
    v = (z - grid.z) / step;
  if (raw < -100 || u < 0 || v < 0 || u > cols - 1 || v > rows - 1) return raw;
  const col = Math.min(cols - 2, Math.floor(u)),
    row = Math.min(rows - 2, Math.floor(v));
  const i = row * cols + col,
    a = u - col,
    b = v - row;
  const nodes = grid.nodes;
  const change = (code: number) => ((code >> 7) * 0.01 - raw) * (code & 127) * 0.01;
  return (
    raw +
    (1 - b) * ((1 - a) * change(nodes[i]!) + a * change(nodes[i + 1]!)) +
    b * ((1 - a) * change(nodes[i + cols]!) + a * change(nodes[i + cols + 1]!))
  );
}

export function prepareGrade(tile: Tile, corner: Grid) {
  if (!tile.g) return;
  const grid = {
    ...corner,
    nodes: new Int32Array((corner.cols ?? stride) * (corner.rows ?? stride)),
  };
  for (const run of tile.g) {
    const start = run[0]!;
    if (!Number.isInteger(start) || start < 0 || start + run.length - 1 > grid.nodes.length)
      throw Error('Invalid street grade run');
    grid.nodes.set(run.slice(1), start);
  }
  delete tile.g;
  tile.grade = grid;
  function anchor(x: number, z: number, y: number) {
    return Math.round(fittedHeight(grid, x / 10, z / 10, y / 10) * 10);
  }
  for (const b of tile.b) {
    if (b[5]) continue;
    const ring = b[6][0]!;
    let x = 0,
      z = 0;
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i]!;
      z += ring[i + 1]!;
    }
    b[1] = anchor((2 * x) / ring.length, (2 * z) / ring.length, b[1]);
  }
  for (const t of tile.t) t[2] = anchor(t[0], t[1], t[2]);
  for (const e of tile.w) {
    e[4] = anchor(e[0], e[1], e[4]);
    e[5] = anchor(e[2], e[3], e[5]);
  }
}

// Use the same half-cell origin and padded raster as the terrain shader.
// Survey samples remain untouched for Measure, for DSM relief and for use
// when the reconstruction is turned off.
export function gradePatch({ patch, samples }: Raster, grades: Grades) {
  if (patch.layer !== 'dtm' || patch.depth < 2 || !grades.size) return samples;
  const { x, z, size } = bounds(patch);
  const { u, v, span, right, left, bottom, top } = rasterWindow(patch);
  const step = size / span,
    x0 = x + (0.5 - u) * step,
    z0 = z + (0.5 - v) * step;
  const w = right - left,
    h = bottom - top;
  let result = samples;
  for (const grid of grades.values()) {
    const col = Math.max(0, Math.ceil((grid.x - x0) / step)),
      row = Math.max(0, Math.ceil((grid.z - z0) / step));
    const endX = Math.min(
      w,
      Math.ceil((grid.x + (grid.step ?? spacing) * ((grid.cols ?? stride) - 1) - x0) / step),
    );
    const endZ = Math.min(
      h,
      Math.ceil((grid.z + (grid.step ?? spacing) * ((grid.rows ?? stride) - 1) - z0) / step),
    );
    if (col >= endX || row >= endZ) continue;
    for (let j = row; j < endZ; j++)
      for (let i = col; i < endX; i++) {
        const k = j * w + i;
        const value = fittedHeight(grid, x0 + i * step, z0 + j * step, samples[k]!);
        if (value === samples[k]) continue;
        if (result === samples) result = samples.slice();
        result[k] = value;
      }
  }
  return result;
}
