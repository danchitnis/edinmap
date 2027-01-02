import { stair, walkway as walkProfiles } from './grounding.ts';
import { shoreLanding } from './survey/shore.ts';
import { deckSide, roadEdge } from './bridgeEdges.ts';
import { beam } from './bridges.ts';
import { edgePoint } from '../../shared/tile.ts';
import type { Grade } from './grades.ts';
import { lowerAt } from './underpasses.ts';
import banks from './survey/deckLandings.json' with { type: 'json' };
import type { Edge } from './data.ts';
import { palette } from './streets.ts';
import type { DeckFinish } from './bridgePaint.ts';
import type { Batch, V } from '../../shared/geometry.ts';

export type Span = [number, number, number, number, number | null, number | null, number];

export function spanIndex(rows: Span[]) {
  return new Map(rows.map((row) => [row.slice(0, 4).join(), row]));
}

// A narrow deck can disappear from the surface raster over a cutting.
// Interpolate only a continuous, unbranched run between two raised ends.
// Matching height as well as position keeps stacked spans independent.
const restored = new WeakMap<Edge, { foot: number; support?: [number, number] }>();
function restoreDecks(edges: Edge[]) {
  const next = new Map<string, Edge[]>();
  const key = (e: Edge, end: number) => [e[end], e[end + 1], e[4 + end / 2]].join();
  for (const e of edges) {
    if (!e[6]) continue;
    for (const end of [0, 2]) {
      const k = key(e, end);
      const list = next.get(k) ?? [];
      list.push(e);
      next.set(k, list);
    }
  }
  for (const start of edges) {
    if (!start[6] || start[4] - start[5] < 20) continue;
    const floor = lowerAt(start[2] / 10, start[3] / 10);
    if (!floor || start[5] > floor.y * 10 + 20 || start[4] < floor.y * 10 + 30) continue;
    const run = [start];
    for (let edge = start; run.length < 16;) {
      const links = next.get(key(edge, 2));
      if (links?.length !== 2) break;
      const e = links.find((link) => link !== edge);
      if (!e || key(e, 0) !== key(edge, 2) || run.includes(e)) break;
      run.push(e);
      edge = e;
      if (e[5] < floor.y * 10 + 30) continue;
      const length = Math.hypot(e[2] - start[0], e[3] - start[1]);
      if (length < 30 || length > 600 || Math.abs(e[5] - start[4]) > length * 0.12) break;
      const span: Edge = [start[0], start[1], e[2], e[3], start[4], e[5]];
      if (run.some((piece) => edgePoint(span, piece[2], piece[3]).dist > 10)) break;
      const left: [number, number] = [start[0], start[1]];
      const right: [number, number] = [e[2], e[3]];
      // Connect the footway to surveyed ground outside both shoulders.
      for (const row of banks) {
        const [x, z, y, u, v, h] = row.map((n) => Math.round(n * 10)) as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        const bank: Edge = [x, z, u, v, y, h];
        if (
          Math.abs(h - y) > Math.hypot(u - x, v - z) * 0.12 ||
          Math.hypot(x - left[0], z - left[1]) > 75 ||
          Math.hypot(u - right[0], v - right[1]) > 75 ||
          edgePoint(bank, ...left).dist > 10 ||
          edgePoint(bank, ...right).dist > 10
        )
          continue;
        [start[0], start[1], start[4]] = [x, z, y];
        [e[2], e[3], e[5]] = [u, v, h];
        break;
      }
      const line: Edge = [start[0], start[1], e[2], e[3], start[4], e[5]];
      for (const [j, piece] of run.entries()) {
        const support = piece === start ? left : piece === e ? right : undefined;
        restored.set(piece, support ? { foot: floor.y, support } : { foot: floor.y });
        if (j === 0) continue;
        piece[4] = run[j - 1]![5] = Math.round(edgePoint(line, piece[0], piece[1]).height * 10);
      }
      break;
    }
  }
}

