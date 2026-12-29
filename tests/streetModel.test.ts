import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import {
  attachStreets,
  loadSections,
  nearbySections,
  streetBlocked,
  streetHeight,
  streetMesh,
  validateStreets,
  nativeStreets,
  type StreetModel,
} from '#city/streetModel.ts';
import { profile, streetProfile, transect } from '../apps/web/map/slope.ts';
import { scheduled, checkLibrary, type Calendar, type Schedule } from '#city/publicData.ts';
import { validateWebManifest } from '#city/pipeline/manifest.ts';
import { recordStreets } from '../tools/street-plan.ts';
import { bridgeCell, crossings, oldTownFloor } from '#city/oldTown.ts';
import manifest from '../public/city/v1/manifest.json' with { type: 'json' };

function sample(): StreetModel {
  return {
    version: 1,
    vertices: [
      [0, 50, 0],
      [2, 50, 0],
      [0, 50.12, 2],
      [2, 50.12, 2],
      [0, 40, 0],
    ],
    faces: [
      [4, 0, 1, 4],
      [2, 0, 1, 2],
      [2, 1, 2, 3],
    ],
    objects: [
      [1, 'bollard', 0.5, 0.5, 0, true, false, 50],
      [2, 'bus_stop', 1.6, 1.5, 0, false, true, 50],
    ],
  };
}
await test('only the supporting level blocks a walker and obstacles do not change the measured pavement', () => {
  const m = sample();
  validateStreets(m);
  assert.equal(streetHeight(m, 0.5, 0.5), 50.03);
  assert.ok(streetBlocked(m, 0.5, 0.5, 50));
  assert.ok(!streetBlocked(m, 0.5, 0.5, 55));
  assert.ok(!streetBlocked(m, 0.8, 0.5, 50));
  assert.ok(!streetBlocked(m, 1.6, 1.5, 50));
  assert.equal(streetHeight(m, 2.1, 1), undefined);
  assert.equal(nativeStreets(m).solids.length, 1);
  assert.ok(streetMesh(m).positions.every(Number.isFinite));
  const corrupt = sample();
  corrupt.faces[0]![1] = 5;
  assert.throws(() => validateStreets(corrupt));
});
await test('fitted council bases replace legacy lamps and bins in geometry, collisions and lighting', () => {
  const m = sample();
  m.objects.push(
    [3, 'street_lamp', 1, 1, 0, true, false, 50],
    [4, 'waste_basket', 1, 1, 0, true, false, 50],
  );
  attachStreets({ streetModel: m }, 0, {
    fixtures: {
      0: [
        [9138, 'street_lamp', 0.21, 1, 0, true, false, 50, 0.52],
        [8, 'waste_basket', 1.64, 1, 0, true, false, 50, 0],
      ],
    },
  });
  validateStreets(m);
  const { lamps, solids } = nativeStreets(m);
  assert.deepEqual(lamps, [[0.21, 50.06 + 5.63, 1.52]]);
  assert.equal(solids.length, 3);
  assert.ok(!streetBlocked(m, 1, 1, 50));
  assert.ok(streetBlocked(m, 0.21, 1, 50));
  assert.ok(streetBlocked(m, 1.64, 1, 50));
  assert.ok(streetMesh(m).positions.every(Number.isFinite));
});
await test('a facade bracket has an illuminated head, no ground geometry and no collision', () => {
  const m = sample();
  m.objects = [];
  m.faces = [];
  attachStreets({ streetModel: m }, 0, {
    fixtures: { 0: [[221, 'street_lamp', 1, 0, 0, false, false, 50, 1.05, 'wall']] },
  });
  const { lamps, solids } = nativeStreets(m);
  assert.deepEqual(lamps, [[1, 55.63, 1.05]]);
  assert.equal(solids.length, 0);
  assert.ok(!streetBlocked(m, 1, 0, 50));
  const positions = streetMesh(m).positions;
  assert.ok(positions.length > 0);
  assert.ok(positions.every((n, i) => i % 3 !== 1 || n > 54));
  assert.throws(() =>
    attachStreets({ streetModel: sample() }, 0, {
      fixtures: { 0: [[221, 'street_lamp', 1, 0, 0, true, false, 50, 1.05, 'wall']] },
    }),
  );
});
await test('lamp exporters use the rendered height and estimated signals remain passable', () => {
  const m = sample();
  m.objects.push(
    [3, 'street_lamp', 1, 1, 0, true, false, 46],
    [4, 'traffic_signal', 1.8, 0.1, 0, false, false, 50],
    [5, 'street_lamp', 3, 3, 0, false, false, 48],
  );
  const { lamps, solids } = nativeStreets(m);
  assert.deepEqual(lamps, [
    [1, 50.06 + 5.63, 1],
    [3, 48 + 5.63, 3],
  ]);
  assert.equal(solids.length, 2);
  assert.ok(!streetBlocked(m, 1.8, 0.1, 50));
  assert.ok(streetMesh(m).positions.every(Number.isFinite));
});
await test('bus roofs fit their clearance templates and the back panel faces away from the road', () => {
  for (const slim of [false, true]) {
    const model: StreetModel = {
      version: 1,
      faces: [],
      vertices: [],
      objects: [[1, 'bus_stop', 0, 0, 0, false, true, 0, slim]],
    };
    validateStreets(model);
    const { positions } = streetMesh(model);
    let w = 0,
      d = 0,
      back = 0;
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.subarray(i, i + 3);
      if (Math.abs(y! - 2.43) < 1e-4) {
        w = Math.max(w, Math.abs(x!));
        d = Math.max(d, Math.abs(z!));
      }
      if (Math.abs(y! - (slim ? 2.13 : 2.1)) < 1e-4) {
        assert.ok(z! < 0);
        back++;
      }
    }
    assert.ok(back > 0);
    assert.ok(Math.abs(w - (slim ? 0.97 : 1.56)) < 1e-4);
    assert.ok(Math.abs(d - (slim ? 0.33 : 0.76)) < 1e-4);
    assert.deepEqual(nativeStreets(model).solids, []);
  }
});
await test('on-road cycle lanes and separate tracks export their markings in metres', () => {
  const ops = recordStreets(
    [
      ['cycle_lane', 'tar', 15, 0, [[0, 0, 400, 0]]],
      ['cycle_track', 'tar', 22, 0, [[0, 60, 400, 60]]],
    ],
    0,
    0,
    50,
  );
  assert.deepEqual(ops[0]?.[3], [1.6, 1]);
  assert.equal(ops[1]?.[1], 1.5);
  assert.equal(ops[2]?.[1], 2.2);
  assert.deepEqual(ops[2]?.[4], [[0, 6, 40, 6]]);
  const bikes = ops.filter(([rgb]) => rgb === 0xfff9e8);
  assert.equal(bikes.length, 2);
  assert.ok(bikes.every((op) => op[4].length >= 4 && op[4].flat().every(Number.isFinite)));
});
await test('surface profiles keep their level on reversal and leave unknown spans empty', () => {
  const line = transect([0, 0], [0, 2]);
  const get = (x: number, z: number, lower: boolean) => (lower ? streetHeight(sample(), x, z) : 80);
  const surface = streetProfile(line, get, true)!;
  assert.ok(Math.abs(surface.grade - 6) < 1e-8);
  assert.equal(streetProfile(transect([0, 2], [0, 0]), get, true)!.rise, -surface.rise);
  assert.equal(streetProfile(line, get, false)!.rise, 0);
  assert.equal(profile(line, () => 20)!.rise, 0);
  assert.ok(Number.isNaN(streetProfile(line, (_x, z) => (z === 1 ? undefined : 20), true)!.grade));
  assert.equal(
    streetProfile(line, () => undefined, false),
    undefined,
  );
});
await test('section selection, rebasing, and rejection of an out-of-release block', async () => {
  const bytes = Uint8Array.from(gzipSync(JSON.stringify(sample()))).buffer;
  const sha = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  const local = nearbySections(
    [
      [0, sha],
      [1, sha],
      [24, sha],
    ],
    { x: 0, z: 0 },
    125,
    60,
    95,
  );
  assert.deepEqual(local, [
    [0, sha],
    [1, sha],
  ]);
  const m = await loadSections(local, async () => bytes);
  assert.deepEqual(m.faces[4], [2, 5, 6, 7]);
  await assert.rejects(
    loadSections([[0, '0'.repeat(64)]], async () => bytes),
    /edition/,
  );
});
await test('the lower street joins the arch at both ends without filling the tunnel', async () => {
  const c = crossings[1]!;
  const at = (u: number, v = 0) =>
    [c.x + c.cos * u - c.sin * v, c.z + c.sin * u + c.cos * v] as const;
  // A coarse survey triangle can be more than a step above the lower road.
  const model: StreetModel = { version: 1, faces: [], vertices: [], objects: [] };
  for (const sign of [-1, 1]) {
    const i = model.vertices.length;
    for (const d of [-3, 3])
      for (const offset of [-1, 1]) {
        const [x, z] = at(sign * (c.length + d), offset);
        model.vertices.push([x, c.lower(sign * c.length) + 0.65, z]);
      }
    model.faces.push([1, i, i + 1, i + 2], [1, i + 1, i + 2, i + 3]);
  }
  const bytes = Uint8Array.from(gzipSync(JSON.stringify(model))).buffer;
  const hash = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  const m = await loadSections([[bridgeCell * 25, hash]], async () => bytes);
  for (const sign of [-1, 1]) {
    const inside = at(sign * (c.length - 0.05));
    const outside = at(sign * (c.length + 0.05));
    const lower = oldTownFloor(...inside, c.lower(0))!;
    assert.equal(streetHeight(m, ...inside), undefined);
    assert.ok(Math.abs(streetHeight(m, ...outside)! - lower) < 0.03);
    assert.ok(
      Math.abs(streetHeight(m, ...at(sign * (c.length + 3)))! - c.lower(sign * c.length) - 0.65) <
        1e-6,
    );
  }
});
await test('public data is optional and versioned, mixed or partial timetables are rejected', () => {
  assert.deepEqual(validateWebManifest(manifest), manifest);
  const hash = '0'.repeat(64);
  const base = Object.fromEntries(
    Object.entries(manifest).filter(([key]) => !/^(layers|layer-\d+)\.dat$/.test(key)),
  );
  const extra = { ...base, 'layers.dat': hash, 'layer-0.dat': hash };
  validateWebManifest(extra);
  assert.throws(() => validateWebManifest({ ...extra, 'calendar.dat': hash }));
  assert.throws(() => validateWebManifest({ ...extra, 'surface-24000.dat': hash }));
  assert.throws(() => validateWebManifest({ ...extra, 'layer-2.dat': hash }));
  assert.throws(() =>
    checkLibrary({ version: 1, layers: [{ file: '../asset' } as never], schedule: false }),
  );
});
await test('scheduled departures respect service days, exceptions, midnight, Edinburgh clock changes and expiry', () => {
  const utc = (time: string) => Date.parse(time + 'Z') / 1000;
  const start = utc('2027-03-27T00:00');
  const calendar: Calendar = {
    first: '2027-03-27',
    last: '2027-03-29',
    anchors: [start, start + 23 * 3600, start + 47 * 3600],
    services: [[0], [1], []],
    version: 'sample',
  };
  const journeys: Schedule = [
    [0, 'N1', 'Night', [24 * 3600 + 900]],
    [1, '2', 'Morning', [3 * 3600]],
    [2, '3', 'Exception', [4 * 3600]],
  ];
  const rows = scheduled(calendar, journeys, utc('2027-03-28T00:10'));
  assert.equal(rows.length, 2);
  assert.match(rows[0]!, /00:15.*Night/);
  assert.match(rows[1]!, /03:00.*Morning/);
  assert.match(scheduled(calendar, journeys, utc('2027-03-30T12:00'))[0]!, /ended 2027-03-29/);
  assert.match(scheduled(calendar, journeys, utc('2027-03-25T12:00'))[0]!, /starts/);
});

