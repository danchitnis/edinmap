import { blenderMeshes } from './blenderMeshes.ts';
import kings from './kings.json' with { type: 'json' };
// Close-range studies on the original OS-grid footprints. Elevations, bays
// and trim are reconstructions, not survey measurements. See docs/sites.md.
import { ShapeUtils, Vector2 } from 'three';
import { type Batch, type V, masonryStyle, flatRoofStyle } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { local } from './frame.ts';

type Face = ReturnType<typeof local>;
const ashlar = 0xb0a088,
  sandstone = 0xc2af91,
  slate = 0x47525c,
  glass = 0x354b58,
  cream = 0xe2dfcc,
  iron = 0x283135,
  bronze = 0x826346;

function panel(
  m: Batch,
  f: Face,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  color: number,
  style = 0,
) {
  m.quad(
    f.p(x - w / 2, y, z),
    f.p(x + w / 2, y, z),
    f.p(x + w / 2, y + h, z),
    f.p(x - w / 2, y + h, z),
    color,
    style,
    w,
    h,
  );
}

// Five rows of three bits, top to bottom. Opaque strokes stay legible in
// both viewers without external font textures or transparent decals.
const font: Record<string, string> = {
  0: '75557',
  1: '26227',
  2: '71747',
  3: '71717',
  4: '55711',
  5: '74717',
  6: '74757',
  7: '71122',
  8: '75757',
  9: '75717',
  A: '25755',
  B: '65656',
  C: '34443',
  D: '65556',
  E: '74647',
  F: '74644',
  G: '34553',
  H: '55755',
  I: '72227',
  J: '11152',
  K: '55655',
  L: '44447',
  M: '57755',
  N: '57775',
  O: '25552',
  P: '65644',
  Q: '25573',
  R: '65655',
  S: '34216',
  T: '72222',
  U: '55557',
  V: '55552',
  W: '55775',
  X: '55255',
  Y: '55222',
  Z: '71247',
};
export function letters(
  m: Batch,
  f: Face,
  text: string,
  x: number,
  y: number,
  z: number,
  size: number,
  col: number,
) {
  const d = size / 5;
  for (const [i, ch] of text.split('').entries()) {
    const rows = font[ch];
    if (!rows) continue;
    for (let k = 0; k < 5; k++)
      for (let j = 0; j < 3; j++)
        if (Number(rows[k]) & (4 >> j))
          panel(
            m,
            f,
            x + (4 * i - 2 * text.length + j + 1) * d,
            y + (4 - k) * d,
            z,
            d * 1.01,
            d * 1.01,
            col,
          );
  }
}

function windowBay(
  m: Batch,
  f: Face,
  x: number,
  y: number,
  w: number,
  h: number,
  trim: number,
  divisions = 2,
  arch = false,
) {
  panel(m, f, x, y, 0.025, w + 0.16, h + 0.16, iron);
  panel(m, f, x, y + 0.08, 0.045, w, h, glass, -11);
  for (let k = 0; k <= divisions; k++)
    panel(
      m,
      f,
      x - w / 2 + (k * w) / divisions,
      y + 0.05,
      0.075,
      k === 0 || k === divisions ? 0.093 : 0.052,
      h + 0.07,
      trim,
    );
  for (const v of [0, 0.68, 1]) panel(m, f, x, y + 0.045 + h * v, 0.08, w + 0.1, 0.072, trim);
  f.box(x, y - 0.09, 0.07, w + 0.38, 0.13, 0.3, trim === iron ? slate : ashlar);
  if (!arch) return;
  const r = w * 0.5,
    base = y + h + 0.1;
  for (let k = 0; k < 12; k++) {
    const point = (i: number, rad: number): V => [
      x + Math.cos((i * Math.PI) / 12) * rad,
      base + Math.sin((i * Math.PI) / 12) * rad,
      0.08,
    ];
    const a = point(k, r),
      b = point(k + 1, r);
    m.tri(f.p(x, base, 0.05), f.p(...a), f.p(...b), glass, -11);
    f.bar(a, b, 0.105, k % 2 ? ashlar : sandstone);
    if (k % 3 === 2) f.bar([x, base, 0.103], point(k + 1, r), 0.033, trim);
  }
  f.box(x, base + r - 0.11, 0.1, 0.25, 0.36, 0.26, sandstone);
}

