// Sentinel-2 true colour, 16 May 2025. Each native COG tile covers 10.24 km.
// Only six tiles intersect the survey. Keep their coordinates in one small atlas.
export const imageryUrl =
  'https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com/sentinel-2-c1-l2a/30/V/VH/2025/5/S2C_T30VVH_20250516T113334_L2A/TCI.tif';
export const tilePixels = 1024;
export const atlas = {
  left: 7 * tilePixels,
  top: 9 * tilePixels,
  width: 3072,
  height: 10980 - 9 * tilePixels,
};

// Local affine approximation of BNG -> UTM 30N -> pixels. Origin (399960,
// 6300000), 10 m pixels. Compare with the full transform across the survey in tests.
export const basis = [0.099979458, 0.001446176] as const;
export const centre = [8490.717457 - atlas.left, 10065.199756 - atlas.top] as const;
export function imagePoint(x: number, z: number) {
  return [
    centre[0] + basis[0] * x + basis[1] * z,
    centre[1] - basis[1] * x + basis[0] * z,
  ] as const;
}
export type Block = { x: number; y: number; width: number; height: number };
export type PhotoResult =
  { block: Block; pixels: Uint8ClampedArray<ArrayBuffer> } | { block: Block; error: string };
export const blocks: Block[] = Array.from({ length: 6 }, (_, i) => {
  const x = (i % 3) * tilePixels,
    y = Math.floor(i / 3) * tilePixels;
  return { x, y, width: tilePixels, height: Math.min(tilePixels, atlas.height - y) };
});
