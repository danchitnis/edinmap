// Open forecourts. The overhead structure, pump furniture and lane paint
// share a local frame, in metres along and across the service drive.
import { ShapeUtils, Vector2 } from 'three';
import { Batch, type V } from '../../../shared/geometry.ts';
import { city } from '../index.ts';
import type { Tile } from '../data.ts';
import { local } from './frame.ts';
import { letters } from './architecture.ts';
import layout from './fuel.json' with { type: 'json' };

type Site = {
  id: number;
  brand: string;
  building: number;
  x: number;
  z: number;
  angle: number;
  y: number;
  half: number;
  lane: number;
  roof: [number, number][];
  pumps: V[];
};
export const fuelSites = layout as Site[];
const { tileAt } = city.grid;
const byCell = new Map<number, Site[]>();
const obstacles = new Map<number, V[]>();
const roofs = new Map<number, Site>();
export function stationPoint(s: Site, u: number, v: number): [number, number] {
  const c = Math.cos(s.angle),
    d = Math.sin(s.angle);
  return [s.x + c * u - d * v, s.z + d * u + c * v];
}
for (const s of fuelSites) {
  const id = tileAt(s.x, s.z);
  if (!byCell.has(id)) byCell.set(id, []);
  byCell.get(id)!.push(s);
  if (s.building) roofs.set(s.building, s);
  for (const [u, v] of s.pumps) {
    // Curbed island with bollards at its ends. Split at actual cell
    // boundaries so the same footprint works from either direction.
    for (let j = -3; j <= 3; j++) {
      const [x, z] = stationPoint(s, u + j * 0.65, v);
      const cell = tileAt(x, z);
      if (!obstacles.has(cell)) obstacles.set(cell, []);
      obstacles.get(cell)!.push([Math.round(10 * x), Math.round(10 * z), 6.2]);
    }
  }
}
export function fuelObstacles(id?: number) {
  return id === undefined ? [] : (obstacles.get(id) ?? []);
}
export function fuelRoof(id: number) {
  return roofs.has(id);
}
export function openFuelRoofs(tile: Tile, id: number) {
  if (!byCell.has(id)) return;
  for (const [part, b] of tile.b.entries()) {
    const s = roofs.get(b[0]);
    if (!s) continue;
    // The source has building=yes on the entire roof at these five sites.
    // Give it an opening over its whole footprint, with real headroom.
    (tile.openings ??= {})[part] = [[b[6][0]!, [], (s.y + 4.65) * 10, 0]];
  }
}

const white = 0xf5f4ec,
  dark = 0x1d2b34,
  yellow = 0xffc342;
