import { lowerStreets, motorCuts } from './underpasses.ts';
import { contains, edgePoint, type Street } from '../../shared/tile.ts';
import { Batch, deckStyle, pavingStyle, type V } from '../../shared/geometry.ts';
import { bridgeCell, crossings, regent } from './oldTown.ts';
import { localDecks, market, northBridge, stationCell, waverley } from './dean.ts';

// Positions are local metres, Y is absolute. Only top faces are walkable.
// The same triangles are drawn, measured and exported to the native pack.
type Face = [kind: number, a: number, b: number, c: number];
type Fixture = [
  id: number,
  kind: string,
  x: number,
  z: number,
  angle: number,
  solid: boolean,
  shelter: boolean,
  base: number,
  slim?: boolean,
];
type Solid = [
  x: number,
  z: number,
  base: number,
  halfWidth: number,
  halfDepth: number,
  angle: number,
];
export type StreetModel = {
  version: 1;
  vertices: V[];
  faces: Face[];
  objects: Fixture[];
  // Shared reference to the loaded cell's street paint for areas without 3D tops.
  streetPaint?: Street[];
  // Council object ID to fitted outreach, in metres.
  columns?: Map<number, number>;
  wallLights?: Set<number>;
  spans?: [number, number, number, number, number, number, number, number, number, number][];
};
type Fitted = [
  number,
  'street_lamp' | 'waste_basket',
  number,
  number,
  number,
  boolean,
  false,
  number,
  number,
  ('near' | 'wall')?,
];
export type StreetGroup = Record<number, Street[]> & { fixtures?: Record<number, Fitted[]> };

// The fitting pass sees neighbouring cells. Consume its result unchanged in
// the streamed scene, native pack, physics replay and light export. Some
// older 125 m sections contain OSM observations for the same lamp or bin.
export function attachStreets(
  tile: { s?: Street[]; streetModel?: StreetModel },
  id: number,
  group: StreetGroup,
) {
  tile.s = [...(tile.s ?? []), ...(group[id] ?? [])];
  if (!group.fixtures) return;
  const rows = group.fixtures[id] ?? [];
  if (!tile.streetModel && !rows.length) return;
  const model: StreetModel = (tile.streetModel ??= {
    version: 1,
    vertices: [],
    faces: [],
    objects: [],
  });
  model.objects = model.objects.filter(
    ([, kind]) => kind !== 'street_lamp' && kind !== 'waste_basket',
  );
  model.columns = new Map();
  model.wallLights = new Set();
  for (const [key, kind, x, z, rotation, solid, , base, arm, support] of rows) {
    if (
      (kind !== 'street_lamp' && kind !== 'waste_basket') ||
      ![key, x, z, rotation, base, arm].every(Number.isFinite) ||
      typeof solid !== 'boolean' ||
      (support !== undefined && (kind !== 'street_lamp' || !['wall', 'near'].includes(support))) ||
      (support === 'wall' && (solid || arm < 0.5)) ||
      arm < 0 ||
      arm > 1.1
    )
      throw Error('Invalid street fixture');
    if (kind === 'street_lamp') model.columns.set(key, arm);
    if (support === 'wall') model.wallLights.add(key);
    model.objects.push([key, kind, x, z, rotation, solid, false, base]);
  }
}

type Index = { cells: Map<number, Face[]>; solids: Solid[] };
const index = new WeakMap<StreetModel, Index>();
const key = (x: number, z: number) => x + 4096 * z;
const paint = [0, 0x53575c, 0xb6ad9e, 0xa99f90, 0x938c7f, 0x986053];

