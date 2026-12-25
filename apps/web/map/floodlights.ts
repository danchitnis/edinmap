import { markLight, siteSide } from './gpu/lightGrid.ts';
import sites from '#city/floodlights.json' with { type: 'json' };

// Keep the static cones independent of street lamp selection and tile loading.
// Only building fragments inside an installation read its beam records.
export const siteGrid = new Uint32Array(siteSide * siteSide);
const groups: number[] = [];
const rows: number[] = [];
for (const { bounds, beams, colour, event, rooms } of sites) {
  const [x, y, z, u, v, w] = bounds;
  markLight(siteGrid, siteSide, 128, groups.length / 16, x!, z!, u!, w!);
  groups.push(x!, y!, z!, rows.length / 8);
  for (const beam of beams) {
    const [a, b, c, h, k, j, angle, gain] = beam;
    rows.push(a!, b!, c!, Math.tan((angle! * Math.PI) / 360), h! - a!, k! - b!, j! - c!, gain!);
  }
  groups.push(u!, v!, w!, rows.length / 8);
  groups.push(...colour, rooms ?? 1);
  groups.push(...(event ? [...event.colour, event.date - 20000000] : [0, 0, 0, 0]));
}
export const installations = new Float32Array(groups);
export const cones = new Float32Array(rows);
