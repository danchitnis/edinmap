// Optional versioned supplements. Geometry uses the same local X,Z metres as the map.
export type RecordPoint = [
  x: number,
  z: number,
  label: string,
  detail: string,
  paths: number[][],
  id: string,
  shard: number | null,
  boarding?: [x: number, z: number, angle: number | null],
];
export type PublicLayer = {
  name: string;
  source: string;
  date: string;
  licence: string;
  url: string;
  file: string;
  phase: number;
  count: number;
};
export type Library = { version: 1; layers: PublicLayer[]; schedule: boolean };
export type Calendar = {
  anchors: number[];
  services: number[][];
  first: string;
  last: string;
  version: string;
};
export type Schedule = [service: number, line: string, headsign: string, times: number[]][];
export const groups = [
  '',
  '',
  '',
  'Transport',
  'Energy',
  'Heritage',
  'Planning',
  'Environment',
  'Services',
];
export function checkLibrary(data: Library) {
  if (
    data.version !== 1 ||
    typeof data.schedule !== 'boolean' ||
    !Array.isArray(data.layers) ||
    data.layers.length > 999 ||
    !data.layers.every(
      (row, i) =>
        row.file === 'layer-' + i + '.dat' &&
        Number.isSafeInteger(row.count) &&
        row.count > 0 &&
        groups[row.phase] &&
        row.source &&
        row.licence &&
        row.date &&
        /^https:\/\//.test(row.url),
    )
  )
    throw Error('Incompatible public layers');
  return data;
}
export function layerNames(library: Library) {
  return [
    'layers.dat',
    ...checkLibrary(library).layers.map((l) => l.file),
    ...(library.schedule
      ? ['calendar.dat', ...Array.from({ length: 64 }, (_, i) => 'departures-' + i + '.dat')]
      : []),
  ];
}
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
});
export function scheduled(calendar: Calendar, stop: Schedule, now = Math.floor(Date.now() / 1000)) {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(now * 1000);
  if (date > calendar.last) return ['Timetable ended ' + calendar.last];
  if (date < calendar.first) return ['Timetable starts ' + calendar.first];
  const times = new Map<string, number>();
  for (const [service, line, destination, events] of stop) {
    for (const day of calendar.services[service]!) {
      const start = calendar.anchors[day]!;
      if (start + events.at(-1)! < now || start + events[0]! > now + 86400) continue;
      for (const offset of events) {
        const at = start + offset;
        if (at < now || at > now + 86400) continue;
        const label = clock.format(at * 1000) + '  ' + line + '  ' + destination;
        times.set(label, at);
      }
    }
  }
  return times.size
    ? [...times]
        .sort((a, b) => a[1] - b[1])
        .slice(0, 5)
        .map(([label]) => label)
    : ['No scheduled departures in the next 24 hours'];
}
