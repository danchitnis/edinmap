import { Batch, type V } from '../../../shared/geometry.ts';
import { facing, estimate, type Face, type Point } from '../../../shared/frontages.ts';
import type { Tile } from '../data.ts';
import survey from './survey.json' with { type: 'json' };
import route from './route.json' with { type: 'json' };
import { edgePoint, contains } from '../data.ts';

import { inCorridor, streetSegments, visibleFace } from '../../../shared/corridor.ts';
export const mileCells = [385, 386, 387, 424, 425, 426];
export const corridor = route as Point[];
export const radius = 100;
export const mileViews = [
  {
    label: 'Holyrood',
    aliases: ['Holyrood Palace', 'Palace of Holyroodhouse'],
    pos: [4315.2, 36.065, -1428],
    yaw: -1.5,
    pitch: 0.1,
    walk: true,
  },
  { label: 'Canongate', pos: [3943, 51.7, -1288], yaw: -2.34, pitch: 0.33, walk: true },
  {
    label: 'John Knox House',
    aliases: ['Royal Mile'],
    pos: [3602.7, 68.21, -1187.4],
    yaw: -1.0,
    pitch: 0.42,
    walk: true,
  },
  { label: 'Lawnmarket', pos: [3057.3, 91.75, -1059.9], yaw: -0.19, pitch: 0.43, walk: true },
  { label: 'Castlehill', pos: [2923.3, 99.1, -1016.3], yaw: -1.47, pitch: 0.14, walk: true },
];
type Planned = {
  face: Face;
  cell: number;
  part: number;
  finish: string;
  rows: number[][];
  neighbors: number[];
  base: number;
  eave: number;
};
export function planMile(tiles: Map<number, Tile>) {
  const byId = new Map([...tiles.values()].flatMap((t) => t.b.map((b) => [b[0], b] as const)));
  const examples = survey.map((s) => {
    const b = byId.get(s.id);
    const face = b && facing(b, s.edge, route as Point[]);
    if (
      !face ||
      s.rows.some((row) => row.some((x, i) => x < 0.04 || x > 0.96 || (i > 0 && x <= row[i - 1]!)))
    )
      throw Error('Check survey for ' + s.name);
    return { face, bays: s.rows.at(-1)!.length };
  });
  const eligible = [...tiles.values()].flatMap((t) =>
    t.b.filter((b) => inCorridor(b[6][0]!, corridor, radius)),
  );
  const streets = streetSegments(
    [...tiles.values()].flatMap((t) => t.s ?? []),
    corridor,
    radius,
  );
  const rings = [...tiles.values()].flatMap((t) =>
    t.b.map((b) => {
      const r = b[6][0]!,
        xs = r.filter((_, i) => i % 2 === 0),
        zs = r.filter((_, i) => i % 2 === 1);
      return {
        r,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      };
    }),
  );
  const blocked = (x: number, z: number) =>
    rings.some(
      (q) =>
        x * 10 >= q.minX &&
        x * 10 <= q.maxX &&
        z * 10 >= q.minZ &&
        z * 10 <= q.maxZ &&
        contains(q.r, x * 10, z * 10),
    );
  const result = new Map<number, Planned[]>();
  for (const [cell, t] of tiles)
    for (const [index, b] of t.b.entries()) {
      const [id, base, h, kind, , name, rings] = b,
        info = t.f?.[index];
      if (
        !eligible.includes(b) ||
        name ||
        info?.parts?.length ||
        info?.tower ||
        ![1, 2, 7].includes(kind) ||
        h < 70 ||
        h > 245
      )
        continue;
      const measured = survey.find((s) => s.id === id);
      for (let edge = 0; edge < rings[0]!.length / 2; edge++) {
        const observed = measured?.edge === edge ? measured : undefined;
        const onMile = facing(b, edge, corridor);
        const face = observed ? onMile : visibleFace(b, edge, corridor, streets, blocked);
        if (!face) continue;
        const neighbor = observed ? undefined : estimate(face, examples);
        if (!observed && !neighbor) continue;
        const rise = info?.r ? info.r[2] / 10 : b[7]?.[0] === 'flat' ? 0 : Math.min(3.2, h * 0.024);
        const height = (info?.r?.[1] ?? h) / 10 - rise;
        if (height < 5.1) continue;
        // Retain local survey storey counts. Only upper floors get relief.
        const levels = Math.min(6, Math.max(2, info?.l ?? Math.round(height / 3.35)));
        const rows =
          observed?.rows ??
          Array.from({ length: levels - 1 }, () =>
            Array.from({ length: neighbor!.bays }, (_, i) => (i + 0.5) / neighbor!.bays),
          );
        if (!Number.isFinite(face.length + height)) throw Error('Invalid frontage');
        result.set(id, [
          ...(result.get(id) ?? []),
          {
            face,
            cell,
            part: index,
            finish: observed?.finish ?? 'inferred',
            rows,
            neighbors: neighbor?.neighbors ?? [],
            base: base / 10,
            eave: base / 10 + height,
          },
        ]);
      }
    }
  for (const s of survey) if (!result.has(s.id)) throw Error('Unmatched ' + s.name);
  return result;
}

