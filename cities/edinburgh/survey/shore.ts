import type { Edge } from '../../../shared/tile.ts';

// The Shore, cell 227. Mapped gangway centrelines in decimetres. The
// surface grid hits upperworks at the first Ocean Mist landing (116) and
// above La Belle Esperance (89). The span table either has no fit or
// extrapolates water level to the hull. Interpolate to deck, not roof.
// These landing estimates use the clear adjacent deck and quay returns.
const sections = new Map<string, [number, number]>();
function gangway(points: [number, number, number][]) {
  for (let i = 1; i < points.length; i++) {
    const [x, z, y] = points[i - 1]!,
      [u, v, h] = points[i]!;
    sections.set([x, z, u, v].join(), [y, h]);
  }
}
gangway([
  [46059, -40991, 54],
  [46097, -40985, 54],
  [46135, -40979, 49],
  [46173, -40973, 45],
  [46211, -40967, 45],
]);
gangway([
  [46023, -40779, 54],
  [46070, -40769, 51],
  [46117, -40760, 48],
  [46164, -40750, 45],
]);
gangway([
  [46204, -41620, 43],
  [46248, -41615, 43],
  [46293, -41609, 43],
  [46337, -41604, 43],
]);
gangway([
  [46220, -41758, 43],
  [46267, -41754, 43],
  [46263, -41721, 43],
  [46307, -41715, 43],
  [46351, -41709, 43],
]);

export function shoreLanding(e: Edge) {
  if (e[0] < 46023 || e[0] > 46307 || e[1] < -41758 || e[1] > -40760) return;
  return sections.get(e.slice(0, 4).join());
}

export function prepareShore(edges: Edge[]) {
  for (const e of edges) {
    const levels = shoreLanding(e);
    if (levels) [e[4], e[5], e[6]] = [...levels, 9];
  }
}