function pediment(m: Batch, f: Face, x: number, y: number, w: number, h: number, col: number) {
  const a: V = [x - w / 2, y, 0.06],
    b: V = [x, y + h, 0.06],
    c: V = [x + w / 2, y, 0.06];
  m.tri(f.p(...a), f.p(...b), f.p(...c), col, masonryStyle);
  f.bar(a, b, 0.18, sandstone);
  f.bar(b, c, 0.18, sandstone);
  f.box(x, y - 0.22, 0.03, w + 0.56, 0.32, 0.72, sandstone);
}

function turret(m: Batch, x: number, y: number, z: number, r: number) {
  m.tower(x, y - 2, z, 0.35 * r, r, 2, ashlar, 8);
  m.tower(x, y, z, r, r, 8.2, sandstone, 8, masonryStyle);
  for (const h of [0, 4, 8]) m.tower(x, y + h, z, r * 1.1, r * 1.1, 0.25, ashlar, 8);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * Math.PI) / 4;
    m.box(
      x + 0.93 * r * Math.cos(a),
      y + 4.7,
      z + 0.93 * r * Math.sin(a),
      0.5,
      1.95,
      0.08,
      glass,
      a - Math.PI / 2,
      -11,
    );
  }
  m.tower(x, y + 8.2, z, 1.07 * r, 0.85 * r, 0.72, ashlar, 12);
  m.tower(x, y + 8.92, z, 0.85 * r, 0.25 * r, 1.25, ashlar, 12);
  m.tower(x, y + 10.17, z, 0.16, 0, 1.25, bronze, 8);
}

function hotel(m: Batch, f: Face, i: number, w: number, h: number, detail: boolean) {
  const gable = i === 7 || i === 5;
  const street = i === 4;
  const start = street ? 4 : -9.2;
  const bays = gable ? 3 : Math.max(1, Math.round(w / 3.55));
  const pitch = w / bays;
  f.box(w / 2, h - 0.45, 0, w, 0.5, 1.05, sandstone);
  f.box(w / 2, h, 0.04, w, 1.15, 0.38, ashlar);
  if (gable) {
    pediment(m, f, w / 2, h, w, 6.1, ashlar);
    pediment(m, f, w / 2, h + 1.45, w * 0.43, 2.5, sandstone);
    for (const u of [0.65, w - 0.65]) turret(m, ...f.p(u, h - 5.4, 0.35), 1.14);
    windowBay(m, f, w / 2, h + 0.17, 1.35, 1.6, cream, 2, true);
  }
  if (!detail || w < 3) return;
  for (const y of [start, start + 4.3, h - 4.45, h - 0.97])
    f.box(w / 2, y, 0, w, 0.27, 0.74, sandstone);
  for (let j = 0; j < bays; j++) {
    const x = (j + 0.5) * pitch;
    const levels = street ? 4 : 7;
    const floor = (h - start - 0.25) / levels;
    for (let k = 0; k < levels; k++) {
      const ornate = k === 0 || k === levels - 4 || k === levels - 1;
      const width = Math.min(pitch * 0.62, 2.12);
      windowBay(
        m,
        f,
        x,
        start + k * floor + 0.65,
        width,
        Math.min(floor - 1.32, ornate ? 1.72 : 2.65),
        cream,
        2,
        ornate,
      );
      if (!ornate && k === levels - 2)
        pediment(m, f, x, start + (k + 1) * floor - 0.42, width + 0.25, 0.6, sandstone);
    }
    if (!gable && j % 2 === 0) {
      f.box(x, h - 1, -0.22, 2.1, 2.88, 1.7, ashlar);
      pediment(m, f, x, h + 1.84, 2.3, 1.45, sandstone);
      panel(m, f, x, h + 0.11, 0.66, 1.25, 1.53, glass, -11);
    }
    f.box(x - pitch / 2, start, 0.04, 0.37, h - start, 0.48, ashlar);
  }
  if (gable || street) {
    f.box(w / 2, h - 5.4, 0.19, Math.min(w - 0.8, 10), 1.13, 0.42, ashlar);
    letters(m, f, 'THE SCOTSMAN', w / 2, h - 5.18, 0.418, 0.66, iron);
  }
}

