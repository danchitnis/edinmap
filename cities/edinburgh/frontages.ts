import { palettes } from './districts.ts';
import type { Finish } from './streetscape.ts';
import { city } from './index.ts';

export function frontageGroup(id: number) {
  const cols = city.grid.cols;
  return Math.floor(id / (8 * cols)) * Math.ceil(cols / 8) + Math.floor((id % cols) / 8);
}

// One entry per footprint part, indexed inside its signed city cell. The edge
// array packs fitted rows and bay counts into the upper and lower 16 bits.
export type Frontage = [
  style: number,
  wall: number,
  roof: number,
  trim: number,
  edges: (number | null)[],
  flags: number,
  detail?: [edge: number, bay: number, paint: number, shop: number],
];
export type Frontages = Record<number, Frontage>;
export type Surface = Pick<Finish, 'style' | 'color' | 'roof' | 'trim' | 'family' | 'evidence'> &
  Partial<Pick<Finish, 'edge'>> & { plan?: Frontage };
const families = Object.keys(palettes) as Finish['family'][];
export function surface(plan: Frontage | undefined): Surface | undefined {
  if (!plan) return;
  const [style, color, roof, trim] = plan;
  const family = families[(style % 20) - 11];
  if (!family) throw Error('Unknown Blender frontage');
  return { style, color, roof, trim, family, plan };
}