export function frontageMesh(tile: Tile, plan: Planned) {
  const { face, rows, base, eave, finish } = plan;
  const { x, z, dx, dz, side, length: w } = face;
  const m = new Batch(),
    angle = Math.atan2(dz, dx);
  const p = (a: number, y: number, d: number): V => [
    x + (dx * a - dz * d * side) / w,
    y,
    z + (dz * a + dx * d * side) / w,
  ];
  const box = (
    a: number,
    y: number,
    d: number,
    width: number,
    h: number,
    depth: number,
    c: number,
  ) => {
    const [u, , v] = p(a, y, d);
    m.box(u, y, v, width, h, depth, c, angle, c === 0x364957 || c === 0x35454b ? -11 : 0);
  };
  const cap = 0xc1ae91,
    stone = 0x917e69,
    white = 0xe7dfc9,
    iron = 0x403833;
  const bottom = base + Math.min(3.9, (eave - base) * 0.43);
  const step = (eave - bottom) / rows.length;
  const trim = finish === 'timber' ? iron : cap;
  const light = ['lime', 'huntly', 'timber'].includes(finish);
  const wall = light ? white : stone;
  const observed = plan.neighbors.length === 0;
  const y0 = finish === 'huntly' ? bottom + step : bottom;
  if (observed) box(w / 2, y0, 0.055, w - 0.06, eave - y0, 0.14, wall);
  box(w / 2, eave - 0.17, 0.15, w, 0.17, 0.32, trim);
  for (const [r, cells] of rows.entries()) {
    const level = bottom + step * r;
    const sill = level + step * 0.19;
    const h = Math.min(step * 0.62, 2.05);
    if (observed) box(w / 2, level, 0.15, w, 0.13, 0.28, finish === 'timber' ? iron : stone);
    for (const [i, offset] of cells.entries()) {
      const a = offset * w;
      const gap =
        w * Math.min(offset - (cells[i - 1] ?? -offset), (cells[i + 1] ?? 2 - offset) - offset);
      const width = Math.min(1.3, gap * 0.64);
      if (width < 0.41) continue;
      const [u, , v] = p(a, sill, 0);
      if (sill < base + 3.65 && tile.p.some((e) => edgePoint(e, u * 10, v * 10).dist < 21))
        continue;
      box(a, sill - 0.09, 0.14, width + 0.2, h + 0.19, 0.11, trim);
      // Project the jambs past the pane. The recess reads even in grazing light.
      box(a, sill, 0.18, width, h, 0.035, 0x364957);
      for (const d of [-1, 1]) box(a + d * (width / 2 + 0.045), sill, 0.195, 0.105, h, 0.17, trim);
      box(a, sill + h, 0.18, width + 0.22, 0.14, 0.22, trim);
      box(a, sill - 0.1, 0.21, width + 0.3, 0.105, 0.31, cap);
      box(a, sill + h * 0.48, 0.23, width, 0.045, 0.05, white);
      box(a, sill, 0.23, 0.043, h, 0.05, white);
      if (observed)
        for (const t of [0.24, 0.76]) box(a, sill + h * t, 0.23, width, 0.028, 0.04, white);
    }
  }
  // All forms below are interpreted architectural features. Never bridge a
  // ground opening with a new polygon or modify the collision footprint.
  const doors = tile.f?.[plan.part]?.d ?? [];
  const clear = (a: number, width: number) => {
    for (const t of [a - width / 2, a, a + width / 2]) {
      const [u, , v] = p(t, base, 0);
      if (tile.p.some((e) => edgePoint(e, u * 10, v * 10).dist < 18)) return false;
    }
    return !doors.some(
      ([edge, d]) => edge === face.edge && Math.abs(d / 10 - a) < width / 2 + 0.74,
    );
  };
  // Deliberately omit writing, business names and photo colours. Panels and
  // glazing use a small architectural palette, never sampled image pixels.
  const wood = [0x354744, 0x41403a, 0x653d32, 0x344559, 0x574238][face.id % 5]!;
  if (finish !== 'arcade') {
    const n = Math.max(2, Math.round(w / 2.45));
    for (let i = 0; i < n; i++) {
      const a = (w * (i + 0.5)) / n;
      const shop = finish === 'inferred' && face.kind === 7;
      const width = shop ? w / n - 0.1 : Math.min(1.2, (w / n) * 0.56);
      if (!clear(a, width)) continue;
      const y = base + (shop ? 0.36 : 0.84);
      const h = Math.min(bottom - y - 0.5, shop ? 2.25 : 1.56);
      if (h < 0.84) continue;
      box(a, y - 0.1, 0.09, width + 0.12, h + 0.2, 0.14, shop ? wood : trim);
      box(a, y, 0.16, width - 0.16, h, 0.045, 0x35454b);
      box(a, y + h * 0.72, 0.2, width - 0.15, 0.05, 0.05, shop ? wood : white);
      for (const t of [-0.16, 0.16])
        box(a + width * t, y, 0.2, 0.045, h, 0.05, shop ? wood : white);
      box(a, y - 0.12, 0.18, width + 0.21, 0.12, 0.24, shop ? wood : cap);
      if (shop) {
        box(a, y + h + 0.24, 0.14, width + 0.1, 0.4, 0.28, wood);
        box(a, y + h + 0.47, 0.2, width + 0.14, 0.065, 0.35, cap);
      }
    }
  }
  if (finish === 'balcony') {
    const a = w * 0.34,
      y = bottom + 0.45;
    box(a, y, 0.39, 4.8, 0.21, 0.86, stone);
    box(a, y + 1.06, 0.78, 4.8, 0.06, 0.08, iron);
    for (let i = -12; i <= 12; i++) box(a + i * 0.19, y + 0.2, 0.78, 0.04, 0.88, 0.04, iron);
  }
  if (finish === 'arcade') {
    for (const a of [w * 0.25, w * 0.75]) {
      const radius = w * 0.205;
      const recessed = clear(a, 2 * radius);
      if (recessed) {
        box(a, base, 0.055, radius * 2, 2.11, 0.08, 0x262323);
        box(a, base, 0.105, 1.05, 2.12, 0.04, 0x463932);
        box(a, base + 1.05, 0.145, 0.82, 0.82, 0.05, 0x242c30);
      }
      for (let j = 0; j < 14; j++) {
        const point = (k: number, r: number) =>
          p(
            a + Math.cos((Math.PI * k) / 14) * r,
            base + 2.1 + Math.sin((Math.PI * k) / 14) * r,
            0.19,
          );
        if (recessed)
          m.tri(point(j, radius), point(j + 1, radius), p(a, base + 2.09, 0.09), 0x272323);
        m.quad(
          point(j, radius),
          point(j + 1, radius),
          point(j + 1, radius + 0.19),
          point(j, radius + 0.19),
          stone,
        );
      }
      for (const side of [-1, 1])
        box(a + side * (radius + 0.095), base, 0.09, 0.18, 2.12, 0.22, stone);
    }
  }
  const peaks =
    finish === 'huntly'
      ? 3
      : finish === 'crowstep'
        ? 3
        : finish === 'arcade'
          ? 2
          : finish === 'timber'
            ? 1
            : 0;
  for (let k = 0; k < peaks; k++) {
    const a = (w * (k + 0.5)) / peaks,
      r = (w / peaks) * 0.485;
    const h = Math.min(r * 1.1, 2.45, eave - base > 7 ? 2.1 : 1.43);
    const top = p(a, eave + h, 0.12);
    m.tri(p(a - r, eave, 0.12), p(a + r, eave, 0.12), top, wall);
    for (const sign of [-1, 1]) {
      m.quad(
        p(a + sign * r, eave, 0.19),
        p(a, eave + h, 0.19),
        p(a, eave + h, -1.7),
        p(a + sign * r, eave, -1.7),
        0x554f4c,
      );
    }
    box(a, eave + 0.09, 0.15, 0.58, h * 0.48, 0.09, 0x384650);
    box(a, eave + 0.09, 0.21, 0.045, h * 0.48, 0.04, white);
  }
  return m.finish();
}
export function mileInventory(plans: Map<number, Planned[]>) {
  return [...plans.values()]
    .flat()
    .map(({ face, neighbors, rows, cell, part }) => ({
      cell,
      part,
      id: face.id,
      edge: face.edge,
      station: Math.round(face.station),
      source: neighbors.length ? 'estimated' : 'observed',
      neighbors,
      bays: rows.map((r) => r.length),
    }))
    .sort((a, b) => a.station - b.station || a.id - b.id);
}
export function mileCredits() {
  return (
    'Royal Mile street survey · architectural observations and estimates. No photos distributed.\n' +
    survey
      .map(
        (s) =>
          s.name +
          ' · ' +
          s.reference.author +
          ' · ' +
          s.reference.license +
          '\n' +
          s.reference.page,
      )
      .join('\n') +
    '\nhttps://creativecommons.org/licenses/by-sa/2.0/\n\n'
  );
}