await test('Waverley platform seats do not rise through the station or block North Bridge', () => {
  const m: StreetModel = {
    version: 1,
    vertices: [],
    faces: [],
    objects: [
      [13502042282, 'bench', 3365.51, -1404.47, 1.317, true, false, 68.565],
      [13502042283, 'bench', 3369.35, -1405.5, 1.317, true, false, 68.646],
      [13502042287, 'bench', 3358.86, -1407.57, -1.8246, true, false, 66.146],
      [13502042288, 'bench', 3366.18, -1409.4, 1.317, true, false, 68.424],
      [1, 'bench', 3369.35, -1405.5, 1.317, true, false, 68.646],
    ],
  };
  assert.equal(streetMesh(m).positions.length, 0);
  assert.equal(nativeStreets(m).solids.length, 0);
  const under = {
    ...m,
    objects: [[2, 'bench', 3369.35, -1405.5, 1.317, true, false, 50.6]],
  } as StreetModel;
  assert.ok(streetMesh(under).positions.length > 0);
});
await test('a bench must clear the traffic surface at both ends', () => {
  for (const kind of [1, 2, 5]) {
    const m = sample();
    m.faces = [
      [kind, 0, 1, 2],
      [kind, 1, 2, 3],
    ];
    m.objects = [[7, 'bench', -0.4, 1, 0, true, false, 50]];
    const road = streetMesh({ ...m, objects: [] });
    assert.equal(streetMesh(m).positions.length > road.positions.length, kind === 2);
    assert.equal(streetBlocked(m, 0.2, 1, 50), kind === 2);
  }
});

