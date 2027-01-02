import { faceLevel } from './grounding.ts';
import { barrier, faceCuts, linePassages, type Opening } from './access.ts';
import { spacing } from './survey/housing.ts';
import type { Surface } from './frontages.ts';
import { crownOffset } from './crown.ts';
import { castleBuildings } from './castle.ts';
import { castleMesh } from './castleMesh.ts';
import { stationCell } from './dean.ts';
import { bridgePaint } from './bridgePaint.ts';
import { spanMeshes } from './spans.ts';
import { deckMeshes } from './deanMesh.ts';
import { arches, boardwalk, shopfronts, terraceWalk } from './arches.ts';
import { type Grade, fittedHeight } from './grades.ts';
import { bridgeCell, terraceCell, frontage, regent } from './oldTown.ts';
import { MathUtils, ShapeUtils, Vector2 } from 'three';
import {
  Batch,
  masonryStyle,
  foliageStyle,
  roofStyle,
  flatRoofStyle,
  type V,
} from '../../shared/geometry.ts';
import {
  type Building,
  type Detail,
  type Profile,
  type Edge,
  type Tree,
  type Tile,
  edgePoint,
} from './data.ts';

const stone = [
  0x93877a, 0xc0aa8d, 0xb3a18a, 0xc7b69c, 0xb0aba2, 0x9c9e9b, 0x908271, 0x998875, 0xb6aa95,
];
const slate = 0x535966;
// Corresponding district shader paints. Mapped entrances keep their position.
const doorColours = [
  undefined,
  0xdbd9ca,
  0x1b1d20,
  0x8f1d1a,
  0x13366b,
  0x1b4d30,
  0x666b70,
  0x54301c,
  0xdbd9ca,
];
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
function validProfile(r: Profile | undefined): r is Profile {
  return (
    Array.isArray(r) &&
    r.length === 5 &&
    r.every(Number.isFinite) &&
    r[0] >= 1 &&
    r[0] <= 3 &&
    r[1] >= 20 &&
    r[1] <= 850 &&
    r[2] >= 0 &&
    r[2] <= r[1] - 15 &&
    r[3] >= 0 &&
    r[3] < 180 &&
    r[4] >= 0 &&
    r[4] <= 2000
  );
}

// A hip is the lower envelope of four planes. Clip each earcut triangle to
// each face, preserving the same edge positions on adjacent triangles.
type Plane = (pt: Vector2) => number;
function clipped(triangle: Vector2[], plane: Plane, planes: Plane[]) {
  let polygon = triangle;
  for (const other of planes) {
    if (other === plane) continue;
    const next: Vector2[] = [];
    for (const [i, a] of polygon.entries()) {
      const b = polygon[(i + 1) % polygon.length]!;
      const da = plane(a) - other(a),
        db = plane(b) - other(b);
      if (da <= 0) next.push(a);
      if (da * db < 0) next.push(a.clone().lerp(b, da / (da - db)));
    }
    polygon = next;
  }
  return polygon;
}

