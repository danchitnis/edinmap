import { travelRuntime } from '../runtime.ts';
const runtime = travelRuntime(() => undefined);
type Floor = (x: number, z: number, previous: number) => number | undefined;
type Position = { x: number; y: number; z: number };

export function walkProfile(at: Position, dx: number, dz: number, floor: Floor) {
  const values = runtime.survey(at.x, at.y, at.z, dx, dz, floor);
  const points: { distance: number; rise: number }[] = [];
  for (let i = 0; i < 21; i++) {
    const height = values[i]!;
    if (Number.isFinite(height)) points.push({ distance: (i - 10) * 0.5, rise: height - at.y });
  }
  return { points, grade: Number.isFinite(values[21]) ? values[21] : undefined };
}
export function paceFactor(grade: number | undefined) {
  return runtime.pace(grade ?? 0);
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