// Survey noise at the ends of a deck can push soil through its
// surface. Limit only samples at deck height, never the lower route.
function clearLandings(edges: Edge[], grid: NonNullable<Grade['street']>) {
  const { x, z, width } = grid;
  for (const e of edges) {
    const [a, b, c, d, y, h, w] = e;
    if (!w || w < 24 || Math.abs(y - h) > 10) continue;
    const r = w + 5;
    const left = Math.max(0, Math.floor((Math.min(a, c) - r) / 5 - x * 2)),
      right = Math.min(width, Math.ceil((Math.max(a, c) + r) / 5 - x * 2));
    const top = Math.max(0, Math.floor((Math.min(b, d) - r) / 5 - z * 2)),
      bottom = Math.min(width, Math.ceil((Math.max(b, d) + r) / 5 - z * 2));
    for (let j = top; j < bottom; j++)
      for (let i = left; i < right; i++) {
        const k = j * width + i;
        if (grid.lower?.has(k)) continue;
        const { dist, height } = edgePoint(e, x * 10 + i * 5 + 2.5, z * 10 + j * 5 + 2.5);
        if (dist <= r) (grid.ceiling ??= new Map()).set(k, height - 0.09);
      }
  }
}

export function fitSpans(
  edges: Edge[],
  index: ReturnType<typeof spanIndex>,
  walls: Edge[] = [],
  grid?: Grade['street'],
) {
  for (const e of edges) {
    const row = index.get(e.slice(0, 4).join());
    if (!row) continue;
    const landing = shoreLanding(e);
    e[4] = landing?.[0] ?? row[4] ?? e[4];
    e[5] = landing?.[1] ?? row[5] ?? e[5];
    e[6] = row[6];
  }
  restoreDecks(edges);
  for (const e of edges) {
    const profile = walkProfiles.get(e);
    if (profile) {
      e[4] = profile[4];
      e[5] = profile[5];
      e[6] = profile[6];
    }
  }
  if (grid?.lower?.size) clearLandings(edges, grid);
  if (!walls.length || !edges.length) return;
  // Parapets run parallel to the upper deck. The original survey can put
  // their feet on the *lower* street. Only promote a rail with a matching
  // elevated span across a mapped cutting. Keep unrelated garden walls.
  const widths = new Map<Edge, number>();
  for (const wall of walls) {
    const [a, b, c, d] = wall;
    const x = (a + c) / 2,
      z = (b + d) / 2;
    const length = Math.hypot(c - a, d - b);
    if (!length) continue;
    const floor = lowerAt(x / 10, z / 10);
    let best = Infinity;
    let span: Edge | undefined;
    for (const e of edges) {
      const dx = e[2] - e[0],
        dz = e[3] - e[1],
        n = Math.hypot(dx, dz);
      if (!n || !e[6] || Math.abs(dx * (d - b) - dz * (c - a)) > 0.32 * n * length) continue;
      if (stair.has(e)) continue;
      // A parallel fence beyond the end of a footbridge is not its
      // parapet. Require support under both ends, including at a bend.
      if (e[6] < 24 && (edgePoint(e, a, b).dist > e[6] + 3 || edgePoint(e, c, d).dist > e[6] + 3))
        continue;
      const u = ((x - e[0]) * dx + (z - e[1]) * dz) / n;
      if (u < -10 || u > n + 10) continue;
      const dist = Math.abs((x - e[0]) * dz - (z - e[1]) * dx) / n;
      if (dist > Math.min(120, e[6] + (floor ? 80 : 10)) || dist > best) continue;
      const level = edgePoint(e, x, z).height;
      if (level < (floor?.y ?? (wall[4] + wall[5]) / 20) + 2) continue;
      best = dist;
      span = e;
    }
    if (!span) continue;
    wall[4] = Math.round(edgePoint(span, a, b).height * 10);
    wall[5] = Math.round(edgePoint(span, c, d).height * 10);
    // Width zero marks an elevated wall, distinct from a walkable deck.
    wall[6] = 0;
    widths.set(span, Math.max(widths.get(span) ?? span[6]!, Math.ceil(best) + 1));
  }
  for (const [e, w] of widths) e[6] = w;
}