export function building(
  m: Batch,
  b: Building,
  passages: Edge[],
  detail: boolean,
  extra?: Detail,
  grade?: Grade,
  reliefEdge?: ReadonlySet<number>,
  finish?: Surface,
  openings?: Opening[],
) {
  const [id, base, height, kind, , name, rings] = b;
  if (openModels.includes(name)) return;
  if (
    extra?.tower &&
    kind === 6 &&
    extra.tower.length === 6 &&
    extra.tower.every(Number.isFinite)
  ) {
    const [tx, tz, tw, td, angle, th] = extra.tower;
    const x = tx / 10,
      z = tz / 10,
      w = tw / 10,
      d = td / 10,
      t = (angle * Math.PI) / 180,
      top = (base + th) / 10;
    m.anchor = base / 10;
    const start = (base + height * 0.55) / 10;
    if (w > 0 && d > 0 && top > start) {
      m.box(x, start, z, w, top - start, d, 0xa39882, t);
      for (const h of [top - 0.45, top - 3.7])
        m.box(x, h, z, w + 0.26, 0.28, d + 0.26, 0x817967, t);
      m.box(x, top - 0.08, z, w + 0.08, 0.14, d + 0.08, 0x655f57, t);
      if (detail)
        for (const side of [-1, 1])
          for (const offset of [-0.6, 0.6]) {
            const cs = Math.cos(t),
              sn = Math.sin(t);
            m.box(
              x + offset * cs - side * d * 0.5 * sn,
              top - 3.22,
              z + side * d * 0.5 * cs + offset * sn,
              0.68,
              1.94,
              0.08,
              0x393631,
              t,
            );
            m.box(
              x + side * w * 0.5 * cs - offset * sn,
              top - 3.22,
              z + offset * cs + side * w * 0.5 * sn,
              0.08,
              1.94,
              0.68,
              0x393631,
              t,
            );
          }
    }
  }
  if (
    !name &&
    !openings &&
    Array.isArray(extra?.parts) &&
    extra.parts.length &&
    extra.parts.every(
      (part) =>
        Array.isArray(part) &&
        validProfile(part[1]) &&
        Array.isArray(part[0]) &&
        part[0].length &&
        part[0].every(
          (r) => Array.isArray(r) && r.length >= 6 && !(r.length % 2) && r.every(Number.isFinite),
        ),
    )
  ) {
    for (const [rings, profile] of extra.parts) {
      const piece: Building = [...b];
      piece[6] = rings;
      building(m, piece, passages, detail, { r: profile }, grade);
    }
    return;
  }
  const profile = !name && validProfile(extra?.r) ? extra.r : undefined;
  // The mapped shops form the retaining structure of Victoria Terrace.
  // Their roof is a pavement. Use the same surface datum as the path.
  const shops = id === 85938156 || id === 85935752;
  // The exposed lower wall beside the bend behind the Castle Gatehouse.
  const castleWall = id === 610023924;
  const arcade = id === 577562456 || id === 577562476;
  const y = shops ? 86.94 : arcade ? 87 : base / 10;
  m.anchor = y;
  const h = shops ? 0 : name === 'balmoral' ? 29 : (profile?.[1] ?? height) / 10 + (base / 10 - y);
  if (openings) linePassages(m, openings, detail);
  const color = finish?.color ?? extra?.c ?? stone[kind]! - (id % 8) * 0x020202;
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
  if (profile) {
    const angle = (profile[3] * Math.PI) / 180;
    axis.set(Math.cos(angle), Math.sin(angle));
  }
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
  const pitch = shops
    ? 0
    : profile
      ? profile[2] / 10
      : pitched && !name && max > min
        ? Math.min(h * 0.24, 3.2, (max - min) * 0.28)
        : 0;
  const eave = y + h - pitch;
  const dist = (a: Vector2) => a.dot(axis) - mid;
  const hip = (profile?.[4] ?? 0) / 10;
  const half = Math.max(0.01, mid - min);
  const planes: Plane[] = [(p) => 1 - dist(p) / half, (p) => 1 + dist(p) / half];
  if (hip) {
    const along = new Vector2(-axis.y, axis.x);
    const ends = outer.map((pt) => pt.dot(along));
    const first = Math.min(...ends),
      last = Math.max(...ends);
    planes.push(
      (p) => (p.dot(along) - first) / hip,
      (p) => (last - p.dot(along)) / hip,
    );
  }
  const roof = (a: Vector2): V => [
    a.x,
    eave + pitch * Math.max(0, Math.min(...planes.map((p) => p(a)))),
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
  const covering = (b[7]?.[1] || b[7]?.[2] ? undefined : finish?.roof) ?? roofColour(b[7], name);
  // Encode the bearing as a fraction of the style. Computing it per fragment
  // from screen derivatives makes tile seams jitter on distant pitched roofs.
  const roofCode = (pitch ? roofStyle : flatRoofStyle) - axis.angle() / (4 * Math.PI);
  for (const face of faces) {
    const pts = face.map((i) => all[i]!);
    if (!pitch) {
      m.tri(roof(pts[0]!), roof(pts[1]!), roof(pts[2]!), covering, roofCode, sample);
      continue;
    }
    if (hip) {
      for (const plane of planes) {
        const part = clipped(pts, plane, planes);
        for (let i = 2; i < part.length; i++) {
          const a = part[0]!,
            u = part[i - 1]!,
            v = part[i]!;
          if (Math.abs((u.x - a.x) * (v.y - a.y) - (v.x - a.x) * (u.y - a.y)) > 1e-7)
            m.tri(roof(a), roof(u), roof(v), covering, roofCode, sample);
        }
      }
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
      const mx = (a.x + end.x) / 2,
        mz = (a.y + end.y) / 2;
      const local = ring === outer && !name ? faceLevel(b, i) : undefined;
      const street =
        local ??
        (ring === outer && !name
          ? grade
            ? fittedHeight(grade, mx, mz, frontage(mx, mz, y))
            : frontage(mx, mz, y)
          : y);
      const selected = ring === outer && reliefEdge?.has(i);
      const skin = selected ? undefined : finish;
      const rise = eave - street;
      const evidence = skin?.evidence;
      const plan = skin?.plan;
      const fitted = ring === outer && plan?.[4][i];
      const note = ring === outer && plan?.[6]?.[0] === i ? plan[6] : undefined;
      const flags = plan?.[5] ?? 0;
      const joinery = plan?.[6] && !note ? 0 : flags >> 2;
      const observed = ring === outer && evidence?.edge === i;
      // The visible storeys can differ from roof and basement counts.
      const floors =
        evidence &&
        (observed ||
          (evidence.kind === 'local' &&
            (evidence.refs.length >= 2 || evidence.housing) &&
            rise / evidence.floors >= (evidence.housing ? 2.2 : 2.55) &&
            rise / evidence.floors <= (evidence.family === 'ashlar' ? 5.75 : 4.65)))
          ? evidence.floors
          : undefined;
      const rows = fitted
        ? fitted >>> 16
        : Math.max(
            1,
            Math.min(
              25,
              (observed ? floors : (extra?.l ?? floors)) ??
                Math.round(rise / (skin?.family === 'ashlar' ? 3.7 : 3.05)),
            ),
          );
      const bays = fitted
        ? fitted & 65535
        : (observed && evidence?.bays) ||
          Math.max(
            1,
            Math.round(
              length /
                (evidence?.housing
                  ? spacing[evidence.housing.form]
                  : skin?.family === 'modern'
                    ? 2.85
                    : skin?.family === 'villa'
                      ? 3.5
                      : 3.05),
            ),
          );
      // Authored entrances apply only to the original wall, never its neighbours.
      const entry = extra?.d?.some(([edge]) => edge === i)
        ? undefined
        : note && note[1] >= 0
          ? { bay: note[1], paint: note[2] }
          : observed
            ? evidence?.entrance
            : undefined;
      if (skin && ring === outer && rise / rows >= 2.15) skin.edge?.(i, street, eave, rows, bays);
      const cuts = [0, 1];
      if (pitch && dist(a) * dist(end) < 0) cuts.push(dist(a) / (dist(a) - dist(end)));
      if (hip)
        for (const [j, p] of planes.entries())
          for (const q of planes.slice(j + 1)) {
            const da = p(a) - q(a),
              db = p(end) - q(end);
            if (da * db < 0) {
              const t = da / (da - db),
                pt = a.clone().lerp(end, t);
              if (p(pt) <= Math.min(...planes.map((f) => f(pt))) + 1e-6) cuts.push(t);
            }
          }
      const near = passages.length
        ? passages.filter((e) => edgePoint(e, a.x * 10, a.y * 10).dist < length * 10 + 22)
        : [];
      const portals = openings ? faceCuts(openings, a, end) : [];
      for (const { lo, hi } of portals) cuts.push(lo, hi);
      if (!openings && near.length) for (let k = 1; k < length; k++) cuts.push(k / length);
      cuts.sort((a, b) => a - b);
      for (let k = 1; k < cuts.length; k++) {
        const lo = cuts[k - 1]!,
          hi = cuts[k]!;
        if (hi - lo < 0.000001) continue;
        const p = a.clone().lerp(end, lo),
          q = a.clone().lerp(end, hi);
        const portal = portals.find(
          ({ lo: l, hi: r }) => (lo + hi) * 0.5 >= l && (lo + hi) * 0.5 <= r,
        );
        const gap =
          !openings && near.some((e) => edgePoint(e, (p.x + q.x) * 5, (p.y + q.y) * 5).dist < 14);
        const floor = portal ? Math.min(portal.top, eave) : gap ? street + 3.6 : y - 20;
        const u = roof(p),
          v = roof(q);
        const top = Math.min(eave, u[1], v[1]);
        // Start each section at its actual distance from the corner so the window
        // rhythm continues over a ridge split or an open passage.
        // The City Art Centre has arched openings. Fruitmarket combines
        // a stone market hall and a glazed shopfront facing Market Street.
        const style = id === 141672882 ? 9 : id === 141653012 ? (a.x > 3306 ? 10 : 2) : kind;
        const width = skin ? bays * 3 : length;
        const start = lo * width;
        const storey = style > 5.5 ? 3.95 : 3.25;
        const scale =
          skin && rise > 1
            ? (3.2 * rows) / rise
            : extra?.l && eave > y
              ? MathUtils.clamp((storey * extra.l) / (eave - y), 0.75, 1.3)
              : 1;
        // Several Southhouse blocks have a brick ground storey below render.
        // Preserve the same wall coordinates above and below the material change.
        const plinth =
          skin && (evidence?.housing?.base || flags & 1) && rows > 1
            ? Math.min(top, street + rise / rows)
            : floor;
        const split = Math.max(floor, plinth);
        if (skin && split > floor)
          m.quad(
            [p.x, floor, p.y],
            [q.x, floor, q.y],
            [q.x, split, q.y],
            [p.x, split, p.y],
            0x865347,
            100 * joinery + (skin.style >= 31 ? 34 : 14),
            (hi - lo) * width,
            (split - street) * scale,
            (floor - street) * scale,
            start,
          );
        if (split === floor || split < top)
          m.quad(
            [p.x, split, p.y],
            [q.x, split, q.y],
            [q.x, top, q.y],
            [p.x, top, p.y],
            color,
            selected
              ? 65
              : skin
                ? 100 * joinery +
                  (entry
                    ? 20 + (skin.style % 20)
                    : note?.[3] || (observed && evidence?.feature === 'shop')
                      ? 40 + (skin.style % 20)
                      : skin.style)
                : shops || castleWall
                  ? masonryStyle
                  : extra?.d?.length
                    ? style + 20
                    : style,
            (hi - lo) * width,
            (top - street) * scale,
            (split - street) * scale,
            skin ? start : start + (id % 11) * 0.035,
          );
        if (pitch) m.quad([p.x, top, p.y], [q.x, top, q.y], v, u, color);
      }
      if (shops) continue;
      if (
        !portals.some(
          (p) =>
            entry &&
            (entry.bay + 0.5) / bays >= p.lo - 0.8 / length &&
            (entry.bay + 0.5) / bays <= p.hi + 0.8 / length,
        ) &&
        skin &&
        entry &&
        length / bays >= 1.9 &&
        rise / rows > 2.5
      ) {
        const at = a.clone().lerp(end, (entry.bay + 0.5) / bays);
        if (!near.some((e) => edgePoint(e, at.x * 10, at.y * 10).dist < 18)) {
          const angle = Math.atan2(end.y - a.y, end.x - a.x);
          const sill = local ?? (grade ? fittedHeight(grade, at.x, at.y, street) : street);
          const height = Math.max(2.45, (rise / rows) * 0.84);
          m.anchor = sill;
          // Cover the procedural window with a stone reveal and transom.
          m.box(at.x, sill - 0.16, at.y, 1.72, height + 0.26, 0.18, skin.trim, angle);
          m.box(at.x, sill - 0.04, at.y, 1.39, height, 0.22, 0x312820, angle);
          m.box(at.x, sill, at.y, 1.22, height * 0.78, 0.26, entry.paint, angle);
          m.box(at.x, sill + height * 0.81, at.y, 1.21, height * 0.14, 0.26, 0x263540, angle);
          m.box(at.x, sill + height, at.y, 1.88, 0.15, 0.36, skin.trim, angle);
          for (const sign of [-1, 1])
            for (const row of [0, 1, 2]) {
              const dx = 0.29 * sign;
              m.box(
                at.x + Math.cos(angle) * dx,
                sill + height * (0.05 + 0.24 * row),
                at.y + Math.sin(angle) * dx,
                0.45,
                height * 0.19,
                0.3,
                entry.paint,
                angle,
              );
            }
          m.box(at.x, sill + height * 0.36, at.y, 0.34, 0.058, 0.34, 0xd6ac5d, angle);
          m.anchor = y;
        }
      }
      if (ring === outer && extra?.d && h > 2.4)
        for (const [edge, dm] of extra.d) {
          if (
            portals.some((p) => dm / 10 >= length * p.lo - 0.65 && dm / 10 <= length * p.hi + 0.65)
          )
            continue;
          if (edge !== i || dm < 5 || dm > length * 10 - 5) continue;
          const centre = a.clone().lerp(end, dm / (10 * length));
          if (near.some((e) => edgePoint(e, centre.x * 10, centre.y * 10).dist < 18)) continue;
          const angle = Math.atan2(end.y - a.y, end.x - a.x);
          const sill = local ?? (grade ? fittedHeight(grade, centre.x, centre.y, street) : street);
          m.anchor = sill;
          m.box(centre.x, sill - 0.15, centre.y, 1.25, 2.5, 0.19, 0x383129, angle);
          if (detail) {
            m.box(
              centre.x,
              sill,
              centre.y,
              1.04,
              2.16,
              0.22,
              doorColours[Math.floor(joinery / 10)] ?? [0x26443b, 0x273948, 0x673931][id % 3]!,
              angle,
            );
            m.box(centre.x, sill + 2.32, centre.y, 1.52, 0.16, 0.33, 0xb5a993, angle);
          }
          m.anchor = y;
        }
      if (detail && length > 3 && kind > 0 && kind !== 5) {
        const t = Math.atan2(end.y - a.y, end.x - a.x);
        const cx = (a.x + end.x) / 2,
          cz = (a.y + end.y) / 2;
        // Reuse the fascia mesh for the painted parapets of the Moredun towers.
        const red = !pitch && (evidence?.housing?.coping === 'red' || flags & 2);
        m.box(
          cx,
          eave - 0.28,
          cz,
          length,
          pitch ? 0.28 : 0.57,
          0.4,
          red ? 0xa64b38 : (finish?.trim ?? 0x91816b),
          t,
        );
        if (
          h > 5 &&
          !portals.some(({ top }) => top > (skin ? street + rise / rows : y + 3.35)) &&
          (!skin ||
            skin.family === 'ashlar' ||
            skin.family === 'tenement' ||
            skin.family === 'redstone')
        )
          m.box(
            cx,
            skin ? street + rise / rows : y + 3.35,
            cz,
            length,
            0.18,
            0.24,
            skin?.trim ?? 0xa8967d,
            t,
          );
      }
      if (detail && length > 4 && pitch && kind && !chimney && !hip) {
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
  const [tx, tz, ty, ht, spread, , , form] = t,
    [dx, dz] = crownOffset(t),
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
  const aspect = (t[9] ?? 10) / 10;
  const depth = Math.min(h * 0.72, r * 2.25);
  // Share the offset crown centre across lobes so adjacent faces move together.
  const centre = [a, c, a, c, a, c];
  function crown(cx: number, cy: number, cz: number, width: number, height: number, seed: number) {
    const n = detail ? 7 : 5;
    const p = (i: number, up: boolean): V => {
      const ang = ((i + (up ? 0.4 : 0)) * Math.PI * 2) / n + tx;
      const w = width * (0.8 + 0.16 * Math.sin(ang * 5 + seed));
      return [
        cx + Math.cos(ang) * w * aspect,
        cy + height * ((up ? 0.18 : -0.21) + 0.09 * Math.sin(3 * ang)),
        cz + (Math.sin(ang) * w) / aspect,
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
        u = a + Math.cos(theta) * r * 0.62 * aspect,
        v = c + (Math.sin(theta) * r * 0.62) / aspect;
      const by = y + h - depth * (0.46 + 0.15 * Math.cos(theta));
      crown(u, by, v, r * 0.57, depth * 0.67, i);
      const top: V = [u, by, v];
      const low = y + h * 0.38;
      m.tri([x - trunk, low, z], [x + trunk, low, z], top, 0x584232);
      m.tri([x, low, z - trunk], [x, low, z + trunk], top, 0x584232);
    }
}
export type BuildingOverride = (
  m: Batch,
  b: Building,
  info: Detail | undefined,
  part: number,
  openings?: Opening[],
) => boolean;
export function geometry(
  tile: Tile,
  detail: boolean,
  reliefEdges?: ReadonlyMap<number, ReadonlySet<number>>,
  finishes?: (b: Building, index: number) => Surface | undefined,
  override?: BuildingOverride,
) {
  const m = new Batch();
  for (const [index, b] of tile.b.entries())
    if (
      (!tile.castle || !castleBuildings.has(b[0])) &&
      !override?.(m, b, tile.f?.[index], index, tile.openings?.[index])
    )
      building(
        m,
        b,
        tile.p,
        detail,
        tile.f?.[index],
        tile.grade,
        reliefEdges?.get(index),
        finishes?.(b, index),
        tile.openings?.[index],
      );
  if (tile.castle) castleMesh(m, tile.castle, detail);
  for (const t of tile.t) if (t[9] !== 0) plant(m, t, detail);
  if (tile.id !== undefined) deckMeshes(m, tile.id);
  if (tile.id === stationCell) arches(m, detail, [regent]);
  if (tile.id === bridgeCell) arches(m, detail);
  if (tile.id === terraceCell) {
    terraceWalk(m, detail);
    shopfronts(m, detail);
    const planks = tile.boardwalk ?? [];
    if (planks.length) {
      const [x, z, , , y] = planks[0]!;
      boardwalk(m, [
        [x / 10, z / 10, y / 10],
        ...planks.map(([, , u, v, , h]): V => [u / 10, v / 10, h / 10]),
      ]);
    }
  }
  spanMeshes(m, tile.d, tile.metalWalk, bridgePaint(tile.s ?? [], tile.d).decks, tile.w, detail);
  m.followElevation = true;
  for (const [x, z, u, v, y, h] of tile.retaining ?? []) {
    m.quad(
      [x / 10, y / 10 - 10, z / 10],
      [u / 10, h / 10 - 10, v / 10],
      [u / 10, h / 10 - 1, v / 10],
      [x / 10, y / 10 - 1, z / 10],
      0x8c8173,
      masonryStyle,
    );
  }
  m.followElevation = false;
  for (const edge of tile.w) {
    const [, , , , y, h] = edge;
    m.anchor = (y + h) / 20;
    // Unmatched and historical tiles still get a capped, solid wall.
    barrier(m, edge, tile.barriers?.get(edge) ?? 612, detail);
  }
  return m.finish();
}
