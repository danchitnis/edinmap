import { Batch, type V } from '../../shared/geometry.ts';
import { motorway, road, rail, type Axis } from './forth.ts';
import { track } from './track.ts';

const grey = 0x959fa4,
  concrete = 0xc0c2bb,
  steel = 0x657781,
  white = 0xf6f5eb,
  red = 0xb53c2a;

// A square section along an arbitrary girder, including inclined bracing.
export function beam(m: Batch, a: V, b: V, w: number, c: number) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    flat = Math.hypot(x, z),
    length = Math.hypot(flat, y);
  if (length < 0.001) return;
  const u = flat ? x / flat : 1,
    v = flat ? z / flat : 0;
  function corner(p: V, i: number): V {
    const k = (i < 2 ? -0.5 : 0.5) * w,
      j = ((i === 0 || i === 3 ? -0.5 : 0.5) * w) / length;
    return [p[0] - k * v - j * y * u, p[1] + j * flat, p[2] + k * u - j * y * v];
  }
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    m.quad(corner(a, i), corner(b, i), corner(b, j), corner(a, j), c);
  }
}

export function bridgeModel(axis: Axis) {
  const m = new Batch();
  m.followElevation = true;
  const { length, width, height, point: p } = axis;
  const half = width / 2;
  const railway = axis === rail;
  const colour = railway ? red : axis === motorway ? concrete : steel;
  const girder = (a: V, b: V, w: number, c = colour) => beam(m, a, b, w, c);
  function pier(s: number, t: number, r: number, top: number) {
    const [x, , z] = p(s, t);
    m.tower(x, -6, z, r * 1.24, r, top + 6, 0xa9a397, 8);
  }
  function approaches(from: number, to: number, count: number) {
    for (let i = 1; i <= count; i++) {
      const s = from + ((to - from) * i) / count;
      for (const t of [-half * 0.53, half * 0.53]) pier(s, t, railway ? 2.5 : 3.1, height(s) - 2);
      girder(p(s, -half * 0.78, height(s) - 4), p(s, half * 0.78, height(s) - 4), 4);
    }
  }
  const count = Math.ceil(length / 16);
  for (let i = 0; i < count; i++) {
    const s = (i * length) / count,
      e = ((i + 1) * length) / count;
    const a = height(s),
      b = height(e);
    const strip = (l: number, r: number, h: number, c: number) =>
      m.quad(p(s, l, a + h), p(e, l, b + h), p(e, r, b + h), p(s, r, a + h), c);
    strip(-half, half, 0, railway ? 0x564d47 : 0x485055);
    strip(-half, half, -3, colour);
    for (const sign of [-1, 1]) {
      const edge = sign * half;
      m.quad(p(s, edge), p(e, edge), p(e, edge, b - 3), p(s, edge, a - 3), colour);
      girder(p(s, edge, a + 0.9), p(e, edge, b + 0.9), 0.29);
      if (railway) {
        const t = sign * 2.2;
        track(m, p(s, t), p(e, t), s, true);
      } else {
        if (axis === road) {
          strip(sign * 12, edge, 0.1, 0xa09d94);
          girder(p(s, edge, a + 0.5), p(e, edge, b + 0.5), 0.08, grey);
          girder(p(s, sign * 12, a + 0.42), p(e, sign * 12, b + 0.42), 0.34, grey);
          for (let k = 0; k < 4; k++) {
            const post = s + ((e - s) * k) / 4;
            girder(p(post, edge), p(post, edge, height(post) + 0.9), 0.11, grey);
          }
        }
        for (const t of [1.6, 10.5]) strip(t * sign, (t + 0.2) * sign, 0.05, white);
        const mid = (s + e) / 2;
        m.quad(
          p(s, 6 * sign, a + 0.05),
          p(mid, 6 * sign, height(mid) + 0.05),
          p(mid, 6.2 * sign, height(mid) + 0.05),
          p(s, 6.2 * sign, a + 0.05),
          white,
        );
      }
    }
    if (!railway) girder(p(s, 0, a + 0.35), p(e, 0, b + 0.35), 0.85, grey);
  }

  if (axis === motorway) {
    // Single central pylons, with two planes of stays in the median.
    approaches(0, 601, 7);
    approaches(length, 2560, 2);
    for (const s of [932, 1582, 2232]) {
      pier(s, 0, 12, 12);
      const [x, , z] = p(s, 0);
      m.tower(x, 9, z, 9, 3.1, 201, concrete, 8);
      for (const sign of [-1, 1])
        for (let i = 0; i < 23; i++) {
          const d = s + sign * (42 + 13.8 * i);
          for (const t of [-1, 1]) girder(p(s, t * 2, 115 + i * 4.15), p(d, t * 4), 0.48, white);
        }
    }
  } else if (axis === road) {
    const south = 867,
      north = south + 1006;
    approaches(0, south - 408, 6);
    approaches(length, north + 408, 4);
    for (const s of [south, north]) {
      for (const t of [-13, 13]) {
        pier(s, t, 8, 10);
        girder(p(s, t, 9), p(s, t, 156), 5, grey);
      }
      for (const h of [13, 52, 83, 116, 151]) girder(p(s, -13, h), p(s, 13, h), 4, grey);
    }
    for (const t of [-13, 13]) {
      for (const [start, end, low, high] of [
        [south - 408, south, 0, 1],
        [south, north, 1, 1],
        [north, north + 408, 1, 0],
      ] as const) {
        const n = Math.round((end - start) / 18);
        let previous: V | undefined;
        for (let i = 0; i <= n; i++) {
          const f = i / n,
            s = start + f * (end - start);
          const h =
            low === high
              ? 69 + 87 * (2 * f - 1) ** 2
              : height(s) + 2 + 96 * (low ? 1 - f : f) ** 1.75;
          const top = p(s, t, h);
          if (previous) girder(previous, top, 1.55, 0x485862);
          girder(p(s, t), top, 0.42, grey);
          previous = top;
        }
      }
    }
  } else {
    approaches(0, 520, 10);
    approaches(length, 2142, 4);
    // Three double cantilevers. The central tower has the wider base.
    for (const [s, r] of [
      [748, 22],
      [1331, 41],
      [1915, 22],
    ] as const) {
      for (const side of [-1, 1]) {
        const root = s + r * side;
        for (const sign of [-1, 1]) {
          pier(root, sign * 17, 7, 12);
          girder(p(root, sign * 17, 11), p(root, sign * 5, 111), 4);
          girder(p(root, sign * 5, 111), p(s - r * side, sign * 17, 12), 2.5);
          girder(p(root, sign * 5, 111), p(s - r * side, sign * 5, 111), 3);
          girder(p(root, sign * 17, 12), p(s - r * side, sign * 17, 12), 3);
          const chord = (i: number, top: boolean) => {
            const f = i / 6;
            return p(
              root + side * f * 207,
              sign * (top ? 5 : 17 - 12 * f),
              top ? 111 - 55 * f : 12 + 34 * f,
            );
          };
          for (let i = 0; i < 6; i++) {
            for (const top of [true, false]) {
              girder(chord(i, top), chord(i + 1, top), 3.4 - i * 0.32);
              girder(chord(i, top), chord(i + 1, !top), 1.75 - i * 0.14);
            }
          }
        }
        girder(p(root, -5, 111), p(root, 5, 111), 3);
        girder(p(root, -17, 12), p(root, 17, 12), 3);
      }
    }
    for (const t of [-5, 5])
      for (let s = 0; s < length; s += 15) {
        const end = Math.min(length, s + 15);
        girder(p(s, t, height(s) - 7), p(end, t, height(end) - 7), 1.25);
        girder(p(s, t, height(s) - 7), p(end, t), 1.1);
      }
  }
  // Exaggerate the approach grades and pier heights with the terrain,
  // keeping the structure above each deck at its true size.
  const buffers = m.finish();
  for (let i = 0, j = 0; i < buffers.positions.length; i += 3, j += 5) {
    const s = axis.along(buffers.positions[i]!, buffers.positions[i + 2]!);
    buffers.attributes[j] = Math.min(buffers.attributes[j]!, height(s));
  }
  return buffers;
}
