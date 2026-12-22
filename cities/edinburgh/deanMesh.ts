import { beam } from './bridges.ts';
import {
  deanBridge,
  deanPath,
  belford,
  bernard,
  northBridge,
  waverley,
  type Deck,
  localDecks,
} from './dean.ts';
import { type Batch, masonryStyle, pavingStyle } from '../../shared/geometry.ts';

const stone = 0x9d9080,
  trim = 0xc3b59e,
  shadow = 0x766b5d;
// The council report describes six arched girders on each 53 m span.
// Depth, bracing and pier detailing are inferred from the clearance.
function stationSpans(m: Batch, b: Deck) {
  const { point: p, level, half, length } = b;
  const north = b === northBridge;
  const metal = north ? 0x633c3a : 0x445559;
  const spans = north ? 3 : 4,
    pitch = north ? 53 : (length - 10) / 4;
  const start = (length - pitch * spans) / 2;
  m.followElevation = true;
  for (let i = 0; i <= spans; i++) {
    const s = start + i * pitch;
    const a = i === 0 ? 0 : s - 1.35,
      end = i === spans ? length : s + 1.35;
    for (const t of [-half, half])
      m.quad(
        p(a, t, 47),
        p(end, t, 47),
        p(end, t, level(end)),
        p(a, t, level(a)),
        stone,
        masonryStyle,
      );
    for (const u of [a, end])
      m.quad(
        p(u, -half, 47),
        p(u, half, 47),
        p(u, half, level(u)),
        p(u, -half, level(u)),
        shadow,
        masonryStyle,
      );
    if (i === spans) break;
    for (let j = 0; j < 6; j++) {
      const t = (j / 5 - 0.5) * (2 * half - 1);
      const arch = (d: number) =>
        p(s + pitch * d, t, level(s + pitch * d) - 2 - (north ? 6.4 : 2.6) * (2 * d - 1) ** 2);
      for (let k = 0; k < 20; k++) {
        const u = s + (pitch * k) / 20;
        beam(m, arch(k / 20), arch((k + 1) / 20), 0.68, metal);
        if (k % 2 === 0) {
          beam(m, arch(k / 20), p(u, t, level(u) - 0.6), 0.36, metal);
          if (j === 0)
            beam(m, p(u, -half, level(u) - 0.85), p(u, half, level(u) - 0.85), 0.46, metal);
        }
      }
    }
  }
}
export function deckMeshes(m: Batch, id: number) {
  for (const b of localDecks.get(id) ?? []) {
    const main = b === deanBridge;
    const { length, half, point: p, level } = b;
    const road = b.road;
    const station = b === northBridge || b === waverley;
    if (station) stationSpans(m, b);
    else {
      const base = main ? 12 : b === belford ? 26 : b === bernard ? 11 : 23;
      // The council's structures report gives 27.4 m spans, 9.1 m rise,
      // 3.4 m piers and outer arches projecting 1.5 m under the footways.

      const spans = main
        ? [
            { centres: [26.8, 57.6, 88.4, 119.2], width: half - 1.5, r: 13.7, rise: 9.1, depth: 4 },
            {
              centres: [26.8, 57.6, 88.4, 119.2],
              width: half + 0.25,
              r: 14.45,
              rise: 9.1,
              depth: 1.6,
            },
          ]
        : b === belford
          ? [{ centres: [31.5], width: half + 0.18, r: 11.65, rise: 10.5, depth: 1.65 }]
          : b === bernard
            ? [{ centres: [30.2, 43.5], width: half + 0.18, r: 4.25, rise: 2.3, depth: 1.1 }]
            : [{ centres: [10.15], width: half + 0.18, r: 7.65, rise: 3.8, depth: 1.05 }];
      m.followElevation = true;
      for (const { centres, width: w, r: radius0, rise: rise0, depth } of spans) {
        let r = radius0,
          rise = rise0;
        let radius = (r * r + rise * rise) / (2 * rise);
        const soffit = (s: number, d: number) =>
          level(s) - depth - radius + Math.sqrt(Math.max(0, radius * radius - d * d));
        function solid(a: number, end: number) {
          for (const sign of [-1, 1]) {
            const t = sign * w;
            m.quad(
              p(a, t, base),
              p(end, t, base),
              p(end, t, level(end)),
              p(a, t, level(a)),
              stone,
              masonryStyle,
            );
          }
          for (const s of [a, end])
            m.quad(
              p(s, -w, base),
              p(s, w, base),
              p(s, w, soffit(s, r)),
              p(s, -w, soffit(s, r)),
              shadow,
              masonryStyle,
            );
        }
        let from = 0;
        for (const centre of centres) {
          if (b === bernard && centre === 43.5) {
            r = 7.7;
            rise = 3.7;
            radius = (r * r + rise * rise) / (2 * rise);
          }
          solid(from, centre - r);
          from = centre + r;
          for (let i = 0; i < 32; i++) {
            const d = r * (i / 16 - 1),
              e = d + r / 16,
              a = centre + d,
              end = centre + e;
            const y = soffit(a, d),
              h = soffit(end, e);
            m.quad(p(a, -w, y), p(end, -w, h), p(end, w, h), p(a, w, y), shadow, masonryStyle);
            for (const t of [-w, w]) {
              m.quad(
                p(a, t, y),
                p(end, t, h),
                p(end, t, h + 0.72),
                p(a, t, y + 0.72),
                i % 2 ? trim : 0xb3a58f,
              );
              m.quad(
                p(a, t, y + 0.72),
                p(end, t, h + 0.72),
                p(end, t, level(end)),
                p(a, t, level(a)),
                stone,
                masonryStyle,
              );
            }
          }
        }
        solid(from, length);
      }
    }
    // One continuous surface across the entire width. The raised kerbs
    // are shared by the carriageway and the two stone pavements.
    const count = Math.ceil(length / 3);
    for (let i = 0; i < count; i++) {
      const a = (length * i) / count,
        end = (length * (i + 1)) / count;
      const y = level(a),
        h = level(end);
      const band = (t: number, lo: number, v: number, hi: number, c: number, style = 0) =>
        m.quad(p(a, t, y + lo), p(end, t, h + lo), p(end, v, h + hi), p(a, v, y + hi), c, style);
      band(
        -road,
        0,
        road,
        0,
        b === deanPath || b === bernard ? 0x8a7b6a : 0x505459,
        b === deanPath || b === bernard ? pavingStyle : 0,
      );
      if (station) band(-half, -0.85, half, -0.85, 0x453c38);
      if ((main || station || b === belford) && i % 2 === 0 && i > 1 && i < count - 2)
        band(-0.07, 0.018, 0.07, 0.018, 0xe5e4d8);
      for (const sign of [-1, 1]) {
        const t = sign * road,
          w = sign * half,
          u = w + sign * 0.24;
        band(t, 0, t, 0.12, trim);
        band(t, 0.12, w, 0.12, 0xb6ad9e, pavingStyle);
        if (main || station) {
          band(t - sign * 0.15, 0.015, t - sign * 0.25, 0.015, 0xe8c652);
        }
        if (station) {
          band(w, -0.85, w, 0.18, 0x644744);
          beam(m, p(a, w, y + 1.24), p(end, w, h + 1.24), 0.11, 0x382f32);
          for (let j = 0; j < 6; j++) {
            const s = a + ((end - a) * j) / 6;
            beam(m, p(s, w, level(s) + 0.12), p(s, w, level(s) + 1.24), 0.055, 0x42373a);
          }
          continue;
        }
        m.followElevation = false;
        m.anchor = (y + h) * 0.5;
        band(w, 0, w, 1.24, stone, masonryStyle);
        band(u, -0.1, u, 1.24, stone, masonryStyle);
        band(w, 1.24, u, 1.24, trim);
        m.followElevation = true;
      }
    }
  }
  m.followElevation = false;
}
