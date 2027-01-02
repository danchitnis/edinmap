import { panels } from './grounding.ts';
import { ShapeUtils, Vector2 } from 'three';
import { type Batch, masonryStyle, underpassStyle, type V } from '../../shared/geometry.ts';
import { edgePoint } from '../../shared/tile.ts';
import type { Tile, Edge } from './data.ts';
import { fittedHeight } from './grades.ts';
import survey from './survey/access.json' with { type: 'json' };

// Coordinates in decimetres. A portal is a segment of the clipped ring
// coincident with the street or courtyard face. Everything else is a reveal.
export type Opening = [
  ring: number[],
  portals: number[],
  top: number,
  vaulted: number,
  heads?: number[],
];
type Survey = [number, [number, number, number][], [number, number, Opening[]][]];
const records = survey as unknown as Record<number, Survey>;

export function prepareAccess(tile: Tile, cell: number) {
  const data = records[cell];
  if (!data) return;
  const [count, runs, plans] = data;
  // Keep references to original segments. Bridge and garden fits can later
  // remove or reorder them. Heights are signed decimetres within the material bands below.
  if (count === tile.w.length && runs.length) {
    const barriers = (tile.barriers = new Map<Edge, number>());
    for (const [first, end, height] of runs)
      for (let i = first; i < end; i++) barriers.set(tile.w[i]!, height);
  }
  for (const [index, id, parts] of plans) {
    const b = tile.b[index];
    if (b?.[0] !== id) continue;
    const openings: Opening[] = parts.map(([ring, portals, top, arch]) => {
      const at = tile.grade
        ? fittedHeight(tile.grade, ring[0]! / 10, ring[1]! / 10, top / 10)
        : top / 10;
      // The City Chambers close climbs almost 20 m. Keep the interior
      // ceiling clear of its highest tread, but fit the lintel at each
      // entrance to the local path instead of exposing several storeys.
      const heads = portals.map((k) => {
        const next = (2 * k + 2) % ring.length;
        const x = (ring[2 * k]! + ring[next]!) / 2,
          z = (ring[2 * k + 1]! + ring[next + 1]!) / 2;
        let distance = 24,
          level = at;
        for (const e of tile.p) {
          const p = edgePoint(e, x, z);
          if (p.dist < distance) {
            distance = p.dist;
            level = p.height;
          }
        }
        return Math.min(at, level + 4.2) * 10;
      });
      return [ring, portals, at * 10, arch, heads];
    });
    (tile.openings ??= {})[index] = openings;
  }
}

export function faceCuts(openings: Opening[], a: Vector2, end: Vector2) {
  const axis = end.clone().sub(a),
    length = axis.length();
  axis.normalize();
  const intervals: { lo: number; hi: number; top: number }[] = [];
  for (const [ring, portals, top, , heads] of openings) {
    for (const [index, k] of portals.entries()) {
      const point = (i: number) =>
        new Vector2(ring[i % ring.length]! / 10, ring[(i + 1) % ring.length]! / 10).sub(a);
      const p = point(k * 2),
        q = point(k * 2 + 2);
      if (Math.abs(axis.cross(p)) > 0.001 || Math.abs(axis.cross(q)) > 0.001) continue;
      const u = p.dot(axis) / length,
        v = q.dot(axis) / length;
      const lo = Math.max(0, Math.min(u, v)),
        hi = Math.min(1, Math.max(u, v));
      if (hi - lo > 1e-6) intervals.push({ lo, hi, top: (heads?.[index] ?? top) / 10 });
    }
  }
  return intervals;
}

