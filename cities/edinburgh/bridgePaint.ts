// Street paths and span endpoints share survey decimetres. The street
// plan has no Y coordinate. Partition it before rasterising, while we
// can still distinguish a road following a span from one crossing it.
import { motorCuts } from './underpasses.ts';
import type { Edge, Street } from '../../shared/tile.ts';

export type DeckFinish = { street: Street; distance: number; offset: number; direction: number };
type Plan = { ground: Street[]; decks: Map<Edge, DeckFinish> };
const cache = new WeakMap<Edge[], { source: Street[]; plan: Plan }>();

type Segment = { edge: Edge; dx: number; dz: number; length: number };
type Interval = [number, number];

function along(
  x: number,
  z: number,
  u: number,
  v: number,
  segments: Segment[],
  margin: number,
  visit: (
    edge: Edge,
    start: number,
    end: number,
    distance: number,
    offset: number,
    direction: number,
  ) => void,
) {
  const dx = u - x,
    dz = v - z,
    length = Math.hypot(dx, dz);
  if (!length) return;
  for (const s of segments) {
    const e = s.edge;
    const cosine = (dx * s.dx + dz * s.dz) / length;
    if (Math.abs(cosine) < 0.94) continue;
    const a = ((e[0] - x) * dx + (e[1] - z) * dz) / length;
    const b = a + cosine * s.length;
    const start = Math.max(0, Math.min(a, b)),
      end = Math.min(length, Math.max(a, b));
    if (end - start < 0.25) continue;
    const cross = ((e[0] - x) * dz - (e[1] - z) * dx) / length;
    const distance = Math.abs(
      cross + (((s.dx * dz - s.dz * dx) / length) * ((start + end) * 0.5 - a)) / cosine,
    );
    if (distance > (margin < 0 ? (e[6] ?? 0) + 8 : margin)) continue;
    visit(e, start / length, end / length, distance, a, Math.sign(cosine));
  }
}

// Retain both approaches even when one path extends over the entire
// bridge. Merge the intervals from neighbouring five-metre deck pieces.
function outside(
  points: number[],
  segments: Segment[],
  margin: number,
  record?: (edge: Edge, distance: number, offset: number, direction: number) => void,
) {
  const parts: number[][] = [];
  let run: number[] | undefined;
  let changed = false,
    travelled = 0;
  for (let i = 2; i < points.length; i += 2) {
    const x = points[i - 2]!,
      z = points[i - 1]!,
      u = points[i]!,
      v = points[i + 1]!;
    const length = Math.hypot(u - x, v - z);
    if (!length) continue;
    const hits: Interval[] = [];
    along(x, z, u, v, segments, margin, (e, start, end, dist, a, direction) => {
      hits.push([start, end]);
      record?.(e, dist, travelled + a, direction);
    });
    travelled += length;
    let last = 0;
    function keep(start: number, end: number) {
      if ((end - start) * length < 0.25) return;
      if (!run) {
        run = [x + (u - x) * start, z + (v - z) * start];
        parts.push(run);
      }
      run.push(x + (u - x) * end, z + (v - z) * end);
    }
    for (const [a, b] of hits.sort((p, q) => p[0] - q[0])) {
      if (b <= last) continue;
      keep(last, a);
      run = undefined;
      last = b;
      changed = true;
    }
    keep(last, 1);
  }
  return changed ? parts : [points];
}

// Keep the portion of each ring on a given side of a line. Rings,
// including holes, stay grouped for the canvas even-odd fill rule.
type Plane = [number, number, number];
function clip(rings: number[][], [dx, dz, c]: Plane, sign: number) {
  const out: number[][] = [];
  for (const ring of rings) {
    const part: number[] = [];
    let x = ring.at(-2)!,
      z = ring.at(-1)!;
    let a = sign * (dx * x + dz * z - c);
    for (let i = 0; i < ring.length; i += 2) {
      const u = ring[i]!,
        v = ring[i + 1]!,
        b = sign * (dx * u + dz * v - c);
      if (a < 0 !== b < 0) {
        const t = a / (a - b);
        part.push(x + t * (u - x), z + t * (v - z));
      }
      if (b >= 0) part.push(u, v);
      x = u;
      z = v;
      a = b;
    }
    if (part.length >= 6) out.push(part);
  }
  return out;
}

