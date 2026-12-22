// Centre lines between paired OSM carriageways or tracks. Distances are
// metres from the southern abutment, elevations are approximate metres OD.
function axis(
  e: number,
  n: number,
  endE: number,
  endN: number,
  width: number,
  profile: [number, number][],
) {
  const length = Math.hypot(endE - e, endN - n),
    dx = (endE - e) / length,
    dz = (n - endN) / length;
  const x = e - 322500,
    z = 672500 - n;
  function height(s: number) {
    const i = profile.findIndex(([station]) => station >= s);
    if (i <= 0) return profile[i === 0 ? 0 : profile.length - 1]![1];
    const a = profile[i - 1]!,
      b = profile[i]!;
    return a[1] + ((s - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
  }
  return {
    length,
    dx,
    dz,
    width,
    height,
    along: (u: number, v: number) => (u - x) * dx + (v - z) * dz,
    across: (u: number, v: number) => (v - z) * dx - (u - x) * dz,
    point: (s: number, t: number, y = height(s)): [number, number, number] => [
      x + s * dx - t * dz,
      y,
      z + s * dz + t * dx,
    ],
  };
}

export const motorway = axis(311456, 678514, 312402, 681017, 40, [
  [0, 40],
  [460, 46],
  [930, 55],
  [1250, 61],
  [1580, 63],
  [1850, 61],
  [2230, 54],
  [2676, 43],
]);
export const road = axis(312469, 678244, 312591, 680786, 33, [
  [0, 37],
  [200, 39],
  [865, 58],
  [1150, 62],
  [1370, 63],
  [1570, 62],
  [1871, 58],
  [2545, 42],
]);
export const rail = axis(313800.5, 678250.5, 313234, 680545.5, 10, [
  [0, 50.5],
  [90, 51],
  [2250, 51],
  [2364, 49],
]);
export type Axis = typeof rail;
export const crossings = [motorway, road, rail];

export function crossingAt(x: number, z: number, margin = 0) {
  if (x > -8550 || x < -11100 || z > -5700) return;
  return crossings.find((a) => {
    const s = a.along(x, z);
    return s >= 0 && s <= a.length && Math.abs(a.across(x, z)) <= a.width / 2 + margin;
  });
}

export function roadFloor(x: number, z: number, last?: number) {
  const bridge = crossingAt(x, z, -0.4);
  if (bridge !== road) return;
  const y = road.height(road.along(x, z));
  return last === undefined || Math.abs(y - last) < 0.8 ? y : undefined;
}
