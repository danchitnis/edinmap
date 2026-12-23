import { streetSources } from './streets.ts';
import { HousingGroups, type Housing } from './housing.ts';
import type { Building, Detail } from '../data.ts';
import type { Family } from '../districts.ts';
import { SpatialIndex } from '../../../shared/spatial.ts';
import { paletteFit } from '../../../shared/photometry.ts';
import records from './observations.json' with { type: 'json' };

// Bay indices follow the ring direction, starting at zero. Door paint is
// hand classified since deep shade can make the raw patch nearly black.
type Entrance = { bay: number; paint: number };
export type Observation = {
  id: number;
  download: string;
  camera: number[];
  subject: number[];
  page: string;
  author: string;
  license: string;
  title: string;
  sha256: string;
  x: number;
  z: number;
  family: Family;
  floors: number;
  feature: 'plain' | 'bays' | 'iron' | 'shop' | 'balconies';
  sample: number[];
  landmark?: number;

  housing?: Housing;
  rgb: number;
  wall?: {
    cell: number;
    part: number;
    id: number;
    edge: number;
    bays: number;
    entrance?: Entrance;
    basis: string;
  };
};
export const observations = records as Observation[];
export type Evidence = {
  kind: 'observed' | 'local';
  refs: number[];
  family: Family;
  floors: number;
  feature: Observation['feature'];
  cluster?: string;
  housing?: Housing;
  edge?: number;
  bays?: number;
  entrance?: Entrance;
  colour: (prior: number) => number;
};
function result(group: Observation[], direct: boolean): Evidence {
  const first = group[0]!;
  const floors = group.map((s) => s.floors).sort((a, b) => a - b);
  const majority = group.find(
    (s) => group.filter((t) => t.feature === s.feature).length > group.length / 2,
  );
  return {
    kind: direct ? 'observed' : 'local',
    refs: group.map((s) => s.id),
    family: first.family,
    floors: floors[Math.floor(floors.length / 2)]!,
    feature: majority?.feature ?? 'plain',
    ...(direct ? { edge: first.wall!.edge, bays: first.wall!.bays } : {}),
    ...(direct && first.wall?.entrance ? { entrance: first.wall.entrance } : {}),
    colour: (prior) =>
      paletteFit(
        group.map((s) => s.rgb),
        prior,
        direct ? 0.91 : group.length >= 2 ? 0.74 : 0.52,
      ),
  };
}
export class PhotoIndex {
  readonly housing: HousingGroups;
  private byPart = new Map<string, Observation[]>();
  private near = new SpatialIndex<Observation>();
  constructor(data: Observation[] = observations) {
    this.housing = new HousingGroups(data);
    for (const s of data) {
      if (s.wall) {
        const door = s.wall.entrance;
        if (
          door &&
          (!Number.isInteger(door.bay) ||
            door.bay < 0 ||
            door.bay >= s.wall.bays ||
            !Number.isInteger(door.paint) ||
            door.paint < 0 ||
            door.paint > 0xffffff)
        )
          throw Error('Invalid entrance');
        const key = s.wall.cell + '/' + s.wall.part;
        const group = this.byPart.get(key) ?? [];
        if (
          group.some(
            (p) =>
              p.wall!.id !== s.wall!.id ||
              p.wall!.edge !== s.wall!.edge ||
              p.wall!.bays !== s.wall!.bays ||
              p.wall!.entrance?.bay !== door?.bay ||
              p.wall!.entrance?.paint !== door?.paint ||
              p.family !== s.family ||
              p.floors !== s.floors,
          )
        )
          throw Error('Conflicting wall observations');
        group.push(s);
        this.byPart.set(key, group);
      }
      if (!s.housing && !s.landmark) this.near.insert(s.x, s.z, s.x, s.z, 260, s);
    }
  }
  match(
    b: Building,
    info: Detail | undefined,
    x: number,
    z: number,
    base: Family,
    cell: number,
    part: number,
  ): Evidence | undefined {
    const exact = this.byPart.get(cell + '/' + part);
    if (exact) {
      const w = exact[0]!.wall!;
      const ring = b[6][0]!,
        i = w.edge * 2;
      if (
        b[0] !== w.id ||
        !Number.isInteger(w.edge) ||
        w.edge < 0 ||
        i >= ring.length ||
        exact.some(
          (s) =>
            Math.hypot(
              (ring[i]! + ring[(i + 2) % ring.length]!) / 20 - s.x,
              (ring[i + 1]! + ring[(i + 3) % ring.length]!) / 20 - s.z,
            ) > 0.01,
        )
      )
        throw Error('Surveyed footprint changed');
      return result(exact, true);
    }
    const match = this.housing.match(cell, part, b[0]);
    if (match?.cluster) {
      const refs = match.refs;
      return {
        ...result(refs, false),
        housing: refs[0]!.housing,
        cluster: match.cluster,
        colour: (prior: number) =>
          paletteFit(
            refs.map((p) => p.rgb),
            prior,
            refs.length > 1 ? 0.79 : 0.68,
          ),
      };
    }
    const h = (info?.r?.[1] ?? b[2]) / 10;
    const eligible: { s: Observation; d: number; score: number }[] = [];
    for (const s of this.near.at(x, z)) {
      const d = Math.hypot(x - s.x, z - s.z);
      if (d > 260 || b[0] === s.wall?.id) continue;
      if ((s.family === 'works') !== (b[3] === 5)) continue;
      if (b[3] === 4 && s.family !== 'modern' && base !== s.family) continue;
      if (info?.historic && ['brick', 'works', 'modern', 'harling'].includes(s.family)) continue;
      // Tall Georgian storeys above a sunken basement are common here.
      const georgian = s.family === 'ashlar' && base === 'ashlar';
      if (
        s.family !== 'works' &&
        ((info?.l && Math.abs(info.l - s.floors) > 1) ||
          h / s.floors < 2.35 ||
          h / s.floors > (georgian ? 6.6 : 5.25))
      )
        continue;
      if ((h < 9 && s.floors > 3) || (h > 12 && s.floors < 3)) continue;
      if (
        base === 'modern' &&
        s.family !== 'modern' &&
        s.family !== 'harling' &&
        s.family !== 'brick'
      )
        continue;
      const score =
        (base === s.family ? 1.5 : 1) /
        (1 + (d / 75) ** 2) /
        (1 + Math.abs(h / s.floors - (georgian ? 4.8 : 3.55)) * 0.38);
      eligible.push({ s, d, score });
    }
    eligible.sort((a, b) => b.score - a.score || a.s.id - b.s.id);
    const groups = new Map<Family, typeof eligible>();
    for (const e of eligible) {
      const row = groups.get(e.s.family) ?? [];
      // Repeated views of a single subject count once for local support.
      if (
        row.length >= 4 ||
        row.some(
          ({ s }) =>
            (s.wall && s.wall.id === e.s.wall?.id) || Math.hypot(s.x - e.s.x, s.z - e.s.z) < 14,
        )
      )
        continue;
      row.push(e);
      groups.set(e.s.family, row);
    }
    const ranked = Array.from(groups.values())
      .map((g) => ({ g, value: g.reduce((v, e) => v + e.score, 0) }))
      .sort((a, b) => b.value - a.value);
    const best = ranked[0];
    if (!best || best.value < (ranked[1]?.value ?? 0) * 1.25) return;
    const group = best.g.map((e) => e.s);
    // A lone observation can adjust only the same style on its own block.
    if (group.length === 1 && (best.g[0]!.d > 95 || group[0]!.family !== base)) return;
    if (group[0]!.family !== base && (best.value < 0.38 || best.g[0]!.d > 155)) return;
    return result(group, false);
  }
}
export function photoCredits() {
  return (
    [
      'Street photographs used for measurements and visual classification. No source pixels distributed.',
      'Photographic observations and adaptations credited under CC BY-SA 2.0 · https://creativecommons.org/licenses/by-sa/2.0/',
      ...[...observations, ...streetSources].map(
        (s) => s.title + ' · ' + s.author + ' · ' + s.page,
      ),
    ].join('\n') + '\n'
  );
}
