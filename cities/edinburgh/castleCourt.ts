import { type Batch, type V, weatheredStoneStyle as masonryStyle } from '../../shared/geometry.ts';

const granite = 0x978473,
  ashlar = 0xb39d83,
  limestone = 0xd6c3a6,
  shadow = 0x584c42,
  glass = 0x35383c,
  slate = 0x54575e;

// Measured from the left end of a mapped frontage. h is an absolute
// survey height, d is positive outside. Flat reveals keep bays inexpensive.
function front(m: Batch, x: number, z: number, angle: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const p = (u: number, h: number, d = 0): V => [x + c * u - s * d, h, z + s * u + c * d];
  function block(
    u: number,
    h: number,
    d: number,
    w: number,
    rise: number,
    depth: number,
    color = granite,
  ) {
    const [a, b, f] = p(u, h, d);
    m.box(a, b, f, w, rise, depth, color, angle, masonryStyle);
  }
  function panel(u: number, h: number, w: number, rise: number, color: number, d = 0.05) {
    const a = u - w / 2,
      b = u + w / 2;
    m.quad(p(a, h, d), p(b, h, d), p(b, h + rise, d), p(a, h + rise, d), color);
  }
  function window(u: number, h: number, w: number, rise: number, d = 0, trim = limestone) {
    panel(u, h - 0.18, w + 0.4, rise + 0.39, trim, d + 0.05);
    panel(u, h, w, rise, glass, d + 0.11);
    panel(u, h, 0.11, rise, trim, d + 0.15);
    panel(u, h + rise * 0.61, w, 0.12, trim, d + 0.16);
    panel(u, h - 0.31, w + 0.51, 0.14, shadow, d + 0.2);
  }
  function chimney(u: number, h: number, d: number) {
    block(u, h, d, 1.52, 3.42, 1.24, granite);
    block(u, h + 3.32, d, 1.84, 0.32, 1.54, limestone);
    block(u, h + 3.64, d, 1.5, 0.26, 1.2, shadow);
  }
  // A short ridge inset produces hipped ends. Zero gives a full gable.
  function range(
    w: number,
    depth: number,
    base: number,
    eave: number,
    rise: number,
    hip: number,
    color: number,
  ) {
    block(w / 2, base, -depth / 2, w, eave - base, depth, color);
    const a = p(hip, eave + rise, -depth / 2),
      b = p(w - hip, eave + rise, -depth / 2);
    for (const d of [0, -depth]) {
      m.quad(p(0, eave, d), p(w, eave, d), b, a, slate);
      block(w / 2, eave - 0.44, d, w + 0.42, 0.24, 0.54, shadow);
      block(w / 2, eave - 0.2, d, w + 0.54, 0.24, 0.66, limestone);
    }
    for (const u of [0, w])
      m.tri(
        p(u, eave, 0),
        p(u, eave, -depth),
        u ? b : a,
        hip ? slate : color,
        hip ? 0 : masonryStyle,
      );
    block(w / 2, eave + rise - 0.1, -depth / 2, w - hip * 2, 0.23, 0.31, 0x99948a);
  }
  return { block, p, panel, window, range, chimney };
}

function barracks(m: Batch, detail: boolean) {
  m.anchor = 115;
  const angle = 0.91;
  const f = front(m, 2554.4, -975, angle);
  f.range(64.5, 19.4, 104, 136.6, 4.2, 6, 0xb59c85);
  const end = f.p(64.5, 0, -19.4);
  const back = front(m, end[0], end[2], angle + Math.PI);
  // Four projecting stacks on the south-west face.
  for (const u of [7.7, 15.4, 49.1, 56.8]) {
    f.block(u, 108, 0.71, 2.45, 28.8, 1.55, granite);
    f.block(u, 136.8, 0.42, 2.61, 0.41, 2.33, limestone);
    f.chimney(u, 136.9, 0.14);
  }
  for (const face of [f, back]) {
    face.block(32.25, 118.6, 0, 64.8, 0.48, 0.64, limestone);
    face.block(32.25, 131.9, 0, 64.8, 0.3, 0.41, limestone);
    for (const u of [0.45, 64.05]) face.block(u, 112, 0, 1.05, 24.1, 0.57, 0xceb695);
    for (let i = 0; i < 17; i++) {
      const u = 2.25 + i * 3.75;
      if (face === f && [1, 4, 12, 15].includes(i)) continue;
      if (detail)
        for (const h of [115.5, 119.9, 124.3, 128.7, 133.1]) face.window(u, h, 1.27, 2.22);
      if (i % 2) {
        face.block(u, 136.5, -1.5, 1.86, 1.77, 2.6, ashlar);
        face.block(u, 138.27, -1.5, 2.29, 0.27, 2.97, slate);
        face.panel(u, 136.8, 1.12, 1.24, glass, -0.13);
      }
    }
  }
  for (const u of [9, 20.5, 32.25, 44, 55.5]) f.chimney(u, 139.4, -9.7);
  const [sx, , sz] = f.p(64.5, 0);
  const side = front(m, sx, sz, angle - Math.PI / 2);
  const [ox, , oz] = back.p(64.5, 0);
  const other = front(m, ox, oz, angle + Math.PI / 2);
  for (const face of [side, other]) {
    face.block(9.7, 118.6, 0, 19.6, 0.48, 0.64, limestone);
    if (detail)
      for (const h of [115.5, 119.9, 124.3, 128.7, 133.1])
        for (const u of [2.7, 6.2, 9.7, 13.2, 16.7]) face.window(u, h, 1.27, 2.22);
  }
  const low = front(m, 2538.6, -968.4, 0.905);
  low.range(44.2, 7.6, 98, 115.3, 2.5, 2, granite);
  for (const u of [9, 21, 35]) low.chimney(u, 115.7, -3.8);
}

