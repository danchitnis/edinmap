// Local metres (E − 322500, 672500 − N). OSM bridge ways 783303694,
// 783303695 and 4684275. The DTM follows the upper road at all three.
// Interpolate the lower street between unobstructed samples on either side.
import type { Tile, Edge } from './data.ts';

export const bridgeCell = 425;
export const terraceCell = 424;

// u follows the lower street east, v follows the deck south.
function crossing(
  x: number,
  z: number,
  slope: number,
  west: number,
  east: number,
  top: number,
  grade: number,
  span: number,
  width: number,
  carriage: number,
  curb: number,
) {
  const cos = 1 / Math.hypot(1, slope),
    sin = slope * cos;
  const length = 21;
  return {
    x,
    z,
    cos,
    sin,
    span,
    width,
    carriage,
    curb,
    length,
    lower: (u: number) => (west + east) * 0.5 + (u * (east - west)) / (2 * length),
    upper: (v: number) => top + v * grade,
    local: (px: number, pz: number) =>
      [(px - x) * cos + (pz - z) * sin, (pz - z) * cos - (px - x) * sin] as const,
  };
}
export const crossings = [
  crossing(3160, -937.4, -0.312, 70.4, 70.0, 85, -0.02, 5.9, 10.5, 7.6, 3.8), // Cowgate / George IV
  crossing(3177.6, -879.9, -0.38, 76.3, 75.6, 84.4, -0.016, 5.3, 9.9, 7.6, 3.1), // Merchant St / George IV
  crossing(3479.8, -992.6, -0.266, 64.4, 63.6, 74.6, -0.015, 5.7, 8.55, 5.8, 3.1), // Cowgate / South Bridge
];

// Calton Road runs south below Waterloo Place. The transverse axis
// points west, so the grade of the upper street is negative here.
export const regent = crossing(
  3464.5,
  -1541.6,
  3.35,
  54.5,
  53.1,
  68.42,
  -0.03,
  8.5,
  10.65,
  7.6,
  5.65,
);

// Clip only the reconstructed view, only while the replacement cell is resident.
// Keep the DTM intact for slope, picking and the terrain-only view.
export const tunnelMask = [...crossings, regent]
  .map((c) => {
    const { x, z, cos, sin, span, length } = c;
    return `
 if(texelFetch(cityMask,ivec2(25,${c === regent ? 9 : 10}),0).r>.5){
   vec2 delta=worldXZ-vec2(${x.toFixed(2)},${z.toFixed(2)});
   vec2 axis=vec2(${cos},${sin});
   if(abs(dot(delta,axis))<${length.toFixed(2)} && abs(dot(delta,vec2(-axis.y,axis.x)))<${span.toFixed(2)})discard;
 }`;
  })
  .join('');

// The terrace runs over the shops. Two short sections pass through buildings.
// The exposed surface samples cluster near 87 m, above Victoria Street.
export const terrace = [
  [2955.3, -956.2, 85.4],
  [2956.4, -953.7, 86],
  [2970, -957.9, 86.6],
  [2991.6, -964.5, 87],
  [2993.3, -968.9, 87],
  [2996.6, -972.8, 87],
  [3018.9, -985.6, 87],
  [3040.9, -996.9, 87],
  [3050.8, -1000.5, 87],
  [3062.9, -1004.3, 87],
  [3073, -1006.1, 87],
  [3079.6, -1006.5, 87],
  [3085.5, -1006.3, 87],
  [3095.7, -1005.1, 87],
  [3101.2, -1003.7, 87],
  [3105.8, -1002.2, 87],
  [3117.1, -997.6, 86.8],
  [3119.3, -997, 86.7],
  [3121.8, -997.6, 86.6],
  [3129.9, -1000.3, 86.2],
] as const;

export function oldTownFloor(x: number, z: number, previous?: number, portals = crossings) {
  for (const c of portals) {
    const [u, v] = c.local(x, z);
    if (Math.abs(u) > c.length + 1e-6 || Math.abs(v) > c.span + 1e-6) continue;
    const lower = c.lower(u),
      upper = c.upper(v);
    if (Math.abs(u) < c.width && (previous === undefined || Math.abs(previous - upper) < 0.8))
      return upper + (Math.abs(u) > c.carriage ? 0.1 : 0);
    if (Math.abs(v) < c.span - 0.22) return lower + (Math.abs(v) > c.curb ? 0.1 : 0);
  }
  return;
}

