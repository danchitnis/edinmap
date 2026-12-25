import { Vector3, type PerspectiveCamera } from 'three';
import {
  distance,
  profile,
  streetProfile,
  type StreetSampler,
  transect,
  type Ground,
  type Point,
} from './slope.ts';
import { pivot, exaggeration } from './terrain.ts';

function metres(m: number) {
  return m >= 1000 ? (m / 1000).toFixed(2) + ' km' : m.toFixed(1) + ' m';
}

function chart(heights: (number | undefined)[]) {
  const valid = heights.filter((h) => h !== undefined);
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const range = Math.max(0.5, max - min);
  return heights
    .map((h, i) => {
      if (h === undefined) return '';
      const x = (120 * i) / (heights.length - 1);
      const y = 20 - (32 * (h - (min + max) / 2)) / range;
      return (heights[i - 1] === undefined ? 'M' : 'L') + x + ',' + y;
    })
    .join('');
}

export function inspector(refresh: () => void) {
  const root = document.querySelector<HTMLElement>('#measure')!;
  const control = document.querySelector('select#measure-source');
  if (!(control instanceof HTMLSelectElement)) throw Error('Missing measurement surface');
  const source = control;
  const estimate = document.querySelector<HTMLElement>('#estimate-note')!;
  let revision = -1;
  const length = document.querySelector<HTMLElement>('#distance')!;
  const grade = document.querySelector<HTMLElement>('#grade')!;
  const delta = document.querySelector<HTMLElement>('#rise')!;
  const hint = document.querySelector<HTMLElement>('#hint')!;
  const trace = document.querySelector<SVGPathElement>('#profile')!;
  const route = document.querySelector<SVGPathElement>('#transect')!;
  const flip = document.querySelector<HTMLButtonElement>('#reverse')!;
  const reset = document.querySelector<HTMLButtonElement>('#clear')!;
  const startLabel = document.querySelector<HTMLElement>('#start-point')!;
  const endLabel = document.querySelector<HTMLElement>('#end-point')!;
  let a: Point | undefined, b: Point | undefined;
  let line: ReturnType<typeof transect> | undefined;
  let reading: ReturnType<typeof profile>;

  function select(start?: Point, end?: Point) {
    a = start;
    b = end;
    line = a && transect(a, b);
    reading = undefined;
    root.classList.add('empty');
    reset.hidden = !a;
    flip.hidden = !b;
    startLabel.hidden = endLabel.hidden = true;
    route.removeAttribute('d');
    hint.textContent = !a
      ? 'Choose a start point'
      : !b
        ? 'Choose an end point'
        : 'Reading ground heights…';
    refresh();
  }

  function pick(point: Point | undefined) {
    if (!point) {
      hint.textContent = 'Choose a point on the mapped ground';
    } else if (!a || b) select(point);
    else if (distance(a, point) < 0.5) hint.textContent = 'Choose a point at least 50 cm away';
    else select(a, point);
  }
  source.onchange = () => {
    estimate.hidden = source.value === 'terrain';
    select(a, b);
  };
  flip.onclick = () => select(b, a);
  reset.onclick = () => select();

  function update(
    camera: PerspectiveCamera,
    sample: Ground,
    preview: (x: number, z: number) => number | undefined,
    ready: boolean,
    surface: StreetSampler,
    version: number,
  ) {
    if (!line) return;
    const street = source.value !== 'terrain';
    const lower = source.value === 'lower';
    if (street && revision !== version) {
      reading = undefined;
      revision = version;
    }
    if (street) ready = true;
    if (b && !ready) {
      reading = undefined;
      root.classList.add('empty');
      hint.textContent = 'Reading ground heights…';
    }
    if (b && !reading && ready) {
      reading = street ? streetProfile(line, surface, lower) : profile(line, sample);
      if (reading) {
        const rise = Math.round(Math.abs(reading.rise) * 100);
        const percent = Math.round(Math.abs(reading.grade) * 10) / 10;
        const sign = !percent ? '' : reading.grade > 0 ? '+' : '−';
        length.textContent = 'A → B · ' + metres(line.run);
        grade.textContent = sign + percent.toFixed(1) + '%';
        delta.textContent = !rise
          ? 'Level'
          : (rise < 100 ? rise + ' cm' : (rise / 100).toFixed(2) + ' m') +
            (reading.rise > 0 ? ' rise' : ' fall');
        if (!Number.isFinite(reading.grade)) {
          grade.textContent = '—';
          delta.textContent = 'Gap between surfaces';
        }
        trace.setAttribute('d', chart(reading.heights));
        root.classList.remove('empty');
      } else {
        root.classList.add('empty');
        hint.textContent = street
          ? 'Street surface unavailable. Zoom into a modelled street.'
          : 'Ground data unavailable. Try another point.';
      }
    }
    // Project the ground trace on top of the map so tree canopies cannot hide it.
    const point = new Vector3();
    let path = '';
    let pen = 'M';
    let start: Point | undefined;
    startLabel.classList.remove('below');
    endLabel.classList.remove('below');
    for (const [i, entry] of line.points.entries()) {
      const [x, z] = entry.pos;
      const label = i === 0 ? startLabel : i === line.points.length - 1 ? endLabel : undefined;
      if (label) label.hidden = true;
      const h = reading ? reading.heights[i] : street ? surface(x, z, lower) : preview(x, z);
      if (h === undefined) {
        pen = 'M';
        continue;
      }
      point.set(x, pivot.value + (h - pivot.value) * exaggeration.value, z).project(camera);
      if (Math.abs(point.z) > 1) {
        pen = 'M';
        continue;
      }
      const left = ((1 + point.x) * innerWidth) / 2;
      const top = ((1 - point.y) * innerHeight) / 2;
      path += pen + left.toFixed(1) + ',' + top.toFixed(1);
      pen = 'L';
      if (label) {
        label.style.left = left + 'px';
        label.style.top = top + 'px';
        label.hidden = false;
        // Put the lower label under its dot when the points are close.
        if (label === startLabel) start = [left, top];
        else if (start && Math.abs(left - start[0]) < 32 && Math.abs(top - start[1]) < 48)
          (top >= start[1] ? endLabel : startLabel).classList.add('below');
      }
    }
    route.setAttribute('d', path);
  }

  return {
    pick,
    update,
    clear: () => select(),
    get surfaceMode() {
      return source.value;
    },
    get patches() {
      if (source.value !== 'terrain') return [];
      return line?.patches ?? [];
    },
  };
}