function museum(
  m: Batch,
  f: Face,
  i: number,
  w: number,
  h: number,
  detail: boolean,
  modern: boolean,
) {
  if (modern) {
    // The faceted outline wraps the drum. The slit rises around the curve.
    const drum = i < 8 || i >= 28;
    for (let y = 0.3; y < h; y += 1.1) panel(m, f, w / 2, y, 0.016, w, 0.032, 0x997761);
    f.box(w / 2, h - 0.26, 0, w, 0.3, 0.4, 0x877669);
    if (!detail) return;
    if (drum) {
      const level = 5 + ((i + 10) % 38) * 0.5;
      panel(m, f, w / 2, level, 0.04, w, 0.75, glass, -11);
      f.box(w / 2, level - 0.1, 0.07, w, 0.1, 0.36, 0xdcc8aa);
    } else if (w > 5) {
      for (let u = 1.7; u < w - 1; u += 4.3) panel(m, f, u, 3.2, 0.05, 0.62, h - 6.7, glass, -11);
      if (i === 24) {
        f.box(w / 2, -0.55, 0.11, w - 0.55, 4.65, 0.55, iron);
        for (let u = 1.3; u < w - 1; u += 1.5) panel(m, f, u, 0.15, 0.4, 1.33, 3.64, glass, -11);
        f.box(w / 2, 4, 0.78, w, 0.29, 2.55, slate);
        letters(m, f, 'MUSEUM OF SCOTLAND', w / 2, 5, 0.08, 0.61, iron);
      }
    }
    return;
  }
  if (w < 2) return;
  const front = i === 47 || i === 49 || i === 50 || i === 52;
  const count = Math.max(1, Math.round(w / 4.1)),
    pitch = w / count;
  for (const y of [4.55, 10.6, h - 0.6]) f.box(w / 2, y, 0, w, 0.48, 0.85, sandstone);
  if (!detail) return;
  for (let j = 0; j < count; j++) {
    const x = pitch * (j + 0.5);
    const width = Math.min(pitch * 0.63, 2.4);
    windowBay(m, f, x, 0.42, width, 2.25, iron, 2, true);
    windowBay(m, f, x, 5.8, width, 2.68, cream, 3, true);
    windowBay(m, f, x, 11.95, width, 3.65, cream, 3, true);
    if (front) {
      f.shaft(x - pitch / 2, 5, 0.27, 0.26, 0.21, h - 5.55, sandstone);
      for (const y of [5, 10.36, h - 1.02]) f.box(x - pitch / 2, y, 0.22, 0.78, 0.5, 0.86, ashlar);
      f.box(x, h - 0.1, 0.18, pitch, 0.92, 0.32, ashlar);
      for (let k = -2; k <= 2; k++) panel(m, f, x + 0.53 * k, h, 0.36, 0.26, 0.59, iron);
    }
  }
  if (i === 50) {
    const x = w / 2;
    pediment(m, f, x, h, 17, 4.1, sandstone);
    for (let j = -1; j <= 1; j++) {
      const u = x + j * pitch;
      f.box(u, -1, 0.18, pitch - 0.32, 4.9, 0.52, iron);
      for (const dx of [-0.75, 0.75]) panel(m, f, u + dx, 0.08, 0.46, 1.39, 3.4, glass, -11);
      f.box(u, 4, 0.65, pitch, 0.25, 1.7, slate);
    }
    f.box(x, 4.4, 0.28, 16, 1.1, 0.53, ashlar);
    letters(m, f, 'NATIONAL MUSEUM OF SCOTLAND', x, 4.65, 0.56, 0.6, iron);
  }
}

