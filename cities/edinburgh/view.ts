// Local grid metres. Bearing runs clockwise from north, tilt from vertical (radians).
import view from './opening.json' with { type: 'json' };
export const openingView = { ...view, target: view.target as [number, number, number] };

// The original heat map remains available via a direct link.
export const terrainView = {
  hash: '#waverley',
  target: [3199, 61, -1233],
  distance: 2212,
  tilt: 0.804,
  bearing: 0,
} as const;
