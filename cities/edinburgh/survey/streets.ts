// Build-time field notes. A view can support several independent edits.
// Unlabelled features never vote. No inference adds road or object positions.
import { SpatialIndex } from '../../../shared/spatial.ts';
import type { Observation } from './index.ts';
import { tileAt } from '../data.ts';
import records from './streets.json' with { type: 'json' };
import { campusSites, type Campus } from './campus.ts';
import type { Building, Street } from '../data.ts';

type Source = Pick<
  Observation,
  'id' | 'title' | 'page' | 'license' | 'author' | 'download' | 'sha256' | 'camera' | 'subject'
>;
export type Note = {
  id: number;
  surface?: 'worn' | 'dark' | 'light' | 'path' | 'sett';
  trees?: 'avenue' | 'garden' | 'wood';
  lamp?: 'short' | 'column' | 'parkLamp' | 'lantern';
  bench?: 'ironSeat' | 'bench';
  bin?: 'bin' | 'squareBin';
  campus?: Campus;
};
type Segment = { note: Note; x: number; z: number; dx: number; dz: number; len2: number };
type Feature = Exclude<keyof Note, 'id' | 'campus'>;
export const streetSources: Source[] = records.sources;
export const notes = records.notes.map(({ campus, ...fields }) => {
  if (campus === undefined) return fields as Note;
  const site = campusSites.get(campus);
  if (!site) throw Error('Unknown campus footprint ' + campus);
  return { ...fields, campus: site } as Note;
});

