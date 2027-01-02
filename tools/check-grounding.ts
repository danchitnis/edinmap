// Regenerate with --write from a verified pack of the same terrain edition.
// Read the actual fitted half-metre samples, including cuts and custom grades.
// Recalculate from unpatched objects so the check never validates its own output.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { city, streetGroup } from '#city/index.ts';
import {
  contains,
  decode,
  edgePoint,
  origin,
  span,
  tileAt,
  type Edge,
  type Street,
} from '#city/data.ts';
import { frontage } from '#city/oldTown.ts';
import { fittedHeight } from '#city/grades.ts';
import { prepareCastle, castleCell, type Castle } from '#city/castle.ts';
import { localDecks, prepareDecks, deanCell, type DeanData } from '#city/dean.ts';
import { fitSpans, spanIndex, type Span } from '#city/spans.ts';
import { bridgePaint } from '#city/bridgePaint.ts';
import { lowerAt } from '#city/underpasses.ts';
import { anchors, type Anchors } from '#city/grounding.ts';
import { desktopPack, webForPack } from './paths.ts';

const folder = process.argv[2] ?? desktopPack;
const root = webForPack(folder);
const web = (name: string) => readFileSync(join(root, name));
const read = <T>(name: string) => JSON.parse(gunzipSync(web(name)).toString()) as T;
const revision = createHash('sha256').update(web('manifest.json')).digest('hex');
const pack = JSON.parse(readFileSync(join(folder, 'city.json'), 'utf8')) as {
  revision: string;
  tiles: Record<number, { grounding?: string }>;
};
assert.equal(pack.revision, revision);
const writing = process.argv.includes('--write');
const spans = spanIndex(read<Span[]>('spans.dat'));
const groups = new Map<number, Record<number, Street[]>>();
const cells = new Map<number, Uint16Array>();
const width = span * 2;
function raster(id: number) {
  const cached = cells.get(id);
  if (cached) return cached;
  const bytes = gunzipSync(readFileSync(join(folder, id + '.tile')));
  const start = 8 + bytes.readUInt32LE(4);
  if (!writing) {
    const digest = createHash('sha256')
      .update(JSON.stringify(anchors[id] ?? null))
      .digest('hex');
    assert.equal(pack.tiles[id]?.grounding, digest, 'Stale ground data in native cell ' + id);
    const data = anchors[id];
    if (data?.walks.length || data?.stairs.length) {
      const { decks } = JSON.parse(bytes.toString('utf8', 8, start)) as { decks: Edge[] };
      const byLine = new Map(decks.map((e) => [e.slice(0, 4).join(), e]));
      for (const row of [...data.walks, ...data.stairs]) {
        const k = row.slice(0, 4).join();
        const deck = byLine.get(k);
        if (!deck) continue; // A bespoke crossing can replace a survey strip.
        assert.equal(deck[4], row[4], 'Wrong native deck start ' + k);
        assert.equal(deck[5], row[5], 'Wrong native deck end ' + k);
      }
    }
  }
  const heights = new Uint16Array(
    Uint8Array.from(bytes.subarray(start, start + 2 * width * width)).buffer,
  );
  assert.equal(heights.length, width * width);
  for (let i = 0; i < heights.length; i++) if (i % width) heights[i]! += heights[i - 1]!;
  if (cells.size >= 100) cells.delete(cells.keys().next().value!);
  cells.set(id, heights);
  return heights;
}
function level(x: number, z: number) {
  const id = tileAt(x / 10, z / 10);
  if (id < 0 || id >= city.grid.count) return NaN;
  const o = origin(id);
  const cm = raster(id)[Math.floor((z - 10 * o.z) / 5) * width + Math.floor((x - 10 * o.x) / 5)]!;
  // Only negative survey returns wrap past 555.35 m. The Pentlands
  // exceed the range of a signed 16-bit centimetre value.
  return (cm > 55535 ? cm - 65536 : cm) / 10;
}
const out: Record<number, Anchors> = {};
const totals = {
  cells: 0,
  trees: 0,
  walls: 0,
  facades: 0,
  decks: 0,
  parapets: 0,
  enclosed: 0,
  adjustedTrees: 0,
  wallFeet: 0,
  dips: 0,
  lowerFaces: 0,
  raisedWalks: 0,
  stairs: 0,
  piers: 0,
  joins: 0,
  steepLinks: 0,
};
const cell = (id: number): Anchors =>
  (out[id] ??= { trees: [], walls: [], faces: [], walks: [], stairs: [] });
