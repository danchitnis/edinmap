export const routes = [
  'aerial',
  'mile',
  'dean',
  'seat500',
  'seat5000',
  'seat10000',
  'night',
  'turn',
  'sustained',
] as const;
export type Route = (typeof routes)[number];
export const timerSamples = 12;
export const presets = ['Performance', 'Ultra', 'Cinematic'] as const;
export type Preset = (typeof presets)[number];
export const extras = {
  detail: { radius: 500 },
  range: { radius: 750 },
  shadow: { shadow: 3 },
  shadow4k: { shadow: 4 },
  reflection: { glass: 3 },
  foliage: { leaves: 3 },
  combined: { radius: 500, shadow: 3, glass: 3, leaves: 3 },
  maximum: { radius: 750, shadow: 4, glass: 3, leaves: 3 },
} satisfies Record<string, { radius?: number; shadow?: number; glass?: number; leaves?: number }>;
export type Extra = keyof typeof extras;
export type Job = {
  route: Route;
  profile: Preset;
  extra?: Extra;
  seconds: number;
  repeat: number;
};