export function validateStreets(s: StreetModel) {
  if (
    s.version !== 1 ||
    !Array.isArray(s.vertices) ||
    !Array.isArray(s.faces) ||
    !Array.isArray(s.objects) ||
    s.vertices.some(
      (v) =>
        v.length !== 3 ||
        !v.every(Number.isFinite) ||
        Math.abs(v[0]) > 12600 ||
        Math.abs(v[2]) > 7700 ||
        v[1] < -100 ||
        v[1] > 556,
    ) ||
    s.faces.some(
      ([k, a, b, c]) =>
        !Number.isInteger(k) ||
        k < 1 ||
        k >= paint.length ||
        [a, b, c].some((i) => !Number.isInteger(i) || i < 0 || i >= s.vertices.length),
    ) ||
    s.spans?.some(
      (w) =>
        w.length !== 10 ||
        !w.every(Number.isFinite) ||
        Math.hypot(w[0] - w[3], w[1] - w[4]) < 4 ||
        Math.hypot(w[0] - w[3], w[1] - w[4]) > 500,
    ) ||
    s.objects.some(
      ([id, kind, x, z, a, solid, shelter, y, slim]) =>
        typeof kind !== 'string' ||
        typeof solid !== 'boolean' ||
        typeof shelter !== 'boolean' ||
        (slim !== undefined && (typeof slim !== 'boolean' || kind !== 'bus_stop' || !shelter)) ||
        ![id, x, z, a, y].every(Number.isFinite),
    )
  )
    throw Error('Invalid street model');
}
function prepare(s: StreetModel) {
  const old = index.get(s);
  if (old) return old;
  const cells = new Map<number, Face[]>(),
    solids: Solid[] = [];
  const data = { cells, solids };
  for (const face of s.faces) {
    const [kind, i, j, k] = face;
    if (kind === 4) continue;
    const a = s.vertices[i]!,
      b = s.vertices[j]!,
      c = s.vertices[k]!;
    for (
      let x = Math.floor(Math.min(a[0], b[0], c[0]) / 8);
      x <= Math.floor(Math.max(a[0], b[0], c[0]) / 8);
      x++
    )
      for (
        let z = Math.floor(Math.min(a[2], b[2], c[2]) / 8);
        z <= Math.floor(Math.max(a[2], b[2], c[2]) / 8);
        z++
      ) {
        const id = key(x, z);
        let list = cells.get(id);
        if (!list) cells.set(id, (list = []));
        list.push(face);
      }
  }
  index.set(s, data);
  furniture(s, undefined, solids);
  return data;
}
export function surfaceAt(s: StreetModel | undefined, x: number, z: number) {
  if (!s) return;
  const faces = prepare(s).cells.get(key(Math.floor(x / 8), Math.floor(z / 8)));
  if (!faces) return;
  let seam: { kind: number; height: number } | undefined;
  let nearest = 1e-6;
  for (const [kind, i, j, k] of faces) {
    const a = s.vertices[i]!,
      b = s.vertices[j]!,
      c = s.vertices[k]!;
    const u = b[0] - a[0],
      v = b[2] - a[2],
      w = c[0] - a[0],
      q = c[2] - a[2];
    const det = u * q - v * w;
    if (Math.abs(det) < 1e-7) continue;
    const m = ((x - a[0]) * q - (z - a[2]) * w) / det,
      n = (u * (z - a[2]) - v * (x - a[0])) / det;
    if (m >= -0.00001 && n >= -0.00001 && m + n <= 1.00001)
      return { kind, height: a[1] + m * (b[1] - a[1]) + n * (c[1] - a[1]) };
    // A fine ramp can meet a long edge between vertices. Rounding the
    // junction to float32 leaves sub-millimetre gaps. Prefer any exact hit.
    if (kind !== 1 || m < -0.01 || n < -0.01 || m + n > 1.01) continue;
    const iB = Math.max(0, m),
      iC = Math.max(0, n);
    const total = Math.max(0, 1 - m - n) + iB + iC;
    const mb = iB / total,
      nc = iC / total;
    const dx = (mb - m) * u + (nc - n) * w,
      dz = (mb - m) * v + (nc - n) * q;
    const d2 = dx * dx + dz * dz;
    if (d2 < nearest) {
      nearest = d2;
      seam = { kind, height: a[1] + mb * (b[1] - a[1]) + nc * (c[1] - a[1]) };
    }
  }
  return seam;
}
export function streetHeight(s: StreetModel | undefined, x: number, z: number) {
  return surfaceAt(s, x, z)?.height;
}

// OSM level=0 seats inside Edinburgh Waverley (way 5208866). Surface
// sections store terrain heights but lose the station floor tag. Keep the
// records for deduplication, without projecting seats onto the roof/deck.
const platformSeats = new Set([
  13502042278, 13502042279, 13502042281, 13502042282, 13502042283, 13502042284, 13502042285,
  13502042286, 13502042287, 13502042288, 13043161140, 13043161141, 13043161142, 13043161143,
  13043161144, 13043161145, 13043161146, 13043161147, 13043161149, 13043098858, 13043098859,
  13043169995, 13043169996, 13043183073, 13043183074, 13043183075, 13043183076,
]);
// Follow the surface paint order in streets.ts. An adopted pavement or
// verge takes precedence over a line drawn with an estimated road width.
export function trafficPaint(streets: Street[], x: number, z: number) {
  let road = false,
    foot = false;
  for (const [kind, , width, , paths] of streets) {
    if (kind === 'carriageway' || kind === 'verge' || kind === 'pavement') {
      let inside = false;
      for (const ring of paths) if (contains(ring, x, z)) inside = !inside;
      if (!inside) continue;
      if (kind === 'carriageway') return true;
      foot = true;
    } else if (kind === 'road' || kind === 'cycle_lane' || kind === 'cycle_track') {
      if (kind === 'road' && (road || foot)) continue;
      for (const p of paths)
        for (let i = 2; i < p.length; i += 2) {
          const a = p[i - 2]!,
            b = p[i - 1]!,
            c = p[i]!,
            d = p[i + 1]!,
            r = width / 2;
          if (
            x < Math.min(a, c) - r ||
            x > Math.max(a, c) + r ||
            z < Math.min(b, d) - r ||
            z > Math.max(b, d) + r
          )
            continue;
          if (edgePoint([a, b, c, d, 0, 0], x, z).dist > r) continue;
          if (kind !== 'road') return true;
          road = true;
        }
    }
  }
  return road && !foot;
}

