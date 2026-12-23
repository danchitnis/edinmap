import spec from './view-link.json' with { type: 'json' };

// Local metres, clockwise radians from north. y is the map pivot,
// walking floor or absolute flight altitude. Heading is independent of aim.
export type View = {
  mode: 'map' | 'walk' | 'drone';
  layer: string;
  x: number;
  y: number;
  z: number;
  bearing: number;
  pitch: number;
  heading: number;
  distance: number;
  tilt: number;
  flat: boolean;
  scale: number;
  names: boolean;
  buildings: boolean;
  network: boolean;
  eye: number;
  fov: number;
};
type City = { id: string; grid: { west: number }; east: number; top: number; south: number };
type Field = [Exclude<keyof View, 'mode' | 'layer'>, number, number, number];
const fields = spec.fields as Field[];
export function angle(radians: number) {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}
export function encodeView(city: City, v: View) {
  const values = fields.map(([key, factor]) => Math.round(Number(v[key]) * factor));
  const fragment = spec.prefix + [city.id, v.mode, v.layer, ...values].join(',');
  if (!decodeView(city, fragment)) throw Error('View outside the city');
  return fragment;
}
export function decodeView(city: City, fragment: string): View | undefined {
  if (fragment.length > 320 || !fragment.startsWith(spec.prefix)) return;
  const [id, mode, layer, ...values] = fragment.slice(spec.prefix.length).split(',');
  if (
    id !== city.id ||
    !mode ||
    !spec.modes.includes(mode) ||
    !layer ||
    !spec.layers.includes(layer) ||
    values.length !== fields.length
  )
    return;
  const data: Record<string, number | boolean> = {};
  for (const [i, [key, factor, min, max]] of fields.entries()) {
    const raw = values[i]!;
    if (!/^-?\d{1,10}$/.test(raw)) return;
    const value = Number(raw) / factor;
    if (value < min || value > max) return;
    data[key] = factor === 1 ? Boolean(value) : value;
  }
  const v = { mode, layer, ...data } as View;
  if (
    v.x < city.grid.west ||
    v.x >= city.east ||
    v.z < city.top ||
    v.z >= city.south ||
    (mode === 'drone' && v.y < 1)
  )
    return;
  return v;
}
