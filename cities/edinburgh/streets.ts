import type { Street } from './data.ts';
export const palette = {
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
  // Colour is a map convention. A separately mapped track follows its own
  // way. Painted lanes use a lateral offset calculated by the street compiler.
  ctx.lineCap = 'butt';
  for (const { kind, path, w } of paths) {
    if (kind === 'cycle_lane') {
      ctx.setLineDash([1.6, 1]);
      stroke(path, w + 0.22, '#ede8d9');
      ctx.setLineDash([]);
      stroke(path, w, '#a24f3d');
    }
    if (kind === 'cycle_track') stroke(path, w, '#a95845');
  }
  ctx.lineCap = 'round';
  for (const { kind, points, w } of paths) {
    if (kind !== 'cycle_track' && kind !== 'cycle_lane') continue;
    const mark = new Path();
    let next = 7;
    for (let i = 2; i < points.length; i += 2) {
      const x = points[i - 2]! / 10,
        z = points[i - 1]! / 10;
      const dx = points[i]! / 10 - x,
        dz = points[i + 1]! / 10 - z;
      const len = Math.hypot(dx, dz);
      if (!len) continue;
      const s = Math.min(1, w / 1.4);
      for (; next <= len; next += 36) {
        const trace = (u: number, v: number, start = false) => {
          const a = x + ((next + s * u) * dx - s * v * dz) / len;
          const b = z + ((next + s * u) * dz + s * v * dx) / len;
          if (start) mark.moveTo(a, b);
          else mark.lineTo(a, b);
        };
        for (const side of [-0.57, 0.57])
          for (let j = 0; j <= 12; j++) {
            const a = (j * Math.PI) / 6;
            trace(side + 0.31 * Math.cos(a), 0.16 + 0.31 * Math.sin(a), j === 0);
          }
        trace(-0.57, 0.16, true);
        for (const [u, v] of [
          [-0.24, -0.26],
          [0.36, -0.26],
          [0, 0.16],
          [-0.57, 0.16],
          [0, 0.16],
          [-0.3, -0.4],
          [-0.44, -0.4],
        ] as const)
          trace(u, v);
        trace(0.57, 0.16, true);
        trace(0.3, -0.43);
        trace(0.57, -0.43);
      }
      next -= len;
    }
    stroke(mark, 0.075, '#fff9e8');
  }
  ctx.setLineDash([0.6, 0.5]);
  for (const { kind, path } of paths) if (kind === 'bay') stroke(path, 0.11, '#dddcd0');
  // Use only tagged lane counts and marked zebra crossings.
  ctx.lineCap = 'butt';
  ctx.setLineDash([2, 4]);
  // A fitted cell supplies a separate paint path for every marked road.
  // Check the whole cell before viewport culling to avoid drawing both.
  const stripes = streets.some(([kind]) => kind === 'centre')
    ? paths.filter(({ kind }) => kind === 'centre')
    : roads;
  for (const { w, points, surface, lanes } of stripes)
    if (lanes === 2 && w >= 5 && surface === 'tar')
      stroke(lanePath(points, w * 5, Path), 0.14, '#e5e3d6');
  // Cross-hatch the raised road surface, leaving zebra crossings on top.
  ctx.setLineDash([]);
  for (const { kind, path } of paths) {
    if (kind !== 'hatch') continue;
    stroke(path, 0.19, '#4d3c18');
    stroke(path, 0.135, '#ffcf24');
  }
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
