import type { Tile } from '#city/data.ts';
import { crownOffset } from '#city/crown.ts';

// Match complete ABC ACD rectangles emitted by Batch.quad. Cut roof triangles,
// partial bays and open passages must never acquire a new sill or drainpipe.
export function placements(p: ArrayLike<number>, a: ArrayLike<number>, trees: Tile['t']) {
  const batches = new Map<number, number[]>();
  function add(
    slot: number,
    x: number,
    y: number,
    z: number,
    cos: number,
    w: number,
    h: number,
    d: number,
    sin: number,
  ) {
    const key = (Math.floor(x / 96) + 512) * 8192 + (Math.floor(z / 96) + 512) * 8 + slot;
    let list = batches.get(key);
    if (!list) batches.set(key, (list = []));
    list.push(x, y, z, cos, w, h, d, sin);
  }
  for (let i = 0, j = 0; i + 17 < p.length; i += 9, j += 15) {
    const style = Math.ceil(a[j + 2]!) % 100;
    if (style <= 0 || style > 95) continue;
    const x = p[i]!,
      y = p[i + 1]!,
      z = p[i + 2]!,
      top = p[i + 7]!;
    const left = a[j + 3]!,
      bottom = a[j + 4]!,
      right = a[j + 8]!,
      high = a[j + 14]!;
    if (
      y !== p[i + 4] ||
      top !== p[i + 16] ||
      x !== p[i + 15] ||
      z !== p[i + 17] ||
      p[i + 3] !== p[i + 6] ||
      p[i + 5] !== p[i + 8] ||
      left !== a[j + 28] ||
      right !== a[j + 13] ||
      bottom !== a[j + 9] ||
      high !== a[j + 29]
    )
      continue;
    let valid = true;
    for (let k = 0; k < 3; k++)
      if (p[i + k] !== p[i + k + 9] || p[i + k + 6] !== p[i + k + 12]) valid = false;
    for (let k = 1; k < 6; k++)
      if (a[j + 1] !== a[j + 1 + 5 * k] || a[j + 2] !== a[j + 2 + 5 * k]) valid = false;
    if (
      !valid ||
      left !== a[j + 18] ||
      bottom !== a[j + 19] ||
      right !== a[j + 23] ||
      high !== a[j + 24]
    )
      continue;
    const dx = p[i + 3]! - x,
      dz = p[i + 5]! - z,
      len = Math.hypot(dx, dz),
      du = right - left,
      dv = high - bottom,
      h = top - y;
    if (
      len < 1.25 ||
      len > 128 ||
      du / len < 0.4 ||
      du / len > 2.5 ||
      h < 2.4 ||
      dv / h < 0.5 ||
      dv / h > 2 ||
      high < 2.45
    )
      continue;
    const family = (style > 65 ? style - 65 : style) % 20;
    const stone = [1, 2, 9, 11, 12, 19].includes(family) || style === 65;
    const metal = [4, 8, 10, 16, 17].includes(family);
    const trim = (slot: number, t: number, base: number, width: number, height = 1) =>
      add(slot, x + t * dx, base, z + t * dz, dx / len, width, height, 1, dz / len);
    trim(metal ? 2 : stone ? 0 : 1, 0.5, top, len);
    const floor = y - (bottom * h) / dv,
      rise = top - floor,
      storey = family > 5 ? 3.95 : 3.25;
    const band = floor + ((family >= 11 ? 3.2 : storey) * h) / dv;
    if (stone && rise > 6 && bottom <= 0 && style !== 65 && band < top - 0.6)
      trim(3, 0.5, band, len);
    if (
      len >= 5 &&
      Math.abs(left) < 0.4 &&
      bottom <= 0 &&
      rise >= 3.2 &&
      rise <= 30 &&
      !metal &&
      style < 51
    )
      trim(5, 0.19 / len, floor, 1, rise - 0.12);
    if (
      style > 30 ||
      ![1, 2, 3, 6, 7, 11, 12, 13, 14, 15, 18, 19].includes(family) ||
      left < 0 ||
      right > 256 ||
      high > 100
    )
      continue;
    const pitch = family >= 11 ? 3 : family > 2 ? 3.45 : 2.9,
      width = pitch * (family === 15 || family === 18 ? 0.59 : 0.502);
    const rowHeight = family >= 11 ? 3.2 : storey;
    for (let bay = Math.floor(left / pitch); bay <= right / pitch; bay++) {
      const u = (bay + 0.5) * pitch;
      if (u - width * 0.5 < left || u + width * 0.5 > right) continue;
      for (let row = 0; row <= high / rowHeight; row++) {
        const low = (row + 0.237) * rowHeight;
        if (
          (row === 0 && style < 20 && bay % 5 === 1) ||
          low < bottom + 0.19 ||
          low + 0.57 * rowHeight > high
        )
          continue;
        trim(4, (u - left) / du, floor + (low * h) / dv, (width * len) / du);
      }
    }
  }
  for (const tree of trees) {
    const [x, z, y, h, r, , , form, , aspect = 10] = tree;
    if (!aspect || h <= 0 || r <= 0) continue;
    const [dx, dz] = crownOffset(tree);
    // Offset crowns follow the measured lean. Rotate the sprays without
    // stretching individual leaves or shifting the root of the trunk.
    add(
      form === 2 ? 7 : 6,
      x / 10,
      y / 10,
      z / 10,
      dx / 10,
      (r * aspect) / 100,
      form === 2 ? -h / 10 : h / 10,
      r / aspect,
      dz / 10,
    );
  }
  const groups = [];
  const data = new Float32Array([...batches.values()].reduce((s, b) => s + b.length, 0));
  let offset = 0;
  for (const [key, items] of batches) {
    const x = (Math.floor(key / 8192) - 511.5) * 96,
      z = (Math.floor((key % 8192) / 8) - 511.5) * 96;
    groups.push({ slot: key % 8, x, z, first: offset / 8, count: items.length / 8 });
    data.set(items, offset);
    offset += items.length;
  }
  return { groups, data };
}

