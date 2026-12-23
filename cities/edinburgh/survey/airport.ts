import { ShapeUtils, Vector2 } from 'three';
// Edinburgh airfield. Source geometry in grid decimetres, rebuilt by
// pipeline/airfield.py. Keep paint separate from navigation and walkable grade.
import type { Batch } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { local } from './frame.ts';
import field from './airfield.json' with { type: 'json' };

export function airportTower(m: Batch, _b: Building, y: number) {
  const f = local(m, -7601.9, y, -847, 0);
  // Phase 5 returns constrain the skirt and cab. The laser misses the
  // underside of the upper flare, so its profile follows the side views.
  const profile: [number, number][] = [
    [-1, 14.25],
    [5, 13.6],
    [10, 11.65],
    [15, 8.75],
    [20, 5.82],
    [24, 4.28],
    [28, 3.82],
    [34, 3.86],
    [38, 4.14],
    [42, 5.1],
    [46, 6.25],
    [51, 7.85],
  ];
  const n = 32,
    step = (2 * Math.PI) / n;
  for (let j = 1; j < profile.length; j++) {
    const [h, a] = profile[j - 1]!,
      [top, b] = profile[j]!;
    f.shaft(0, h, 0, a, b, top - h, 0x78818c, n);
    // Crossing zinc seams. Two narrow diagonal strips per panel, carried
    // across ring boundaries to keep the diamond pattern continuous.
    for (let i = 0; i < n; i += 2)
      for (const sign of [-1, 1]) {
        const start = (i + ((j - 1) % 2)) * step,
          end = start + sign * step;
        f.bar(
          [a * Math.cos(start), h, a * Math.sin(start)],
          [b * Math.cos(end), top, b * Math.sin(end)],
          0.087,
          0x515966,
        );
      }
  }
  f.shaft(0, 51, 0, 7.94, 7.94, 0.54, 0x3d454c, n);
  f.shaft(0, 51.54, 0, 5.04, 5.76, 4.54, 0x264955, n);
  for (let i = 0; i < n; i += 2) {
    const s = Math.sin(i * step),
      c = Math.cos(i * step);
    f.bar([5.05 * c, 51.54, 5.05 * s], [5.78 * c, 56.08, 5.78 * s], 0.125, 0x293338);
    f.shaft(7.6 * c, 51.54, 7.6 * s, 0.06, 0.06, 0.95, 0x424b50, 5);
    f.bar(
      [7.6 * c, 52.49, 7.6 * s],
      [7.6 * Math.cos((i + 2) * step), 52.49, 7.6 * Math.sin((i + 2) * step)],
      0.064,
      0x424b50,
    );
  }
  f.shaft(0, 56.08, 0, 6.17, 6, 0.62, 0x3d4147, n);
  f.shaft(0, 56.7, 0, 4.82, 4.25, 1.22, 0x878d90, n);
  f.shaft(0, 57.92, 0, 0.24, 0.12, 3.9, 0x545d64);
  f.shaft(0, 61.82, 0, 0.21, 0.21, 0.29, 0xcb4543);
}

// Flush façade strips use just the exterior face. A full solid per
// mullion is prohibitively expensive on the 195-edge terminal.
function strip(
  f: ReturnType<typeof local>,
  x: number,
  h: number,
  w: number,
  t: number,
  depth: number,
  colour: number,
  m: Batch,
) {
  m.quad(
    f.p(x, h, depth),
    f.p(x + w, h, depth),
    f.p(x + w, h + t, depth),
    f.p(x, h + t, depth),
    colour,
  );
}

// The open decks have continuous cream edge beams wrapping the two curved
// ramps. Follow every edge of the mapped outline, including the short chords.
export function airportParking(m: Batch, b: Building, y: number) {
  const ring = b[6][0]!,
    h = b[2] / 10;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length,
      x = ring[i]! / 10,
      z = ring[i + 1]! / 10;
    const dx = ring[j]! / 10 - x,
      dz = ring[j + 1]! / 10 - z,
      w = Math.hypot(dx, dz);
    if (w < 0.05) continue;
    const f = local(m, x, y, z, Math.atan2(dz, dx));
    strip(f, 0, -1, w, h + 1, 0, 0x323639, m);
    for (let j = 0; j <= 5; j++)
      strip(f, -0.06, (j * h) / 5 - 0.57, w + 0.12, 0.72, 0.09, 0xd7d2c1, m);
    const bays = Math.ceil(w / 7.5);
    for (let j = 0; j < bays; j++)
      strip(f, (w * j) / bays - 0.17, -0.5, 0.34, h + 1, 0.13, 0xb9b6a9, m);
  }
  // Use the original footprint for a flat, closed top.
  flatRoof(m, b, y + h, 0x777976);
}
function flatRoof(m: Batch, b: Building, y: number, colour: number) {
  const contours = b[6].map((r) =>
    Array.from({ length: r.length / 2 }, (_, i) => new Vector2(r[i * 2]! / 10, r[i * 2 + 1]! / 10)),
  );
  const faces = ShapeUtils.triangulateShape(contours[0]!, contours.slice(1)),
    all = contours.flat();
  function corner(index: number): [number, number, number] {
    const v = all[index]!;
    return [v.x, y, v.y];
  }
  for (const [a, b, c] of faces) m.tri(corner(a!), corner(b!), corner(c!), colour);
}

