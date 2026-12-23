// A housing group is a set of nearby photographs of one building type.
// A cluster is a connected set of compatible survey footprints. Every
// member must have its own photographic support inside a bounded radius.
import type { Building, Detail } from '../data.ts';
import type { Observation } from './index.ts';
import { SpatialIndex } from '../../../shared/spatial.ts';

export type Housing = {
  group: string;
  base?: 'brick';
  coping?: 'red';
  form:
    | 'terrace'
    | 'townhouse'
    | 'bungalow'
    | 'villa'
    | 'tenement'
    | 'flats'
    | 'tower'
    | 'house'
    | 'cottage';
  roof: 'slate' | 'tile' | 'brown' | 'grey' | 'unknown';
};
export const roofs = { slate: 0x474c54, tile: 0x985641, brown: 0x715648, grey: 0x666568 };
export const spacing = {
  terrace: 2.76,
  townhouse: 3.35,
  bungalow: 3.48,
  villa: 3.24,
  tenement: 2.78,
  flats: 3.24,
  tower: 3.12,
  house: 3.1,
  cottage: 2.8,
};
type Sample = Observation & { housing: Housing };
type Site = {
  x: number;
  z: number;
  h: number;
  area: number;
  kind: number;
  levels: number;
  flat: boolean;
  old: boolean;
  key: string;
  id: number;
};
type Candidate = { site: Site; refs: Sample[]; distance: number; cluster?: string };
function compatible(s: Site, photo: Sample) {
  const { kind: k, h, area: a, levels: l } = s;
  const { form } = photo.housing;
  if (l && Math.abs(l - photo.floors) > (form === 'tower' ? 3 : 1)) return false;
  // A Georgian row can contain both single houses and subdivided properties.
  // Do not propagate the tall sash rhythm into mews, flat roofs or office blocks.
  if (form === 'townhouse')
    return [1, 2, 3, 7].includes(k) && !s.flat && h >= 13 && h <= 23 && a >= 85 && a <= 540;
  if (s.old && !['tenement', 'villa', 'cottage'].includes(form)) return false;
  if (form === 'tower') return h >= 26 && a > 155 && a < 1250 && (k === 4 || k === 2);
  if (k === 4 || h > 23 || a > 1050) return false;
  if (form === 'tenement') return k !== 1 && h >= 11.6 && a >= 75;
  if (form === 'villa') return !s.flat && h >= 7.1 && h <= 13.6 && a >= 57 && a < 306;
  if (form === 'flats')
    return k !== 1 && a >= 93 && h >= 8.7 && h / photo.floors >= 2.48 && h / photo.floors <= 4.18;
  if (k !== 1 || s.flat || a < 36) return false;
  if (form === 'cottage') return h < 6.6 && a <= 400;
  if (form === 'bungalow') return h < 6.95 && a < 185;
  if (form === 'terrace') return h >= 5.65 && h <= 9.1 && (a <= 95 || a >= 140);
  return h >= 5.8 && h <= 10.8 && a <= 235;
}
function radius(p: Sample) {
  switch (p.housing.form) {
    case 'townhouse':
      return 125;
    case 'tower':
      return 240;
    case 'flats':
      return 215;
    case 'cottage':
      return 90;
    case 'villa':
      return 180;
    default:
      return 170;
  }
}
export class HousingGroups {
  private photos = new SpatialIndex<Sample>();
  private sites: Site[] = [];
  private matches = new Map<string, Candidate>();
  constructor(data: Observation[]) {
    const groups = new Map<string, Observation>();
    for (const s of data) {
      if (!s.housing) continue;
      const old = groups.get(s.housing.group);
      if (
        old &&
        (old.family !== s.family ||
          old.floors !== s.floors ||
          old.housing!.form !== s.housing.form ||
          old.housing!.roof !== s.housing.roof ||
          old.housing!.coping !== s.housing.coping ||
          old.housing!.base !== s.housing.base)
      )
        throw Error('Inconsistent housing group ' + s.housing.group);
      groups.set(s.housing.group, s);
      this.photos.insert(s.x, s.z, s.x, s.z, 260, s as Sample);
    }
  }
  add(b: Building, info: Detail | undefined, x: number, z: number, cell: number, part: number) {
    if (
      !this.photos.at(x, z).length ||
      ![1, 2, 3, 4, 7].includes(b[3]) ||
      b[5] ||
      info?.parts?.length ||
      info?.tower
    )
      return;
    const r = b[6][0]!;
    let twice = 0;
    for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length;
      twice += r[i]! * r[j + 1]! - r[j]! * r[i + 1]!;
    }
    this.sites.push({
      x,
      z,
      area: Math.abs(twice) / 200,
      kind: b[3],
      h: (info?.r?.[1] ?? b[2]) / 10,
      levels: info?.l ?? 0,
      flat: info?.r ? info.r[2] === 0 : b[7]?.[0] === 'flat',
      old: !!info?.historic,
      key: cell + '/' + part,
      id: b[0],
    });
  }
  private choose(site: Site): Candidate | undefined {
    const { x, z } = site;
    const support = new Map<string, { p: Sample; d: number }[]>();
    for (const p of this.photos.at(x, z)) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > radius(p) || !compatible(site, p)) continue;
      const row = support.get(p.housing.group) ?? [];
      row.push({ p, d });
      support.set(p.housing.group, row);
    }
    const ranked = [];
    for (const row of support.values()) {
      row.sort((a, b) => a.d - b.d || a.p.id - b.p.id);
      const near = row[0]!;
      const views = row
        .filter(({ p }, i) => !i || Math.hypot(p.x - near.p.x, p.z - near.p.z) > 18)
        .slice(0, 3);
      if (views.length === 1 && near.d > Math.min(115, radius(near.p) * 0.72)) continue;
      const score = views.reduce((v, { d }, i) => v + (i ? 0.42 : 1) / (1 + (d / 65) ** 2), 0);
      ranked.push({ score, distance: near.d, refs: views.map((t) => t.p) });
    }
    ranked.sort((a, b) => b.score - a.score || a.refs[0]!.id - b.refs[0]!.id);
    const best = ranked[0];
    if (!best || best.score < (ranked[1]?.score ?? 0) * 1.17) return;
    return { site, refs: best.refs, distance: best.distance };
  }
  fit() {
    const index = new SpatialIndex<Candidate>(),
      pending = new Set<Candidate>();
    this.matches.clear();
    for (const site of this.sites) {
      const c = this.choose(site);
      if (!c) continue;
      pending.add(c);
      index.insert(site.x, site.z, site.x, site.z, 62, c);
    }
    for (const start of pending) {
      pending.delete(start);
      const queue = [start],
        profile = start.refs[0]!.housing;
      const gap = profile.form === 'flats' || profile.form === 'tower' ? 62 : 39;
      for (const a of queue) {
        const s = a.site;
        for (const b of index.at(s.x, s.z)) {
          if (!pending.has(b) || b.refs[0]!.housing.group !== profile.group) continue;
          const t = b.site;
          if (
            Math.hypot(t.x - s.x, t.z - s.z) > gap ||
            Math.max(s.h, t.h) > Math.min(s.h, t.h) * 1.32 ||
            Math.max(s.area, t.area) > Math.min(s.area, t.area) * 3.25 ||
            s.flat !== t.flat
          )
            continue;
          queue.push(b);
          pending.delete(b);
        }
      }
      // An isolated plan, even on the right street, is poor evidence for a row.
      if (
        queue.length < 2 ||
        !queue.some((c) => c.distance <= (profile.form === 'tower' ? 90 : 55))
      )
        continue;
      const root = queue.map((c) => c.site.key).sort()[0]!;
      for (const c of queue) {
        c.cluster = profile.group + '/' + root;
        this.matches.set(c.site.key, c);
      }
    }
  }
  match(cell: number, part: number, id: number) {
    const hit = this.matches.get(cell + '/' + part);
    if (hit && hit.site.id !== id) throw Error('Changed housing footprint');
    return hit;
  }
}
