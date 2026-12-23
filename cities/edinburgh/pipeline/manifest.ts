import { city, streetGroupCount } from '../index.ts';
import { validateAssets } from '../../../shared/manifest.ts';

export function validateWebManifest(input: unknown) {
  return validateAssets(input, city.grid.count, city.landmarks, [
    ...city.supplementNames.map((n) => n + '.dat'),
    ...Array.from({ length: streetGroupCount }, (_, i) => 'streets-' + i + '.dat'),
  ]);
}
