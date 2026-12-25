// A conservative XZ index for the fragment shader. Wrapping a grid can
// add candidates, but the shader still tests the exact radius / bounds.
// One word per cell covers the 32 selected lamps or up to 32 installations.
export const lampSide = 32;
export const siteSide = 256;
export function markLight(
  grid: Uint32Array,
  side: number,
  step: number,
  index: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
) {
  if (index >= 32) throw Error('Light index exceeds the 32-bit grid');
  for (let z = Math.floor(z0 / step); z <= Math.floor(z1 / step); z++) {
    for (let x = Math.floor(x0 / step); x <= Math.floor(x1 / step); x++) {
      const cell = (z & (side - 1)) * side + (x & (side - 1));
      grid[cell] = grid[cell]! | (1 << index);
    }
  }
}
