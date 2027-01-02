// Run the browser's car controller on the surveyed forecourt grade and
// replay the same routes in the Mac pack. The ends clear the roof edge.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';
import { tiles } from '#city/grid.ts';
import { streetGroup } from '#city/index.ts';
import { decode, tileAt } from '#city/data.ts';
import { fittedHeight } from '#city/grades.ts';
import { obstacles, floorAt, type Cell } from '#city/collision.ts';
import { attachStreets, loadSections, type StreetGroup } from '#city/streetModel.ts';
import { fuelSites, stationPoint } from '#city/survey/fuel.ts';
import { travelRuntime } from '../modes/runtime.ts';
import { cityInputs, cityWeb } from './paths.ts';

const read = (file: string) => readFileSync(join(cityWeb, file));
async function forecourt(x: number, z: number) {
  const cells = new Map<number, Cell>();
  const n = 144,
    heights = new Float32Array(n * n).fill(NaN);
  const left = Math.floor((x + 12500) * 2) - n / 2,
    top = Math.floor((z + 7500) * 2) - n / 2;
  for (const dx of [-36, 36])
    for (const dz of [-36, 36]) {
      const id = tileAt(x + dx, z + dz);
      if (cells.has(id)) continue;
      const data = await decode(new Response(read(id + '.bin')), id);
      if (data.sections)
        data.streetModel = await loadSections(
          data.sections,
          async (file) => Uint8Array.from(read(file)).buffer,
          data.power,
        );
      const group = JSON.parse(
        gunzipSync(read('streets-' + streetGroup(id) + '.dat')).toString(),
      ) as StreetGroup;
      attachStreets(data, id, group);
      cells.set(id, { data, near: obstacles(data, id) });
    }
  // Request just the 72 m window, including adjoining survey sheets at
  // the two sites that cross a 5 km boundary.
  for (let j = Math.floor(top / 10000); j * 10000 < top + n; j++)
    for (let i = Math.floor(left / 10000); i * 10000 < left + n; i++) {
      const file = await fromFile(join(cityInputs, tiles[j * 5 + i] + '_50CM_DTM_PHASE5.tif'));
      const raster = await file.getImage();
      const a = i * 10000 - left,
        b = j * 10000 - top;
      const u = Math.max(0, a),
        v = Math.max(0, b),
        end = Math.min(n, a + 10000),
        bottom = Math.min(n, b + 10000);
      const values = await raster.readRasters({
        interleave: true,
        window: [u - a, v - b, end - a, bottom - b],
      });
      await file.close();
      for (let row = v; row < bottom; row++)
        for (let col = u; col < end; col++) {
          const px = (left + col + 0.5) / 2 - 12500,
            pz = (top + row + 0.5) / 2 - 7500;
          const grade = cells.get(tileAt(px, pz))!.data.grade;
          const h = values[(row - v) * (end - u) + col - u]!;
          heights[row * n + col] = grade ? fittedHeight(grade, px, pz, h) : h;
        }
    }
  return (u: number, v: number, previous?: number) => {
    const a = 2 * (u + 12500) - left - 0.5,
      b = 2 * (v + 7500) - top - 0.5;
    const i = Math.floor(a),
      j = Math.floor(b);
    const line = (k: number) =>
      heights[k * n + i]! * (1 - a + i) + heights[k * n + i + 1]! * (a - i);
    const y = line(j) * (1 - b + j) + line(j + 1) * (b - j);
    return floorAt(cells, u, v, y, previous, 1.38);
  };
}

const checks: {
  label: string;
  x: number;
  z: number;
  previous: number;
  expected: number;
  drive: [number, number];
}[] = [];
for (const site of fuelSites) {
  const sample = await forecourt(site.x, site.z);
  for (const sign of [-1, 1]) {
    const label = site.brand + ' ' + site.id + ' direction ' + sign;
    // The Esso forecourt backs onto a steep bank. Use the cross-aisle
    // between both rows, entering from the service road and leaving by
    // the other side of the canopy. Shell's eastern edge has a similar bank.
    const reach = site.half + 0.65;
    let a = stationPoint(site, -reach, site.lane),
      b = stationPoint(site, reach, site.lane);
    if (site.id === -31518341) {
      a = stationPoint(site, 0.4, -15);
      b = stationPoint(site, 0.4, 4.8);
    }
    if (site.id === -2307513130) {
      a = stationPoint(site, -reach, 2.5);
      b = stationPoint(site, reach, -1);
    }
    if (site.id === 93237470) {
      a = stationPoint(site, -reach, 1.95);
      b = stationPoint(site, reach, 1.95);
    }
    const [x, z] = sign > 0 ? a : b;
    const end = sign > 0 ? b : a;
    const distance = Math.hypot(end[0] - x, end[1] - z);
    const yaw = Math.atan2(end[0] - x, z - end[1]);
    const runtime = travelRuntime(sample);
    runtime.enter('car');
    const pose = runtime.vehicleLanding(x, z, yaw, false);
    assert.ok(pose && Math.hypot(pose[0]! - x, pose[2]! - z) < 0.01, label + ' landing');
    const y = sample(x, z);
    assert.ok(y !== undefined, label + ' ground');
    checks.push({ label, x, z, previous: y, expected: y, drive: end });
    const at = { x, y: pose[1]!, z };
    let pitch = pose[3]!;
    const keys = new Set<string>();
    for (let k = 0; k < 360 && Math.hypot(at.x - x, at.z - z) < distance; k++) {
      const frame = runtime.tick(at, yaw, pitch, 1 / 60, 1, 0, keys);
      assert.ok(!frame.blocked, label + ' blocked at ' + at.x + ',' + at.z);
      [at.x, at.y, at.z] = [frame.position[0]!, frame.position[1]!, frame.position[2]!];
      pitch = frame.pitch;
    }
    assert.ok(Math.hypot(at.x - end[0], at.z - end[1]) < 0.5, label + ' incomplete drive');
    runtime.leave();
  }
}
console.log(checks.length + ' petrol station drives through ' + fuelSites.length + ' forecourts');
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(checks));
