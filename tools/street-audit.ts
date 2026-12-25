// Cross-sections from the staged geometry and survey, independent of rendering.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';
import assert from 'node:assert/strict';
import { streetRoutes } from '#city/streetRoutes.ts';
import { loadSections, streetHeight, type StreetModel } from '#city/streetModel.ts';
import { decode, tileAt } from '#city/data.ts';
import { cityInputs, cityWeb } from './paths.ts';
import { checkLibrary, groups, type Library, type RecordPoint } from '#city/publicData.ts';
import { validateWebManifest } from '#city/pipeline/manifest.ts';

const dir = process.env.CITY_STREET_STAGE;
if (!dir) throw Error('Expected a street stage');
const read = (file: string) => readFileSync(join(cityWeb, file));
const library = checkLibrary(JSON.parse(gunzipSync(read('layers.dat')).toString()) as Library);
const manifest = validateWebManifest(JSON.parse(read('manifest.json').toString()));
const stopsByFile = new Map<string, number>();
const references = new Map<number, Set<string>>();
for (const layer of library.layers) {
  const points = JSON.parse(gunzipSync(read(layer.file)).toString()) as RecordPoint[];
  assert.equal(points.length, layer.count, layer.name);
  let scheduled = 0;
  for (const [x, z, title, , paths, id, shard] of points) {
    assert.ok(title && id && Math.abs(x) <= 12500 && Math.abs(z) <= 7500, layer.name);
    assert.ok(
      paths.every((p) => p.length >= 4 && p.length % 2 === 0 && p.every(Number.isFinite)),
      layer.name,
    );
    if (shard === null) continue;
    assert.ok(library.schedule && Number.isInteger(shard) && shard >= 0 && shard < 64);
    const keys = references.get(shard) ?? new Set<string>();
    assert.ok(!keys.has(id), 'Duplicate timetable reference ' + id);
    references.set(shard, keys.add(id));
    scheduled++;
  }
  stopsByFile.set(layer.file, scheduled);
}
for (const [shard, keys] of references) {
  const stops = JSON.parse(gunzipSync(read('departures-' + shard + '.dat')).toString()) as Record<
    string,
    unknown[]
  >;
  assert.equal(Object.keys(stops).length, keys.size);
  for (const key of keys) assert.ok(stops[key]?.length, 'No departures for ' + key);
}
const catalogue = [
  [
    'Group',
    'Layer',
    'Records',
    'Points with scheduled departures',
    'Source',
    'Snapshot',
    'Licence or conditions',
    'Source URL',
    'Layer SHA-256',
  ],
  ...library.layers.map((l) => [
    groups[l.phase]!,
    l.name,
    l.count,
    stopsByFile.get(l.file)!,
    l.source,
    l.date,
    l.licence,
    l.url,
    manifest[l.file]!,
  ]),
];
const csv = catalogue
  .map((row) =>
    row
      .map((field) => {
        if (typeof field === 'number') return String(field);
        const safe = /^\s*[=+@-]/.test(field) ? "'" + field : field;
        return '"' + safe.replaceAll('"', '""') + '"';
      })
      .join(','),
  )
  .join('\r\n');
