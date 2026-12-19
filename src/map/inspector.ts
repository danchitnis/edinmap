import { CanvasTexture, Vector3, type PerspectiveCamera } from 'three';
import {
  along,
  profile,
  reverse,
  shift,
  type Selection,
  type Point,
  type Ground,
} from './slope.ts';
import { pivot, exaggeration, highlight, highlightArea, streetArea } from './terrain.ts';

type Measurement = NonNullable<ReturnType<typeof profile>>;

// The ribbon is a ground texture, so the surface pass can hide it beneath trees.
function ribbon() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 4;
  highlight.value = texture;
  let previous: Selection | undefined;
  let complete = false;
  let showBand = false;
  return (measurement: Measurement, selection: Selection, sample: Ground, ready: boolean) => {
    const pts = measurement.points;
    const middle = pts[10]!;
    const left = middle.x - 32,
      top = middle.z - 32;
    highlightArea.value.set(left, top, 64);
    const band = !!selection.mapped && streetArea.value.z > 0;
    if (previous === selection && complete === ready && band === showBand) return;
    showBand = band;
    complete = ready;
    previous = selection;
    ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    ctx.clearRect(0, 0, 2048, 2048);
    const xy = (i: number): Point => [(pts[i]!.x - left) * 32, (pts[i]!.z - top) * 32];

    // Encode the longitudinal grade for each adjoining 10 m stretch in the red
    // channel. The fragment shader applies the same palette as the ground legend.
    if (showBand) {
      ctx.lineCap = 'butt';
      for (const casing of [true, false]) {
        for (let step = -3; step <= 3; step++) {
          const span = shift(selection, step * 10);
          if (!span) continue;
          const run = step === 0 ? measurement : profile(span, sample);
          if (!run) continue;
          ctx.beginPath();
          run.points.forEach(({ x, z }, i) => {
            const u = (x - left) * 32,
              v = (z - top) * 32;
            if (i === 0) ctx.moveTo(u, v);
            else ctx.lineTo(u, v);
          });
          ctx.strokeStyle = casing
            ? '#0a2031'
            : 'rgb(' + Math.min(255, Math.round(Math.abs(run.grade) * 16)) + ',0,0)';
          ctx.lineWidth = casing ? 77 : 69;
          ctx.stroke();
        }
      }
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(...xy(0));
    for (let i = 1; i <= 20; i++) ctx.lineTo(...xy(i));
    ctx.strokeStyle = '#071726';
    ctx.lineWidth = 27;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 14;
    ctx.stroke();
    for (const index of [0, 20]) {
      ctx.beginPath();
      ctx.arc(...xy(index), 23, 0, 2 * Math.PI);
      ctx.fillStyle = index === 0 ? '#7dd3fc' : 'white';
      ctx.fill();
      ctx.strokeStyle = '#071726';
      ctx.lineWidth = 10;
      ctx.stroke();
    }
    for (const index of [6, 14]) {
      const [x, y] = xy(index),
        [nextX, nextY] = xy(index + 1);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(nextY - y, nextX - x));
      ctx.beginPath();
      ctx.moveTo(-12, -18);
      ctx.lineTo(6, 0);
      ctx.lineTo(-12, 18);
      ctx.strokeStyle = '#071726';
      ctx.lineWidth = 19;
      ctx.stroke();
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.restore();
    }
    texture.needsUpdate = true;
  };
}

export function inspector(refresh: () => void, focus: (point: Point) => void) {
  const paint = ribbon();
  const root = document.querySelector<HTMLElement>('#measure')!;
  const name = document.querySelector<HTMLElement>('#road-name')!;
  const grade = document.querySelector<HTMLElement>('#grade')!;
  const delta = document.querySelector<HTMLElement>('#rise')!;
  const hint = document.querySelector<HTMLElement>('#hint')!;
  const trace = document.querySelector<SVGPolylineElement>('#profile')!;
  const flip = document.querySelector<HTMLButtonElement>('#reverse')!;
  const next = document.querySelector<HTMLButtonElement>('#advance')!;
  const back = document.querySelector<HTMLButtonElement>('#back')!;
  const startLabel = document.querySelector<HTMLElement>('#start-point')!;
  const endLabel = document.querySelector<HTMLElement>('#end-point')!;
  let selection: Selection | undefined;
  let centre: Point | undefined;
  function select(s: Selection | undefined) {
    selection = s;
    centre = s && along(s.line.path, s.start + 5 * s.sign);
    if (centre) focus(centre);
    refresh();
  }
  flip.onclick = () => {
    if (selection) select(reverse(selection));
  };
  next.onclick = () => {
    if (selection) select(shift(selection, 10));
  };
  back.onclick = () => {
    if (selection) select(shift(selection, -10));
  };

  function update(camera: PerspectiveCamera, target: Vector3, sample: Ground, ready: boolean) {
    const run = selection && profile(selection, sample);
    const length = camera.position.distanceTo(target);
    const nearby =
      centre &&
      Math.hypot(centre[0] - target.x, centre[1] - target.z) < length * 0.3 &&
      length < 260;
    const visible = run && nearby;
    for (const control of [flip, next, back]) control.disabled = !visible;
    startLabel.hidden = endLabel.hidden = !visible;
    highlightArea.value.z = 0;
    root.classList.toggle('empty', !visible);
    if (!selection || !visible) {
      hint.textContent = !nearby
        ? 'Tap a road or path to check the next 10 m'
        : ready
          ? 'No continuous ground data here. Try a nearby point.'
          : 'Reading the 50 cm terrain grid…';
      return;
    }
    next.disabled = !shift(selection, 10);
    back.disabled = !shift(selection, -10);
    name.textContent = selection.line.name;
    const rise = Math.sign(run.rise) * Math.round(Math.abs(run.rise) * 100);
    const signed = rise > 0 ? '+' : rise < 0 ? '−' : '';
    grade.textContent = signed + (Math.abs(rise) / 10).toFixed(1) + '%';
    delta.textContent =
      rise === 0
        ? 'Level over 10 m'
        : Math.abs(rise) + ' cm ' + (rise > 0 ? 'rise' : 'fall') + ' in 10 m';
    const min = Math.min(...run.points.map((p) => p.h));
    const max = Math.max(...run.points.map((p) => p.h));
    const range = Math.max(0.5, max - min);
    trace.setAttribute(
      'points',
      run.points
        .map((p, i) => [i * 6, 20 - (32 * (p.h - (min + max) / 2)) / range].join(','))
        .join(' '),
    );
    paint(run, selection, sample, ready);
    for (const [i, label] of [
      [0, startLabel],
      [20, endLabel],
    ] as const) {
      const { x, z, h } = run.points[i]!;
      const point = new Vector3(x, pivot.value + (h - pivot.value) * exaggeration.value, z).project(
        camera,
      );
      label.style.left = ((1 + point.x) * innerWidth) / 2 + 'px';
      label.style.top = ((1 - point.y) * innerHeight) / 2 + 'px';
      label.hidden = length > 130 || point.z > 1 || point.z < -1;
    }
  }
  function clear() {
    selection = undefined;
    centre = undefined;
    startLabel.hidden = endLabel.hidden = true;
    highlightArea.value.z = 0;
  }
  function unmappedStart() {
    if (selection && !selection.mapped) return along(selection.line.path, selection.start);
    return;
  }
  return { select, update, clear, unmappedStart };
}
