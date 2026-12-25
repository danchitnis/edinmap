import { record, type Changes, type StreetSurvey } from './survey/streets.ts';
import { SpatialIndex } from '../../shared/spatial.ts';
import { contains, edgePoint, type Tile, type Building } from './data.ts';
import { areaAt, type Architecture } from './districts.ts';
import { catalogue, type Model } from './kit.ts';
import { projectRoute } from '../../shared/corridor.ts';
import { corridor, mileCells } from './mile/index.ts';

export type Fixture = [
  number,
  number,
  'lamp' | 'post' | 'bin' | 'rack' | 'cabinet' | 'bench' | 'bollard',
  number,
];
export type Instance = [number, number, number, number, number, number, number, number];
type Way = [number, number, number, number, boolean];
export type Finish = Architecture & {
  edge: (edge: number, base: number, eave: number, rows: number, bays: number) => void;
};
const round = (x: number) => Math.round(1000 * x) / 1000;

export function streetscape(
  t: Tile,
  id: number,
  survey?: StreetSurvey,
  changes: Changes = new Map(),
) {
  const ways = new SpatialIndex<Way>(),
    walls = new SpatialIndex<number[]>(),
    occupied = new SpatialIndex<[number, number, number]>();
  for (const [kind, , , , lines] of t.s ?? []) {
    if (kind !== 'road' && kind !== 'walk') continue;
    for (const line of lines)
      for (let i = 2; i < line.length; i += 2) {
        const x = line[i - 2]! / 10,
          z = line[i - 1]! / 10,
          u = line[i]! / 10,
          v = line[i + 1]! / 10;
        if (x !== u || z !== v) ways.insert(x, z, u, v, 28, [x, z, u, v, kind === 'road']);
      }
  }
  for (const b of t.b) {
    const r = b[6][0]!;
    let x = Infinity,
      z = Infinity,
      u = -Infinity,
      v = -Infinity;
    for (let i = 0; i < r.length; i += 2) {
      x = Math.min(x, r[i]! / 10);
      z = Math.min(z, r[i + 1]! / 10);
      u = Math.max(u, r[i]! / 10);
      v = Math.max(v, r[i + 1]! / 10);
    }
    walls.insert(x, z, u, v, 1, r);
  }
  function facing(x: number, z: number, nx = 0, nz = 0) {
    let best = 29,
      angle = 0,
      road = false;
    for (const [a, b, c, d, main] of ways.at(x, z)) {
      const u = c - a,
        v = d - b,
        k = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v)));
      const dx = a + k * u - x,
        dz = b + k * v - z,
        dist = Math.hypot(dx, dz);
      if (dist >= best || ((nx || nz) && (dist < 1.8 || nx * dx + nz * dz < dist * 0.68))) continue;
      if (!main && dist > 12) continue;
      best = dist;
      angle = Math.atan2(-dx, dz);
      road = main;
    }
    return { best, angle, road };
  }
  const items: Instance[] = [],
    circles: number[][] = [];
  const put = (name: Model, x: number, y: number, z: number, angle = 0, w = 1, h = 1, d = 1) => {
    items.push([
      catalogue.indexOf(name),
      round(x),
      round(y),
      round(z),
      round(angle),
      round(w),
      round(h),
      round(d),
    ]);
  };
  function facade(b: Building, index: number, arch: Architecture): Finish {
    const r = b[6][0]!,
      doors = t.f?.[index]?.d ?? [];
    return {
      ...arch,
      edge(edge, base, eave, rows, bays) {
        if (arch.family === 'works' || bays < 2 || bays > 24) return;
        const i = edge * 2,
          j = (i + 2) % r.length;
        const x = r[i]! / 10,
          z = r[i + 1]! / 10,
          dx = r[j]! / 10 - x,
          dz = r[j + 1]! / 10 - z;
        const len = Math.hypot(dx, dz),
          mx = x + dx * 0.5,
          mz = z + dz * 0.5;
        if (len < 4.8) return;
        const sign = contains(r, (mx - (dz * 0.14) / len) * 10, (mz + (dx * 0.14) / len) * 10)
          ? -1
          : 1;
        const nx = (-sign * dz) / len,
          nz = (sign * dx) / len;
        const { best } = facing(mx, mz, nx, nz);
        if (best > 26) return;
        const blocked = (u: number, v: number) =>
          walls.at(u, v).some((q) => contains(q, u * 10, v * 10));
        for (let m = 0.7; m < best * 0.78; m += 1.6) if (blocked(mx + nx * m, mz + nz * m)) return;
        const step = (eave - base) / rows,
          width = len / bays;
        const f = arch.family;
        const photo = arch.evidence;
        const feature = photo?.kind === 'local' || photo?.edge === edge ? photo.feature : undefined;
        const entrance =
          photo?.edge === edge && !doors.some(([j]) => j === edge) ? photo.entrance : undefined;
        const shop = arch.style >= 51 || (photo?.edge === edge && feature === 'shop');
        for (let k = 0; k < bays; k++) {
          const a = (k + 0.5) / bays,
            px = x + dx * a,
            pz = z + dz * a;
          if (blocked(px + nx * 0.55, pz + nz * 0.55)) continue;
          const passage = t.p.some((e) => edgePoint(e, px * 10, pz * 10).dist < 26);
          const angle = Math.atan2(-nx, nz);
          for (let n = 0; n < Math.min(rows, 9); n++) {
            const y = base + step * n;
            if (passage && y < base + 3.8) continue;
            if (!n) {
              if (shop) {
                put('canopy', px, y + step * 0.81, pz, angle, width * 0.395);
                continue;
              }
              if (
                (entrance ? k === entrance.bay : arch.style < 20 && k % 5 === 1) ||
                doors.some(([j, d]) => j === edge && Math.abs(d / 10 - a * len) < 1.5)
              )
                continue;
            }
            if (n === 1 && feature === 'iron')
              put('ironGuard', px, y + step * 0.225, pz, angle, width / 3);
            const modern = f === 'modern';
            if (modern || feature === 'balconies') {
              if (
                n > 0 &&
                feature !== 'plain' &&
                k % (feature === 'balconies' ? 2 : 3) === 1 &&
                width >= 2.65
              )
                put('balcony', px, y + 0.12, pz, angle);
              continue;
            }
            const name =
              f === 'ashlar'
                ? 'sash'
                : f === 'coastal' && b[0] % 3 === 0
                  ? 'shutter'
                  : (feature === 'bays' || (!feature && (f === 'redstone' || f === 'villa'))) &&
                      k % 3 === 0 &&
                      width >= 2.55
                    ? 'bay'
                    : 'lintel';
            const w = f === 'ashlar' ? 0.19 : f === 'harling' || f === 'villa' ? 0.246 : 0.205;
            put(
              name,
              px,
              y + step * 0.235,
              pz,
              angle,
              name === 'bay' ? 1 : (width * w) / 0.57,
              (step * 0.53) / 1.76,
              1,
            );
          }
        }
      },
    };
  }
  const inMile = (x: number, z: number) =>
    mileCells.includes(id) && projectRoute(x, z, corridor).distance <= 100;
  function populate(
    trees: Tile['t'],
    points: Fixture[],
    height: (x: number, z: number) => number,
    asphalt: (x: number, z: number) => boolean,
  ) {
    function reserve(x: number, z: number, r: number) {
      occupied.insert(x, z, x, z, r + 1.2, [x, z, r]);
      circles.push([Math.round(x * 10), Math.round(z * 10), r * 10]);
    }
    for (const [a, b, y, h, r, dx, dz, form, , aspect] of trees) {
      const x = a / 10,
        z = b / 10;
      if (aspect === 0 || inMile(x, z) || h < 1 || r < 1) continue;
      const name = form === 2 ? 'pine' : Math.abs(a + b * 3) % 17 < 8 ? 'lime' : 'beech';
      const hit = form !== 2 ? survey?.near('trees', x, z) : undefined;
      const canopy = hit?.note.trees;
      const species = canopy === 'wood' ? 'beech' : canopy === 'avenue' ? 'lime' : name;
      const spread =
        canopy === 'garden' ? 0.87 : canopy === 'avenue' ? 1.08 : canopy === 'wood' ? 1.04 : 1;
      if (hit) record(changes, hit.note.id, 'trees');
      put(
        species,
        x,
        y / 10,
        z,
        Math.atan2(dz, dx),
        (spread * r) / 10,
        h / 10,
        (spread * r * (aspect ?? 10)) / 100,
      );
      reserve(x, z, Math.min(0.53, h * 0.0021) + 0.3);
    }
    let mapped = 0;
    for (const [a, b, kind] of points) {
      if (
        t.streetModel?.objects.some(
          (obj) => Math.abs(obj[2] - a / 10) < 0.06 && Math.abs(obj[3] - b / 10) < 0.06,
        )
      )
        continue;
      const x = a / 10,
        z = b / 10;
      if (inMile(x, z) || asphalt(x, z)) continue;
      const y = height(x, z),
        r = kind === 'bench' ? 0.97 : kind === 'rack' || kind === 'cabinet' ? 0.68 : 0.415;
      if (
        !Number.isFinite(y) ||
        y < -5 ||
        y > 530 ||
        [height(x + 0.42, z), height(x - 0.42, z), height(x, z + 0.42), height(x, z - 0.42)].some(
          (q) => !(Math.abs(y - q) < 0.25),
        )
      )
        continue;
      if (
        occupied.at(x, z).some(([u, v, s]) => Math.hypot(x - u, z - v) < r + s + 0.32) ||
        t.p.some((e) => edgePoint(e, a, b).dist < 23) ||
        t.d.some((e) => edgePoint(e, a, b).dist < (e[6] ?? 0) + 16)
      )
        continue;
      if (
        walls.at(x, z).some((q) => {
          if (contains(q, a, b)) return true;
          for (let i = 0; i < q.length; i += 2)
            if (
              edgePoint(
                [q[i]!, q[i + 1]!, q[(i + 2) % q.length]!, q[(i + 3) % q.length]!, 0, 0],
                a,
                b,
              ).dist <
              (r + 0.15) * 10
            )
              return true;
          return false;
        })
      )
        continue;
      const area = areaAt(x, z),
        { angle, best, road } = facing(x, z);
      const orientation = kind === 'bench' ? seatAngle(t.w, a, b, angle) : angle;
      if (orientation === undefined) continue;
      const original = streetModel(kind, area, road && best <= 12);
      const field = kind === 'lamp' || kind === 'bench' || kind === 'bin' ? kind : undefined;
      const ref = field ? survey?.near(field, x, z)?.note : undefined;
      const model = field && ref ? ref[field] : undefined;
      if (field && ref && original !== model) record(changes, ref.id, field);
      put(
        model === 'short' ? 'column' : (model ?? original),
        x,
        y,
        z,
        orientation,
        1,
        model === 'short' ? 0.76 : 1,
        model === 'short' ? 0.8 : 1,
      );
      reserve(x, z, r);
      mapped++;
    }
    return mapped;
  }
  return { items, circles, facade, populate };
}