export function benchConflict(s: StreetModel, object: Fixture) {
  const [id, , x, z, a, , , base] = object;
  if (platformSeats.has(id)) return 'Waverley level 0';
  const height = streetHeight(s, x, z) ?? base;
  const cos = Math.cos(a),
    sin = Math.sin(a);
  // Check the seat and backrest as well as the anchor. A path below
  // a bridge remains usable when the deck is on a different level.
  let painted = false;
  for (const u of [-0.85, 0, 0.85])
    for (const v of [-0.235, 0, 0.26]) {
      const px = x + cos * u - sin * v,
        pz = z + sin * u + cos * v;
      const surface = surfaceAt(s, px, pz);
      if (surface && Math.abs(surface.height - height) < 0.55) {
        if (surface.kind === 1) return 'Road';
        if (surface.kind === 5) return 'Cycle track';
      }
      let onDeck = false;
      for (const decks of localDecks.values())
        for (const deck of decks) {
          const [along, across] = deck.local(px, pz);
          if (along < 0 || along > deck.length || Math.abs(across) > deck.half) continue;
          onDeck = true;
          if (Math.abs(across) < deck.road && Math.abs(deck.level(along) - height) < 0.8)
            return 'Bridge road';
        }
      if (!surface && !onDeck && !painted && s.streetPaint)
        painted = trafficPaint(s.streetPaint, px * 10, pz * 10);
    }
  return painted ? 'Painted road or cycle lane' : undefined;
}

export function streetBlocked(s: StreetModel | undefined, x: number, z: number, h: number) {
  return (
    !!s &&
    prepare(s).solids.some(([u, v, y, w, d, a]) => {
      if (Math.abs(h - y) > 0.55 || Math.abs(x - u) > 3 || Math.abs(z - v) > 3) return false;
      const c = Math.cos(a),
        sn = Math.sin(a);
      return (
        Math.abs((x - u) * c + (z - v) * sn) < w + 0.18 &&
        Math.abs((z - v) * c - (x - u) * sn) < d + 0.18
      );
    })
  );
}
const lampHeight = 5.63;

// A road line can run in either direction. Orient its normal from the post
// towards the carriageway, then use left-hand traffic to find the approach.
function nearestLine(streets: Street[], x: number, z: number, type: 'road' | 'walk') {
  let best,
    limit = type === 'walk' ? 2 : 14;
  for (const [kind, , width, , paths] of streets) {
    if (kind !== type) continue;
    for (const path of paths) {
      for (let i = 2; i < path.length; i += 2) {
        const a = path[i - 2]! / 10,
          b = path[i - 1]! / 10;
        const u = path[i]! / 10 - a,
          v = path[i + 1]! / 10 - b;
        const len2 = u * u + v * v;
        if (!len2) continue;
        const t = Math.min(1, Math.max(0, ((x - a) * u + (z - b) * v) / len2));
        const dx = a + u * t - x,
          dz = b + v * t - z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d >= limit) continue;
        const side = (u * dz - v * dx < 0 ? -1 : 1) / Math.sqrt(len2);
        best = { nx: -v * side, nz: u * side, d, half: width / 20 };
        limit = d;
      }
    }
  }
  return best;
}

type Placement = { x: number; z: number; a: number; arm: number };
const placements = new WeakMap<StreetModel, Map<Fixture, Placement>>();
function place(s: StreetModel, object: Fixture): Placement {
  const [, kind, x, z, a] = object;
  const pose = { x, z, a, arm: 0 };
  if (kind === 'street_lamp' && s.columns) {
    pose.arm = s.columns.get(object[0]) ?? 0;
    return pose;
  }
  if (!s.streetPaint || (kind !== 'street_lamp' && kind !== 'traffic_signal')) return pose;
  // Build the spatial index before caching a pose. Indexing also creates
  // collision shapes and must never see a partially computed placement.
  prepare(s);
  let cache = placements.get(s);
  if (!cache) placements.set(s, (cache = new Map<Fixture, Placement>()));
  const old = cache.get(object);
  if (old) return old;
  cache.set(object, pose);
  const road = nearestLine(s.streetPaint, x, z, 'road');
  if (kind === 'traffic_signal') {
    if (road) pose.a = Math.atan2(road.nz, road.nx) - 0.14;
    return pose;
  }

  const foot = nearestLine(s.streetPaint, x, z, 'walk');
  const start = surfaceAt(s, x, z);
  const roadside = road && road.d < road.half + 3.2;
  const line = roadside ? road : foot;
  if (!line) return pose;
  const { nx, nz } = line;
  pose.a = Math.atan2(-nx, nz);
  pose.arm = roadside ? 1.05 : 0.52;
  if (start && start.kind !== 2) return pose;
  // Older sections without fitted columns use the same back-of-pavement
  // convention. The lamp arm still faces the road. Stop at gaps or steps.
  if (start && roadside) {
    for (let i = 1; i <= 55; i++) {
      const d = i / 10;
      const next = surfaceAt(s, x - nx * d, z - nz * d);
      if (next?.kind !== 2 || Math.abs(start.height - next.height) > 0.35) {
        const move = Math.max(0, d - 0.31);
        pose.x -= nx * move;
        pose.z -= nz * move;
        break;
      }
    }
    return pose;
  }
  // Unadopted footpaths may have only a painted centreline. Move to the
  // nearer margin, keeping the outreach directed back over the path.
  if (foot && foot.d < foot.half - 0.24 && foot.half <= 2) {
    const d = foot.half - 0.17 - foot.d;
    const px = x - foot.nx * d,
      pz = z - foot.nz * d;
    const target = surfaceAt(s, px, pz);
    if (
      start
        ? target?.kind === 2 && Math.abs(start.height - target.height) < 0.35
        : !target && !trafficPaint(s.streetPaint, px * 10, pz * 10)
    ) {
      pose.x = px;
      pose.z = pz;
    }
  }
  return pose;
}

