import { ShapeUtils, Vector2 } from 'three';
import { Batch, deckStyle, foliageStyle, roofStyle, flatRoofStyle, type V } from './geometry.ts';
import { type Building, type Edge, type Tree, type Tile, edgePoint } from './data.ts';

const stone = [
  0x93877a, 0xc0aa8d, 0xb3a18a, 0xc7b69c, 0xb0aba2, 0x9c9e9b, 0x908271, 0x998875, 0xb6aa95,
];
const slate = 0x535966;
function roofColour(tags: Building[7], name: string) {
  const [, material, colour] = tags ?? [];
  if (colour && /^#[0-9a-f]{6}$/i.test(colour)) return Number.parseInt(colour.slice(1), 16);
  if (name === 'waverley' || material === 'glass') return 0x8a9da3;
  if (material === 'metal' || material === 'zinc') return 0x82898b;
  if (material === 'grass') return 0x728550;
  if (material === 'roof_tiles' || colour === 'red') return 0x985d47;
  if (material === 'tar_paper' || colour === 'black') return 0x46474a;
  return slate;
}
export const openModels = ['scott', 'stewart', 'national', 'nelson'];
export function building(m: Batch, b: Building, passages: Edge[], detail: boolean) {
  const [id, base, height, kind, , name, rings] = b;
  if (openModels.includes(name)) return;
  const y = base / 10;
  m.anchor = y;
  const h = name === 'balmoral' ? 29 : height / 10;
  const color = stone[kind]! - (id % 8) * 0x020202;
  const contours = rings.map((r) => {
    const points: Vector2[] = [];
    for (let i = 0; i < r.length; i += 2) points.push(new Vector2(r[i]! / 10, r[i + 1]! / 10));
    return points;
  });
  const outer = contours[0]!;
  if (outer.length < 3) return;
  // A continuous ridge along the longest edge. Split crossing roof triangles at the ridge.
  let axis = new Vector2();
  for (const [i, a] of outer.entries()) {
    const vec = a.clone().sub(outer[(i + 1) % outer.length]!);
    if (vec.lengthSq() > axis.lengthSq()) axis = vec;
  }
  axis.normalize().rotateAround(new Vector2(), Math.PI / 2);
  const across = outer.map((a) => a.dot(axis)),
    min = Math.min(...across),
    max = Math.max(...across);
  const mid = (min + max) / 2;
  const shape = b[7]?.[0];
  const pitched =
    shape === 'gabled' ||
    shape === 'hipped' ||
    shape === 'half-hipped' ||
    (shape !== 'flat' && kind !== 4 && kind !== 5 && kind !== 8);
  const pitch = pitched && !name && max > min ? Math.min(h * 0.24, 3.2, (max - min) * 0.28) : 0;
  const eave = y + h - pitch;
  const dist = (a: Vector2) => a.dot(axis) - mid;
  const roof = (a: Vector2): V => [
    a.x,
    y + h - (pitch * Math.abs(dist(a))) / Math.max(0.01, mid - min),
    a.y,
  ];
  function split(a: Vector2, b: Vector2) {
    return a.clone().lerp(b, dist(a) / (dist(a) - dist(b)));
  }
  const faces = ShapeUtils.triangulateShape(outer, contours.slice(1));
  const all = contours.flat();
  // A shared interior sample keeps every face of one roof in the same palette.
  // An arithmetic polygon centroid can fall in a courtyard or outside an L.
  let largest = 0;
  const probe = outer[0]!.clone();
  for (const face of faces) {
    const a = all[face[0]!]!,
      b = all[face[1]!]!,
      c = all[face[2]!]!;
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (area > largest) {
      largest = area;
      probe
        .copy(a)
        .add(b)
        .add(c)
        .multiplyScalar(1 / 3);
    }
  }
  const sample = [probe.x, probe.y, probe.x, probe.y, probe.x, probe.y];
  const covering = roofColour(b[7], name);
  // Encode the bearing as a fraction of the style. Computing it per fragment
  // from screen derivatives makes tile seams jitter on distant pitched roofs.
  const roofCode = (pitch ? roofStyle : flatRoofStyle) - axis.angle() / (4 * Math.PI);
  for (const face of faces) {
    const pts = face.map((i) => all[i]!);
    if (!pitch) {
      m.tri(roof(pts[0]!), roof(pts[1]!), roof(pts[2]!), covering, roofCode, sample);
      continue;
    }
    for (const side of [-1, 1]) {
      const tri: V[] = [];
      for (const [i, a] of pts.entries()) {
        const next = pts[(i + 1) % 3]!;
        if (side * dist(a) >= 0) tri.push(roof(a));
        if (dist(a) * dist(next) < 0) tri.push(roof(split(a, next)));
      }
      for (let i = 2; i < tri.length; i++)
        m.tri(tri[0]!, tri[i - 1]!, tri[i]!, covering, roofCode, sample);
    }
  }
  let chimney = false;
  for (const ring of contours)
    for (const [i, a] of ring.entries()) {
      const end = ring[(i + 1) % ring.length]!;
      const length = a.distanceTo(end);
      if (length < 0.01) continue;
      const cuts = [0, 1];
      if (pitch && dist(a) * dist(end) < 0) cuts.push(dist(a) / (dist(a) - dist(end)));
      const near = detail
        ? passages.filter((e) => edgePoint(e, a.x * 10, a.y * 10).dist < length * 10 + 22)
        : [];
      if (near.length) for (let k = 1; k < length; k++) cuts.push(k / length);
      cuts.sort((a, b) => a - b);
      for (let k = 1; k < cuts.length; k++) {
        const lo = cuts[k - 1]!,
          hi = cuts[k]!;
        const p = a.clone().lerp(end, lo),
          q = a.clone().lerp(end, hi);
        const gap = near.some((e) => edgePoint(e, (p.x + q.x) * 5, (p.y + q.y) * 5).dist < 14);
        const floor = y + (gap ? 3.6 : -12);
        const u = roof(p),
          v = roof(q);
        const top = Math.min(eave, u[1], v[1]);
        // Start each section at its actual distance from the corner so the window
        // rhythm continues over a ridge split or an open passage.
        // The City Art Centre has arched openings. Fruitmarket combines
        // a stone market hall and a glazed shopfront facing Market Street.
        const style = id === 141672882 ? 9 : id === 141653012 ? (a.x > 3306 ? 10 : 2) : kind;
        const start = lo * length;
        m.quad(
          [p.x, floor, p.y],
          [q.x, floor, q.y],
          [q.x, top, q.y],
          [p.x, top, p.y],
          color,
          style,
          (hi - lo) * length,
          top - y,
          floor - y,
          start,
        );
        if (pitch) m.quad([p.x, top, p.y], [q.x, top, q.y], v, u, color);
      }
      if (detail && length > 3 && kind > 0 && kind !== 5) {
        const t = Math.atan2(end.y - a.y, end.x - a.x);
        const cx = (a.x + end.x) / 2,
          cz = (a.y + end.y) / 2;
        m.box(cx, eave - 0.28, cz, length, pitch ? 0.28 : 0.57, 0.4, 0x91816b, t);
        if (h > 5) m.box(cx, y + 3.35, cz, length, 0.18, 0.24, 0xa8967d, t);
      }
      if (detail && length > 4 && pitch && kind && !chimney) {
        const pt = a.clone().lerp(end, 0.32);
        pt.addScaledVector(axis, -dist(pt) * 0.7);
        if (outer.length <= 12) {
          m.box(pt.x, eave - 0.3, pt.y, 1.25, pitch + 1, 0.75, 0x897463);
          m.box(pt.x, y + h + 0.65, pt.y, 1.42, 0.21, 0.92, 0x5b514a);
          for (let n = -1; n <= 1; n++)
            m.tower(pt.x + n * 0.4, y + h + 0.85, pt.y, 0.13, 0.12, 0.42, 0x98583b, 6);
        }
        chimney = true;
      }
    }
}
function plant(m: Batch, t: Tree, detail: boolean) {
  const [tx, tz, ty, ht, spread, dx, dz, form] = t,
    x = tx / 10,
    z = tz / 10,
    y = ty / 10,
    h = ht / 10,
    r = spread / 10;
  m.anchor = y;
  const a = x + dx / 10,
    c = z + dz / 10;
  const shade = [0x657838, 0x657c47, 0x839443, 0x556d39, 0x708853, 0x8b9848][
    Math.abs(tx + tz) % 6
  ]!;
  const trunk = Math.min(0.53, h * 0.021);
  m.tower(x, y - 1, z, trunk, trunk * 0.58, h * 0.63 + 1, 0x604738, detail ? 7 : 4);
  if (form === 2) {
    for (let i = 0; i < 3; i++)
      m.tower(
        a,
        y + h * (0.17 + i * 0.2),
        c,
        r * (1 - i * 0.22),
        0,
        h * (0.55 - i * 0.06),
        0x345a44 + i * 0x050604,
        8,
        foliageStyle,
      );
    return;
  }
  const depth = Math.min(h * 0.72, r * 2.25);
  // Share the offset crown centre across lobes so adjacent faces move together.
  const centre = [a, c, a, c, a, c];
  function crown(cx: number, cy: number, cz: number, width: number, height: number, seed: number) {
    const n = detail ? 7 : 5;
    const p = (i: number, up: boolean): V => {
      const ang = ((i + (up ? 0.4 : 0)) * Math.PI * 2) / n + tx;
      const w = width * (0.8 + 0.16 * Math.sin(ang * 5 + seed));
      return [
        cx + Math.cos(ang) * w,
        cy + height * ((up ? 0.18 : -0.21) + 0.09 * Math.sin(3 * ang)),
        cz + Math.sin(ang) * w,
      ];
    };
    for (let i = 0; i < n; i++) {
      const u = p(i, true),
        v = p(i + 1, true),
        b = p(i, false),
        d = p(i + 1, false);
      m.tri(u, v, [cx, cy + height * 0.5, cz], shade + 0x101106, foliageStyle, centre);
      m.tri(b, d, v, shade, foliageStyle, centre);
      m.tri(b, v, u, shade, foliageStyle, centre);
      m.tri(b, d, [cx, cy - height * 0.49, cz], shade - 0x101005, foliageStyle, centre);
    }
  }
  crown(a, y + h - depth / 2, c, r, depth, tx);
  if (detail)
    for (let i = 0; i < 5; i++) {
      const theta = i * 2.4 + tz,
        u = a + Math.cos(theta) * r * 0.62,
        v = c + Math.sin(theta) * r * 0.62;
      const by = y + h - depth * (0.46 + 0.15 * Math.cos(theta));
      crown(u, by, v, r * 0.57, depth * 0.67, i);
      const top: V = [u, by, v];
      const low = y + h * 0.38;
      m.tri([x - trunk, low, z], [x + trunk, low, z], top, 0x584232);
      m.tri([x, low, z - trunk], [x, low, z + trunk], top, 0x584232);
    }
}
export function geometry(tile: Tile, detail: boolean) {
  const m = new Batch();
  for (const b of tile.b) building(m, b, tile.p, detail);
  for (const t of tile.t) plant(m, t, detail);
  for (const [x, z, u, v, y, h, w] of [...tile.d, ...(detail ? tile.w : [])]) {
    const len = Math.hypot(u - x, v - z);
    if (!len) continue;
    m.anchor = (y + h) / 20;
    if (w) {
      const dx = ((v - z) / len) * w,
        dz = ((x - u) / len) * w;
      m.quad(
        [(x - dx) / 10, y / 10, (z - dz) / 10],
        [(x + dx) / 10, y / 10, (z + dz) / 10],
        [(u + dx) / 10, h / 10, (v + dz) / 10],
        [(u - dx) / 10, h / 10, (v - dz) / 10],
        0x807e79,
        deckStyle,
      );
    } else
      m.quad(
        [x / 10, y / 10 - 1, z / 10],
        [u / 10, h / 10 - 1, v / 10],
        [u / 10, h / 10 + 1.2, v / 10],
        [x / 10, y / 10 + 1.2, z / 10],
        0x978574,
      );
  }
  return m.finish();
}
