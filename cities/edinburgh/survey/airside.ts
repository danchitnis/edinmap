import { Batch, type V } from '../../../shared/geometry.ts';
import { tileAt } from '../data.ts';
import { aircraft, stands } from './aircraft.ts';
import { forecourt, forecourtObstacles } from './forecourt.ts';
import lights from './airfieldLights.json' with { type: 'json' };

const colours = [0xfff8e5, 0xffaa18, 0xff2414, 0x14ff86, 0x287bff];
const byCell: Record<number, number[]> = lights;
export function airportScene(id: number, detail: boolean) {
  const lamps = byCell[id];
  const planes = stands.filter(([, x, , z]) => tileAt(x, z) === id);
  const plaza = id === 407 || id === 408;
  if (!lamps && !planes.length && !plaza) return;
  const m = new Batch();
  if (plaza) forecourt(m, id, detail);
  for (const plane of planes) aircraft(m, plane, detail);
  if (lamps)
    for (let i = 0; i < lamps.length; i += 4) {
      const x = lamps[i]! / 10,
        z = lamps[i + 1]! / 10,
        y = lamps[i + 2]! / 100,
        col = colours[lamps[i + 3]!]!;
      m.anchor = y;
      if (detail) m.box(x, y - 0.08, z, 0.29, 0.18, 0.29, 0x454b50);
      // Camera-facing lens in the shared city shader, UVs centred on the bulb.
      m.quad(
        [x - 0.09, y + 0.08, z],
        [x + 0.09, y + 0.08, z],
        [x + 0.09, y + 0.26, z],
        [x - 0.09, y + 0.26, z],
        col,
        -25,
        2,
        1,
        -1,
        -1,
      );
    }
  return m.finish();
}

const obstacles = new Map<number, V[]>();
function add(disk: V) {
  const id = tileAt(disk[0] / 10, disk[1] / 10);
  if (!obstacles.has(id)) obstacles.set(id, []);
  obstacles.get(id)!.push(disk);
}
for (const disk of forecourtObstacles()) add(disk);
for (const [, x, , z, t] of stands) {
  function at(u: number, v: number, r: number) {
    add([
      Math.round(10 * (x + u * Math.cos(t) - v * Math.sin(t))),
      Math.round(10 * (z + u * Math.sin(t) + v * Math.cos(t))),
      r,
    ]);
  }
  for (let u = -10; u <= 16; u += 2) at(u, 0, 17);
  for (const s of [-1, 1]) {
    at(-1.7, 3.2 * s, 5);
    for (let i = 0; i < 4; i++) at(0.2 + i, 5.45 * s, 10);
  }
  for (let i = 0; i < 8; i++) at(8.9 + i, 6, 7);
}
export function airportObstacles(id?: number) {
  return id === undefined ? [] : (obstacles.get(id) ?? []);
}
