export type Layer = 'dtm' | 'dsm';
export const widths = [10000, 5000, 2500, 1250, 625, 312] as const;
export const tiles = [
  'NT17NW',
  'NT17NE',
  'NT27NW',
  'NT27NE',
  'NT37NW',
  'NT17SW',
  'NT17SE',
  'NT27SW',
  'NT27SE',
  'NT37SW',
  'NT16NW',
  'NT16NE',
  'NT26NW',
  'NT26NE',
  'NT36NW',
] as const;

export type Patch = {
  layer: Layer;
  tile: number;
  depth: number;
  col: number;
  row: number;
};

export function urlFor(p: Patch) {
  const name = tiles[p.tile];
  if (!name) throw new RangeError('Outside the survey');
  return (
    'https://srsp-open-data.s3.eu-west-2.amazonaws.com/lidar/phase-5/' +
    p.layer +
    '/27700/gridded/' +
    name +
    '_50CM_' +
    p.layer.toUpperCase() +
    '_PHASE5.tif'
  );
}

export const key = (p: Patch) => [p.layer, p.tile, p.depth, p.col, p.row].join('/');
export function roots(layer: Layer): Patch[] {
  return tiles.map((_, tile) => ({ layer, tile, depth: 0, col: 0, row: 0 }));
}
export function children(p: Patch): Patch[] {
  if (p.depth >= 5) return [];
  return [0, 1, 2, 3].map((i) => ({
    ...p,
    depth: p.depth + 1,
    col: p.col * 2 + (i % 2),
    row: p.row * 2 + (i >> 1),
  }));
}

// World coordinates are local metres, with positive z pointing south.
export function bounds(p: Patch) {
  const size = 5000 / 2 ** p.depth;
  return {
    x: (p.tile % 5) * 5000 - 12500 + p.col * size,
    z: Math.floor(p.tile / 5) * 5000 - 7500 + p.row * size,
    size,
  };
}

export function rasterWindow(p: Patch) {
  const width = widths[5 - p.depth];
  if (!width) throw new RangeError('Invalid resolution');
  const span = width / 2 ** p.depth;
  // Include the whole 5 m stencil on each side so a patch edge cannot look like a slope.
  const pad = Math.max(1, Math.round(width / 1000)) + 1;
  const left = Math.max(0, Math.floor(p.col * span) - pad);
  const top = Math.max(0, Math.floor(p.row * span) - pad);
  const right = Math.min(width, Math.ceil((p.col + 1) * span) + pad);
  const bottom = Math.min(width, Math.ceil((p.row + 1) * span) + pad);
  return { left, top, right, bottom, span, u: p.col * span - left, v: p.row * span - top };
}

export type Raster = { patch: Patch; samples: Float32Array };
export type Result = Raster | { patch: Patch; error: string };

export function patchAt(layer: Layer, x: number, z: number, depth: number): Patch | undefined {
  const east = x + 12500;
  const south = z + 7500;
  if (east < 0 || south < 0 || east >= 25000 || south >= 15000) return;
  const size = 5000 / 2 ** depth;
  return {
    layer,
    depth,
    tile: Math.floor(south / 5000) * 5 + Math.floor(east / 5000),
    col: Math.floor((east % 5000) / size),
    row: Math.floor((south % 5000) / size),
  };
}
