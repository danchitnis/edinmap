import { regent } from './oldTown.ts';
import { edgePoint, type Tile } from './data.ts';
import { prepareGrade } from './grades.ts';

export const deanCell = 382;

// Distances along the deck from the first OSM node, across from its axis.
// Heights follow the clear surface returns, avoiding parapets and vehicles.
function bridge(
  x: number,
  z: number,
  u: number,
  v: number,
  half: number,
  road: number,
  profile: [number, number][],
) {
  const length = Math.hypot(u - x, v - z),
    dx = (u - x) / length,
    dz = (v - z) / length;
  function level(s: number) {
    for (let i = 1; i < profile.length; i++) {
      const [a, h] = profile[i - 1]!,
        [b, k] = profile[i]!;
      if (s <= b) return h + (k - h) * Math.max(0, (s - a) / (b - a));
    }
    return profile.at(-1)![1];
  }
  return {
    length,
    half,
    road,
    level,
    local: (px: number, pz: number) =>
      [(px - x) * dx + (pz - z) * dz, (pz - z) * dx - (px - x) * dz] as const,
    point: (s: number, t: number, h: number): [number, number, number] => [
      x + dx * s - dz * t,
      h,
      z + dz * s + dx * t,
    ],
  };
}
export const deanBridge = bridge(1804.8, -1424.2, 1742.8, -1570.2, 5.9, 3.5, [
  [0, 53.1],
  [24, 52.8],
  [75, 52.55],
  [126, 52.35],
  [159, 51.7],
]);
export const deanPath = bridge(1613.33, -1429.37, 1631.7, -1420.72, 2.65, 1.75, [
  [0, 32],
  [9, 32.7],
  [20.3, 33.35],
]);
export const belford = bridge(1322.62, -1280.19, 1272.32, -1267.92, 5.9, 3.9, [
  [0, 46.5],
  [28, 46.8],
  [52, 46.6],
]);
export const bernard = bridge(2040.6, -1840.7, 2002.4, -1878.65, 4.7, 3.55, [
  [0, 23.75],
  [22, 23.04],
  [40, 22.55],
  [54, 22.1],
]);
export const northBridge = bridge(3365.8, -1433.36, 3408.5, -1268.76, 11.5, 8.05, [
  [0, 67.7],
  [86, 70.9],
  [170, 74],
]);
export const waverley = bridge(3198, -1263.24, 3169.54, -1375.47, 10.8, 7.4, [
  [0, 59.83],
  [33, 59.62],
  [46.55, 59.7],
  [83.1, 60.13],
  [90, 60.24],
  [116, 61.35],
]);
// Coordinates along and across the upper bridge. Market Street lies on
// the terrace between the tracks and the southern abutment.
export const market = {
  centre: 152.23,
  road: 5.1,
  edge: 6.55,
  level: (t: number) => 58.94 - t * 0.0172,
};
// The station approaches start at the east kerb. The DSM here measures
// the glazed roof. Use the bridge lip and open platform concourse instead.
export const stationRamps = [
  bridge(3186.04, -1352.55, 3274.92, -1376.44, 3.6, 2.35, [
    [0, 60.35],
    [4, 60.1],
    [80, 50.85],
    [89.36, 50.65],
  ]),
  bridge(3197.18, -1308.58, 3285.94, -1330.44, 3.6, 2.35, [
    [0, 59.81],
    [4, 59.7],
    [80, 50.8],
    [88.94, 50.62],
  ]),
];
export type Deck = typeof deanBridge;
export const bernardCell = 383,
  stationCell = 385;
export const localDecks = new Map([
  [deanCell, [deanBridge, deanPath, belford]],
  [bernardCell, [bernard]],
  // The ramp lips overlap the footway to avoid a gap at the deck margin.
  [stationCell, [northBridge, ...stationRamps, waverley]],
]);