// Share the cross-section at each bend. Only mitre two connected pieces
// on the same level, leaving branches and stacked crossings independent.
export function spanMeshes(
  m: Batch,
  edges: Edge[],
  walkway?: Edge[],
  finishes?: Map<Edge, DeckFinish>,
  walls: Edge[] = [],
  detail = true,
) {
  type End = { x: number; z: number; y: number; nx: number; nz: number; w: number };
  const joins = new Map<string, End[]>();
  function end(x: number, z: number, y: number, nx: number, nz: number, w: number) {
    const key = [x, z, y].join(),
      list = joins.get(key) ?? [];
    const point = { x, z, y, nx, nz, w };
    list.push(point);
    joins.set(key, list);
    return point;
  }
  const pieces = edges.flatMap((edge) => {
    const [x, z, u, v, y, h, w] = edge;
    const len = Math.hypot(u - x, v - z);
    if (!len || !w) return [];
    const nx = (v - z) / len,
      nz = (x - u) / len;
    return [
      [
        end(x, z, y, nx, nz, w),
        end(u, v, h, -nx, -nz, w),
        walkway?.includes(edge),
        // The mapped links continue across the quay. Rail only the
        // over-water section from the two Ocean Mist landings.
        (x === 46059 || x === 46023) && !!shoreLanding(edge),
        restored.get(edge),
        finishes?.get(edge),
        edge,
      ] as const,
    ];
  });
  for (const list of joins.values()) {
    if (list.length !== 2) continue;
    const [a, b] = list as [End, End];
    const dot = a.nx * b.nx + a.nz * b.nz;
    if (dot > 0.3) continue;
    a.nx = (a.nx - b.nx) / (1 - dot);
    a.nz = (a.nz - b.nz) / (1 - dot);
    b.nx = -a.nx;
    b.nz = -a.nz;
    a.w = b.w = (a.w + b.w) / 2;
  }
  const p = (e: End, side: number, dy = 0): V => [
    (e.x + side * e.nx * e.w) / 10,
    e.y / 10 + dy,
    (e.z + side * e.nz * e.w) / 10,
  ];
  m.followElevation = true;
  const parapets = walls.filter((e) => e[6] === 0);
  for (const [a, b, metal, gangway, repair, finish, edge] of pieces) {
    const depth = a.w > 22 ? -0.58 : -0.26;
    // Never sample the ground texture at a second elevation. Split the
    // top at dash boundaries so the paint cannot flicker against the deck.
    const [kind, surface, width = 0, lanes = 0] = finish?.street ?? [];
    const color = metal
      ? 0x747c80
      : !surface
        ? 0x807e79
        : kind === 'walk' && surface === 'tar'
          ? 0x777a79
          : parseInt(palette[surface].slice(1), 16);
    const steps = stair.has(edge);
    const pathProfile = walkProfiles.get(edge);
    if (steps) {
      // Use the continuous grade for wheel/foot contact, with individual
      // treads and risers on the visible side of the stair slab.
      const n = Math.max(1, Math.round(Math.abs(a.y - b.y) / 1.65));
      const at = (t: number, side: number, y: number): V => {
        const u = p(a, side),
          v = p(b, -side);
        return [u[0] + (v[0] - u[0]) * t, (a.y + (b.y - a.y) * y) / 10, u[2] + (v[2] - u[2]) * t];
      };
      for (let i = 0; i < n; i++) {
        const lo = i / n,
          hi = (i + 1) / n,
          top = a.y < b.y ? hi : lo;
        m.quad(at(lo, -1, top), at(lo, 1, top), at(hi, 1, top), at(hi, -1, top), 0xb2afa7);
        const front = top === hi ? lo : hi;
        m.quad(at(front, -1, lo), at(front, 1, lo), at(front, 1, hi), at(front, -1, hi), 0x78776f);
        for (const sign of [-1, 1])
          m.tri(at(lo, sign, top), at(hi, sign, top), at(front, sign, front), 0x817e76);
      }
    } else if (
      !metal &&
      finish &&
      kind === 'road' &&
      surface === 'tar' &&
      lanes >= 2 &&
      lanes <= 6 &&
      width >= lanes * 25
    ) {
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const at = (distance: number, side: number): V => {
        const from = p(a, side),
          to = p(b, -side);
        return from.map((n, i) => n + ((to[i]! - n) * distance) / length) as V;
      };
      const { offset, direction } = finish;
      const start = direction * (offset - width / 2) + (direction < 0 ? 20 : 0);
      let last = 0;
      for (let mark = Math.floor(start / 60) * 60 - start; mark < length; mark += 60) {
        if (mark + 20 <= 0) continue;
        const lo = Math.max(0, mark),
          hi = Math.min(length, mark + 20);
        if (lo > last) m.quad(at(last, -1), at(last, 1), at(lo, 1), at(lo, -1), color);
        const half = 0.7 / ((a.w + b.w) / 2);
        const stripe = (left: number, right: number, ink: number) =>
          m.quad(at(lo, left), at(lo, right), at(hi, right), at(hi, left), ink);
        let left = -1;
        for (let lane = 1; lane < lanes; lane++) {
          const mid = (2 * lane) / lanes - 1;
          stripe(left, mid - half, color);
          stripe(mid - half, mid + half, 0xe5e3d6);
          left = mid + half;
        }
        stripe(left, 1, color);
        last = hi;
      }
      if (last < length) m.quad(at(last, -1), at(last, 1), p(b, -1), p(b, 1), color);
    } else m.quad(p(a, -1), p(a, 1), p(b, -1), p(b, 1), color);
    if (pathProfile && !repair) {
      const angle = Math.atan2(b.z - a.z, b.x - a.x);
      for (const [j, end] of [a, b].entries()) {
        const foot = pathProfile[7 + j];
        if (foot == null || end.y <= foot + 8) continue;
        const x = end.x / 10,
          z = end.z / 10,
          y = end.y / 10;
        m.box(x, foot / 10 - 0.4, z, 0.56, y - foot / 10 + 0.04, 0.74, 0x85817a, angle);
        m.box(x, y - 0.52, z, 0.78, 0.29, end.w * 0.19, 0xa29c92, angle);
        m.box(x, foot / 10 - 0.3, z, 0.88, 0.52, 1.02, 0x76716a, angle);
      }
    }
    if (
      !repair &&
      !metal &&
      !gangway &&
      (steps || kind === 'road' || kind === 'walk') &&
      finishes
    ) {
      for (const sign of [-1, 1]) {
        const path = steps || kind === 'walk';
        const side = steps
          ? { shoulder: 0.13, rail: true, footway: false }
          : deckSide(edge, path ? -sign : sign, finishes, parapets, !!pathProfile);
        if (!side) continue;
        const at = (end: 0 | 1, offset: number, height: number) =>
          end === 0
            ? p(a, sign * (1 + (10 * offset) / a.w), height)
            : p(b, -sign * (1 + (10 * offset) / b.w), height);
        // Leave the inside of T junctions open, including a side landing
        // meeting the middle of a segment rather than its sampled end.
        if (pathProfile) {
          const start = at(0, 0, 0),
            stop = at(1, 0, 0);
          const dx = stop[0] - start[0],
            dz = stop[2] - start[2];
          const length = Math.hypot(dx, dz);
          const gaps: [number, number][] = [];
          for (const other of edges) {
            if (other === edge || !other[6] || (!walkProfiles.has(other) && !stair.has(other)))
              continue;
            const ux = other[2] - other[0],
              uz = other[3] - other[1],
              det = dx * uz - dz * ux;
            if (!det || Math.abs(det) < 0.5 * length * Math.hypot(ux, uz)) continue;
            const rx = other[0] / 10 - start[0],
              rz = other[1] / 10 - start[2];
            const t = (rx * uz - rz * ux) / det,
              u = (10 * (rx * dz - rz * dx)) / det;
            if (
              u < 0 ||
              u > 1 ||
              t < -0.5 ||
              t > 1.5 ||
              Math.abs(
                start[1] + t * (stop[1] - start[1]) - (other[4] + u * (other[5] - other[4])) / 10,
              ) > 0.3
            )
              continue;
            const margin = (other[6] * 0.1) / length;
            if (t + margin > 0 && t - margin < 1)
              gaps.push([Math.max(0, t - margin), Math.min(1, t + margin)]);
          }
          if (gaps.length) {
            let from = 0;
            for (const [to, after] of [...gaps.sort((l, r) => l[0] - r[0]), [1, 1] as const]) {
              if (to - from > 0.04)
                roadEdge(
                  m,
                  (end, off, h) => {
                    const l = at(0, off, h),
                      r = at(1, off, h);
                    return l.map((n, j) => n + (r[j]! - n) * (end ? to : from)) as V;
                  },
                  side,
                  detail,
                  true,
                );
              from = Math.max(from, after);
            }
            continue;
          }
        }
        roadEdge(m, at, side, detail, path, [
          joins.get([a.x, a.z, a.y].join())!.length === 1,
          joins.get([b.x, b.z, b.y].join())!.length === 1,
        ]);
      }
    }
    if (repair) {
      if (repair.support) {
        const [x, z] = repair.support;
        const y = edgePoint([a.x, a.z, b.x, b.z, a.y, b.y], x, z).height;
        const angle = Math.atan2(b.z - a.z, b.x - a.x);
        const width = a.w * 0.2;
        m.box(
          x / 10,
          repair.foot - 0.5,
          z / 10,
          1.12,
          y - repair.foot,
          width + 0.6,
          0x817c73,
          angle,
        );
        m.box(x / 10, y - 0.61, z / 10, 1.42, 0.41, width + 0.8, 0xa19889, angle);
      }
      for (const sign of [-1, 1]) {
        beam(m, p(a, sign, -0.27), p(b, -sign, -0.27), 0.26, 0x3d494b);
        for (const height of [0.47, 1.08])
          beam(m, p(a, sign, height), p(b, -sign, height), 0.065, 0x324344);
        const count = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 12);
        for (let i = 0; i <= count; i++) {
          const offset = i / count;
          const left = p(a, sign),
            right = p(b, -sign);
          const base = left.map((n, j) => n + (right[j]! - n) * offset) as V;
          beam(m, base, [base[0], base[1] + 1.1, base[2]], 0.06, 0x324344);
        }
      }
    }
    if (gangway) {
      for (const side of [-1, 1]) {
        for (const height of [0.5, 1])
          beam(m, p(a, side, height), p(b, -side, height), 0.057, 0xe1ded4);
        for (const [end, sign] of [
          [a, side],
          [b, -side],
        ] as const)
          beam(m, p(end, sign), p(end, sign, 1), 0.065, 0x64696d);
      }
    }
    if (metal) {
      // River side of the northbound walkway under Belford Bridge.
      for (const h of [0.12, 0.6, 1.1]) beam(m, p(a, -1, h), p(b, 1, h), 0.062, 0x374349);
      const left = p(a, -1),
        right = p(b, 1);
      const count = Math.ceil(Math.hypot(left[0] - right[0], left[2] - right[2]) / 1.5);
      for (let j = 0; j <= count; j++) {
        const x = left[0] + ((right[0] - left[0]) * j) / count,
          z = left[2] + ((right[2] - left[2]) * j) / count;
        beam(m, [x, left[1], z], [x, left[1] + 1.1, z], 0.075, 0x374349);
      }
    }
    m.quad(p(a, -1, depth), p(a, 1, depth), p(b, -1, depth), p(b, 1, depth), 0x55534e);
    for (const i of [-1, 1]) m.quad(p(a, i), p(b, -i), p(b, -i, depth), p(a, i, depth), 0x827c72);
  }
  m.followElevation = false;
}