function lampHead(p: Placement, y: number): V {
  return [p.x - Math.sin(p.a) * p.arm, y + lampHeight, p.z + Math.cos(p.a) * p.arm];
}

export function nativeStreets(s: StreetModel) {
  const solids = prepare(s).solids;
  const lamps = s.objects
    .filter(([, kind]) => kind === 'street_lamp')
    .map((obj) => {
      const p = place(s, obj);
      return lampHead(p, streetHeight(s, p.x, p.z) ?? obj[7]);
    });
  return {
    version: s.version,
    vertices: s.vertices,
    faces: s.faces,
    solids,
    lamps,
  };
}
function furniture(s: StreetModel, m?: Batch, solids?: Solid[]) {
  const metal = 0x34434a,
    trim = 0xb5bec0;
  for (const object of s.objects) {
    const [, kind, , , , solid, shelter, base, slim] = object;
    const pose = place(s, object);
    const { x, z, a, arm } = pose;
    const y = streetHeight(s, x, z) ?? base;
    if (kind === 'bench' && benchConflict(s, object)) continue;
    if (m) m.anchor = y;
    const panel = (
      u: number,
      v: number,
      dy: number,
      w: number,
      h: number,
      d: number,
      colour: number,
      blocks = false,
    ) => {
      const px = x + Math.cos(a) * u - Math.sin(a) * v,
        pz = z + Math.cos(a) * v + Math.sin(a) * u;
      m?.box(px, y + dy, pz, w, h, d, colour, a);
      if (solid && blocks) solids?.push([px, pz, y, w / 2, d / 2, a]);
    };
    const post = (h: number, r: number, c: number) => {
      m?.tower(x, y, z, r, r * 0.8, h, c, 8);
      if (solid) solids?.push([x, z, y, r, r, 0]);
    };
    switch (kind) {
      case 'street_lamp':
        if (s.wallLights?.has(object[0])) {
          // Flush mounting plate and a triangular brace under the outreach.
          // No column or street-level collision box below the lamp.
          panel(0, 0.015, 5.25, 0.24, 0.76, 0.14, metal);
          if (m)
            beam(
              m,
              [x, y + 5, z],
              [x - Math.sin(a) * 0.62, y + 5.64, z + Math.cos(a) * 0.62],
              0.036,
              metal,
            );
        } else post(arm ? 5.52 : 5.7, 0.083, metal);
        if (m) {
          const [hx, hy, hz] = lampHead(pose, y);
          if (arm) beam(m, [x, y + 5.49, z], [hx, hy + 0.12, hz], 0.046, metal);
          panel(0, arm, lampHeight + 0.025, 0.34, 0.12, 0.64, metal);
          const corner = (u: number, v: number): V => [
            hx + u * Math.cos(a) - v * Math.sin(a),
            hy,
            hz + v * Math.cos(a) + u * Math.sin(a),
          ];
          m.quad(
            corner(-0.145, -0.28),
            corner(0.145, -0.28),
            corner(0.145, 0.28),
            corner(-0.145, 0.28),
            0xe8dec1,
            -21,
          );
        }
        break;
      case 'bollard':
        post(0.92, 0.09, metal);
        m?.tower(x, y + 0.73, z, 0.09, 0.09, 0.065, 0xe9ddaf, 8);
        break;
      case 'traffic_signal':
      case 'pedestrian_signal': {
        const crossing = kind === 'pedestrian_signal';
        post(3.55, 0.075, 0x323738);
        panel(0, 0, 2.28, 0.52, 1.27, 0.2, 0xe2e0d7);
        panel(0, 0.035, 2.32, 0.45, 1.19, 0.24, 0x171c20);
        // The lens fan stores facing and rim index for distance compensation.
        // Pedestrian push-button assemblies keep their crossing orientation.
        for (const [i, colour] of [0xad3731, 0xc4862f, 0x25715f].entries()) {
          const h = 3.29 - i * 0.38;
          panel(0, 0.24, h + 0.13, 0.34, 0.045, 0.24, 0x222729);
          for (let j = 0; j < 12; j++) {
            const rim = (k: number): V => {
              const dx = 0.132 * Math.cos((k * Math.PI) / 6);
              return [
                x + dx * Math.cos(a) - 0.16 * Math.sin(a),
                y + h + 0.132 * Math.sin((k * Math.PI) / 6),
                z + dx * Math.sin(a) + 0.16 * Math.cos(a),
              ];
            };
            m?.tri(
              [x - 0.16 * Math.sin(a), y + h, z + 0.16 * Math.cos(a)],
              rim(j),
              rim(j + 1),
              colour,
              crossing ? 0 : -22 - i,
              crossing ? undefined : [a, 0, a, j + 1, a, j + 2],
            );
          }
        }
        if (crossing) {
          panel(0, 0.09, 1.05, 0.23, 0.38, 0.17, 0xf3b737);
          panel(0, 0.175, 1.11, 0.15, 0.21, 0.025, 0x242d32);
        }
        break;
      }
      case 'tram_stop':
      case 'bus_stop': {
        // +U follows traffic and +V points at the carriageway. A flag
        // faces an approaching driver and clears the front of the roof.
        const u = slim ? 0.86 : shelter ? 1.44 : 0,
          v = slim ? -0.19 : shelter ? 0.37 : 0;
        const dy = shelter ? 0.37 : 0;
        if (shelter) panel(u, v, 0, 0.09, 2.75 + dy, 0.09, trim, true);
        else post(2.75, 0.045, trim);
        panel(u, v + 0.25, dy + 2.16, 0.07, 0.62, 0.6, kind === 'tram_stop' ? 0x732633 : 0xf3c12e);
        panel(u, v + 0.25, dy + 2.31, 0.08, 0.41, 0.51, 0xf8f6ed);
        panel(u, v + 0.25, dy + 2.38, 0.09, 0.27, 0.29, 0x234864);
        panel(u, v + 0.25, dy + 2.49, 0.1, 0.11, 0.23, 0xeaf3f3);
        for (const t of [0.16, 0.34]) panel(u, v + t, dy + 2.345, 0.09, 0.09, 0.055, 0x234864);
        panel(u, v, 1.23, 0.24, 0.5, 0.105, 0xeae8d9);
        if (slim) {
          // Narrow boarding islands have room for a shallow canopy and leaning rail.
          panel(-0.86, -0.19, 0, 0.09, 2.32, 0.09, metal, true);
          panel(0, -0.19, 0.17, 1.68, 1.96, 0.05, 0x9eaeb0, true);
          panel(0, -0.1, 0.74, 1.65, 0.075, 0.12, 0x875e43, true);
          panel(0, 0, 2.32, 1.94, 0.11, 0.66, metal);
        } else if (shelter) {
          // For a boarding point alone the shelter outline is an estimate.
          // A confirmed footprint may block only its posts and rear panel.
          for (const t of [-1.43, 1.43]) panel(t, -0.61, 0, 0.085, 2.32, 0.09, metal, true);
          panel(0, -0.61, 0.16, 2.8, 1.94, 0.055, 0x9eaeb0, true);
          panel(0, -0.56, 0.52, 2.84, 0.075, 0.08, trim);
          panel(0, 0, 2.32, 3.12, 0.11, 1.52, metal);
          panel(0, -0.31, 0.45, 2.28, 0.08, 0.34, 0x875e43, true);
        }
        break;
      }
      case 'bench':
        for (const u of [-0.64, 0.64]) panel(u, 0, 0, 0.06, 0.46, 0.47, metal, true);
        for (const v of [-0.18, -0.06, 0.06, 0.18])
          panel(0, v, 0.46, 1.7, 0.06, 0.105, 0x8f6648, true);
        panel(0, 0.23, 0.54, 1.7, 0.37, 0.06, 0x875e43, true);
        break;
      case 'bicycle_parking':
        for (const u of [-0.35, 0.35]) panel(u, 0, 0, 0.05, 0.82, 0.05, metal, true);
        panel(0, 0, 0.8, 0.75, 0.05, 0.05, metal);
        break;
      case 'drain':
      case 'manhole':
        panel(0, 0, 0.004, 0.48, 0.012, 0.38, 0x484d50);
        for (let i = -3; i <= 3; i++) panel(0.056 * i, 0, 0.017, 0.019, 0.004, 0.31, 0x282b2e);
        break;
      case 'post_box':
        post(1.28, 0.25, 0x942e2d);
        break;
      case 'waste_basket':
        post(0.91, 0.27, 0x374744);
        break;
      case 'street_cabinet':
        panel(0, 0, 0, 0.8, 1.1, 0.4, metal, true);
        break;
      case 'sign':
        post(2.5, 0.045, metal);
        panel(0, 0, 2, 0.56, 0.51, 0.04, trim);
        break;
    }
  }
}
export function streetMesh(s: StreetModel) {
  const m = new Batch();
  m.followElevation = true;
  for (const [kind, i, j, k] of s.faces) {
    const a = s.vertices[i]!,
      b = s.vertices[j]!,
      c = s.vertices[k]!;
    if (kind === 3) {
      // Give each exposed nosing a fine stone arris, visible from above.
      const longest = [a, b, c]
        .map((v, n) => [v, [b, c, a][n]!] as const)
        .sort(
          ([p, q], [u, v]) =>
            Math.hypot(p[0] - q[0], p[2] - q[2]) - Math.hypot(u[0] - v[0], u[2] - v[2]),
        )[1]!;
      const [p, q] = longest;
      beam(m, [p[0], p[1] + 0.003, p[2]], [q[0], q[1] + 0.003, q[2]], 0.012, 0xcfc4ae);
    }
    // The map paint texture combines both levels. On the terrace use
    // the actual lower road and paving faces instead of the upper paint.
    let style = kind === 1 || kind === 2 || kind === 5 ? deckStyle : 0;
    if (a[0] > 3375 && a[0] < 3435 && a[2] > -1310 && a[2] < -1260) {
      const [s, t] = northBridge.local((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3);
      if (Math.abs(s - market.centre) < market.edge && Math.abs(t) < northBridge.half + 2)
        style = kind === 2 ? pavingStyle : 0;
    }
    const forward = (b[0] - a[0]) * (c[2] - a[2]) < (c[0] - a[0]) * (b[2] - a[2]);
    // A lowered upper footway must not force its own slab colour
    // through the lower carriageway paint. Preserve the surveyed rim.
    let color = paint[kind]!;
    if (kind === 2 && style === deckStyle) {
      const x = (a[0] + b[0] + c[0]) / 3,
        z = (a[2] + b[2] + c[2]) / 3;
      if (
        motorCuts(x, z).some(([u, v, dx, dz, y, slope, reach, half]) => {
          const t = (x - u) * dx + (z - v) * dz;
          return (
            Math.abs(t) < reach &&
            Math.abs((z - v) * dx - (x - u) * dz) < half &&
            Math.abs((a[1] + b[1] + c[1]) / 3 - y - t * slope) < 0.6
          );
        })
      )
        color = paint[1]!;
    }
    m.tri(a, forward ? b : c, forward ? c : b, color, style);
  }
  m.followElevation = false;
  furniture(s, m);
  electricity(m, s);
  return m.finish();
}

function marketFaces(model: StreetModel, corners: V[], out: Face[]) {
  const distance = ([x, , z]: V) => northBridge.local(x, z)[0] - market.centre;
  // Clip in plan so lower pavements have straight edges, independent of
  // the upper street's triangulation and the section streaming seams.
  const clip = (points: V[], side: number, inside: boolean) => {
    const part: V[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!,
        b = points[(i + 1) % points.length]!;
      const u = side * distance(a) - market.road,
        v = side * distance(b) - market.road;
      if (inside ? u <= 0 : u >= 0) part.push(a);
      if (u * v < 0) {
        const f = u / (u - v);
        part.push([a[0] + f * (b[0] - a[0]), 0, a[2] + f * (b[2] - a[2])]);
      }
    }
    return part;
  };
  function add(points: V[], kind: number) {
    if (points.length < 3) return;
    const first = model.vertices.length;
    for (const [x, , z] of points) {
      const [, t] = northBridge.local(x, z);
      model.vertices.push([x, market.level(t) + (kind === 2 ? 0.12 : 0), z]);
    }
    for (let i = 2; i < points.length; i++) out.push([kind, first, first + i - 1, first + i]);
  }
  for (const side of [-1, 1]) add(clip(corners, side, false), 2);
  add(clip(clip(corners, 1, true), -1, true), 1);
}

export type Section = [id: number, sha: string];
// At the Princes Street abutment the survey falls towards the station
// before reaching the end of the deck. Grade the upper street into the
// deck in bridge coordinates, leaving the roads below it untouched.
function joinNorthBridge(model: StreetModel) {
  const { vertices, faces } = model;
  // The council plan is two-dimensional. Deck triangles would mask the
  // track bed below and paint the lower footways over the upper road.
  const terrace: Face[] = [];
  const original = vertices.length;
  model.faces = faces.filter((face) => {
    const [, i, j, k] = face;
    const a = vertices[i]!,
      b = vertices[j]!,
      c = vertices[k]!;
    const x = (a[0] + b[0] + c[0]) / 3,
      z = (a[2] + b[2] + c[2]) / 3;
    for (const bridge of [northBridge, waverley]) {
      const [s, t] = bridge.local(x, z);
      if (s < 4 || s > bridge.length - 3 || Math.abs(t) > bridge.half + 1.8) continue;
      if (bridge === northBridge && Math.abs(s - market.centre) < market.edge) {
        // The projected North Bridge kerbs run straight across the street below.
        if (face[0] === 4) return false;
        marketFaces(model, [a, b, c], terrace);
        return false;
      }
      return false;
    }
    return true;
  });
  const pavement = new Set<number>();
  const tops = new Map<string, number>();
  for (const [kind, a, b, c] of faces) {
    if (kind === 2) for (const i of [a, b, c]) pavement.add(i);
    if (kind === 4) {
      for (const i of [a, b, c]) {
        const [x, y, z] = vertices[i]!;
        const key = x + ',' + z;
        tops.set(key, Math.max(y, tops.get(key) ?? y));
      }
    }
  }
  model.faces.push(...terrace);
  vertices.forEach(([x, y, z], i) => {
    const [s, t] = northBridge.local(x, z);
    if (i >= original) return;
    if (
      s > market.centre - 10 &&
      (s < 165.8 || (s < 170 && Math.abs(t) > northBridge.half)) &&
      Math.abs(t) < 29
    ) {
      // Override projected paint and kerb heights at the street crossing.
      const offset = Math.abs(s - market.centre) > market.road ? 0.12 : 0;
      vertices[i]![1] = market.level(t) + offset;
      return;
    }
    if (y < 64 || y > 69.5) return;
    const weight = Math.min(1, (s + 26) / 10, (12 - s) / 7, (14 - Math.abs(t)) / 2);
    if (weight <= 0) return;
    const top = tops.get(x + ',' + z);
    // Translate both ends of a vertical kerb together.
    const lift = pavement.has(i) || top !== undefined ? 0.12 : 0;
    const grade = s < 0 ? northBridge.level(0) + 0.028 * s : northBridge.level(s) - 0.02;
    vertices[i]![1] += weight * (grade + lift - (top ?? y));
  });
}

// The DTM can climb to the upper road several metres before a bridge.
// Cut the existing arch footprint out of the new street mesh. The arch
// supplies both levels. Match its ends at the cut and taper the correction
// into the adjacent survey. Apply this once, before rendering or collision.
function joinArch(model: StreetModel, arch: typeof regent) {
  const { vertices } = model;
  const { length, span, width } = arch;
  const local = vertices.map(([x, , z]) => arch.local(x, z));
  if (
    local.every(([u]) => u > length + 3) ||
    local.every(([u]) => u < -length - 3) ||
    local.every(([, v]) => v > span + 3) ||
    local.every(([, v]) => v < -span - 3)
  )
    return;
  const faces: Face[] = [];
  for (const face of model.faces) {
    const [kind, a, b, c] = face;
    let poly = [a, b, c];
    // Clip a convex polygon against each half-plane in turn. Emit the
    // outside strip immediately. Only the final inner polygon is discarded.
    for (const [axis, side, edge] of [
      [0, 1, length],
      [0, -1, length],
      [1, 1, span],
      [1, -1, span],
    ] as const) {
      const distance = (i: number) => side * local[i]![axis] - edge;
      if (poly.every((i) => distance(i) <= 0)) continue;
      const strip: number[] = [],
        inside: number[] = [];
      let i = poly.at(-1)!;
      for (const j of poly) {
        const d = distance(i),
          e = distance(j);
        if (d * e < 0) {
          const t = d / (d - e);
          const p = vertices[i]!,
            q = vertices[j]!;
          const v: V = [
            p[0] + (q[0] - p[0]) * t,
            p[1] + (q[1] - p[1]) * t,
            p[2] + (q[2] - p[2]) * t,
          ];
          const index = vertices.length;
          vertices.push(v);
          local.push(arch.local(v[0], v[2]));
          strip.push(index);
          inside.push(index);
        }
        if (e >= 0) strip.push(j);
        if (e <= 0) inside.push(j);
        i = j;
      }
      for (let k = 2; k < strip.length; k++)
        faces.push([kind, strip[0]!, strip[k - 1]!, strip[k]!]);
      poly = inside;
      if (poly.length < 3) break;
    }
  }
  model.faces = faces;
  for (const [i, [u, v]] of local.entries()) {
    const end = Math.abs(u) - length,
      rim = Math.abs(v) - span;
    const taper = 1 - Math.max(0, end, rim) / 3;
    if (taper <= 0) continue;
    const p = vertices[i]!;
    if (end >= -1e-6) {
      const h = arch.lower(u) + (Math.abs(v) > arch.curb ? 0.1 : 0);
      p[1] += (h - p[1]) * taper;
    } else if (rim >= -1e-6 && Math.abs(u) <= width) {
      const h = arch.upper(v) + (Math.abs(u) > arch.carriage ? 0.1 : 0);
      p[1] += (h - p[1]) * taper;
    }
  }
}

export function nearbySections(
  parts: Section[],
  o: { x: number; z: number },
  x: number,
  z: number,
  range: number,
) {
  return parts.filter(([id]) => {
    const dx = Math.max(0, Math.abs(x - o.x - ((id % 5) + 0.5) * 125) - 62.5);
    const dz = Math.max(0, Math.abs(z - o.z - (Math.floor((id % 25) / 5) + 0.5) * 125) - 62.5);
    return Math.hypot(dx, dz) <= range;
  });
}
export async function loadSections(
  sections: Section[],
  load: (file: string) => Promise<ArrayBuffer>,
  power?: StreetModel,
) {
  const model: StreetModel = { version: 1, faces: [], vertices: [], objects: [], spans: [] };
  for (const part of await Promise.all(
    sections.map(async ([num, sha]) => {
      const bytes = await load('surface-' + num + '.dat');
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join('');
      if (sha !== hash) throw Error('Wrong street section edition');
      const data = (await new Response(
        new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip')),
      ).json()) as StreetModel;
      validateStreets(data);
      const id = Math.floor(num / 25);
      lowerStreets(data, id);
      if (id === bridgeCell) for (const arch of crossings) joinArch(data, arch);
      if (id === stationCell) {
        joinArch(data, regent);
        joinNorthBridge(data);
      }
      return data;
    }),
  )) {
    const n = model.vertices.length;
    for (const [kind, i, j, k] of part.faces) model.faces.push([kind, i + n, j + n, k + n]);
    model.vertices.push(...part.vertices);
    model.objects.push(...part.objects);
    model.spans!.push(...(part.spans ?? []));
  }
  if (power) {
    model.objects.push(...power.objects);
    model.spans!.push(...(power.spans ?? []));
  }
  return model;
}

// Two crossed strips form a narrow beam visible from the side and above.
function beam(m: Batch, a: V, b: V, r: number, col: number) {
  for (const offset of [
    [r, 0, 0],
    [0, 0, r],
    [0, r, 0],
  ] as V[]) {
    const shift = (p: V, sign: number): V => [
      p[0] + offset[0] * sign,
      p[1] + offset[1] * sign,
      p[2] + offset[2] * sign,
    ];
    m.quad(shift(a, -1), shift(a, 1), shift(b, 1), shift(b, -1), col);
  }
}
function electricity(m: Batch, s: StreetModel) {
  const metal = 0x667176;
  m.followElevation = true;
  for (const [, kind, x, z, rotation, , , y] of s.objects) {
    if (kind !== 'tower' && kind !== 'pole') continue;

    const p = (u: number, h: number, v: number): V => [
      x + Math.cos(rotation) * u - Math.sin(rotation) * v,
      y + h,
      z + Math.sin(rotation) * u + Math.cos(rotation) * v,
    ];
    if (kind === 'pole') {
      m.tower(x, y, z, 0.16, 0.105, 8.3, 0x68584a, 7);
      beam(m, p(-1, 8, 0), p(1, 8, 0), 0.08, metal);
      continue;
    }
    const levels = [
      [0, 3],
      [6, 2.25],
      [12, 1.67],
      [18, 1.15],
      [23, 0.82],
      [27, 0.67],
      [31, 0.65],
      [35, 0.61],
      [38, 0.1],
    ] as const;
    for (let j = 1; j < levels.length; j++) {
      const [h0, w0] = levels[j - 1]!,
        [h1, w1] = levels[j]!;
      for (const k of [-1, 1]) {
        const a = p(k * w0, h0, w0),
          b = p(k * w0, h0, -w0),
          c = p(k * w1, h1, -w1),
          d = p(k * w1, h1, w1);
        beam(m, a, d, 0.076, metal);
        beam(m, b, c, 0.076, metal);
        beam(m, a, b, 0.052, metal);
        beam(m, a, c, 0.042, metal);
        beam(m, b, d, 0.042, metal);
        const e = p(-k * w0, h0, w0),
          f = p(-k * w1, h1, -w1);
        beam(m, a, e, 0.047, metal);
        beam(m, b, f, 0.043, metal);
        beam(m, e, d, 0.043, metal);
      }
    }
    for (const h of [27, 31, 35])
      for (const side of [-1, 1]) {
        const tip = p(side * 4.2, h, 0);
        beam(m, p(0, h, 0), tip, 0.105, metal);
        beam(m, p(0, h + 2, 0), tip, 0.057, metal);
      }
  }
  for (const [x, z, y, u, v, h, top, sag, a, b] of s.spans ?? []) {
    const endSign = Math.cos(a - b) < 0 ? -1 : 1;
    for (const side of [-1, 1])
      for (const height of top === 27 ? [27, 31, 35] : [8]) {
        const offset = side * (top === 27 ? 4.2 : 1);
        const at = (t: number): V => [
          x + t * (u - x) + offset * ((1 - t) * Math.cos(a) + t * endSign * Math.cos(b)),
          y + t * (h - y) + height - 4 * sag * t * (1 - t),
          z + t * (v - z) + offset * ((1 - t) * Math.sin(a) + t * endSign * Math.sin(b)),
        ];
        for (let i = 0; i < 12; i++) beam(m, at(i / 12), at((i + 1) / 12), 0.024, 0x414744);
      }
  }
}