export function linePassages(m: Batch, openings: Opening[], detail: boolean) {
  for (const [ring, portals, top, vaulted, heads] of openings) {
    const crown = top / 10;
    const depth = Math.max(12, crown - Math.min(top, ...(heads ?? [])) / 10 + 6);
    const points: Vector2[] = [];
    for (let i = 0; i < ring.length; i += 2)
      points.push(new Vector2(ring[i]! / 10, ring[i + 1]! / 10));
    const vertex = (p: Vector2, y: number): V => [p.x, y, p.y];
    const ceiling = points.map((p) => vertex(p, crown));
    for (const [a, b, c] of ShapeUtils.triangulateShape(points, []))
      m.tri(ceiling[a!]!, ceiling[b!]!, ceiling[c!]!, 0x73695a, underpassStyle);
    for (const [i, p] of points.entries()) {
      const q = points[(i + 1) % points.length]!,
        width = q.distanceTo(p);
      const portal = portals.indexOf(i);
      if (portal < 0) {
        m.quad(
          vertex(p, crown - depth),
          vertex(q, crown - depth),
          vertex(q, crown),
          vertex(p, crown),
          0x968671,
          masonryStyle,
          width,
          depth,
        );
        continue;
      }
      const h = (heads?.[portal] ?? top) / 10;
      if (h === crown && (!detail || !vaulted || width < 1.15 || width > 5.5)) continue;
      // A shallow segmental arch spans the opening, with a recessed soffit.
      const rise = Math.min(0.52, width * 0.2);
      const inside = q
        .clone()
        .sub(p)
        .normalize()
        .rotateAround(new Vector2(), ShapeUtils.isClockWise(points) ? -Math.PI / 2 : Math.PI / 2);
      if (h < crown) {
        const a = p.clone().addScaledVector(inside, 0.32),
          b = q.clone().addScaledVector(inside, 0.32);
        m.quad(
          vertex(a, h),
          vertex(b, h),
          vertex(b, crown),
          vertex(a, crown),
          0x73695a,
          masonryStyle,
          width,
          crown - h,
        );
        m.quad(vertex(p, h), vertex(q, h), vertex(b, h), vertex(a, h), 0x73695a, underpassStyle);
      }
      if (!detail || !vaulted || width < 1.15 || width > 5.5) continue;
      const at = (k: number, d: number, offset = 0) => {
        const t = (k / 12 - 0.5) * Math.PI;
        return vertex(
          p
            .clone()
            .lerp(q, (1 + Math.sin(t)) / 2)
            .addScaledVector(inside, d),
          h - rise * (1 - Math.cos(t)) + offset,
        );
      };
      for (let k = 0; k < 12; k++) {
        const a = at(k, 0),
          b = at(k + 1, 0);
        m.quad(a, b, [b[0], h, b[2]], [a[0], h, a[2]], 0x938571, masonryStyle);
        m.quad(a, b, at(k + 1, 0.32), at(k, 0.32), 0x746958, underpassStyle);
        m.quad(
          at(k, -0.025),
          at(k + 1, -0.025),
          at(k + 1, -0.025, 0.16),
          at(k, -0.025, 0.16),
          k % 2 ? 0xb3a08a : 0xa8977e,
        );
      }
    }
  }
}

