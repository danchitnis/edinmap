type Floor = (x: number, z: number, previous: number) => number | undefined;
type Position = { x: number; y: number; z: number };

const spacing = 0.5;
const radius = 10; // 5 m each way, matching the native survey spacing.
export const maxStep = 0.54;

// Follow the current level independently on each side of the walker. A
// missing sample or a drop off a bridge ends the visible line on that side.
export function walkProfile(at: Position, dx: number, dz: number, floor: Floor) {
  const points = [{ distance: 0, rise: 0 }];
  for (const sign of [-1, 1]) {
    let y = at.y;
    for (let i = 1; i <= radius; i++) {
      const distance = i * spacing * sign;
      const h = floor(at.x + dx * distance, at.z + dz * distance, y);
      if (h === undefined || !Number.isFinite(h) || Math.abs(h - y) > maxStep) break;
      y = h;
      const point = { distance, rise: y - at.y };
      if (sign < 0) points.unshift(point);
      else points.push(point);
    }
  }
  // The median of longer slopes through the central four metres rejects
  // isolated noisy heights. At a wall, use the available side only.
  const local = points.filter((p) => Math.abs(p.distance) <= 2);
  const slopes: number[] = [];
  for (const a of local)
    for (const b of local) {
      const run = b.distance - a.distance;
      if (run >= 1.5) slopes.push((b.rise - a.rise) / run);
    }
  slopes.sort((a, b) => a - b);
  const mid = Math.floor(slopes.length / 2);
  const grade = slopes.length ? (slopes[mid]! + slopes[slopes.length - 1 - mid]!) / 2 : undefined;
  return { points, grade };
}

// The slider sets the level-ground pace. A gentle descent gives up to
// 15% extra speed. Steep descents require shorter steps as well.
export function paceFactor(grade: number | undefined) {
  if (grade === undefined) return 1;
  if (grade >= 0) return Math.max(0.32, Math.exp(-3.5 * grade));
  const descent = -grade;
  if (descent <= 0.075) return 1 + 0.15 * (1 - (1 - descent / 0.075) ** 2);
  return Math.max(0.4, 1.15 * Math.exp(-18 * (descent - 0.075) ** 2));
}

export function profileOverlay() {
  const panel = document.querySelector<HTMLElement>('#walk-profile')!;
  const gradient = panel.querySelector<HTMLElement>('#walk-gradient')!;
  const speed = panel.querySelector<HTMLElement>('#walk-pace span')!;
  const trend = panel.querySelector<SVGElement>('#walk-trend')!;
  const line = panel.querySelector<SVGPathElement>('#walk-line')!;
  const fill = panel.querySelector<SVGPathElement>('#walk-fill')!;
  function show({ points, grade }: ReturnType<typeof walkProfile>, pace: number) {
    const percent = grade === undefined ? undefined : Math.round(grade * 1000) / 10;
    const label = percent === undefined ? '—' : (percent > 0 ? '+' : '') + percent.toFixed(1) + '%';
    const velocity = pace.toFixed(1);
    if (panel.hidden || gradient.textContent !== label) {
      gradient.textContent = label;
      trend.style.visibility = percent === undefined ? 'hidden' : 'visible';
      trend.style.transform = `rotate(${-Math.sign(percent ?? 0) * 40}deg)`;
    }
    if (speed.textContent !== velocity) speed.textContent = velocity;
    // Fixed horizontal scale and a vertical range of at least one metre
    // keep the exact spot centred and avoid amplifying flat-street noise.
    const extent = Math.max(0.5, ...points.map((p) => Math.abs(p.rise)));
    const x = (distance: number) => 110 + distance * 22;
    const path =
      'M' +
      points
        .map(({ distance, rise }) => x(distance) + ',' + (22 - (18 * rise) / extent).toFixed(1))
        .join(' L');
    if (line.getAttribute('d') !== path) {
      line.setAttribute('d', path);
      fill.setAttribute('d', path + ' V44 H' + x(points[0]!.distance) + ' Z');
    }
    if (panel.hidden) panel.hidden = false;
  }
  return {
    show,
    hide: () => {
      panel.hidden = true;
    },
  };
}