type Link = { id: number; e: Edge; free: boolean[]; ground: number[]; fixed: boolean };
const links = new Map<string, Link>();
const existing = new Set<string>();
const steps = new Map<string, { p: number[]; w: number }>();
const key = (x: number, z: number) => x + ',' + z;
const end = (e: Edge, i: number) => key(e[2 * i]!, e[2 * i + 1]!);
const length = (e: Edge) => Math.hypot(e[2] - e[0], e[3] - e[1]);
for (let id = 0; id < city.grid.count; id++) {
  totals.cells++;
  const t = await decode(new Response(web(id + '.bin')), id, {});
  fitSpans(t.d, spans, t.w, t.grade?.street);
  if (localDecks.has(id))
    prepareDecks(t, id, id === deanCell ? read<DeanData>('dean.dat') : undefined);
  if (id === castleCell) prepareCastle(t, read<Castle>('castle.dat'));
  raster(id);
  const supported = (x: number, z: number, y: number) =>
    t.d.some((e) => {
      if (!e[6]) return false;
      const { dist, height } = edgePoint(e, x, z);
      return dist <= e[6] + 4 && Math.abs(height * 10 - y) < 8;
    });
  const changed = new Map<string, [number, number, number]>();
  for (const e of t.w) {
    totals.walls++;
    if (e[6] === 0) {
      totals.parapets++;
      continue;
    }
    if (t.retaining?.includes(e)) continue;
    if (supported(e[0], e[1], e[4]) && supported(e[2], e[3], e[5])) continue;
    for (const i of [0, 1]) {
      const x = e[2 * i]!,
        z = e[2 * i + 1]!,
        y = e[4 + i]!,
        g = level(x, z);
      if (y - g > 2) changed.set(key(x, z), [x, z, Math.round(g)]);
    }
  }
  if (changed.size) cell(id).walls = [...changed.values()];
  totals.wallFeet += changed.size;
  for (const e of t.w) {
    if (e[6] === 0 || t.retaining?.includes(e)) continue;
    const [x, z, u, v] = e;
    const y = changed.get(key(x, z))?.[2] ?? e[4],
      h = changed.get(key(u, v))?.[2] ?? e[5];
    if (supported(x, z, y) && supported(u, v, h)) continue;
    // A straight chord floats over a dip even if both posts are on the
    // surface. Subdivide the visual panel only, retaining its map identity.
    const count = 2 * Math.ceil(length(e) / 12);
    const samples: number[] = [];
    let dip = false;
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const raw = y + (h - y) * t;
      const g = level(x + (u - x) * t, z + (v - z) * t);
      if (raw - g > 3) dip = true;
      samples.push(Math.round(Number.isFinite(g) ? Math.min(raw, g) : raw));
    }
    if (dip) {
      (cell(id).panels ??= []).push([x, z, u, v, ...samples]);
      totals.dips++;
    }
  }
  for (const [x, z, y] of t.t) {
    totals.trees++;
    const g = level(x, z);
    if (y - g > 3 && !supported(x, z, y)) {
      cell(id).trees.push([x, z, Math.round(g)]);
      totals.adjustedTrees++;
    }
  }
  for (const b of t.b) {
    if (b[5]) continue;
    const ring = b[6][0]!;
    for (let i = 0; i < ring.length; i += 2) {
      const x = ring[i]!,
        z = ring[i + 1]!,
        dx = ring[(i + 2) % ring.length]! - x,
        dz = ring[(i + 3) % ring.length]! - z;
      if (Math.hypot(dx, dz) < 20) continue;
      totals.facades++;
      const u = x + dx / 2,
        v = z + dz / 2;
      const base = frontage(u / 10, v / 10, b[1] / 10);
      const y = t.grade ? fittedHeight(t.grade, u / 10, v / 10, base) * 10 : base * 10;
      const g = level(u, v);
      if (!(y - g > 9) || supported(u, v, y)) continue;
      // Require a continuous lower frontage. Avoid a single low return at
      // an archway, steep slope or the edge of a retaining structure.
      const a = level(x + 0.25 * dx, z + 0.25 * dz),
        h = level(x + 0.75 * dx, z + 0.75 * dz);
      if (!(Math.max(a, g, h) - Math.min(a, g, h) < 12 && Math.max(a, g, h) < y - 6)) continue;
      cell(id).faces.push([b[0], x, z, Math.round(Math.min(g, (a + h) / 2))]);
      totals.lowerFaces++;
    }
  }
  if (!t.d.length) continue;
  const group = streetGroup(id);
  if (!groups.has(group)) groups.set(group, read('streets-' + group + '.dat'));
  const streets = [...(t.s ?? []), ...(groups.get(group)![id] ?? [])];
  if (groups.size > 10) groups.clear();
  const { decks } = bridgePaint(streets, t.d);
  const { x: left, z: top } = origin(id);
  const traffic: Edge[] = [];
  for (const [kind, , w, , paths] of streets) {
    if (kind === 'steps') for (const p of paths) if (p.length >= 4) steps.set(p.join(), { p, w });
    if (kind !== 'rail' && kind !== 'road') continue;
    for (const p of paths)
      for (let j = 2; j < p.length; j += 2)
        traffic.push([p[j - 2]!, p[j - 1]!, p[j]!, p[j + 1]!, 0, 0, w]);
  }
  for (const e of t.d) {
    totals.decks++;
    existing.add(e.slice(0, 4).join());
    // A covered corridor can be mapped both as a building and as an
    // indoor way. The DSM of that way samples the roof or the towers at
    // each end. Only omit the redundant strip when it has no outdoor
    // street match and most of its centre line is inside the shell.
    // An end can extend into the neighbouring building.
    if (
      !decks.has(e) &&
      t.b.some((b) => {
        const inside = (f: number) =>
          b[6].reduce(
            (within, ring) =>
              within !== contains(ring, e[0] + f * (e[2] - e[0]), e[1] + f * (e[3] - e[1])),
            false,
          );
        return inside(0.5) && (inside(0.25) || inside(0.75));
      })
    ) {
      (cell(id).enclosed ??= []).push([e[0], e[1], e[2], e[3]]);
      totals.enclosed++;
    }
    if (!e[6] || e[6] > 22 || decks.get(e)?.street[0] !== 'walk' || t.metalWalk?.includes(e))
      continue;
    const free = [0, 1].map((i) => {
      const x = e[2 * i]!,
        z = e[2 * i + 1]!;
      const land = t.land[Math.floor(z / 10 - top) * span + Math.floor(x / 10 - left)];
      return (
        land !== undefined &&
        ![2, 3, 5].includes(land & 7) &&
        !lowerAt(x / 10, z / 10) &&
        !traffic.some((a) => edgePoint(a, x, z).dist < Math.max(20, a[6]! / 2 + 8)) &&
        !t.p.some((a) => edgePoint(a, x, z).dist < 18)
      );
    });
    const k = e.slice(0, 4).join();
    const previous = links.get(k);
    if (previous) continue;
    links.set(k, { id, e, free, ground: [level(e[0], e[1]), level(e[2], e[3])], fixed: false });
  }
}
// Connected footways are segmented independently by the survey. A high DSM
// return can be a canopy over the walkway. Continue the lower fitted run
// only along shared footway nodes, never across a plan-view crossing.
type Node = { link: Link; i: number };
const nodes = new Map<string, Node[]>();
for (const link of links.values())
  for (const i of [0, 1]) {
    const k = end(link.e, i),
      list = nodes.get(k) ?? [];
    list.push({ link, i });
    nodes.set(k, list);
  }