export function barrier(m: Batch, e: Edge, height: number, detail = true) {
  const profile = e[6] !== 0 && panels.get(e);
  if (profile) {
    const n = profile.length + 1;
    const [x, z, u, v, y, h] = e;
    // Keep the longest straight panel that tracks all intermediate
    // samples within the depth of the fence footing.
    const heights = [y, ...profile, h];
    for (let i = 0; i < n;) {
      let j = n;
      while (j > i + 1) {
        let fits = true;
        for (let k = i + 1; k < j; k++) {
          const v = heights[i]! + ((heights[j]! - heights[i]!) * (k - i)) / (j - i);
          if (Math.abs(v - heights[k]!) > 1) {
            fits = false;
            break;
          }
        }
        if (fits) break;
        j--;
      }
      const a = i / n,
        b = j / n;
      barrier(
        m,
        [
          x + (u - x) * a,
          z + (v - z) * a,
          x + (u - x) * b,
          z + (v - z) * b,
          heights[i]!,
          heights[j]!,
        ],
        height,
        detail,
      );
      i = j;
    }
    return;
  }
  const [x, z, u, v, y, h] = e.slice(0, 6).map((n) => n! / 10) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const len = Math.hypot(u - x, v - z);
  if (len < 0.01) return;
  // See pipeline/access.py. Separate attributed timber and masonry from
  // inferred garden divisions and untyped or protected wall runs.
  const band = height < 0 ? -1 : Math.floor(height / 200);
  const high = Math.abs(height % 200) * 0.1;
  const dx = (v - z) / len,
    dz = -(u - x) / len;
  const at = (f: number, off: number, rise: number): V => [
    x + (u - x) * f + dx * off,
    y + (h - y) * f + rise,
    z + (v - z) * f + dz * off,
  ];
  const beam = (lo: number, hi: number, r: number, color: number, style = 0) => {
    for (const side of [-r, r])
      m.quad(at(0, side, lo), at(1, side, lo), at(1, side, hi), at(0, side, hi), color, style);
    m.quad(at(0, -r, hi), at(1, -r, hi), at(1, r, hi), at(0, r, hi), color);
    for (const f of [0, 1])
      m.quad(at(f, -r, lo), at(f, r, lo), at(f, r, hi), at(f, -r, hi), color, style);
  };
  if (height < 0 || band === 7) {
    // A solid core keeps the hedge opaque when tree foliage is culled.
    // Dappled shoulders and a peaked top break up the silhouette.
    const section = band === 7 ? 0.62 : 0;
    if (section) beam(-1, section, 0.17, 0x827c70, masonryStyle);
    const bottom = section || -0.47;
    const top = Math.max(section + 0.4, high);
    const leaves = (x + z) % 2 === 0 ? 0x557038 : 0x4a6432;
    // Broad foliage from the survey has no tree sprites. A constant
    // negative V marks these faces in both foliage shaders.
    const canopy = (a: V, b: V, c: V, d: V, rgb: number) => m.quad(a, b, c, d, rgb, -1, 0, -4, -4);
    const crown = 0.29;
    const crest = (f: number) =>
      top + 0.066 * Math.sin(2.1 * (x + (u - x) * f) + 1.78 * (z + (v - z) * f));
    const sections = detail ? Math.ceil(len / 1.6) : 1;
    for (const sign of [-1, 1]) {
      const r = sign * crown;
      m.quad(
        at(0, r * 0.73, bottom),
        at(1, r * 0.73, bottom),
        at(1, r * 0.73, top - 0.19),
        at(0, r * 0.73, top - 0.19),
        0x394c27,
      );
      for (let i = 0; i < sections; i++) {
        const a = i / sections,
          b = (i + 1) / sections;
        const first = at(a, r, crest(a) - 0.16),
          last = at(b, r, crest(b) - 0.16);
        canopy(at(a, r, bottom), at(b, r, bottom), last, first, leaves);
        canopy(first, last, at(b, 0, crest(b)), at(a, 0, crest(a)), 0x607844);
      }
    }
    for (const f of [0, 1]) {
      const a = at(f, -crown, crest(f) - 0.16),
        b = at(f, crown, crest(f) - 0.16);
      canopy(at(f, -crown, bottom), at(f, crown, bottom), b, a, leaves);
      m.tri(a, b, at(f, 0, crest(f)), leaves);
    }
    m.quad(
      at(0, -0.22, top - 0.19),
      at(1, -0.22, top - 0.19),
      at(1, 0.22, top - 0.19),
      at(0, 0.22, top - 0.19),
      0x43582e,
    );
    return;
  }
  if (band >= 3) {
    const brick = band === 4,
      concrete = band === 5;
    const width = brick ? 0.104 : 0.155;
    beam(
      -1,
      high - 0.09,
      width,
      brick ? 0x965e4a : concrete ? 0x999a94 : 0x857f75,
      concrete ? 0 : masonryStyle,
    );
    beam(high - 0.09, high, width + 0.037, brick ? 0x775041 : 0xb0aba1);
    return;
  }
  if (band === 1 || band === 2) {
    // UV.y above the iron interval selects palings. One solid post in
    // every thirteen pickets. Colour and shadow use the same cutout.
    const count = Math.max(1, Math.round(len / 2.15));
    m.quad(
      at(0, 0, -0.2),
      at(1, 0, -0.2),
      at(1, 0, high),
      at(0, 0, high),
      band === 2 ? 0x946e4e : 0x766152,
      -14,
      len < 1.65 ? Math.max(1, Math.round(len * 6)) : count * 13,
      3,
      2 - 0.2 / high,
    );
    if (detail && band === 2) {
      for (const f of [0.18, 0.78]) {
        const rise = f * high;
        m.quad(
          at(0, 0.024, rise - 0.038),
          at(1, 0.024, rise - 0.038),
          at(1, 0.024, rise + 0.038),
          at(0, 0.024, rise + 0.038),
          0x60452f,
        );
      }
      for (let i = 0; i <= count; i++) {
        const [a, b, c] = at(i / count, 0.045, -0.1);
        m.box(a, b, c, 0.103, high + 0.17, 0.103, 0x674931, Math.atan2(v - z, u - x));
      }
    }
    return;
  }
  // Repeating ironwork in the colour and shadow passes. Solid square
  // standards give the fence depth even looking along the pavement.
  const bays = Math.max(1, Math.ceil(len / 2.5));
  m.quad(
    [x, y - 0.1, z],
    [u, h - 0.1, v],
    [u, h + high, v],
    [x, y + high, z],
    0x303d40,
    -14,
    bays * Math.max(3, Math.round(len / bays / 0.145)),
    1,
    -0.1 / high,
  );
  if (!detail) return;
  for (let i = 0; i < bays; i++) {
    const f = i / bays;
    m.box(
      x + (u - x) * f,
      y + (h - y) * f - 0.18,
      z + (v - z) * f,
      0.064,
      high + 0.21,
      0.064,
      0x303a3c,
      Math.atan2(v - z, u - x),
    );
  }
}