function crownSquare(m: Batch, detail: boolean) {
  m.anchor = 131;
  const hall = front(m, 2661.9, -916.6, -0.039);
  hall.range(26.2, 12.55, 98, 139.1, 5.45, 0, 0xb19c82);
  const inner = front(m, 2687.59, -930.16, Math.PI - 0.039);
  for (const face of [hall, inner]) {
    for (const u of [3.42, 9.85, 16.35, 22.78]) {
      face.window(u, 132.2, 2.32, 5.54, 0, ashlar);
      if (detail) {
        for (const k of [-0.58, 0.58]) face.panel(u + k, 132.2, 0.11, 5.54, ashlar, 0.18);
        face.panel(u, 133.85, 2.32, 0.14, ashlar, 0.2);
      }
    }
    for (const u of [0.32, 6.65, 13.1, 19.55, 25.88]) {
      face.block(u, 130.8, 0.12, 0.54, 8.71, 0.61, ashlar);
      face.block(u, 139.51, 0.12, 0.75, 0.39, 0.85, limestone);
    }
  }
  for (const u of [0.42, 25.78]) hall.chimney(u, 142.1, -6.28);
  // Queen Anne building, hipped return facing the south rampart.
  const queen = front(m, 2645.1, -916, -0.085);
  queen.range(16.76, 35.74, 98, 138.3, 4.5, 6.2, ashlar);
  const east = front(m, 2661.8, -917.42, -Math.PI / 2 - 0.085);
  for (const u of [2.9, 6.52, 10.16, 13.8]) {
    if (detail) for (const h of [125.9, 130.18, 134.79]) queen.window(u, h, 1.46, 2.54);
    if (detail) for (const h of [132.3, 135.7]) east.window(u + 15, h, 1.42, 2.13);
  }
  for (const d of [-6, -16, -29]) queen.chimney(8.4, 141.1, d);
  // The palace frame here runs south along the east wall, so the west
  // corner is at positive depth (the opposite sign to castleMesh.facade).
  const palace = front(m, 2710, -937, Math.PI / 2 - 0.105);
  const [x, , z] = palace.p(18.9, 0, 21.3);
  const south = front(m, x, z, -0.105);
  for (const h of [123.1, 132.29, 141.95]) south.block(10.65, h, 0, 21.6, 0.33, 0.64, ashlar);
  for (const u of [1.02, 10.65, 20.28]) {
    south.block(u, 104, 0.17, 1.68, 39.16, 1.22, granite);
    south.block(u, 142.91, 0.17, 2.18, 0.46, 1.62, limestone);
    south.chimney(u, 143.2, 0.05);
  }
  for (const u of [5.325, 15.975]) {
    south.panel(u, 143.1, 0.74, 1.34, glass);
    for (const h of [120, 125, 129, 134.4, 138.84]) {
      if (detail) for (const s of [-1, 1]) south.window(u + s * 1.89, h, 1.28, 2.11);
    }
    for (let k = 0; k < 6; k++) {
      for (const sign of [-1, 1])
        south.block(u + sign * (k + 0.5) * 0.88, 145.39 - k * 0.51, 0, 0.89, 0.91, 0.61, ashlar);
    }
  }
}