// Grid metres, ordered from the left edge of each street-facing wall.
// The same survey lines drive the Blender reliefs and both collision maps.
export const gateWalls = [
  [4347.58, 1760.44, 4342.05, 1764.1, 74.94],
  [4339.2, 1759.8, 4325.45, 1750.75, 75.13],
  [4316.1, 1755.15, 4317.2, 1748.35, 75.91],
] as const;
export const siteObstacles: [number, number, number][] = gateWalls.flatMap(([x, z, u, v]) => {
  const steps = Math.ceil(Math.hypot(u - x, v - z) / 0.42);
  return Array.from({ length: steps + 1 }, (_, i): [number, number, number] => [
    Math.round(10 * (x + ((u - x) * i) / steps)),
    Math.round(10 * (z + ((v - z) * i) / steps)),
    3,
  ]);
});
export const kingsParts = new Map([
  [47629842, 2],
  [47629886, 4],
  [47629876, 9],
  [440456888, 19],
  [1994071024, 50],
]);
const kingsMesh = blenderMeshes(
  kings,
  [4180, 70, 1840],
  new Set([0xa08f7b, 0x90816e, 0x988976, 0x97846d, 0x7a6d5e, 0xa6967e, 0x90806c]),
);

function engineering(
  m: Batch,
  f: Face,
  id: number,
  i: number,
  w: number,
  h: number,
  detail: boolean,
) {
  const forum = id === 12351298,
    works = id === 47629872;
  f.box(w / 2, h - 0.17, 0, w, 0.28, 0.46, slate);
  if (w < 1.6 || !detail) return;
  const n = Math.max(1, Math.round(w / (forum ? 3.65 : 3.03))),
    pitch = w / n;
  const levels = forum ? 5 : works ? 2 : 4;
  const storey = h / levels;
  const stair = forum && (i === 5 || i === 6);
  for (let k = 0; k < levels; k++) {
    if (works) f.box(w / 2, k * storey + 0.23, 0, w, 0.15, 0.3, slate);
    for (let j = 0; j < n; j++) {
      const x = pitch * (j + 0.5);
      const full = stair || (forum && k === 0);
      const width = full ? pitch - 0.18 : pitch * (forum ? 0.52 : 0.74);
      windowBay(
        m,
        f,
        x,
        k * storey + (full ? 0.1 : 0.94),
        width,
        full ? storey - 0.27 : storey - 1.45,
        works ? cream : iron,
        forum ? 1 : 2,
      );
      if (forum) f.box(x - pitch / 2, k * storey, 0, 0.27, storey, 0.59, 0x925b46);
    }
  }
  if (forum && i === 3) {
    f.box(w / 2, -0.45, 0.12, w - 0.36, 4.47, 1.82, iron);
    const x = w * 0.48;
    for (let j = -1; j <= 1; j++) {
      panel(m, f, x + j * 1.04, 0.02, 1.05, 0.98, 2.74, glass, -11);
      panel(m, f, x + j * 1.04, 2.05, 1.07, 0.98, 0.06, cream);
    }
    f.box(x, 3, 1, 4.95, 0.21, 2.26, slate);
    letters(m, f, 'ENGINEERING FORUM', w * 0.5, 3.37, 1.05, 0.49, cream);
  }
  if (works && i === 2) {
    f.box(w / 2, -0.4, 0.02, 10.5, 6.5, 0.64, 0x544936);
    for (let k = 0; k < 18; k++) panel(m, f, w / 2, 0.12 + k * 0.31, 0.36, 9.8, 0.29, 0x7b8383);
    f.box(w / 2, 6.05, 0.45, w, 1.9, 1.73, 0xb3b3ac);
  }
}