function crossingPatches(segments: Segment[]) {
  const cuts = new Set<ReturnType<typeof motorCuts>[number]>();
  for (const {
    edge: [x, z, u, v, y, h],
  } of segments)
    for (const cut of motorCuts((x + u) / 20, (z + v) / 20))
      if ((y + h) / 20 > cut[4] + 1.5) cuts.add(cut);
  return [...cuts].map(([x, z, dx, dz, , , reach, half]) => {
    const a = 10 * (x * dx + z * dz),
      b = 10 * (z * dx - x * dz);
    const l = 10 * reach,
      w = 10 * (half + 0.45);
    const planes: Plane[] = [
      [dx, dz, a - l],
      [-dx, -dz, -a - l],
      [-dz, dx, b - w],
      [dz, -dx, -b - w],
    ];
    const ring = [
      [-l, -w],
      [l, -w],
      [l, w],
      [-l, w],
    ].flatMap(([s, t]) => [10 * x + s! * dx - t! * dz, 10 * z + s! * dz + t! * dx]);
    return { planes, ring, used: false };
  });
}

// Subtract a rectangle in four cuts. Keep the outside pieces, including
// the rest of a large junction whose centroid can be far from the bridge.
function subtract(parts: number[][][], planes: Plane[]) {
  return parts.flatMap((rings) => {
    for (const [dx, dz, c] of planes) {
      const p = rings[0]!;
      let i = 0;
      while (i < p.length && p[i]! * dx + p[i + 1]! * dz <= c) i += 2;
      if (i === p.length) return [rings];
    }
    const out: number[][][] = [];
    let inside = rings;
    for (const plane of planes) {
      const outside = clip(inside, plane, -1);
      if (outside.length) out.push(outside);
      inside = clip(inside, plane, 1);
      if (!inside.length) return [rings];
    }
    return out;
  });
}

export function bridgePaint(streets: Street[], edges: Edge[]): Plan {
  const prior = cache.get(edges);
  if (prior?.source === streets) return prior.plan;
  const decks = new Map<Edge, DeckFinish>();
  const segments: Segment[] = [];
  for (const edge of edges) {
    const dx = edge[2] - edge[0],
      dz = edge[3] - edge[1],
      length = Math.hypot(dx, dz);
    if (length && edge[6]) segments.push({ edge, dx: dx / length, dz: dz / length, length });
  }
  if (!segments.length) return { ground: streets, decks };
  const lines = new Map<Street, Street[]>();
  for (const street of streets) {
    const [kind, surface, width, lanes, rings] = street;
    if (kind !== 'road' && kind !== 'walk' && kind !== 'steps') continue;
    const parts = rings.flatMap((points) =>
      outside(points, segments, 4, (edge, distance, offset, direction) => {
        if (distance < (decks.get(edge)?.distance ?? Infinity))
          decks.set(edge, { street, distance, offset, direction });
      }),
    );
    if (parts.length !== rings.length || parts.some((p, i) => p !== rings[i]))
      lines.set(
        street,
        parts.map((p) => [kind, surface, width, lanes, [p]]),
      );
  }
  const elevated = segments.filter((s) => decks.has(s.edge));
  const patches = crossingPatches(elevated);
  const ground = streets.flatMap((street): Street[] => {
    const [kind, surface, width, lanes, rings] = street;
    const split = lines.get(street);
    if (split) return split;
    if (!elevated.length) return [street];
    if (kind === 'carriageway' || kind === 'pavement' || kind === 'verge') {
      let parts = [rings];
      for (const patch of patches) {
        const next = subtract(parts, patch.planes);
        if (
          kind === 'carriageway' &&
          (next.length !== parts.length || next.some((v, i) => v !== parts[i]))
        )
          patch.used = true;
        parts = next;
      }
      return parts.map((part) => [kind, surface, width, lanes, part]);
    }
    if (
      kind === 'centre' ||
      kind === 'single' ||
      kind === 'double' ||
      kind === 'kerb' ||
      kind === 'cycle_lane' ||
      kind === 'cycle_track'
    ) {
      return rings
        .flatMap((p) => outside(p, elevated, kind === 'centre' ? Math.min(22, width * 0.35) : -1))
        .map((p) => [kind, surface, width, lanes, [p]]);
    }
    return [street];
  });
  // A lower 3D street face may have inherited asphalt from the deck.
  // Put the shoulder beneath the road strokes so gaps remain distinct.
  for (const { ring, used } of patches) if (used) ground.unshift(['area', 'sett', 0, 0, [ring]]);
  const plan = { ground, decks };
  cache.set(edges, { source: streets, plan });
  return plan;
}