export function bridgeFloor(id: number, x: number, z: number, previous?: number) {
  for (const b of localDecks.get(id) ?? []) {
    const [s, t] = b.local(x, z);
    if (s < 0 || s > b.length || Math.abs(t) > b.half - 0.12) continue;
    const h = b.level(s) + (Math.abs(t) > b.road ? 0.12 : 0);
    if (previous === undefined || Math.abs(previous - h) < 0.8) return h;
  }
  return;
}

export type DeanData = {
  x: number;
  z: number;
  cols: number;
  rows: number;
  step: number;
  runs: number[][];
  walls: [number, number, number][];
  walkway: [number, number][];
};

// The bare-earth survey follows the decks here. Continue the lower level
// between unobstructed samples on each side, leaving the abutments intact.
// These patches lie below the roofs, so don't re-anchor station buildings.
function underDecks(id: number) {
  const station = id === stationCell;
  const x = station ? 3150 : 1990,
    z = station ? -1460 : -1890;
  const cols = station ? 601 : 141,
    rows = station ? 421 : 141;
  const nodes = new Int32Array(cols * rows);
  for (const b of localDecks.get(id)!) {
    if (stationRamps.includes(b)) continue;
    for (let i = 0; i < nodes.length; i++) {
      const [s, t] = b.local(x + (i % cols) * 0.5, z + Math.floor(i / cols) * 0.5);
      const width = b === northBridge ? 25 : b === waverley ? 17.5 : 8;
      const edge = b === bernard ? Math.min(s - 25, 51 - s) : Math.min(s - 2, b.length - s - 2);
      const weight = Math.min(1, edge / 2, (width - Math.abs(t)) / (station ? 4 : 2));
      if (weight <= 0) {
        if (b === bernard && s > 0 && s < b.length + 4 && Math.abs(t) < b.half + 0.3) {
          const top =
            s < b.length - 0.8
              ? b.level(s) - 0.42
              : b.level(b.length) + (Math.abs(t) > b.road ? 0.1 : 0);
          const fade = Math.min(1, s, b.length + 4 - s, b.half + 0.3 - Math.abs(t));
          nodes[i] = (Math.round(top * 100) << 7) + Math.round(fade * 100);
        }
        continue;
      }
      let height =
        b === bernard
          ? 17.05 - 3.15 * Math.min(1, Math.max(0, (s - 36) / 4))
          : b === northBridge
            ? 51.2 - 0.008 * s
            : 50.4;
      if (b === northBridge) {
        // Market Street is an intermediate terrace south of the railway.
        // Its kerbs lie inside the abutment. Tie into the surveyed road.
        const distance = Math.max(market.centre - s, 0);
        const weight = Math.min(1, Math.max(0, (market.edge + 2.25 - distance) / 2.25));
        height += weight * (market.level(t) - 0.045 - height);
      }
      nodes[i] = (Math.round(height * 100) << 7) + Math.round(weight * 100);
    }
  }
  return { x, z, cols, rows, step: 0.5, nodes };
}