export function streetModel(
  kind: Fixture[2],
  area: ReturnType<typeof areaAt>,
  roadside: boolean,
): Model {
  const traditional = area === 'terrace' || area === 'historic' || area === 'village';
  const maritime = area === 'shore' || area === 'seaside';
  switch (kind) {
    case 'lamp':
      if (traditional) return 'lantern';
      if (maritime) return 'harbour';
      if (!roadside) return 'parkLamp';
      return area === 'docks' ? 'twinColumn' : 'column';
    case 'bench':
      return maritime ? 'quaySeat' : traditional ? 'ironSeat' : 'bench';
    case 'bin':
      return maritime ? 'quayBin' : traditional || area === 'sandstone' ? 'bin' : 'squareBin';
    default:
      return kind;
  }
}

// Wall segments and the query position are in decimetres. The front of
// each seat points along local +Z. Face away from the nearest boundary.
export function seatAngle(walls: Tile['w'], x: number, z: number, fallback: number) {
  let angle = fallback;
  let best = 13;
  for (const wall of walls) {
    const dx = wall[2] - wall[0],
      dz = wall[3] - wall[1];
    if (!dx && !dz) continue;
    const { dist } = edgePoint(wall, x, z);
    if (dist >= best) continue;
    best = dist;
    const side = dx * (z - wall[1]) - dz * (x - wall[0]) < 0 ? -1 : 1;
    angle = Math.atan2(side * dz, side * dx);
  }
  if (best === 13) return fallback;
  // Sample across the entire 1.8 m width, including both ends. Allow
  // extra depth for the back, armrests, rounding and the gaps between probes.
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (let i = -9; i <= 9; i += 2)
    if (walls.some((wall) => edgePoint(wall, x + c * i, z + s * i).dist < 3.6)) return;
  return angle;
}
