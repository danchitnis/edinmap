import type { Street } from './data.ts';
const palette = {
  tar: '#50555a',
  slab: '#b6ad9e',
  sett: '#88786a',
  earth: '#a08764',
  water: '#406785',
  grass: '#738d48',
};
// Leave room for turning traffic at way ends. Coordinates are decimetres.
type StreetPath = Pick<Path2D, 'moveTo' | 'lineTo' | 'closePath'>;
interface Brush<P> {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  setLineDash(dash: number[]): void;
  fill(path: P, rule: CanvasFillRule): void;
  stroke(path: P): void;
}
function lanePath<P extends StreetPath>(points: number[], setback: number, Path: new () => P) {
  const path = new Path();
  const lengths = [0];
  let total = 0;
  for (let i = 2; i < points.length; i += 2) {
    total += Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!);
    lengths.push(total);
  }
  for (let i = 1; i < lengths.length; i++) {
    const from = lengths[i - 1]!,
      to = lengths[i]!;
    const a = Math.max(setback, from),
      b = Math.min(total - setback, to);
    if (a >= b) continue;
    const x = points[2 * i - 2]!,
      z = points[2 * i - 1]!;
    const dx = (points[2 * i]! - x) / (to - from),
      dz = (points[2 * i + 1]! - z) / (to - from);
    if (a === setback) path.moveTo((x + (a - from) * dx) / 10, (z + (a - from) * dz) / 10);
    path.lineTo((x + (b - from) * dx) / 10, (z + (b - from) * dz) / 10);
  }
  return path;
}
export function drawCell(
  ctx: CanvasRenderingContext2D,
  streets: Street[],
  x: number,
  z: number,
  size: number,
) {
  paintStreets(ctx, streets, x, z, size, Path2D);
}

// Record the very same paths and paint order for the native close-up layer.
export function paintStreets<P extends StreetPath>(
  ctx: Brush<P>,
  streets: Street[],
  x: number,
  z: number,
  size: number,
  Path: new () => P,
) {
  const paths = streets.flatMap(([kind, surface, dm, lanes, rings]) => {
    const path = new Path();
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const u = ring[i]! / 10,
          v = ring[i + 1]! / 10;
        left = Math.min(left, u);
        right = Math.max(right, u);
        top = Math.min(top, v);
        bottom = Math.max(bottom, v);
        if (!i) path.moveTo(u, v);
        else path.lineTo(u, v);
      }
      if (!dm) path.closePath();
    }
    const w = dm / 10;
    if (right + w < x || left - w > x + size || bottom + w < z || top - w > z + size) return [];
    return [{ kind, surface, w, lanes, path, points: rings[0]! }];
  });
  function stroke(path: P, w: number, colour: string) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w;
    ctx.stroke(path);
  }
  // Paint passes across all ways so a junction never has a kerb across it.
  for (const category of ['area', 'plaza']) {
    for (const { kind, surface, path } of paths)
      if (kind === category) {
        ctx.fillStyle = palette[surface];
        ctx.fill(path, 'evenodd');
      }
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const { kind, w, path } of paths)
    if (kind === 'walk' || kind === 'steps') stroke(path, w + 0.16, '#776f62');
  for (const { kind, w, path, surface } of paths)
    if (kind === 'walk' || kind === 'steps' || kind === 'zebra')
      stroke(path, w, surface === 'tar' ? '#777a79' : palette[surface]);
  ctx.lineCap = 'butt';
  ctx.setLineDash([0.07, 0.26]);
  for (const { kind, w, path } of paths) if (kind === 'steps') stroke(path, w, '#6f685d');
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  const roads = paths.filter((p) => p.kind === 'road').sort((a, b) => a.w - b.w);
  for (const { w, path } of roads) stroke(path, w + 0.54, '#716e66');
  for (const { w, path } of roads) stroke(path, w + 0.42, '#d1c9ba');
  for (const { w, path } of roads) stroke(path, w + 0.12, '#373a3d');
  for (const { w, path, surface } of roads) stroke(path, w, palette[surface]);
  // Adopted road boundaries refine estimated widths on steep streets.
  for (const category of ['verge', 'pavement', 'carriageway']) {
    for (const { kind, surface, path } of paths) {
      if (kind !== category) continue;
      ctx.fillStyle = kind === 'pavement' && surface === 'tar' ? '#777a79' : palette[surface];
      ctx.fill(path, 'evenodd');
    }
  }
  ctx.setLineDash([0.6, 0.5]);
  for (const { kind, path } of paths) if (kind === 'bay') stroke(path, 0.11, '#dddcd0');
  // Use only tagged lane counts and marked zebra crossings.
  ctx.lineCap = 'butt';
  ctx.setLineDash([2, 4]);
  for (const { w, points, surface, lanes } of roads)
    if (lanes === 2 && w >= 5 && surface === 'tar')
      stroke(lanePath(points, w * 5, Path), 0.14, '#e5e3d6');
  ctx.setLineDash([0.45, 0.48]);
  for (const { kind, w, path } of paths)
    if (kind === 'zebra') stroke(path, Math.max(2.4, w), '#e6e4dc');
  ctx.setLineDash([]);
  // These are paint and flush rails. No change to the ground or obstacle grid.
  for (const { kind, path, w } of paths) {
    if (kind === 'kerb') stroke(path, w, '#b7b2a8');
    if (kind === 'single') stroke(path, 0.11, '#d5b954');
    if (kind === 'double') {
      stroke(path, 0.33, '#d5b954');
      stroke(path, 0.11, palette.tar);
    }
    if (kind === 'cross') {
      ctx.setLineDash([0.26, 0.48]);
      stroke(path, w + 0.28, '#ebe8db');
      stroke(path, w, palette.tar);
      ctx.setLineDash([]);
    }
    if (kind === 'rail') {
      stroke(path, 1.65, '#393939');
      stroke(path, 1.52, '#b5b4ae');
      stroke(path, 1.36, '#343637');
      stroke(path, 1.26, '#777777');
    }
  }
}
