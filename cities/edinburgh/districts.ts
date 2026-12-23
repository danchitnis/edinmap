import { roofs } from './survey/housing.ts';
import type { PhotoIndex, Evidence } from './survey/index.ts';
// Desktop art direction in local map metres. Anchors describe tendencies,
// never administrative boundaries or claims about individual buildings.
import type { Building, Detail } from './data.ts';
export const palettes = {
  ashlar: [0xc6b69c, 0xcfbea0, 0xb4aa96, 0xb2a288],
  redstone: [0xa36650, 0xaf725a, 0xc49273, 0x997665],
  coastal: [0xe0cfad, 0xc4c7b4, 0xe2dacf, 0xbd8875, 0xc1ad93],
  brick: [0x965746, 0x9e604d, 0xad785e, 0x8a6257],
  harling: [0xd2c8b4, 0xded7c6, 0xb9b4a7, 0xcab999],
  works: [0x77818a, 0x8c999f, 0x6c7d86, 0xaaa7a0],
  modern: [0xbdbfbd, 0xe0dacf, 0x967a69, 0x8a97a0],
  villa: [0xc3ae8e, 0xb69a79, 0xb49985, 0xcebe9f],
  tenement: [0x96826f, 0xb29b82, 0xa48e72, 0x887b6c],
};
export type Family = keyof typeof palettes;
type Area =
  | 'terrace'
  | 'historic'
  | 'sandstone'
  | 'shore'
  | 'seaside'
  | 'suburb'
  | 'estate'
  | 'docks'
  | 'village';
