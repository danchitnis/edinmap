// Local coordinates in metres, angle from east towards south. Keep visual
// detail, collision and road paint on the same set of stops and parking bays.
import { Batch, type V } from '../../../shared/geometry.ts';
import { letters } from './architecture.ts';
import { local } from './frame.ts';

export type Pose = [number, number, number, number];
const navy = 0x183659,
  blue = 0x166899,
  gold = 0xffc544,
  glass = 0x294253,
  white = 0xf5f4eb,
  steel = 0x88969b;
const stops: [...Pose, string][] = [
  [-7411.2, 29.88, -1096.4, 0.5, 'A'],
  [-7448.7, 29.89, -1117.85, 0.52, 'B'],
  [-7463.7, 29.84, -1126.4, 0.52, 'C'],
  [-7531.6, 29.8, -1158.1, 0, 'D'],
  [-7572.4, 29.66, -1135.5, -0.524, 'E'],
  [-7590.8, 29.79, -1125, -0.524, 'F'],
  [-7608.8, 29.69, -1114.4, -0.524, 'G'],
  [-7622.5, 29.91, -1107, -0.524, 'H'],
  [-7371, 29.76, -1020.6, 1.18, 'BUS'],
  [-7358, 30.04, -989, 1.18, 'BUS'],
];
const buses: Pose[] = [
  [-7411, 29.67, -1091.4, 0.5],
  [-7450, 29.68, -1113, 0.53],
  [-7590, 29.53, -1122.4, -0.524],
];
const taxis: Pose[] = [
  [-7327, 30.89, -1082, -1.92],
  [-7324.4, 30.75, -1074.7, -1.92],
  [-7321.8, 30.63, -1067.4, -1.92],
  [-7316.6, 30.44, -1052.8, -1.92],
  [-7303.9, 30.69, -1016, -1.97],
];
const signs: [...Pose, string, number][] = [
  [-7329, 30.88, -1084, 1.22, 'TAXI', gold],
  [-7315, 30.37, -1044, -0.35, 'TAXI', gold],
  [-7294, 30.71, -992, -0.44, 'TAXI', gold],
  [-7282, 30.55, -971, -0.56, 'TAXI', gold],
  [-7390, 29.84, -1068, -1.02, 'BUS', blue],
  [-7558, 29.62, -997, 0.04, 'P', blue],
  [-7476, 30, -998, 0.04, 'P', blue],
  [-7427, 30, -996, 0.52, 'P', blue],
];
// Survey grade along each island, sampled every 20 metres.
const rows = [
  [-7556, 29.66, 30.25, 30.8, 31.46, 31.9],
  [-7540, 29.56, 30.28, 30.72, 31.48, 31.81],
  [-7524, 29.65, 30.23, 30.8, 31.41, 31.64],
  [-7508, 29.83, 30.28, 30.78, 31.44, 31.54],
  [-7492, 29.93, 30.44, 30.86, 31.31, 31.42],
  [-7477, 30.07, 30.47, 30.81, 31.12, 31.16],
  [-7462, 30.1, 30.49, 30.72, 30.88, 31.02],
] as const;
const colours = [0x394956, 0xaeb4b9, 0x8e3735, 0xdad9d1, 0x214474, 0x323435, 0x6b7d83];
const cars: [...Pose, number][] = [];
for (const [i, [x, ...grade]] of rows.entries())
  for (let j = 0; j < 30; j++) {
    const seed = 17 * i + j * 13 + i * j;
    if ((seed * 7 + j * j) % 11 < 5) continue;
    const distance = (j + 0.5) * 2.65,
      k = Math.floor(distance / 20);
    const y = grade[k]! + (grade[k + 1]! - grade[k]!) * (distance / 20 - k);
    cars.push([x, y, -990 + distance, seed % 2 ? 0 : Math.PI, colours[seed % 7]!]);
  }

function wheel(m: Batch, f: ReturnType<typeof local>, u: number, v: number, r: number) {
  const { p } = f;
  const point = (i: number, k: number) =>
    p(u + k * Math.cos((i * Math.PI) / 6), r - 0.06 + k * Math.sin((i * Math.PI) / 6), v);
  for (let i = 0; i < 12; i++) {
    m.quad(point(i, r), point(i + 1, r), point(i + 1, r * 0.52), point(i, r * 0.52), 0x202329);
    m.tri(point(i, r * 0.52), point(i + 1, r * 0.52), point(0, 0), steel);
  }
}