// Target heights in metres above the local building datum. The Forum's
// source lidar predates completion. Use its five mapped storeys.
const sites = new Map<number, [number, number]>([
  [47629872, [8.1, 0x937d61]],
  [261399754, [16.6, 0x9e9684]],
  [12351298, [19.6, 0x995c46]],
  [934453366, [18.85, 0xb4a18a]],
  [3186066754, [21.25, 0xd3ad8b]],
  [579457452, [25.8, 0xab9277]],
  [577848354, [15.5, 0x99836d]],
]);

export function architecture(m: Batch, b: Building, detail = true) {
  const [id, y, , , , , rings] = b;
  const part = kingsParts.get(id);
  if (part !== undefined) {
    m.anchor = y / 10;
    kingsMesh(m, part);
    return true;
  }
  const study = sites.get(id);
  if (!study || rings.length !== 1) return false;
  const [h, color] = study,
    base = y / 10;
  const hotelWing = id === 579457452,
    modern = id === 3186066754;
  const roof = modern ? 0x897a6f : slate;
  const ring = rings[0]!;
  const points: Vector2[] = [];
  for (let j = 0; j < ring.length; j += 2)
    points.push(new Vector2(ring[j]! / 10, ring[j + 1]! / 10));
  m.anchor = base;
  const at = (p: Vector2, height: number): V => [p.x, base + height, p.y];
  for (const [a, c, d] of ShapeUtils.triangulateShape(points, []))
    m.tri(at(points[a!]!, h), at(points[c!]!, h), at(points[d!]!, h), roof, flatRoofStyle);
  for (const [i, p] of points.entries()) {
    const q = points[(i + 1) % points.length]!,
      w = p.distanceTo(q);
    const t = Math.atan2(q.y - p.y, q.x - p.x);
    const f = local(m, p.x, base, p.y, t);
    const stone = hotelWing || id === 934453366;
    m.quad(at(p, -20), at(q, -20), at(q, h), at(p, h), color, stone ? masonryStyle : 0, w, h + 20);
    if (hotelWing) hotel(m, f, i, w, h, detail);
    else if (id === 577848354) {
      f.box(w / 2, h, 0, w, 0.26, 0.46, sandstone);
      if (detail && w > 2)
        for (let k = 1.4; k < w; k += 3) windowBay(m, f, k, -3, 1.38, 3.51, iron, 2, true);
    } else if (modern || id === 934453366) museum(m, f, i, w, h, detail, modern);
    else engineering(m, f, id, i, w, h, detail);
  }
  if (hotelWing) {
    for (const [x, z, t] of [
      [3367.5, -1255, -0.255],
      [3394, -1251, -0.255],
    ] as const) {
      const f = local(m, x, base, z, t);
      for (const s of [-1, 1])
        m.quad(
          f.p(s * 7.8, h, -10),
          f.p(s * 7.8, h, 10),
          f.p(0, h + 5.75, 10),
          f.p(0, h + 5.75, -10),
          slate,
        );
      for (const s of [-1, 1]) f.box(s * 5, h, s * 4, 1.55, 4.6, 2.1, ashlar, masonryStyle);
    }
  }
  if (id === 577848354) turret(m, 3377.1, base + 6, -1266.12, 2.32);
  if (modern) {
    for (const y0 of [h, h + 1.9]) m.tower(3221.85, base + y0, -801.6, 6.4, 6.4, 0.31, slate, 28);
    m.tower(3221.85, base + h, -801.6, 6.05, 6.05, 2, glass, 28);
  }
  if (id === 934453366) {
    const f = local(m, 3314, base, -806, -0.335);
    for (let j = -2; j <= 2; j++) {
      for (const s of [-1, 1])
        m.quad(
          f.p(-35, h, j * 9 + s * 4.5),
          f.p(35, h, j * 9 + s * 4.5),
          f.p(35, h + 3, j * 9),
          f.p(-35, h + 3, j * 9),
          j === 0 ? glass : slate,
        );
      if (detail)
        for (let k = -34; k <= 34; k += 3)
          for (const s of [-1, 1]) f.bar([k, h, j * 9 + s * 4.5], [k, h + 3, j * 9], 0.095, iron);
    }
  }
  return true;
}