export function prepareDecks(tile: Tile, id: number, dean?: DeanData) {
  const bridges = localDecks.get(id);
  if (!bridges) return;
  const street = tile.grade?.street;
  if (id === deanCell) {
    if (!dean || dean.cols !== 1221 || dean.rows !== 741 || dean.step !== 0.5)
      throw Error('Unexpected Dean Village grid');
    const { x, z, cols, rows, step, runs } = dean;
    tile.g = runs;
    prepareGrade(tile, { x, z, cols, rows, step });
    // Restore the metal walkway on its own grade before removing the
    // survey strips that are superseded by the upper road.
    for (let i = 1; i < dean.walkway.length; i++) {
      const [x, z] = dean.walkway[i - 1]!,
        [u, v] = dean.walkway[i]!;
      const edge = tile.d.find((e) => e[0] === x && e[1] === z && e[2] === u && e[3] === v);
      if (edge) {
        edge[4] = edge[5] = 346;
        edge[6] = 9;
        (tile.metalWalk ??= []).push(edge);
      }
    }
    // The canopy raster can place a trunk on the narrow walkway.
    tile.t = tile.t.filter(([x, z]) => !tile.metalWalk?.some((e) => edgePoint(e, x, z).dist < 13));
    const wallTops = new Map(dean.walls.map(([x, z, h]) => [x + ',' + z, h]));
    for (const edge of tile.w) {
      const start = wallTops.get(edge[0] + ',' + edge[1]),
        end = wallTops.get(edge[2] + ',' + edge[3]);
      if (start === undefined || end === undefined) continue;
      edge[4] = start;
      edge[5] = end;
      (tile.retaining ??= []).push(edge);
    }
  } else tile.grade = underDecks(id);
  if (street && tile.grade) tile.grade.street = street;
  tile.id = id;
  if (id === stationCell) {
    // Two nested station footprints picked up the bridge deck as their roof.
    // Keep the hall and canopy below the road on the station roof datum.
    for (const b of tile.b)
      if (b[0] === 451995424 || b[0] === 2503374298) {
        b[1] = 506;
        b[2] = b[0] === 451995424 ? 127 : 120;
        b[7] = ['flat', 'glass', ''];
      }
    const outside = ([x, z, u, v]: number[]) => {
      const [a, b] = regent.local((x! + u!) / 20, (z! + v!) / 20);
      return Math.abs(a) > regent.length || Math.abs(b) > regent.span + 2;
    };
    tile.d = tile.d.filter(
      ([x, z, u, v]) =>
        outside([x, z, u, v]) &&
        !stationRamps.some((r) => {
          const [s, t] = r.local((x + u) / 20, (z + v) / 20);
          return s >= -11 && s < r.length + 1 && Math.abs(t) < r.half + 1;
        }),
    );
    tile.w = tile.w.filter(([x, z, u, v]) => outside([x, z, u, v]));
  }
  // Suppress just the old longitudinal strips. Keep the transverse walks,
  // walls and vegetation in the valley below.
  const parallel = (edge: number[], wall = false) =>
    bridges.some((b) => {
      const [a, c] = b.local(edge[0]! / 10, edge[1]! / 10);
      const [u, v] = b.local(edge[edge.length - 2]! / 10, edge[edge.length - 1]! / 10);
      return (
        Math.abs(c) < b.half + 2.5 &&
        Math.abs(v) < b.half + 2.5 &&
        (u + a) / 2 >= -1 &&
        (u + a) / 2 < b.length + 1 &&
        Math.abs(u - a) > Math.abs(v - c) * (wall ? 3 : 1)
      );
    });
  // Discard strips at deck height where the survey picked up the road
  // above the lower walkway. Keep genuine paths below it.
  const onDeck = ([x, z, u, v, y, h]: Tile['d'][number]) =>
    bridges.some((b) => {
      const [s, t] = b.local((x + u) / 20, (z + v) / 20);
      if (s < 0 || s > b.length || Math.abs(t) > b.half + 0.6) return false;
      return Math.max(y, h) / 10 > b.level(s) - 1 || (b === bernard && Math.abs(s - 30.2) < 1);
    });
  tile.d = tile.d.filter((e) => !parallel([e[0], e[1], e[2], e[3]]) && !onDeck(e));
  tile.w = tile.w.filter((e) => !parallel([e[0], e[1], e[2], e[3]], true) && !onDeck(e));
  tile.s = (tile.s ?? []).filter(
    ([kind, , width, , rings]) => !width || kind === 'steps' || !parallel(rings[0]!),
  );

  for (const tree of tile.t) {
    const h = bridgeFloor(id, tree[0] / 10, tree[1] / 10);
    if (h !== undefined)
      tree[3] = Math.min(tree[3], Math.max(0, Math.round((h - 3) * 10 - tree[2])));
  }
}