await test('a painted lane only excludes benches where there is no raised pavement', () => {
  const s: StreetModel = {
    version: 1,
    vertices: [],
    faces: [],
    objects: [[3, 'bench', 0, 0, Math.PI / 2, true, false, 50]],
    streetPaint: [['road', 'tar', 35, 0, [[-50, 22, 50, 22]]]],
  };
  assert.equal(streetMesh(s).positions.length, 0);
  assert.equal(nativeStreets(s).solids.length, 0);
  const pavement: StreetModel = {
    ...s,
    streetPaint: [
      ...s.streetPaint!,
      ['pavement', 'slab', 0, 0, [[-20, -20, 20, -20, 20, 20, -20, 20]]],
    ],
  };
  assert.ok(streetMesh(pavement).positions.length > 0);
  assert.ok(streetBlocked(pavement, 0, 0.64, 50));
  const raised = sample();
  raised.streetPaint = [['carriageway', 'tar', 0, 0, [[0, 0, 20, 0, 20, 20, 0, 20]]]];
  raised.objects = [[4, 'bench', 1, 1, 0, true, false, 50]];
  assert.ok(nativeStreets(raised).solids.length > 0);
});

await test('lamps leave the footpath centre and the exported light sits on the diffuser', () => {
  const m: StreetModel = {
    version: 1,
    vertices: [],
    faces: [],
    objects: [[1, 'street_lamp', 0, 0, 0, true, false, 50]],
    streetPaint: [['walk', 'slab', 20, 0, [[0, -40, 0, 40]]]],
  };
  streetMesh(m); // Drawing first must not cache the original collision centre.
  const { lamps, solids } = nativeStreets(m);
  assert.ok(Math.abs(solids[0]![0]) > 0.75);
  assert.equal(streetBlocked(m, 0, 0, 50), false);
  const { positions, attributes } = streetMesh(m);
  const sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < positions.length / 3; i++)
    if (attributes[i * 5 + 2] === -21) {
      for (let k = 0; k < 3; k++) sum[k] = sum[k]! + positions[i * 3 + k]!;
      count++;
    }
  assert.equal(count, 6);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(sum[k]! / count - lamps[0]![k]!) < 1e-4);
  assert.equal(m.objects[0]![2], 0);
});