// Dark window ribbons on the apron side. Preserve the inset courts and
// long narrow piers. The landside entrance faces across the short-stay deck.
export function airportTerminal(m: Batch, b: Building, y: number) {
  const h = b[2] / 10;
  flatRoof(m, b, y + h, 0x999da0);
  for (const ring of b[6]) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length,
        x = ring[i]! / 10,
        z = ring[i + 1]! / 10;
      const dx = ring[j]! / 10 - x,
        dz = ring[j + 1]! / 10 - z,
        w = Math.hypot(dx, dz);
      if (w < 0.04) continue;
      const f = local(m, x, y, z, Math.atan2(dz, dx));
      const front = ring === b[6][0] && x === -7452.8 && z === -1127.1;
      const skin = front ? 0x354351 : 0xbabbb9;
      m.quad(f.p(0, -2, 0), f.p(w, -2, 0), f.p(w, h, 0), f.p(0, h, 0), skin);
      if (front) {
        f.box(w / 2, h - 1, 0.43, w + 1, 1.2, 1.14, 0x31363d);
        for (const u of [0, w]) f.box(u, -1, 0.4, 0.83, h + 1, 1.08, 0x32353d);
        for (let k = 0; k < 14; k++) {
          const u = ((k + 0.5) * w) / 14;
          f.box(u, 4, 0.13, 0.12, h - 5, 0.31, 0x53626c);
          for (let r = 0; r < 3; r++)
            if ((k + r) % 2 === 0) f.box(u, 4.45 + r * 2.93, 0.36, 0.32, 2.34, 0.2, 0xb9bdcd);
        }
        for (let k = 0; k < 6; k++) {
          const u = ((k + 1) * w) / 7;
          f.box(u, 0, 0.24, 3.52, 3.61, 0.57, 0x182837);
          for (const shift of [-1.7, 0, 1.7]) f.box(u + shift, 0, 0.62, 0.11, 3.5, 0.13, 0xc3c7c4);
          f.box(u, 3.5, 0.62, 3.55, 0.28, 0.18, 0xd1d3cf);
        }
      } else if (w > 6) {
        strip(f, 0, 5.3, w, 4.1, 0.06, 0x465462, m);
        strip(f, 0, h - 0.42, w, 0.42, 0.08, 0xd5d5d0, m);
        const n = Math.ceil(w / 5);
        for (let j = 1; j < n; j++) strip(f, (j * w) / n - 0.09, 4.95, 0.18, 5, 0.13, 0x909da5, m);
      }
    }
  }
}

export function airfield(ctx: CanvasRenderingContext2D, x: number, z: number, span: number) {
  if (x + span < -9500 || x > -6000 || z + span < -2100 || z > -500) return false;
  ctx.save();
  function shape(line: number[]) {
    ctx.beginPath();
    ctx.moveTo(line[0]! / 10, line[1]! / 10);
    for (let j = 2; j < line.length; j += 2) ctx.lineTo(line[j]! / 10, line[j + 1]! / 10);
  }
  ctx.fillStyle = '#939393';
  for (const line of Object.values(field.apron)) {
    shape(line);
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Paved width estimated where the way lacks a width tag.
  for (const [width, paint] of [
    [21, '#737679'],
    [0.65, '#dcc069'],
  ] as const) {
    ctx.strokeStyle = paint;
    ctx.lineWidth = width;
    for (const line of Object.values(field.taxiway)) {
      shape(line);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
  ctx.lineWidth = 45;
  ctx.strokeStyle = '#53575b';
  for (const line of Object.values(field.runway)) {
    shape(line);
    ctx.stroke();
  }
  const main = field.runway[4147210],
    dx = (main.at(-2)! - main[0]!) / 10,
    dz = (main.at(-1)! - main[1]!) / 10;
  const length = Math.hypot(dx, dz);
  ctx.translate(main[0]! / 10, main[1]! / 10);
  ctx.rotate(Math.atan2(dz, dx));
  ctx.fillStyle = '#ecebe2';
  for (const side of [-1, 1]) ctx.fillRect(0, side * 21.3 - 0.35, length, 0.7);
  // Visual markings in metres. No fonts or external runway textures.
  // Approximate 24 and 06 numerals as painted bars at the two thresholds.
  const segments = [
    [0, 0, 1.35, 6],
    [0, 0, 7, 1.3],
    [0, 4.7, 7, 1.3],
    [6.3, 0, 1.4, 6],
    [6.3, 0, 7, 1.3],
    [6.3, 4.7, 7, 1.3],
    [12, 0, 1.3, 6],
  ] as const;
  const digits = [
    [0, 2, 3, 4, 6],
    [1, 2, 3, 5],
    [0, 1, 2, 4, 5, 6],
    [0, 1, 3, 4, 5, 6],
  ];
  for (let i = 0; i < 2; i++) {
    for (let d = 0; d < 2; d++)
      for (const j of digits[i * 2 + d]!) {
        const [u, v, w, h] = segments[j]!;
        ctx.fillRect(60 - u - w, v + d * 9 - 7.5, w, h);
      }
    for (const side of [-1, 1]) {
      for (let n = 0; n < 6; n++) ctx.fillRect(8, side * (2.25 + 3.2 * n) - 0.9, 30, 1.8);
      ctx.fillRect(300, side * 12 - 3, 45, 6);
      for (const offset of [150, 450, 600]) ctx.fillRect(offset, side * 13 - 1.5, 23, 3);
    }
    ctx.translate(length, 0);
    ctx.rotate(Math.PI);
  }
  for (let u = 80; u < length - 80; u += 60) ctx.fillRect(u, -0.6, 30, 1.2);
  ctx.restore();
  return true;
}