const centres: [number, number, number, Area][] = [
  [2720, -1760, 780, 'terrace'],
  [2030, -2000, 550, 'terrace'],
  [1780, -1140, 590, 'terrace'],
  [3210, -1060, 870, 'historic'],
  [3900, -1290, 510, 'historic'],
  [1520, -1430, 370, 'historic'],
  [3530, -2190, 565, 'terrace'],
  [2950, 340, 750, 'sandstone'],
  [2070, 650, 730, 'sandstone'],
  [3970, 150, 820, 'sandstone'],
  [560, 175, 810, 'sandstone'],
  [1330, -260, 480, 'sandstone'],
  [4190, -2910, 755, 'sandstone'],
  [5070, -2060, 780, 'sandstone'],
  [4600, -3980, 680, 'shore'],
  [3860, -3840, 520, 'shore'],
  [3080, -4500, 440, 'shore'],
  [4180, -4750, 600, 'docks'],
  [1100, -4700, 880, 'docks'],
  [5400, -4370, 720, 'docks'],
  [7730, -1830, 815, 'seaside'],
  [8860, -1110, 930, 'seaside'],
  [11650, -200, 845, 'seaside'],
  [-9460, -5800, 680, 'village'],
  [-4090, -3610, 650, 'village'],
  [-8800, 1845, 545, 'village'],
  [-6220, 6010, 850, 'village'],
  [6000, -200, 410, 'village'],
  [10620, 5220, 680, 'village'],
  [-2650, 2680, 990, 'estate'],
  [7050, 820, 1100, 'estate'],
  [-475, -3500, 1150, 'estate'],
  [880, 3470, 790, 'estate'],
  [4990, 3500, 1200, 'estate'],
  [5530, -3000, 630, 'estate'],
  [-3460, 1440, 1220, 'docks'],
  [9350, 1000, 750, 'docks'],
  [-1800, 1610, 780, 'docks'],
];
function mix(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export function areaAt(x: number, z: number): Area {
  let best = 0,
    area: Area = 'suburb';
  for (const [a, b, r, k] of centres) {
    const score = 1 - ((a - x) ** 2 + (b - z) ** 2) / (r * r);
    if (score > best) {
      best = score;
      area = k;
    }
  }
  return area;
}
function family(
  area: Area,
  kind: number,
  h: number,
  flat: boolean,
  old: boolean,
  r: number,
): Family {
  if (kind === 5) return 'works';
  if (!old && (h > 245 || (flat && (kind === 4 || h > 135)))) return 'modern';
  if (area === 'terrace' || kind === 3) return 'ashlar';
  if (area === 'historic' || kind === 7) return 'tenement';
  if (area === 'shore')
    return flat ? 'modern' : r < 0.43 ? 'brick' : r < 0.78 ? 'tenement' : 'coastal';
  if (area === 'seaside') return r < 0.68 ? 'coastal' : 'redstone';
  if (old) return r < 0.6 ? 'villa' : 'tenement';
  if (area === 'sandstone') return r < 0.64 ? 'redstone' : h < 92 ? 'villa' : 'tenement';
  if (area === 'village') return r < 0.52 ? 'coastal' : 'villa';
  if (area === 'estate') return h > 130 ? 'modern' : r < 0.56 ? 'harling' : 'brick';
  if (area === 'docks') return kind === 4 || flat ? 'modern' : 'brick';
  return h > 115
    ? flat
      ? 'modern'
      : 'tenement'
    : r < 0.47
      ? 'villa'
      : r < 0.86
        ? 'harling'
        : 'brick';
}
export function centre(b: Building) {
  const ring = b[6][0]!;
  let x = 0,
    z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
  }
  return [x / (5 * ring.length), z / (5 * ring.length)] as const;
}
export type Architecture = {
  style: number;
  color: number;
  roof: number;
  trim: number;
  family: Family;
  source: 'mapped' | 'nearby' | 'estimated' | 'observed' | 'local';
  evidence?: Evidence;
};
type Example = { x: number; z: number; kind: number; h: number; color: number; id: number };
export class Colours {
  private readonly survey: PhotoIndex | undefined;
  constructor(survey?: PhotoIndex) {
    this.survey = survey;
  }
  private bins = new Map<string, Example[]>();
  add(b: Building, info: Detail | undefined, cell = -1, part = -1) {
    if (this.survey && cell >= 0) this.survey.housing.add(b, info, ...centre(b), cell, part);
    if (info?.c === undefined || info.historic || b[5]) return;
    const [x, z] = centre(b),
      key = Math.floor(x / 100) + '/' + Math.floor(z / 100);
    const group = this.bins.get(key) ?? [];
    group.push({ x, z, kind: b[3], h: b[2], id: b[0], color: info.c });
    this.bins.set(key, group);
  }
  nearby(b: Building, x: number, z: number) {
    const candidates: Example[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        for (const e of this.bins.get(Math.floor(x / 100) + i + '/' + (Math.floor(z / 100) + j)) ??
          [])
          if (
            e.id !== b[0] &&
            e.kind === b[3] &&
            Math.abs(e.h - b[2]) < 40 &&
            (e.x - x) ** 2 + (e.z - z) ** 2 <= 95 ** 2
          )
            candidates.push(e);
      }
    // A single unusual painted house should not recolour a street.
    return candidates.find((e) => candidates.some((q) => q.id !== e.id && q.color === e.color))
      ?.color;
  }
  describe(b: Building, info?: Detail, cell = -1, part = -1): Architecture | undefined {
    const [id, , h, k, , model] = b;
    if (
      !k ||
      k === 6 ||
      model ||
      info?.parts?.length ||
      info?.tower ||
      h < 38 ||
      [85938156, 85935752, 610023924, 577562456, 577562476, 141672882, 141653012].includes(id)
    )
      return;
    const [x, z] = centre(b);
    const area = areaAt(x, z),
      seed = mix(id);
    const block = mix(Math.floor(x / 85) * 13331 + Math.floor(z / 85));
    const flat = info?.r ? info.r[2] === 0 : b[7]?.[0] === 'flat';
    let f = family(area, k, h, flat, !!info?.historic, block * 0.74 + seed * 0.26);
    const photo = this.survey?.match(b, info, x, z, f, cell, part);
    if (photo) f = photo.family;
    const mapped = info?.historic ? undefined : info?.c;
    const local =
      mapped === undefined && !photo?.housing && photo?.kind !== 'observed'
        ? this.nearby(b, x, z)
        : undefined;
    const evidence = mapped ?? local;
    if (evidence === 0xa36450) f = 'brick';
    if (evidence === 0x72888f || evidence === 0x889099) f = k === 5 ? 'works' : 'modern';
    if (evidence === 0xd3cabb) f = 'harling';
    const choices = palettes[f];
    const shade = choices[Math.floor(mix(id + 37) * choices.length)]!;
    const prior = shade - Math.floor(seed * 10) * 0x010101;
    const color =
      mapped ??
      (photo?.kind === 'observed' ? photo.colour(prior) : (local ?? photo?.colour(prior) ?? prior));
    const roof =
      photo?.housing && photo.housing.roof !== 'unknown'
        ? roofs[photo.housing.roof]
        : (f === 'brick' || f === 'harling' || f === 'coastal') && block > 0.51
          ? 0x945941
          : f === 'modern' || f === 'works'
            ? 0x68727c
            : 0x454d5a + Math.floor(seed * 17) * 0x010101;
    const trim =
      f === 'brick'
        ? 0xd5b797
        : f === 'modern' || f === 'works'
          ? 0x47545b
          : f === 'redstone'
            ? 0xc58e6e
            : f === 'coastal' || f === 'harling'
              ? 0xe2dbca
              : 0xb2a187;
    return {
      style: 11 + Object.keys(palettes).indexOf(f) + (k === 8 ? 40 : info?.d?.length ? 20 : 0),
      color,
      roof,
      trim,
      family: f,
      source:
        mapped !== undefined
          ? 'mapped'
          : photo?.kind === 'observed'
            ? 'observed'
            : local !== undefined
              ? 'nearby'
              : (photo?.kind ?? 'estimated'),
      ...(photo ? { evidence: photo } : {}),
    };
  }
}