await test('columns use the back of the pavement and both signal heads face approaching UK traffic', () => {
  for (const dir of [-1, 1]) {
    const m: StreetModel = {
      version: 1,
      vertices: [
        [-3, 0, 0],
        [3, 0, 0],
        [-3, 0, 2],
        [3, 0, 2],
        [-3, 0, -3],
        [3, 0, -3],
      ],
      faces: [
        [2, 0, 1, 2],
        [2, 2, 1, 3],
        [1, 0, 1, 4],
        [1, 4, 1, 5],
      ],
      objects: [
        [1, 'street_lamp', 0, 1.5, 0, true, false, 0],
        [2, 'traffic_signal', 0, 1, 0, false, false, 0],
        [3, 'traffic_signal', 0, -5, 0, false, false, 0],
      ],
      streetPaint: [['road', 'tar', 40, 2, [[-80 * dir, -20, 80 * dir, -20]]]],
    };
    const { lamps, solids } = nativeStreets(m);
    assert.ok(solids[0]![1] > 1.68 && solids[0]![1] < 1.85);
    assert.ok(lamps[0]![2] < solids[0]![1]);
    assert.equal(streetBlocked(m, 0, 0.3, 0), false);
    assert.equal(streetBlocked(m, 0, 1.75, 0), true);
    const { attributes, positions } = streetMesh(m);
    for (const kind of [-22, -23, -24]) {
      let count = 0;
      for (let i = 0; i < positions.length / 3; i++)
        if (attributes[i * 5 + 2] === kind) {
          const faceX = -Math.sin(attributes[i * 5 + 3]!);
          assert.ok(positions[3 * i + 2]! > 0 ? faceX > 0.95 : faceX < -0.95);
          count++;
        }
      assert.equal(count, 72);
    }
  }
});

await test('a rounded hump seam can support a wheel without masking a real surface', () => {
  const road = sample();
  road.faces = [[1, 0, 1, 2]];
  assert.ok(streetHeight(road, 1, 1.0002)! > 50);
  assert.equal(streetHeight(road, 1, 1.002), undefined);
  const other = sample();
  other.faces = [
    [1, 0, 1, 2],
    [2, 1, 4, 3],
  ];
  assert.ok(streetHeight(other, 1.5, 0.5002)! < 50.04);
});