const height = ({ link, i }: Node) => link.e[4 + i]!;
const assign = ({ link, i }: Node, y: number) => {
  if (link.e[4 + i] === y) return;
  link.e[4 + i] = y;
  link.fixed = true;
};
const queue: Node[] = [];
for (const list of nodes.values()) {
  const low = Math.min(...list.map(height)),
    high = Math.max(...list.map(height));
  if (high === low) continue;
  totals.joins++;
  for (const n of list) {
    if (height(n) - low > 8) queue.push(n);
    assign(n, low);
  }
}
while (queue.length) {
  const n = queue.shift()!,
    e = n.link.e;
  const opposite = nodes.get(end(e, 1 - n.i))!;
  const target = height(n);
  if (e[5 - n.i]! - target <= 0.2 * length(e)) continue;
  // Continue a buried link below an overhead structure on a level grade.
  // Do not lower a landing into its terrain.
  const g = n.link.ground[1 - n.i]!;
  const next = Math.max(target, Number.isFinite(g) ? Math.round(g) : target);
  if (next >= e[5 - n.i]!) continue;
  for (const adjacent of opposite) {
    assign(adjacent, next);
    if (adjacent.link !== n.link) queue.push(adjacent);
  }
}
for (const link of links.values()) {
  const { e, ground } = link;
  if (Math.abs(e[4] - e[5]) <= 0.25 * length(e)) continue;
  // Short footway stubs sometimes end in a tree or roof sample. Preserve
  // the connected end and the terrain clearance, leaving true stairs alone.
  const high = e[4] > e[5] ? 0 : 1,
    low = 1 - high;
  if (nodes.get(end(e, high))!.length !== 1 || !(e[4 + low]! - ground[low]! > 8)) continue;
  const y = Math.max(e[4 + low]!, Math.round(ground[high]!));
  if (y < e[4 + high]! && Number.isFinite(y)) {
    assign({ link, i: high }, y);
    totals.steepLinks++;
  }
}
const supported = new Set<string>();
for (const { id, e, free, ground, fixed } of links.values()) {
  const raised = e[4] - ground[0]! > 8 || e[5] - ground[1]! > 8;
  if (!raised && !fixed) continue;
  const feet = [0, 1].map((i) => {
    const k = end(e, i),
      list = nodes.get(k)!;
    if (!free[i] || supported.has(k) || !(e[4 + i]! - ground[i]! > 9)) return null;
    if (list.length === 2) {
      const [a, b] = list.map((n) => n.link.e) as [Edge, Edge];
      const cross = Math.abs((a[2] - a[0]) * (b[3] - b[1]) - (a[3] - a[1]) * (b[2] - b[0]));
      if (cross < 0.35 * length(a) * length(b)) return null;
    }
    supported.add(k);
    totals.piers++;
    return Math.round(ground[i]!);
  });
  cell(id).walks.push([e[0], e[1], e[2], e[3], e[4], e[5], e[6]!, feet[0]!, feet[1]!]);
  totals.raisedWalks++;
}
for (const { p, w } of steps.values()) {
  const start = nodes.get(key(p[0]!, p[1]!))?.[0],
    finish = nodes.get(key(p.at(-2)!, p.at(-1)!))?.[0];
  if (!start && !finish) continue;
  const a = start ? height(start) : Math.round(level(p[0]!, p[1]!));
  const b = finish ? height(finish) : Math.round(level(p.at(-2)!, p.at(-1)!));
  const dist = [0];
  for (let i = 2; i < p.length; i += 2)
    dist.push(dist.at(-1)! + Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!));
  const len = dist.at(-1)!;
  if (!(len > 5 && len <= 400 && Math.abs(b - a) > 4 && Math.abs(b - a) < len * 0.85)) continue;
  const edges: Edge[] = [];
  for (let i = 2; i < p.length; i += 2) {
    const y = (j: number) => Math.round(a + ((b - a) * dist[j]!) / len);
    edges.push([
      p[i - 2]!,
      p[i - 1]!,
      p[i]!,
      p[i + 1]!,
      y(i / 2 - 1),
      y(i / 2),
      Math.max(6, Math.round(w / 2)),
    ]);
  }
  if (
    edges.some((e) => {
      if (
        existing.has(e.slice(0, 4).join()) ||
        existing.has([...e.slice(2, 4), ...e.slice(0, 2)].join())
      )
        return true;
      for (let j = 0; j <= 4; j++) {
        const t = j / 4;
        const floor = lowerAt((e[0] + t * (e[2] - e[0])) / 10, (e[1] + t * (e[3] - e[1])) / 10);
        if (floor && e[4] + (e[5] - e[4]) * t < floor.y * 10 + 40) return true;
      }
      return false;
    })
  )
    continue;
  // Street paint is repeated in neighbouring cells. Put collision and
  // mesh records in the same cell as the attached footbridge.
  cell((start ?? finish)!.link.id).stairs.push(...edges);
  totals.stairs++;
}
console.log(totals);
const data = JSON.stringify(out);
if (writing) writeFileSync('cities/edinburgh/survey/grounding.json', data + '\n');
else
  assert(
    data === JSON.stringify(anchors),
    'Stale ground survey. Regenerate against verified terrain using --write.',
  );
