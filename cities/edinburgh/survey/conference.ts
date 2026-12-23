import type { Batch } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { building } from '../mesh.ts';
import { local } from './frame.ts';

// EICC. Fit the drum to the circular part of the mapped footprint.
// The survey views constrain the joint pattern, fins, projecting rim and
// entrance canopy. The inaccessible roof and service side are estimates.
export function conferenceCentre(m: Batch, b: Building, y: number) {
  const limestone = 0xd7c5aa,
    sandstone = 0xb49d7d,
    steel = 0x51575a,
    joint = 0x847767,
    glass = 0x344953,
    aluminium = 0xb6bec0;
  const x = 2055.8,
    z = -730.7,
    radius = 27.94,
    height = b[2] / 10;
  const base = b[6][0]!;
  if (base.length !== 50 || base[34] !== 20755 || base[42] !== 20566)
    throw Error('Changed EICC service frontage');
  building(m, [b[0], b[1], 44, 0, 1, '', b[6]], [], false, { c: sandstone, r: [1, 44, 0, 0, 0] });
  // The north loading bay only occupies the podium. Cut the two wings
  // back into the drum so the staggered window courses reach the podium.
  const ring = [...base.slice(0, 36), 20712, -7440, 20527, -7496, ...base.slice(42)];
  building(m, [b[0], b[1], 174, 0, 1, '', [ring]], [], false, {
    c: sandstone,
    r: [1, 174, 0, 0, 0],
  });
  for (let i = 0; i < ring.length; i += 2) {
    const u = ring[i]! / 10,
      v = ring[i + 1]! / 10,
      dx = ring[(i + 2) % ring.length]! / 10 - u,
      dz = ring[(i + 3) % ring.length]! / 10 - v;
    const width = Math.hypot(dx, dz);
    if ((i >= 34 && i <= 38) || width < 4 || Math.hypot(u + dx / 2 - x, v + dz / 2 - z) < radius)
      continue;
    const wall = local(m, u + dx / 2, y, v + dz / 2, Math.atan2(dz, dx));
    wall.box(0, 17.35, 0, width, 0.27, 0.83, steel);
    if (i === 4) continue; // Morrison Street foyer
    const count = Math.round(width / 2.65);
    for (let j = 0; j < count; j++)
      strip(wall, ((j + 0.5) / count - 0.5) * width, 4.5, 0.08, 0.79, 12.3, glass);
    for (const h of [4.4, 8, 11.6, 15.2, 16.6]) strip(wall, 0, h, 0.13, width, 0.14, steel);
  }
  const bay = local(m, 2066.5, y, -762.8, Math.atan2(6.4, 17.9) + Math.PI);
  for (const u of [-5, 0, 5]) {
    bay.box(u, 0, 0.4, 3.8, 3.35, 1.62, steel);
    for (const h of [1, 2, 3]) bay.box(u, h, 1.25, 3.8, 0.08, 0.12, aluminium);
  }
  const drum = local(m, x, y, z, 0);
  drum.shaft(0, 0, 0, radius, radius, height - 2.5, limestone, 96);
  drum.shaft(0, height - 2.5, 0, radius - 0.2, radius - 0.2, 2.24, glass, 96);
  drum.shaft(0, height - 0.26, 0, radius + 0.08, radius + 0.12, 0.26, steel, 96);
  // Flush details use flat strips. The curved wall occludes strips that
  // fall behind the projecting wings.
  function strip(
    f: ReturnType<typeof local>,
    u: number,
    h: number,
    depth: number,
    width: number,
    rise: number,
    color: number,
  ) {
    const r = width / 2;
    m.quad(
      f.p(u - r, h, depth),
      f.p(u + r, h, depth),
      f.p(u + r, h + rise, depth),
      f.p(u - r, h + rise, depth),
      color,
    );
  }
  for (let i = 0; i < 48; i++) {
    const sector = ((i + 0.5) * Math.PI) / 24;
    const f = local(m, x, y, z, sector);
    const w = 2 * radius * Math.tan(Math.PI / 48);
    for (const [row, h] of [4.4, 10.9, 16.3, 20.6, 23.8, 26.2].entries()) {
      strip(f, 0, h, radius + 0.035, w, 0.105, joint);
      if (row === 5) continue;
      const slit = sector + ((row % 2) * Math.PI) / 48;
      strip(
        local(m, x, y, z, slit),
        0,
        h + 0.11,
        radius + 0.045,
        0.73,
        [6.2, 5.1, 4, 2.9, 2.1][row]!,
        steel,
      );
    }
    // Open spandrels between the cantilevered ribs.
    f.box(0, height - 0.83, radius + 1.03, 0.32, 0.27, 2.97, steel);
    strip(f, 0, height - 0.8, radius + 2.42, w + 0.33, 0.22, steel);
    strip(f, 0, height - 0.15, radius + 2.42, w + 0.33, 0.08, aluminium);
  }
  const door = local(m, 2041.35, y, -704.45, Math.atan2(8.3, 23.9));
  door.box(0, 0, 0.23, 24.9, 15, 0.67, glass);
  for (let i = -6; i <= 6; i++) door.box(2 * i, 0, 0.62, 0.14, 15, 0.22, aluminium);
  for (const u of [-10, -3.35, 3.35, 10]) {
    door.shaft(u, 0, 3.45, 0.61, 0.36, 11.7, sandstone);
    door.bar([u, 10, 3.45], [u, 13.6, 7], 0.15, steel);
  }
  // Swept, upturned lip above the glazing.
  const lip = (v: number) => 15.3 - 3.25 * Math.sin((v * Math.PI) / 9);
  const p = (u: number, v: number) => door.p(u, lip(v), v);
  for (let j = 0; j < 10; j++) {
    const v = j * 0.72;
    m.quad(p(-12.6, v), p(12.6, v), p(12.6, v + 0.72), p(-12.6, v + 0.72), 0xe4e2db);
    for (const u of [-12.6, -10, -3.35, 3.35, 10, 12.6])
      door.bar([u, lip(v), v], [u, lip(v + 0.72), v + 0.72], 0.13, steel);
  }
}