function vehicle(
  m: Batch,
  pose: Pose,
  paint: number,
  kind: 'bus' | 'taxi' | 'car',
  detail: boolean,
) {
  const f = local(m, ...pose),
    { p, box } = f;
  const bus = kind === 'bus',
    cab = kind === 'taxi';
  const a = bus ? 5.95 : cab ? 2.35 : 2.11,
    b = bus ? 1.26 : 0.91,
    h = bus ? 3.24 : cab ? 1.82 : 1.5;
  box(0, 0.16, 0, 2 * a, 0.81, 2 * b, paint);
  box(0, 0.09, 0, 2 * a - 0.28, 0.23, 2 * b - 0.12, 0x292e33);
  if (bus) {
    box(0, 0.97, 0, 2 * a, 2.1, 2 * b, glass);
    box(0, 3.07, 0, 2 * a, 0.17, 2 * b, white);
    box(-2, 3.24, 0, 3.8, 0.22, 1.85, steel);
    box(0, 1.09, 0, 2 * a + 0.01, 0.23, 2 * b + 0.04, gold);
    box(0, 2.57, 0, 2 * a + 0.04, 0.5, 2 * b + 0.02, 0x15212a);
    for (let u = -5.84; u < 5.9; u += 1.46) box(u, 1.3, 0, 0.072, 1.3, 2 * b + 0.06, 0x111b26);
    for (const u of [4.15, 4.8]) {
      box(u, 0.18, -b, 0.62, 2.4, 0.09, 0x151e27);
      box(u, 0.4, -b - 0.05, 0.5, 2, 0.03, 0x395560);
    }
    for (const s of [-1, 1]) {
      const face = local(m, ...(pose.slice(0, 3) as V), pose[3] + (s === 1 ? 0 : Math.PI));
      letters(m, face, 'EDINBURGH', 0, 0.45, b + 0.04, 0.44, white);
    }
    for (const s of [-1, 1]) {
      f.bar([a - 0.4, 2.52, s * b], [a + 0.3, 2.39, s * (b + 0.27)], 0.053, navy);
      box(a + 0.31, 2.02, s * (b + 0.27), 0.12, 0.46, 0.21, navy);
      f.bar([a + 0.04, 1.34, s * 0.17], [a + 0.04, 1.52, s * 1.06], 0.026, 0x121821);
      box(a + 0.035, 0.59, s * 0.68, 0.03, 0.17, 0.145, gold);
    }
    box(a + 0.025, 0.32, 0, 0.035, 0.13, 0.55, white);
    for (let j = 0; j < 3; j++) box(a + 0.033, 0.53 + 0.11 * j, 0, 0.045, 0.045, 0.94, navy);
    const front = local(m, ...(pose.slice(0, 3) as V), pose[3] - Math.PI / 2);
    letters(m, front, 'CITY', 0, 2.66, a + 0.03, 0.32, gold);
  } else {
    const top = cab ? 1.59 : 1.13;
    for (const s of [-1, 1]) {
      m.quad(
        p(-1.94, 0.97, s * b),
        p(1.65, 0.97, s * b),
        p(top - 0.22, h - 0.1, s * 0.78),
        p(-top, h - 0.1, s * 0.78),
        glass,
      );
      const bottom = s === 1 ? 1.65 : -1.94,
        end = s === 1 ? top - 0.22 : -top;
      m.quad(
        p(bottom, 0.97, b),
        p(bottom, 0.97, -b),
        p(end, h - 0.1, -0.78),
        p(end, h - 0.1, 0.78),
        glass,
      );
      if (detail) f.bar([-0.12, 0.97, s * b], [-0.12, h - 0.1, s * 0.78], 0.065, paint);
    }
    box(-0.11, h - 0.1, 0, 2 * top - 0.18, 0.11, 1.59, paint);
    if (cab) {
      box(0.53, h, 0, 0.36, 0.2, 0.77, gold);
      box(a, 0.39, 0, 0.04, 0.51, 0.86, steel);
      for (let j = -3; j <= 3; j++) box(a + 0.03, 0.42, j * 0.102, 0.03, 0.43, 0.055, 0x1c2329);
    }
  }
  for (const s of [-1, 1]) {
    for (const u of [-a * 0.64, a * 0.64]) {
      const r = bus ? 0.51 : 0.34;
      if (detail || bus || cab) wheel(m, f, u, s * (b + 0.03), r);
    }
    box(a, 0.53, s * (b - 0.25), 0.06, 0.16, 0.38, white);
    box(-a, 0.46, s * (b - 0.21), 0.04, 0.28, 0.25, 0xc22e28);
  }
  box(-a, 0.41, 0, 0.04, 0.15, 0.56, gold);
}