const palette: Record<string, [number, number, number]> = {
  BP: [0x007549, 0xbbda38, white],
  Shell: [0xffcf14, 0xdb3524, 0xb62822],
  Esso: [white, 0x274481, 0xc32b37],
  JET: [0xffcd1c, 0x1a4484, 0x12376e],
  Morrisons: [0x055846, 0xffce29, white],
  Asda: [0x5b951d, 0xbedd52, white],
  "Sainsbury's": [0xe7630b, 0x9f2343, white],
  Tesco: [white, 0x13579a, 0xd32836],
  Gulf: [0x254b83, 0xf0772c, white],
  Costco: [white, 0x105487, 0xc62633],
};
function canopy(m: Batch, s: Site, detail: boolean) {
  const [base, trim, ink] = palette[s.brand] ?? [0x1b5265, yellow, white];
  const f = local(m, s.x, s.y, s.z, s.angle);
  m.anchor = s.y;
  const corners = s.roof.map(([u, v]) => new Vector2(u, v));
  const point = (i: number, h: number) => f.p(corners[i]!.x, h, corners[i]!.y);
  for (const [a, b, c] of ShapeUtils.triangulateShape(corners, [])) {
    for (const h of [4.65, 5.71])
      m.tri(point(a!, h), point(b!, h), point(c!, h), h > 5 ? 0xacb3b4 : 0xdddeda);
  }
  for (let i = 0; i < corners.length; i++) {
    const j = (i + 1) % corners.length;
    const band = (h: number, H: number, col: number) =>
      m.quad(point(i, h), point(j, h), point(j, H), point(i, H), col);
    band(4.65, 4.77, trim);
    band(4.77, 5.63, base);
    band(5.63, 5.71, white);
    const len = corners[i]!.distanceTo(corners[j]!);
    if (!detail || len < 6.5) continue;
    const a = point(i, 0),
      b = point(j, 0);
    const face = local(
      m,
      (a[0] + b[0]) / 2,
      s.y,
      (a[2] + b[2]) / 2,
      Math.atan2(b[2] - a[2], b[0] - a[0]) + (ShapeUtils.isClockWise(corners) ? 0 : Math.PI),
    );
    const label = s.brand.toUpperCase().replace("'", '');
    letters(m, face, label, 0, 4.89, 0.022, 0.61, ink);
  }
  for (const [index, [u, v, y]] of s.pumps.entries()) {
    const [x, z] = stationPoint(s, u, v),
      p = local(m, x, y, z, s.angle);
    const h = s.y + 4.65 - y;
    m.anchor = y;
    p.box(0, -0.24, 0, 4.98, 0.39, 1.14, 0x999c97);
    p.box(0, 0.12, 0, 4.99, 0.07, 1.15, yellow);
    p.box(-1.06, 0.19, 0, 0.4, h - 0.19, 0.42, 0xd2d8d9);
    p.box(-1.06, 2.4, 0, 0.43, 0.89, 0.45, base);
    p.box(0.38, 0.19, 0, 1.28, 0.83, 0.66, base);
    p.box(0.38, 1.02, 0, 1.28, 0.86, 0.61, white);
    p.box(0.38, 1.88, 0, 1.47, 0.16, 0.74, trim);
    p.box(0.38, 1.28, 0, 0.96, 0.45, 0.64, dark);
    if (!detail) continue;
    for (const side of [-1, 1]) {
      p.shaft(side * 2.12, 0.19, 0, 0.09, 0.09, 0.82, yellow, 8);
      p.shaft(side * 2.12, 0.78, 0, 0.093, 0.093, 0.12, dark, 8);
      p.box(0.38, 1.45, side * 0.326, 0.63, 0.165, 0.019, 0xaac6b1);
      p.box(0.38, 1.16, side * 0.32, 0.31, 0.074, 0.032, dark);
      p.box(0.32, h - 0.05, side * 1.22, 1.82, 0.054, 0.42, white, -21);
      const number = local(m, x, y, z, s.angle + (side > 0 ? 0 : Math.PI));
      letters(m, number, String(index + 1), -1.06 * side, 2.68, 0.24, 0.29, ink);
      // Twin grade hoses, hooked back into the dispenser above the kerb.
      const edge = 0.38 + side * 0.68;
      const hose: V[] = [
        [edge, 1.77, 0],
        [edge + side * 0.31, 1.45, 0.03],
        [edge + side * 0.43, 0.65, 0],
        [edge + side * 0.32, 0.35, 0],
        [edge + side * 0.11, 0.38, 0],
        [edge + side * 0.07, 1.18, 0],
      ];
      for (let k = 1; k < hose.length; k++) p.bar(hose[k - 1]!, hose[k]!, 0.036, 0x161e23);
      p.bar(
        [edge + side * 0.07, 1.14, 0],
        [edge + side * 0.03, 1.41, 0],
        0.095,
        side > 0 ? 0x12965d : dark,
      );
    }
  }
}
export function fuelScene(id: number, detail: boolean) {
  const sites = byCell.get(id);
  if (!sites) return;
  const m = new Batch();
  for (const s of sites) canopy(m, s, detail);
  return m.finish();
}
export function fuelPaint(ctx: CanvasRenderingContext2D, x: number, z: number, size: number) {
  for (const s of fuelSites) {
    if (s.x < x - 55 || s.z < z - 55 || s.x > x + size + 55 || s.z > z + size + 55) continue;
    ctx.save();
    ctx.translate(s.x, s.z);
    ctx.rotate(s.angle);
    ctx.fillStyle = '#777b7d';
    ctx.strokeStyle = '#777b7d';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const [u, v] of s.roof) ctx.lineTo(u, v);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-s.half - 4, s.lane - 2.2, 2 * s.half + 8, 4.4);
    ctx.fillStyle = '#edead8';
    for (const [u, v] of s.pumps)
      for (const side of [-1, 1]) {
        ctx.fillRect(u - 3, v + side * 0.96, 6, 0.18);
        ctx.fillRect(u - 3, v + side * 0.96, 0.18, side * 0.88);
        ctx.fillRect(u + 2.82, v + side * 0.96, 0.18, side * 0.88);
      }
    ctx.restore();
  }
}
