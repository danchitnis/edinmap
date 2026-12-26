import type { Evidence } from './index.ts';
import readings from './openings.json' with { type: 'json' };

// Visual classes, not mechanical operation or exact glazing bar counts.
// The number is the corresponding district shader design. Classes 2–6
// have Blender relief, 7 and 8 preserve plain glass with different widths.
const windows = {
  unclear: 0,
  divided: 2,
  paired: 3,
  darkFrame: 4,
  horizontal: 5,
  transom: 6,
  broad: 7,
  plain: 8,
};
const paints = { light: 1, dark: 2, red: 3, blue: 4, green: 5, grey: 6, brown: 7, lightSlits: 8 };
type Reading = [keyof typeof windows, (keyof typeof paints)?];
export const openingSurvey = new Map<number, Reading>();
for (const [id, row] of Object.entries(readings)) {
  if (
    row.length < 1 ||
    row.length > 2 ||
    !Object.hasOwn(windows, row[0]!) ||
    (row.length === 2 && !Object.hasOwn(paints, row[1]!))
  )
    throw Error('Invalid opening observation ' + id);
  openingSurvey.set(Number(id), row as Reading);
}

// Decimal units select the frame, tens the door. A direct reading applies
// to its recorded edge only. A cluster match already checks form, height,
// footprint, adjacency and distance. Never turn an area photo into a new
// entrance location or allow a distant sample to decide the door paint.
export function joinery(e: Evidence | undefined, distances: number[]) {
  if (!e) return 0;
  const direct = e.kind === 'observed';
  if (direct && e.edge === undefined) return 0;
  const cluster = !!e.housing && !!e.cluster;
  const views = e.refs.map((id, i) => ({
    id,
    d: distances[i] ?? Infinity,
    row: openingSurvey.get(id),
  }));
  if (direct && views.some((v) => v.id === 165092705)) return 9; // Four Square's red roller shutter
  const nearby = views.filter((v) => direct || v.d <= (cluster ? 115 : 95));
  const frames = nearby.flatMap(({ row }) =>
    row && row[0] !== 'unclear' ? [windows[row[0]]] : [],
  );
  const needed = direct || cluster ? 1 : 2;
  const frame = frames.length >= needed && new Set(frames).size === 1 ? frames[0]! : 0;
  const doors = nearby.flatMap(({ row, d }) =>
    row?.[1] && (direct || (cluster && d <= 35)) ? [paints[row[1]]] : [],
  );
  // The exact entrance mesh owns its observed paint. A single distant
  // view or mixed paint readings cannot supply a neighbourhood colour.
  const door = !e.entrance && new Set(doors).size === 1 ? doors[0]! : 0;
  return frame + 10 * door;
}