// Adjust the shared render and collision edges on decode. The cached files
// retain the original observations. The short boardwalk (OSM 217308015)
// and Castle gate (4301293) have tree/roof returns up to 15 m above the path.
export function prepareOldTown(tile: Tile, id: number) {
  if (id !== terraceCell && id !== bridgeCell) return;
  tile.id = id;
  const boardwalk = (x: number, z: number) => x >= 28683 && x <= 28888 && z >= -9328 && z <= -9251;
  tile.d = tile.d.filter((e) => {
    const [x, z, u, v] = e;
    const mx = (x + u) / 20,
      mz = (z + v) / 20;
    if (id === terraceCell) {
      if (boardwalk(x, z) && boardwalk(u, v)) {
        e[4] = e[5] = 833;
        e[6] = 9;
        (tile.boardwalk ??= []).push(e);
        return false;
      } else if (mx > 2744 && mx < 2759 && mz > -987 && mz < -984) {
        e[4] = Math.round(1112 - (x - 27449) * 0.1);
        e[5] = Math.round(1112 - (u - 27449) * 0.1);
      }
    } else {
      if (
        crossings.some((c) => {
          const [a, b] = c.local(mx, mz);
          return Math.abs(a) < c.carriage && Math.abs(b) < c.span + 4.5;
        })
      )
        return false;
      if (mx > 3139 && mx < 3155 && mz > -955 && mz < -949) {
        e[4] = e[5] = 852; // pedestrian link at the west side of George IV Bridge
      } else if (mx > 3677 && mx < 3683 && mz > -930 && mz < -920) {
        e[4] = e[5] = 749; // short footbridge beside the Pleasance
      } else if (mx > 3365 && mx < 3368 && mz > -1038 && mz < -1032) {
        e[4] = 728;
        e[5] = 736; // Tron Square, continue the adjoining approach
      }
    }
    return true;
  });
  if (id === bridgeCell) {
    // Drop restriction segments running through the centre of Cowgate.
    // Only the affected pieces are omitted. Keep the kerb-aligned ends.
    if (tile.s)
      tile.s = tile.s.flatMap((street) => {
        if (street[0] !== 'double' && street[0] !== 'single') return [street];
        const kept: number[][] = [];
        for (const path of street[4]) {
          let piece: number[] = [];
          for (let i = 2; i < path.length; i += 2) {
            const x = path[i - 2]!,
              z = path[i - 1]!,
              u = path[i]!,
              v = path[i + 1]!;
            const road = streetAt((x + u) / 20, (z + v) / 20);
            if (road && Math.abs(road.offset) < 1.8) {
              piece = [];
              continue;
            }
            if (!piece.length) {
              piece.push(x, z);
              kept.push(piece);
            }
            piece.push(u, v);
          }
        }
        street[4] = kept;
        return kept.length ? [street] : [];
      });
    // Parapets in the original ground layer jump between road levels.
    tile.w = tile.w.filter(
      ([x, z, u, v]) =>
        !crossings.some((c) => {
          const [a, b] = c.local((x + u) / 20, (z + v) / 20);
          return Math.abs(a) < c.width + 3 && Math.abs(b) < c.span + 2;
        }),
    );
  } else {
    // The gate passage begins where two defensive wall segments meet.
    // Trim just the opening rather than overriding all wall collisions.
    for (const e of tile.w) {
      if (e[2] === 27449 && e[3] === -9852) {
        e[2] = 27451;
        e[3] = -9830;
      }
      if (e[0] === 27449 && e[1] === -9852) {
        e[0] = 27448;
        e[1] = -9860;
      }
    }
    // Fill the space between the shop line and the mapped pedestrian street.
    tile.s?.push([
      'plaza',
      'slab',
      0,
      0,
      [
        [
          29920, -9610, 29940, -9700, 30190, -9860, 30510, -10000, 30750, -10060, 31060, -10010,
          31050, -9920, 30750, -9970, 30540, -9900, 30230, -9770, 29990, -9600,
        ],
      ],
    ]);
  }
}

// On blocks shared with the higher streets, a single building datum can
// place the first windows several floors above Cowgate. Sample the street
// frontage independently, leaving the roof and upper entrance untouched.
const cowgate = [
  [3069.7, -898.8, 71.1],
  [3128.4, -927.5, 70.5],
  [3179.3, -943.4, 70],
  [3196.2, -947.9, 69.6],
  [3251.2, -956.7, 68.5],
  [3329.1, -970.3, 66.7],
  [3351.7, -973.9, 66.1],
  [3430.5, -983.6, 64.8],
  [3450, -985.1, 64.4],
  [3486.7, -993.9, 63.8],
  [3522.1, -1002.5, 62.7],
] as const;
function streetAt(x: number, z: number) {
  if (x < 3069 || x > 3523 || z < -1013 || z > -888) return;
  for (let i = 1; i < cowgate.length; i++) {
    const [a, b, y] = cowgate[i - 1]!,
      [u, v, h] = cowgate[i]!;
    if (x < a || x > u) continue;
    const t = (x - a) / (u - a);
    return { offset: z - (b + t * (v - b)), height: y + t * (h - y) };
  }
  return;
}
export function frontage(x: number, z: number, base: number) {
  const road = streetAt(x, z);
  return road && Math.abs(road.offset) < 9 && base > road.height + 2.5 ? road.height : base;
}

function pathEdges() {
  const path: Edge[] = [];
  for (let i = 1; i < terrace.length; i++) {
    const [x, z, y] = terrace[i - 1]!,
      [u, v, h] = terrace[i]!;
    path.push([
      Math.round(x * 10),
      Math.round(z * 10),
      Math.round(u * 10),
      Math.round(v * 10),
      Math.round(y * 10),
      Math.round(h * 10),
      13.5,
    ]);
  }
  return path;
}
export const terraceEdges = pathEdges();
