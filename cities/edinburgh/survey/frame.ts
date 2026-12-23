import type { Batch, V } from '../../../shared/geometry.ts';
const pi = Math.PI;
export function local(m: Batch, x: number, y: number, z: number, t: number) {
  const c = Math.cos(t),
    s = Math.sin(t);
  function p(u: number, h: number, v: number): V {
    return [x + c * u - s * v, y + h, z + s * u + c * v];
  }
  function box(
    u: number,
    h: number,
    v: number,
    w: number,
    rise: number,
    d: number,
    col: number,
    style = 0,
  ) {
    m.box(...p(u, h, v), w, rise, d, col, t, style);
  }
  function shaft(
    u: number,
    h: number,
    v: number,
    r: number,
    end: number,
    rise: number,
    col: number,
    n = 10,
  ) {
    m.tower(...p(u, h, v), r, end, rise, col, n);
  }
  // A tapered strut with four longitudinal faces.
  function bar(a: V, b: V, r: number, col: number, end = r) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2],
      len = Math.hypot(dx, dy, dz),
      l = Math.hypot(dx, dz);
    if (!len) return;
    const u = l ? dz / l : 1,
      v = l ? -dx / l : 0;
    function rim(pt: V, k: number, i: number) {
      const A = k * Math.cos((i * pi) / 2),
        B = (k * Math.sin((i * pi) / 2)) / len;
      return p(
        pt[0] + u * A + v * dy * B,
        pt[1] + (u * dz - v * dx) * B,
        pt[2] + v * A - u * dy * B,
      );
    }
    for (let j = 0; j < 4; j++)
      m.quad(rim(a, r, j), rim(a, r, j + 1), rim(b, end, j + 1), rim(b, end, j), col);
  }
  return { p, box, shaft, bar };
}