function memorial(m: Batch, detail: boolean) {
  m.anchor = 132;
  const f = front(m, 2655.18, -961.32, -0.115);
  f.range(36.6, 7.94, 126, 141, 4.7, 0, granite);
  if (detail) {
    const [bx, , bz] = f.p(36.6, 0, -7.94);
    const rear = front(m, bx, bz, Math.PI - 0.115);
    for (const u of [1.9, 5.3, 8.7, 12.1, 24.5, 27.9, 31.3, 34.7]) {
      rear.window(u, 133.4, 1.35, 5.57, 0, ashlar);
      rear.block(u - 1.62, 130, 0, 0.61, 11.34, 0.92, ashlar);
    }
    const [wx, , wz] = f.p(0, 0, -7.94);
    const [ex, , ez] = f.p(36.6, 0);
    for (const end of [
      front(m, wx, wz, Math.PI / 2 - 0.115),
      front(m, ex, ez, -Math.PI / 2 - 0.115),
    ]) {
      for (const u of [2.1, 3.97, 5.84])
        end.window(u, 133.6, 1.13, u === 3.97 ? 8 : 6.28, 0, ashlar);
      for (const u of [0.44, 7.5]) end.block(u, 129.6, 0.04, 0.78, 12.2, 0.92, ashlar);
    }
  }
  for (const u of [4.4, 32.2]) {
    f.block(u, 127, 2.48, 8.8, 14.7, 5.46, granite);
    f.block(u, 141.7, 2.48, 9.1, 0.48, 5.74, ashlar);
    f.block(u, 142.18, 2.48, 8.13, 0.17, 4.82, slate);
    if (detail)
      for (const dx of [-2.51, 0, 2.51]) f.window(u + dx, 133.5, 1.31, 5.52, 5.21, ashlar);
  }
  f.block(18.3, 128, 2.07, 6.6, 17.4, 4.5, ashlar);
  f.block(18.3, 145.4, 2.07, 6.95, 0.47, 4.87, limestone);
  f.panel(18.3, 131.6, 3.11, 4.72, shadow, 4.39);
  f.panel(18.3, 137, 2.13, 5.92, granite, 4.39);
  for (const u of [10.3, 13.51, 23.09, 26.3]) f.window(u, 133.53, 1.49, 5.3, 0, ashlar);
  for (const u of [0.3, 8.48, 15.22, 21.38, 28.12, 36.3]) {
    const d = u < 9 || u > 28 ? 5.2 : 4.3;
    f.block(u, 130, d, 0.82, 12.81, 0.89, ashlar);
    f.block(u, 142.81, d, 1.05, 0.43, 1.13, limestone);
  }
  // The memorial's roof lantern stands above the ridge at the crossing.
  m.tower(2673, 143, -972.5, 1.58, 1.58, 4.83, granite, 8);
  m.tower(2673, 147.83, -972.5, 1.82, 0.43, 2.55, slate, 8);
  m.tower(2673, 150.38, -972.5, 0.31, 0.08, 3.5, limestone, 6);
  const [x, , z] = f.p(18.3, 0, -13.42);
  f.block(18.3, 128, -10.42, 8.58, 13.64, 5.8, granite);
  m.tower(x, 128, z, 4.63, 4.63, 13.64, granite, 10);
  m.tower(x, 141.64, z, 4.95, 1.12, 3.66, slate, 10);
  for (let i = 0; i <= 5; i++) {
    const a = (Math.PI * i) / 5;
    const pier = front(m, x - 4.47 * Math.cos(a), z - 4.47 * Math.sin(a), Math.PI / 2 + a);
    pier.block(0, 130, 0, 0.96, 12.63, 1.47, ashlar);
    if (i < 5) {
      const axis = a + Math.PI / 10;
      const radius = 4.63 * Math.cos(Math.PI / 10);
      const bay = front(
        m,
        x - radius * Math.cos(axis),
        z - radius * Math.sin(axis),
        Math.PI / 2 + axis,
      );
      bay.window(0, 133.72, 1.27, 5.75, 0, ashlar);
    }
  }
}
export function castleCourt(m: Batch, detail: boolean) {
  barracks(m, detail);
  crownSquare(m, detail);
  memorial(m, detail);
  ramparts(m, detail);
  standard(m);
}

