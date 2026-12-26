import { shoreLanding } from './survey/shore.ts';
import { beam } from './bridges.ts';
import type { Edge } from './data.ts';
import { deckStyle, type Batch, type V } from '../../shared/geometry.ts';

export type Span = [number, number, number, number, number | null, number | null, number];

export function spanIndex(rows: Span[]) {
  return new Map(rows.map((row) => [row.slice(0, 4).join(), row]));
}

export function fitSpans(edges: Edge[], index: ReturnType<typeof spanIndex>) {
  for (const e of edges) {
    const row = index.get(e.slice(0, 4).join());
    if (!row) continue;
    const landing = shoreLanding(e);
    e[4] = landing?.[0] ?? row[4] ?? e[4];
    e[5] = landing?.[1] ?? row[5] ?? e[5];
    e[6] = row[6];
  }
}

// Share the cross-section at each bend. Only mitre two connected pieces
// on the same level, leaving branches and stacked crossings independent.
export function spanMeshes(m: Batch, edges: Edge[], walkway?: Edge[]) {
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
  for (const [a, b, metal, gangway] of pieces) {
    const depth = a.w > 22 ? -0.58 : -0.26;
    m.quad(
      p(a, -1),
      p(a, 1),
      p(b, -1),
      p(b, 1),
      metal ? 0x747c80 : 0x807e79,
      metal ? 0 : deckStyle,
    );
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
