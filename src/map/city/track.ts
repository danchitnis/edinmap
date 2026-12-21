import { type Batch, type V, ballastStyle } from './geometry.ts';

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