// Outer face of the battered curtain, going clockwise from the west.
// Stepped crests link the lower barracks yard to Crown Square. Embed the
// foot in the cliff, with the ledge and coping running through the corners.
function ramparts(m: Batch, detail: boolean) {
  const chain: [number, number, number][] = [
    [2528, -1040, 116],
    [2526, -1009, 116.6],
    [2521, -1009, 116.6],
    [2522, -988, 116.6],
    [2536, -969, 116.6],
    [2533, -965, 116.6],
    [2564, -929, 116.6],
    [2571, -931, 116.6],
    [2577, -925, 116.6],
    [2576, -918, 116.6],
    [2584, -916, 116.6],
    [2586, -920, 116.6],
    [2595, -916, 116.6],
    [2606, -918, 118],
    [2615, -922, 123],
    [2621, -921, 123],
    [2623, -918, 123],
    [2632, -919, 123],
    [2644, -913, 127],
    [2656, -912, 128],
    [2663, -914, 128],
    [2688, -915, 128],
    [2699, -914, 125],
    [2713, -915, 122],
    [2713, -945, 122],
    [2722, -947, 115],
    [2740, -944, 114],
    [2765, -950, 114],
    [2763, -955, 114],
  ];
  // Share the corner bisector between adjoining sections, including
  // the top and the inward return. No cracks at the bastion corners.
  function point(i: number, level: number, d: number): V {
    const [x, z] = chain[i]!,
      [ax, az] = chain[Math.max(0, i - 1)]!,
      [bx, bz] = chain[Math.min(chain.length - 1, i + 1)]!;
    const t = Math.atan2(bz - az, bx - ax);
    return [x - Math.sin(t) * d, level, z + Math.cos(t) * d];
  }
  for (let i = 1; i < chain.length; i++) {
    const [x, z, y] = chain[i - 1]!,
      [u, v, h] = chain[i]!;
    const w = Math.hypot(u - x, v - z);
    const f = front(m, x, z, Math.atan2(v - z, u - x));
    m.anchor = y;
    const strip = (a: number, b: number, d: number, e: number, color: number) => {
      m.quad(
        point(i - 1, y + a, d),
        point(i, h + a, d),
        point(i, h + b, e),
        point(i - 1, y + b, e),
        color,
        masonryStyle,
      );
    };
    strip(-31, -2, 2.6, 0, granite);
    strip(-2, -1.67, 0.12, 0.12, shadow);
    strip(-1.67, 0, 0, 0, ashlar);
    strip(0, 0.26, 0.15, 0.15, limestone);
    strip(0.26, 0.26, 0.15, -1.37, limestone);
    strip(0.26, -4, -1.37, -1.37, granite);
    strip(-1.67, -1.67, -1.37, -6, 0x968a7a);
    strip(-1.67, -21, -6, -6, granite);
    strip(-2.43, -2.16, 0.14, 0.14, 0xb6a180);
    strip(-7.23, -6.93, 0.57, 0.57, 0x796755);
    if (detail) {
      const n = Math.round(w / 4.3);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        f.panel(w * t, y + (h - y) * t - 1.43, 0.46, 0.85, shadow);
        if (i < 12) f.panel(w * t, y - 5.5, 0.49, 1.16, shadow, 0.38);
        if (y > 120) f.panel(w * t, y + (h - y) * t - 5.3, 0.68, 1.58, glass, 0.41);
      }
    }
    if ([4, 7, 10, 14, 16, 18, 20, 23, 26, 27].includes(i)) {
      f.block(w, h - 12, -0.45, 1.97, 12.39, 2.85, ashlar);
      f.block(w, h + 0.38, -0.45, 2.32, 0.32, 3.14, limestone);
    }
  }
}

// Mast peak at 163.25 m in the surface grid. The Union flag is a static
// suggestion of the view from Heriot's, with the folds built into its mesh.
function standard(m: Batch) {
  m.anchor = 131;
  m.tower(2692.5, 145, -945, 0.19, 0.105, 18.25, 0xe3dfcf, 7);
  const p = (u: number, h: number, d = 0): V => [
    2692.5 + u,
    162.7 + h - 0.08 * u,
    -945 + 0.32 * Math.sin(u * 1.9) + d,
  ];
  for (let i = 0; i < 6; i++) {
    const a = i * 0.86,
      b = a + 0.86;
    function stripe(h: number, k: number, r: number, d: number, color: number) {
      m.quad(p(a, h, d), p(b, k, d), p(b, k - r, d), p(a, h - r, d), color);
    }
    stripe(0, 0, 2.58, 0, 0x203669);
    for (const s of [-1, 1]) {
      for (const diagonal of [-1, 1]) {
        const y = -1.29 + diagonal * (a - 2.58) * 0.427,
          z = -1.29 + diagonal * (b - 2.58) * 0.427;
        stripe(y + 0.18, z + 0.18, 0.36, s * 0.02, 0xf5efe2);
        stripe(y + 0.06, z + 0.06, 0.12, s * 0.04, 0xb42f3c);
      }
      stripe(-0.86, -0.86, 0.86, s * 0.06, 0xf5efe2);
      stripe(-1.04, -1.04, 0.5, s * 0.1, 0xb42f3c);
    }
  }
  for (const s of [-1, 1]) {
    for (const [r, d, color] of [
      [0.43, 0.08, 0xf5efe2],
      [0.25, 0.12, 0xb42f3c],
    ] as const)
      for (const side of [-1, 1])
        m.quad(
          p(2.58, 0, s * d),
          p(2.58 + side * r, 0, s * d),
          p(2.58 + side * r, -2.58, s * d),
          p(2.58, -2.58, s * d),
          color,
        );
  }
}
