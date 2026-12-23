// Audit boundary in local metres, from pipeline/bypass.py. The A720 is an
// open arc. For the survey we extend both ends north to the Firth of Forth.
import outline from './bypass.json' with { type: 'json' };

const edges = outline.map((p, i) => {
  const q = outline[(i + 1) % outline.length]!;
  return [p[0]!, p[1]!, q[0]!, q[1]!] as const;
});

export function insideBypass([x, z]: readonly [number, number]) {
  let inside = false;
  for (const [ax, az, bx, bz] of edges) {
    if (z < Math.min(az, bz) || z >= Math.max(az, bz)) continue;
    if (x < ax + ((z - az) * (bx - ax)) / (bz - az)) inside = !inside;
  }
  return inside;
}