writeFileSync(join(dir, 'catalogue.csv'), csv + '\r\n');
const buses = JSON.parse(
  gunzipSync(read(library.layers.find((l) => l.name === 'Bus stops')!.file)).toString(),
) as RecordPoint[];
const byId = new Map(buses.map((p) => [p[5], p]));
// The two Shrubhill shelters are on opposite sides of Leith Walk. Separate
// a wrong kerb or reversed shelter from a wording error in the timetable.
const ne = byId.get('6200206920')?.[7];
const sw = byId.get('6200242660')?.[7];
if (buses.some((p) => p[7])) {
  assert.ok(ne && sw && ne[2] !== null && sw[2] !== null);
  assert.ok(Math.cos(ne[2]) > 0 && Math.sin(ne[2]) < 0);
  assert.ok(Math.cos(sw[2]) < 0 && Math.sin(sw[2]) > 0);
  assert.ok(Math.cos(ne[2] - sw[2]) < -0.95);
  for (const [a, b] of [
    [ne, sw],
    [sw, ne],
  ] as const) {
    const facing = -(b[0] - a[0]) * Math.sin(a[2]!) + (b[1] - a[1]) * Math.cos(a[2]!);
    assert.ok(facing > 0, 'Shelter faces away from the carriageway');
  }
}
assert.equal(byId.size, buses.length);
const source = JSON.parse(readFileSync(join(dir, 'street-report.json'), 'utf8')) as {
  areas: Record<
    string,
    {
      rejectedWidths: number[];
      observations: [number, number, number, string, Record<string, string>][];
    }
  >;
};
assert.ok(source.areas.princes!.rejectedWidths.includes(104295), 'Zero width accepted');
const matches = Object.values(source.areas).flatMap((r) =>
  r.observations.flatMap(([id, e, n, kind, tags]) => {
    if (kind !== 'bus_stop') return [];
    const code = tags['naptan:AtcoCode'] ?? '';
    const row = byId.get(code);
    return [
      {
        id,
        code,
        indicator: tags['naptan:Indicator'],
        distance: row ? +Math.hypot(e - 322500 - row[0], 672500 - n - row[1]).toFixed(2) : null,
        boarding: row?.[3],
        schedule: row?.[6] != null,
      },
    ];
  }),
);
for (const [dir, code] of [
  ['NE-bound', '6200206920'],
  ['SW-bound', '6200242660'],
] as const) {
  const stop = matches.find((b) => b.code === code);
  assert.ok(
    stop &&
      stop.indicator === dir &&
      stop.boarding?.includes(dir) &&
      stop.schedule === library.schedule,
    'Wrong boarding side or missing timetable at Shrubhill',
  );
}
const kerbs = source.areas.princes!.observations.filter(([id]) =>
  [4548068189, 13618597091].includes(id),
);
assert.equal(kerbs.length, 2);
const models = new Map<number, StreetModel>();
for (const id of [346, 384, 385, 425]) {
  const tile = await decode(new Response(read(id + '.bin')), id);
  const m = tile.sections
    ? await loadSections(
        tile.sections,
        async (file) => Uint8Array.from(read(file)).buffer,
        tile.power,
      )
    : tile.streetModel;
  assert.ok(m);
  models.set(id, m);
}
const file = await fromFile(join(cityInputs, 'NT27SE_50CM_DTM_PHASE5.tif'));
const raster = await file.getImage();
const plots: string[] = [];
const profiles = [];
for (const route of streetRoutes) {
  const {
    start: [x, z],
    end: [u, v],
  } = route;
  const run = Math.hypot(u - x, v - z);
  const col = Math.floor((Math.min(x, u) - 2500) * 2) - 2,
    row = Math.floor((Math.min(z, v) + 2500) * 2) - 2;
  const width = Math.ceil(Math.abs(u - x) * 2) + 6,
    depth = Math.ceil(Math.abs(v - z) * 2) + 6;
  const pixels = await raster.readRasters({
    window: [col, row, col + width, row + depth],
    interleave: true,
  });
  const samples = Array.from({ length: 401 }, (_, i) => {
    const t = (i + 0.5) / 401,
      a = x + (u - x) * t,
      b = z + (v - z) * t;
    const dx = (a - 2500) * 2 - col - 0.5,
      dz = (b + 2500) * 2 - row - 0.5;
    const j = Math.floor(dx),
      k = Math.floor(dz);
    const line = (r: number) =>
      pixels[r * width + j]! * (1 - dx + j) + pixels[r * width + j + 1]! * (dx - j);
    const ground = line(k) * (1 - dz + k) + line(k + 1) * (dz - k);
    const surface = streetHeight(models.get(tileAt(a, b)), a, b);
    return [
      +(t * run).toFixed(3),
      +ground.toFixed(3),
      surface === undefined ? null : +surface.toFixed(3),
    ] as const;
  });
  const values = samples.flatMap((s) => s.slice(1).filter((h) => h !== null));
  const lo = Math.min(...values) - 0.03,
    hi = Math.max(...values) + 0.03;
  const X = (d: number) => 82 + (808 * d) / run;
  const Y = (h: number) => 145 - (94 * (h - lo)) / (hi - lo);
  const curves = [1, 2].map((channel, i) => {
    let move = true;
    const path = samples
      .map((s) => {
        const value = s[channel];
        if (value == null) {
          move = true;
          return '';
        }
        const op = move ? 'M' : 'L';
        move = false;
        return op + X(s[0]).toFixed(1) + ' ' + Y(value).toFixed(1);
      })
      .join('');
    return (
      '<path fill="none" stroke="' +
      ['#a47a47', '#007472'][i] +
      '" stroke-width="2.4" d="' +
      path +
      '"/>'
    );
  });
  const ticks = [lo, (lo + hi) / 2, hi]
    .map(
      (h) =>
        '<path stroke="#d7dfdf" d="M82 ' +
        Y(h) +
        'h808"/><text x="18" y="' +
        (Y(h) + 4) +
        '">' +
        h.toFixed(2) +
        '</text>',
    )
    .join('');
  const pins =
    route === streetRoutes[0]
      ? kerbs
          .map(([, e, n]) => {
            const d = ((e - 322500 - x) * (u - x) + (672500 - n - z) * (v - z)) / run;
            return (
              '<path stroke="#6f818d" stroke-dasharray="4 4" d="M' +
              X(d) +
              ' 40v108"/><text x="' +
              X(d) +
              '" y="163" text-anchor="middle">Flush kerb</text>'
            );
          })
          .join('')
      : '';
  const gap = samples.filter((r) => r[2] == null).length;
  plots.push(
    '<g transform="translate(0 ' +
      (112 + plots.length * 185) +
      ')"><text x="18" y="19" font-size="16" font-weight="bold">' +
      route.label +
      '</text>' +
      ticks +
      pins +
      curves.join('') +
      '<text x="82" y="163">0 m</text><text x="890" y="163" text-anchor="end">' +
      run.toFixed(1) +
      ' m</text></g>',
  );
  profiles.push({ name: route.label, gap, columns: ['distance_m', 'DTM_m', 'model_m'], samples });
}
await file.close();
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="930" height="1040" viewBox="0 0 930 1040"><rect width="100%" height="100%" fill="#fbfaf6"/><g font-family="Helvetica,Arial,sans-serif" font-size="12" fill="#153546"><text x="18" y="36" font-weight="bold" font-size="24">Edinburgh street profiles</text><text x="18" y="62">Heights in metres above datum. Vertical scales vary by route. Street dimensions include estimates.</text><path stroke="#a47a47" stroke-width="3" d="M18 86h34"/><text x="60" y="90">Phase 5 terrain</text><path stroke="#007472" stroke-width="3" d="M202 86h34"/><text x="244" y="90">Reconstructed surface</text>' +
  plots.join('') +
  '</g></svg>';
writeFileSync(join(dir, 'profiles.svg'), svg);
writeFileSync(join(dir, 'evidence.json'), JSON.stringify({ matches, profiles }, null, 2));
console.log(
  matches,
  profiles.map((p) => [p.name, p.gap]),
);
