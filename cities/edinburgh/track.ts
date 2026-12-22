import { tileAt } from './data.ts';
import { type Batch, type V, ballastStyle } from '../../shared/geometry.ts';

// One mapped centreline per track. Keep chainage in the ballast UV so
// sleepers continue across segment boundaries, including on the Forth Bridge.
export function track(m: Batch, a: V, b: V, start: number, detailed: boolean, bridge = false) {
  const dx = b[0] - a[0],
    dz = b[2] - a[2],
    len = Math.hypot(dx, dz);
  if (len < 0.01) return start;
  const point = (p: V, d: number, h: number): V => [
    p[0] - (dz * d) / len,
    p[1] + h,
    p[2] + (dx * d) / len,
  ];
  const strip = (u: number, y: number, v: number, h: number, c: number, style = 0) => {
    m.quad(
      point(a, u, y),
      point(b, u, y),
      point(b, v, h),
      point(a, v, h),
      c,
      style,
      len,
      v,
      u,
      start,
    );
  };
  strip(-1.63, 0.14, 1.63, 0.14, 0x695e54, ballastStyle);
  for (const sign of [-1, 1]) {
    strip(sign * 1.63, 0.14, sign * 1.86, bridge ? -1.2 : -0.28, 0x514b44);
    if (!detailed) continue;
    // 1,435 mm between inner rail faces.
    const u = sign * 0.7175,
      v = sign * 0.79;
    strip(u, 0.14, u, 0.29, 0x673f2a);
    strip(v, 0.14, v, 0.29, 0x754932);
    strip(u, 0.29, v, 0.29, 0xd6d8d6);
  }
  if (bridge) strip(-1.86, -1.2, 1.86, -1.2, 0x595d5c);
  return start + len;
}

type Segment = { a: V; b: V; start: number; bridge: boolean };
export function indexTracks(paths: number[][]) {
  const cells = new Map<number, Segment[]>();
  for (const line of paths) {
    let start = 0;
    const point = (i: number): V => [line[i]! / 10, line[i + 2]! / 100, line[i + 1]! / 10];
    for (let i = 4; i < line.length; i += 3) {
      const a = point(i - 3),
        b = point(i);
      const id = tileAt((a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
      const segments = cells.get(id) ?? [];
      segments.push({ a, b, start, bridge: line[0] === 1 });
      cells.set(id, segments);
      start += Math.hypot(b[0] - a[0], b[2] - a[2]);
    }
  }
  return cells;
}
