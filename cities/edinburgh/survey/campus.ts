import { architecture } from './architecture.ts';
// Architectural rhythms reused across campus buildings. Preserve the mapped
// footprint, entrances, fitted roof profiles and split volumes.
import type { Building, Detail } from '../data.ts';
import { building } from '../mesh.ts';
import { type Batch, type V } from '../../../shared/geometry.ts';
import sites from './campus.json' with { type: 'json' };

export type Campus = {
  id: number;
  cell: number;
  part: number;
  facade: 'stone' | 'brick' | 'band' | 'panel' | 'glass' | 'pool' | 'mall' | 'baronial';
  floors: number;
};
export const campusSites = new Map((sites as Campus[]).map((site) => [site.id, site]));

const finishes = {
  baronial: 0x91816a,
  pool: 0xcdceca,
  mall: 0x9b7959,
  stone: 0xb29f81,
  brick: 0x924e3d,
  band: 0x9d9486,
  panel: 0xc5c9c6,
  glass: 0x475866,
};
export function campusBuilding(
  m: Batch,
  b: Building,
  extra: Detail | undefined,
  study: Campus,
  detail = true,
) {
  const style = study.facade,
    color = extra?.c ?? finishes[style];
  const classic = style === 'brick' || style === 'stone';
  const height = extra?.r?.[1] ?? b[2];
  const profile = extra?.r ?? ([1, height, 0, 0, 0] as const);
  const base = b[1] / 10;
  const id = b[0];
  if (id !== study.id || b[5] || b[6].length < 1) throw Error('Invalid campus footprint ' + id);
  if (architecture(m, b, detail)) return;
  if (style === 'baronial') {
    // St Leonard’s Hall. The eastern round tower is traced in the
    // footprint. The smaller corbelled turrets begin above the lower floors.
    if (id !== 176740962) throw Error('Unrecognised hall');
    building(m, b, [], false, { ...extra, c: color, r: [1, 165, 39, 61, 0] });
    for (const [x, z, tall, radius] of [
      [4458.1, -8.8, 15, 2.12],
      [4427.1, -9.7, 14, 1.56],
      [4428.1, -22.1, 14.4, 1.42],
      [4450, -22.1, 14.4, 1.66],
    ] as const) {
      const foot = radius > 2 ? 0 : 8.3;
      m.tower(x, base + foot, z, radius * 0.74, radius, 1.3, color, 10);
      m.tower(x, base + foot + 1.3, z, radius, radius, tall - foot - 1.3, color, 10);
      m.tower(x, base + tall - 0.4, z, radius + 0.13, radius + 0.13, 0.4, 0x756752, 10);
      m.tower(x, base + tall, z, radius + 0.24, 0, 3.9, 0x444955, 10);
      for (let i = 0; i < 6; i++) {
        const t = (i * Math.PI) / 3;
        m.box(
          x + radius * Math.cos(t),
          base + tall - 2.8,
          z + radius * Math.sin(t),
          0.52,
          1.56,
          0.22,
          0x393835,
          t - Math.PI / 2,
        );
      }
    }
    return;
  }
  const parts = extra?.parts ?? [[b[6], profile] as const];
  for (const [rings, r] of parts) {
    const shell: Building = [...b];
    shell[3] = 0;
    shell[6] = rings;
    building(m, shell, [], false, { r: [...r], c: color });
    const rise = (r[1] - r[2]) / 10;
    if (rise < 2.8) continue;
    const levels = Math.max(1, Math.min(study.floors, Math.floor(rise / 2.7)));
    const step = rise / levels;
    const ring = rings[0]!;
    let sum = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      sum += ring[i]! * ring[j + 1]! - ring[i + 1]! * ring[j]!;
    }
    const sign = Math.sign(sum);
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length,
        x = ring[i]! / 10,
        z = ring[i + 1]! / 10;
      const dx = ring[j]! / 10 - x,
        dz = ring[j + 1]! / 10 - z;
      const length = Math.hypot(dx, dz);
      if (length < 3.1) continue;
      const angle = Math.atan2(dz, dx);
      const point = (a: number, h: number, depth: number): V => [
        x + (dx * a + sign * dz * depth) / length,
        base + h,
        z + (dz * a - sign * dx * depth) / length,
      ];
      const panel = (
        a: number,
        c: number,
        bottom: number,
        top: number,
        paint: number,
        depth = 0.047,
      ) => {
        m.quad(
          point(a, bottom, depth),
          point(c, bottom, depth),
          point(c, top, depth),
          point(a, top, depth),
          paint,
        );
      };
      if (style === 'pool' || style === 'mall') {
        const pool = style === 'pool';
        const sill = rise * (pool ? 0.43 : 0.39),
          head = rise * (pool ? 0.69 : 0.61);
        panel(0.04, length - 0.04, sill, head, 0x33434c);
        m.box(
          ...point(length / 2, head, 0.32),
          length,
          rise - head,
          0.69,
          pool ? 0xd6d8d5 : 0x595957,
          angle,
        );
        m.box(
          ...point(length / 2, sill - 0.35, 0.12),
          length,
          0.35,
          0.41,
          pool ? 0x9b9281 : 0x68483a,
          angle,
        );
        for (let a = 2.8; a < length; a += 2.8)
          panel(a - 0.051, a + 0.051, sill, head, 0x212929, 0.077);
        for (const [edge, distance] of extra?.d ?? [])
          if (edge === i / 2) {
            const a = distance / 10;
            if (a > 1 && a < length - 1) panel(a - 1, a + 1, 0, 3, 0x25323a, 0.09);
          }
        continue;
      }
      const count = Math.max(
          1,
          Math.round(length / (classic ? 4.15 : style === 'glass' ? 2.76 : 3.25)),
        ),
        pitch = length / count;
      for (let row = 0; row < levels; row++) {
        const bottom = (row + 0.21) * step,
          top = (row + (style === 'band' ? 0.65 : 0.85)) * step;
        if (style === 'band' || style === 'glass') {
          panel(0.1, length - 0.1, bottom, top, 0x43515a);
          panel(0.04, length - 0.04, bottom - 0.16, bottom, 0xc5bfb2);
        }
        for (let bay = 0; bay < count; bay++) {
          const a = pitch * bay;
          if (style !== 'band' && style !== 'glass') {
            const edge = style === 'panel' ? 0.21 : 0.145;
            panel(
              a + pitch * edge,
              a + pitch * (1 - edge),
              bottom,
              top,
              style === 'panel' ? 0x304550 : 0x394148,
            );
            panel(
              a + pitch * edge - 0.08,
              a + pitch * (1 - edge) + 0.08,
              bottom - 0.13,
              bottom,
              0xd0c7b6,
            );
          }
          const centre = a + pitch / 2;
          if (classic || style === 'band') {
            panel(centre - 0.045, centre + 0.045, bottom, top, 0xb5b6ad, 0.075);
            if (classic)
              panel(a + 0.14 * pitch, a + 0.86 * pitch, top - 0.53, top - 0.45, 0xb5b6ad, 0.071);
          }
        }
      }
      if (classic || style === 'glass') {
        const trim = classic ? 0x94836a : 0x343c41;
        m.box(...point(length / 2, rise - 0.33, 0), length, 0.31, 0.42, trim, angle);
        for (let k = 1; k < count; k++)
          m.box(
            ...point(k * pitch, 0.25, 0.065),
            classic ? 0.34 : 0.13,
            rise - 0.53,
            0.24,
            classic ? color : trim,
            angle,
          );
      }
      if (!extra?.parts)
        for (const [edge, distance] of extra?.d ?? []) {
          if (edge !== i / 2) continue;
          const a = distance / 10;
          if (a > 0.7 && a < length - 0.7) {
            panel(a - 0.82, a + 0.82, -0.04, 2.56, 0x242d32, 0.24);
            panel(a - 0.045, a + 0.045, 0, 2.52, 0x979a93, 0.26);
            m.box(...point(a, 2.57, 0.33), 2, 0.15, 0.77, classic ? 0xaf9b7e : 0x5b6166, angle);
          }
        }
    }
  }
}