// One crossed cluster for each tree type. The shader unfolds each inclined
// spray into a world-space square after applying its tree's scale.
export function crown(pine: boolean) {
  const vertices: number[] = [];
  // Tapered forks join the lower foliage to the original trunk. The UV
  // marker separates the solid branches from the textured spray corners.
  if (!pine)
    for (let i = 0; i < 5; i++) {
      const theta = i * 2.3999631,
        x = Math.cos(theta),
        z = Math.sin(theta);
      const y = 0.12 + 0.021 * i;
      for (const [u, v] of [
        [0.042, 0],
        [0, 0.042],
      ] as const) {
        const a = [-u, y, -v],
          b = [u, y, v];
        const c = [x * 0.34 + u * 0.56, 0.31, z * 0.34 + v * 0.56],
          d = [x * 0.34 - u * 0.56, 0.31, z * 0.34 - v * 0.56];
        const tip = [x * 0.78, 0.46 + 0.07 * z, z * 0.78];
        for (const q of [a, b, c, a, c, d, d, c, tip]) vertices.push(...q, 0, 2, 0);
      }
    }
  for (let i = 0; i < 18; i++) {
    const a = i * 2.3999631,
      j = Math.sin(a * 4.31);
    let [d, h, r, s] =
      i < 3
        ? ([0.09, 0.13 * j, 0.8, 0.22 * j] as const)
        : i < 10
          ? ([0.6, -0.23 + 0.17 * j, 0.55, -0.34 + 0.3 * j] as const)
          : i < 16
            ? ([0.49, 0.34 + 0.14 * j, 0.52, 0.48 + 0.3 * j] as const)
            : i === 16
              ? ([0.09, 0.6, 0.5, 0.93] as const)
              : ([0.13, -0.49, 0.55, -1.3] as const);
    const taper = pine ? 0.87 - 0.64 * h : 1;
    if (!pine && h < -0.13) {
      h -= 0.13;
      d *= 1.12;
    }
    if (!pine && h > 0.55) h += 0.12;
    r *= taper * (1 + 0.105 * j);
    for (const k of [0, 1, 2, 0, 2, 3])
      vertices.push(
        Math.cos(a) * d * taper,
        h,
        Math.sin(a) * d * taper,
        0,
        k === 1 || k === 2 ? r : -r,
        k < 2 ? -4 - s : 4 + s,
      );
  }
  return new Float32Array(vertices);
}
