import { city, streetGroupCount } from '../index.ts';
import { validateAssets } from '../../../shared/manifest.ts';

export function validateWebManifest(input: unknown) {
  const names = input && typeof input === 'object' ? Object.keys(input) : [];
  const extra = names.includes('layers.dat')
    ? [
        'layers.dat',
        ...Array.from(
          { length: names.filter((n) => /^layer-\d{1,3}\.dat$/.test(n)).length },
          (_, i) => 'layer-' + i + '.dat',
        ),
        ...(names.includes('calendar.dat')
          ? ['calendar.dat', ...Array.from({ length: 64 }, (_, i) => 'departures-' + i + '.dat')]
          : []),
      ]
    : [];
  return validateAssets(input, city.grid.count, city.landmarks, [
    ...extra,
    ...names.filter((n) => /^surface-(0|[1-9]\d{0,3}|1\d{4}|2[0-3]\d{3})\.dat$/.test(n)),
    ...city.supplementNames.map((n) => n + '.dat'),
    ...Array.from({ length: streetGroupCount }, (_, i) => 'streets-' + i + '.dat'),
  ]);
}