export class StreetSurvey {
  private index = new SpatialIndex<Segment>();
  private sites = new Map<number, Note>();
  private cells = new Set<number>();
  constructor(photos: Source[], data: Note[]) {
    const byId = new Map(photos.map((p) => [p.id, p]));
    const ids = new Set<number>();
    for (const note of data) {
      const s = byId.get(note.id);
      if (!s || ids.has(note.id)) throw Error('Invalid street reference ' + note.id);
      ids.add(s.id);
      const x = s.camera[0]!,
        z = s.camera[1]!,
        u = s.subject[0]!,
        v = s.subject[1]!;
      if (![x, z, u, v].every(Number.isFinite)) throw Error('Invalid street position');
      if (note.campus) {
        if (this.sites.has(note.campus.id)) throw Error('Duplicate campus footprint');
        this.sites.set(note.campus.id, note);
      }
      // Distant or imprecisely geotagged views must not paint whole streets.
      const ratio = Math.min(1, 72 / (Math.hypot(u - x, v - z) || 1));
      const dx = (u - x) * ratio,
        dz = (v - z) * ratio;
      this.index.insert(x, z, x + dx, z + dz, 42, { x, z, dx, dz, len2: dx * dx + dz * dz, note });
      for (const a of [Math.min(x, x + dx) - 42, Math.max(x, x + dx) + 42])
        for (const b of [Math.min(z, z + dz) - 42, Math.max(z, z + dz) + 42])
          this.cells.add(tileAt(a, b));
    }
  }
  active(cell: number) {
    return this.cells.has(cell);
  }
  campus(b: Building, cell: number, part: number) {
    const n = this.sites.get(b[0]);
    if (n && (n.campus!.cell !== cell || n.campus!.part !== part || b[5]))
      throw Error('Moved campus footprint ' + b[0]);
    return n;
  }
  near(key: Feature, x: number, z: number) {
    let best: Note | undefined,
      d2 = (key === 'surface' ? 23 : key === 'trees' ? 42 : 32) ** 2;
    for (const s of this.index.at(x, z)) {
      if (!s.note[key]) continue;
      const a = x - s.x,
        b = z - s.z,
        t = s.len2 ? Math.max(0, Math.min(1, (a * s.dx + b * s.dz) / s.len2)) : 0;
      const d = (a - t * s.dx) ** 2 + (b - t * s.dz) ** 2;
      if (d < d2 || (d === d2 && best && s.note.id < best.id)) {
        best = s.note;
        d2 = d;
      }
    }
    return best && { note: best, distance: Math.sqrt(d2) };
  }
}
export type Changes = Map<number, number[]>;
export function record(
  changes: Changes,
  id: number,
  field: 'surface' | 'trees' | 'lamp' | 'bench' | 'bin' | 'campus',
) {
  const counts = changes.get(id) ?? [0, 0, 0, 0, 0, 0];
  const i = ['surface', 'trees', 'lamp', 'bench', 'bin', 'campus'].indexOf(field);
  counts[i] = counts[i]! + 1;
  changes.set(id, counts);
}
// Alter only the material encoded in the desktop RGB565 texture. Use
// absolute coordinates at sample centres for continuous tile boundaries.
// Raw paint masks remain untouched for walking, placement and navigation.
export function surfacePass(
  survey: StreetSurvey,
  changes: Changes,
  map: Uint16Array,
  pixels: Uint8ClampedArray,
  x: number,
  z: number,
  width: number,
) {
  for (let j = 0; j < width; j += 10)
    for (let i = 0; i < width; i += 10) {
      // Sample the support field in 5 m blocks, then resolve individual pixels.
      const u = x + i / 2,
        v = z + j / 2;
      if (
        !survey.near('surface', u, v) &&
        !survey.near('surface', u + 5, v + 5) &&
        !survey.near('surface', u + 5, v) &&
        !survey.near('surface', u, v + 5)
      )
        continue;
      for (let a = j; a < Math.min(j + 10, width); a++)
        for (let b = i; b < Math.min(i + 10, width); b++) {
          const k = a * width + b,
            l = k * 4;
          if (pixels[l + 3] !== 255) continue;
          const rgb = (pixels[l]! << 16) | (pixels[l + 1]! << 8) | pixels[l + 2]!;
          if (rgb !== 0x50555a && rgb !== 0x777a79 && rgb !== 0x88786a) continue;
          const hit = survey.near('surface', x + b * 0.5 + 0.25, z + a * 0.5 + 0.25);
          if (!hit) continue;
          const type = hit.note.surface!;
          if ((type === 'path') !== (rgb === 0x777a79) || (type === 'sett') !== (rgb === 0x88786a))
            continue;
          const f = Math.min(1, (23 - hit.distance) / 10);
          const delta = Math.round(
            f * { dark: -13, light: 22, worn: 13, path: -19, sett: -25 }[type],
          );
          const next =
            (((pixels[l]! + delta) >> 3) << 11) |
            (((pixels[l + 1]! + delta) >> 2) << 5) |
            ((pixels[l + 2]! + delta) >> 3);
          if (next !== map[k]) {
            map[k] = next;
            record(changes, hit.note.id, 'surface');
          }
        }
    }
}

// Follow the surveyed six-metre section of Middle Meadow Walk only.
// Supersample a narrow divider into the ground texture. The original
// path mask gates paint at side paths, junctions and grass edges.
export function meadowDivider(
  streets: Street[],
  map: Uint16Array,
  pixels: Uint8ClampedArray,
  x: number,
  z: number,
  width: number,
) {
  for (const [kind, surface, w, , lines] of streets) {
    if (kind !== 'walk' || surface !== 'tar' || w !== 60) continue;
    for (const line of lines) {
      if (line[0] !== 31659 || line[1] !== -131) continue;
      for (let i = 2; i < line.length; i += 2) {
        const a = line[i - 2]! / 10,
          b = line[i - 1]! / 10,
          dx = line[i]! / 10 - a,
          dz = line[i + 1]! / 10 - b;
        const steps = Math.ceil(Math.hypot(dx, dz) * 5);
        for (let n = 0; n < steps; n++) {
          const u = Math.floor(2 * (a + (dx * n) / steps - x)),
            v = Math.floor(2 * (b + (dz * n) / steps - z));
          if (u < 0 || v < 0 || u >= width || v >= width) continue;
          const k = v * width + u;
          if (
            pixels[k * 4] === 119 &&
            pixels[k * 4 + 1] === 122 &&
            pixels[k * 4 + 2] === 121 &&
            pixels[k * 4 + 3] === 255
          )
            map[k] = 0x9cf2;
        }
      }
    }
  }
}
