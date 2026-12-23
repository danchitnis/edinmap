import { cragStyle, type Batch, type V } from '../../shared/geometry.ts';
import profiles from './crags.json' with { type: 'json' };

// Neighbouring transects share their edges. Stagger the cleavage from
// ledge to ledge, keeping the crest, toe and ends buried in the terrain.
export function castleRock(m: Batch, detail: boolean) {
  let seed = 424;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  m.followElevation = true;
  const rock = [0x535151, 0x595856, 0x605e59, 0x68645f, 0x706b62, 0x787268];
  const turf = [0x525336, 0x60613c, 0x737243, 0x7b7947, 0x878454, 0x948d5a];
  const grid = profiles.map((line, i) => {
    const [x, z, u, v] = line as [number, number, number, number, ...number[]];
    const ridge = random() * 2.8;
    return line.slice(4).map((y, j): V => {
      const edge = !i || i === profiles.length - 1 || !j || j === 10;
      const t = j / 10;
      const offset = edge ? 0 : (random() - 0.5) * 1.55;
      const lift = edge ? -2 : 1.32 + ridge + random() * 1.45;
      const east = x + (u - x) * t + offset * 1.9,
        south = z + (v - z) * t + offset * 1.3;
      // Do not expose any outcrops above the lower barracks yard.
      const ceiling = east < 2607 && south > -940 ? 114.4 : east > 2700 ? 120 : 130;
      const level = Math.min(y + lift, ceiling);
      return [east, level, south];
    });
  });
  // Unroll the crag along the transects. A single planar projection
  // stretches the rock grain where the cliff turns under the battery.
  let along = 0;
  for (let i = 1; i < grid.length; i++) {
    const l = grid[i - 1]!,
      r = grid[i]!;
    const start = along;
    along += Math.hypot(r[5]![0] - l[5]![0], r[5]![2] - l[5]![2]);
    for (let j = 1; j < l.length; j++) {
      const a = l[j - 1]!,
        b = r[j - 1]!,
        c = r[j]!,
        d = l[j]!;
      // Grass takes hold on shelves, particularly below the west ramparts.
      const west = a[0] < 2580;
      const drop = (a[1] + b[1] - c[1] - d[1]) / 2;
      const green = drop < (west ? 3.1 : 2.4) + random() * 1.2 && random() < (west ? 0.89 : 0.57);
      const colors = green ? turf : rock;
      const t = 0.18 + random() * 0.64;
      const mid: V = [
        a[0] + (c[0] - a[0]) * t,
        a[1] + (c[1] - a[1]) * t + random() * 2.3 - 1,
        c[2] * t + (1 - t) * a[2],
      ];
      const tone = Math.floor(random() * 3);
      const facet = () => colors[tone + Math.floor(random() * 4)]!;
      const left = facet(),
        right = facet(),
        top = facet();
      const center = start + (along - start) * t;
      if (!detail) {
        m.tri(a, b, c, colors[tone + 1]!, cragStyle, [start, a[1], along, b[1], along, c[1]]);
        m.tri(a, c, d, colors[tone + 1]!, cragStyle, [start, a[1], along, c[1], start, d[1]]);
        continue;
      }
      m.tri(a, b, mid, left, cragStyle, [start, a[1], along, b[1], center, mid[1]]);
      m.tri(b, c, mid, right, cragStyle, [along, b[1], along, c[1], center, mid[1]]);
      m.tri(c, d, mid, colors[tone + 1]!, cragStyle, [along, c[1], start, d[1], center, mid[1]]);
      m.tri(d, a, mid, top, cragStyle, [start, d[1], start, a[1], center, mid[1]]);
    }
  }
  m.followElevation = false;
}
