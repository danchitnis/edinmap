import { city } from '#city/index.ts';
import { crossings, regent } from '#city/oldTown.ts';
import { tileAt } from '#city/data.ts';
import {
  exaggeration,
  pivot,
  walking,
  slopes,
  satellite,
  photoMix,
  landOrigin,
  streetArea,
  overviewReady,
} from '../terrainState.ts';
import { streetBounds } from '../city/streetCover.ts';
import { basis, centre } from '../imagery.ts';
import { mosaicTransform, mosaicUniforms } from '../vhr.ts';
import { surfaceUniforms } from '../city/surfaces.ts';

// Float offsets match Scene in map.wgsl. The opening records follow the
// variable-sized set of reconstructed underpasses in city coordinates.
export const openings = [...crossings, regent];
export function sceneBuffer() {
  const data = new Float32Array(392 + openings.length * 8);
  data.set([city.grid.west, city.grid.north, city.east, city.south], 344);
  data.set([...centre, ...basis], 364);
  data.set(mosaicTransform, 368);
  for (const [i, { x, z, cos, sin, span, length }] of openings.entries()) {
    const cell = tileAt(x, z);
    data.set(
      [x, z, cos, sin, length, span, cell % city.grid.cols, Math.floor(cell / city.grid.cols)],
      392 + i * 8,
    );
  }
  return data;
}
export function mapState(
  data: Float32Array,
  canvas: HTMLCanvasElement,
  exposure: number,
  active: boolean,
) {
  data.set([exaggeration.value, pivot.value, +walking.value, +active], 64);
  surfaceUniforms.planArea.value.toArray(data, 80);
  surfaceUniforms.nearArea.value.toArray(data, 84);
  landOrigin.value.toArray(data, 348);
  data.set([city.top, +overviewReady.value], 350);
  streetBounds.value.toArray(data, 352);
  streetArea.value.toArray(data, 356);
  mosaicUniforms.mosaicArea.value.toArray(data, 360);
  data.set(
    [
      +slopes.value,
      +satellite.value,
      photoMix.value,
      exposure,
      canvas.width,
      canvas.height,
      city.grid.span,
      0,
    ],
    380,
  );
}