export function forecourt(m: Batch, id: number, detail: boolean) {
  const west = id === 407;
  const here = (x: number) => (west ? x < -7500 : x >= -7500);
  for (const [x, y, z, t, label] of stops) {
    if (!here(x)) continue;
    m.anchor = y;
    const f = local(m, x, y, z, t);
    for (const u of [-3.4, 0, 3.4]) f.box(u, -0.32, -0.65, 0.14, 3.31, 0.16, steel);
    f.box(0, 0.22, -0.71, 6.8, 0.15, 0.11, navy);
    f.box(0, 0.98, -0.71, 6.8, 0.07, 0.11, steel);
    f.box(0, 0.41, -0.26, 4.61, 0.12, 0.46, 0xb28a58);
    for (const u of [-1.85, 1.85]) f.box(u, -0.23, -0.26, 0.13, 0.65, 0.4, steel);
    f.box(0, 2.84, 0, 7.32, 0.18, 2.22, white);
    f.box(0, 2.56, 1.05, 7.32, 0.47, 0.21, navy);
    f.box(-2.77, 2.48, 1.18, 1.07, 0.72, 0.08, gold);
    letters(m, f, label, -2.77, 2.61, 1.24, label.length === 1 ? 0.47 : 0.33, navy);
    letters(m, f, 'BUSES', 0, 2.63, 1.18, 0.3, white);
    f.box(2.75, 0.72, -0.61, 0.81, 1.55, 0.13, blue);
    for (let i = 0; i < 8; i++) f.box(2.75, 0.87 + i * 0.14, -0.53, 0.62, 0.047, 0.05, white);
  }
  for (const [x, y, z, t, label, col] of signs) {
    if (!here(x)) continue;
    m.anchor = y;
    const f = local(m, x, y, z, t);
    f.shaft(0, -0.4, 0, 0.078, 0.078, 3.31, steel, 6);
    f.box(0, 2.32, 0, 2.29, 1.16, 0.165, col);
    letters(
      m,
      f,
      label,
      0,
      label === 'P' ? 2.51 : 2.64,
      0.092,
      label === 'P' ? 0.8 : 0.54,
      col === gold ? navy : white,
    );
  }
  for (const [i, pose] of buses.entries())
    if (here(pose[0])) {
      m.anchor = pose[1];
      vehicle(m, pose, i === 1 ? 0x157577 : blue, 'bus', detail);
    }
  if (!west) {
    for (const pose of taxis) {
      m.anchor = pose[1];
      vehicle(m, pose, 0x202932, 'taxi', detail);
    }
    // Open-sided taxi rank on the east side of the plaza.
    m.anchor = 30.68;
    const f = local(m, -7320.5, m.anchor, -1064, 1.222);
    for (const s of [-1, 1]) {
      for (let i = -20; i <= 20; i += 5) f.box(i, -0.8, s * 5.6, 0.23, 4.55, 0.23, steel);
      f.box(0, 3.35, s * 5.6, 42, 0.47, 0.27, navy);
      f.box(0, 3.75, s * 5.6, 42, 0.11, 0.31, gold);
    }
    const end = local(m, ...f.p(21, 0, 0), 1.222 - Math.PI / 2);
    end.box(0, 3, 0, 11.78, 0.98, 0.19, navy);
    end.box(0, 3, 0, 11.78, 0.075, 0.24, gold);
    letters(m, end, 'TAXI PICK UP', 0, 3.23, 0.12, 0.56, gold);
    f.box(0, 3.8, 0, 42, 0.15, 11.78, 0xc1cccf);
    for (let i = -20; i <= 20; i += 4) f.box(i, 3.95, 0, 0.16, 0.09, 11.78, white);
    letters(m, f, 'TAXIS', 0, 3.41, 5.75, 0.3, white);
    // Car park roof and its edge are 44.8 m above datum in this edition.
    const roof = local(m, -7539.1, 44.8, -1069.4, 0.521);
    m.anchor = 44.8;
    for (const v of [-6, -20, -26, -40, -46, -58]) {
      for (let i = 0; i <= 39; i++) {
        const u = 9 + i * 2.73;
        roof.box(u, 0.015, v, 0.125, 0.024, 5.2, white);
        if (i === 39 || (i * i + v * 3 + i * v) % 7 === 0 || (i - v) % 3 === 0) continue;
        vehicle(m, [...roof.p(u + 1.365, 0.03, v), 2.092], colours[(i - v) % 7]!, 'car', false);
      }
    }
    for (const u of [16, 76, 110]) {
      const f = local(m, ...roof.p(u, -12, 0.24), 0.521);
      f.box(0, 0, 0, 2.7, 2.7, 0.18, blue);
      letters(m, f, 'P', 0, 0.39, 0.11, 1.9, white);
    }
  }
  for (const [x, y, z, t, col] of cars)
    if (here(x)) {
      m.anchor = y;
      vehicle(m, [x, y, z, t], col, 'car', detail);
    }
}

