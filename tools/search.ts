// OSM-derived names and map coordinates under ODbL 1.0 (see public/city/credits.txt).
// Regenerate alongside the offline pack from its verified navigation sources.
import { writeFileSync } from 'node:fs';
import { navigationSource } from './navigation.ts';

const { labels } = navigationSource();
writeFileSync(
  new URL('../cities/edinburgh/search.json', import.meta.url),
  '[\n' + labels.map((row) => JSON.stringify(row)).join(',\n') + '\n]\n',
);