export function forecourtObstacles() {
  const disks: V[] = [];
  function row([x, , z, t]: Pose, start: number, end: number, r: number, v = 0) {
    const count = Math.max(1, Math.ceil((end - start) / r));
    for (let i = 0; i <= count; i++) {
      const u = start + ((end - start) * i) / count;
      disks.push([
        Math.round(10 * (x + Math.cos(t) * u - Math.sin(t) * v)),
        Math.round(10 * (z + Math.sin(t) * u + Math.cos(t) * v)),
        r * 10,
      ]);
    }
  }
  for (const p of buses) row(p, -4.8, 4.8, 1.26);
  for (const p of taxis) row(p, -1.5, 1.5, 0.91);
  for (const [x, y, z, t] of cars) row([x, y, z, t], -1.3, 1.3, 0.91);
  for (const [x, y, z, t] of stops) row([x, y, z, t], -3.35, 3.35, 0.35, -0.43);
  for (const [x, , z] of signs) disks.push([x * 10, z * 10, 1]);
  for (const s of [-1, 1])
    for (let i = -20; i <= 20; i += 5) {
      const t = 1.222;
      disks.push([
        Math.round(10 * (-7320.5 + Math.cos(t) * i - Math.sin(t) * s * 5.6)),
        Math.round(10 * (-1064 + Math.sin(t) * i + Math.cos(t) * s * 5.6)),
        1.6,
      ]);
    }
  return disks;
}

export function forecourtPaint(ctx: CanvasRenderingContext2D) {
  // Paved waiting strips between the terminal and Jubilee Road.
  ctx.fillStyle = '#aaa598';
  for (const [x, z, t, w, d] of [
    [-7436, -1112, 0.514, 96, 13],
    [-7586, -1129, -0.524, 91, 12],
    [-7363, -1004, 1.18, 66, 10],
    [-7320, -1064, 1.222, 58, 18],
  ] as const) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(t);
    ctx.fillRect(-w / 2, -d / 2, w, d);
    ctx.restore();
  }
  ctx.fillStyle = '#65696b';
  ctx.fillRect(-7563, -994, 108, 88);
  ctx.fillStyle = '#e4e2d5';
  for (const [x] of rows) {
    for (let j = 0; j <= 30; j++) ctx.fillRect(x - 2.6, -990 + j * 2.65, 5.2, 0.23);
  }
  function lane(x: number, z: number, t: number, length: number, width: number, col: string) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(t);
    ctx.fillStyle = '#64676a';
    ctx.fillRect(-length / 2, -width / 2, length, width);
    ctx.fillStyle = col;
    for (const side of [-1, 1]) ctx.fillRect(-length / 2, side * (width / 2 - 0.36), length, 0.24);
    ctx.restore();
  }
  lane(-7320.5, -1064, 1.222, 45, 10.6, '#edc45c');
  lane(-7305, -1024, 1.18, 42, 8.4, '#edc45c');
  lane(-7292, -994, 1.14, 26, 7.6, '#edc45c');
  for (const [x, , z, t] of stops) {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(t);
    ctx.fillStyle = '#ada99d';
    ctx.fillRect(-7, -2.5, 14, 4);
    ctx.fillStyle = '#e4d594';
    ctx.fillRect(-6, 1.18, 12, 0.3);
    ctx.restore();
  }
  for (const [x, , z, t] of buses) lane(x, z, t, 16.4, 4.4, '#e9c04d');
}

// Direction arrows on Jubilee Road and the inbound side of the taxi road.
// Apply after the street pass, which would otherwise overwrite lane paint.
export function airportArrows(ctx: CanvasRenderingContext2D, x: number, z: number, size: number) {
  if (x + size < -7650 || x > -7250 || z + size < -1200 || z > -925) return;
  ctx.save();
  for (const [u, v, t] of [
    [-7612, -1106.5, -0.524],
    [-7574, -1128.5, -0.524],
    [-7532, -1149.4, 0],
    [-7442, -1104.5, 0.5],
    [-7422, -1093.6, 0.5],
    [-7396, -1078.6, 0.59],
    [-7361, -1024.4, 1.18],
    [-7348.8, -994.7, 1.18],
    [-7281, -976, -2.13],
    [-7300, -1011, -1.97],
    [-7312, -1044, -1.92],
    [-7321, -1071, -1.92],
  ] as const) {
    ctx.save();
    ctx.translate(u, v);
    ctx.rotate(t);
    ctx.fillStyle = '#f6edc6';
    ctx.fillRect(-2.4, -0.22, 3.1, 0.44);
    ctx.beginPath();
    ctx.moveTo(0.45, -0.94);
    ctx.lineTo(2.5, 0);
    ctx.lineTo(0.45, 0.94);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}
