import { MathUtils, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inspector } from './inspector.ts';
import { along, type Point } from './slope.ts';
import type { Layer } from './grid.ts';
import { createStream } from './stream.ts';
import { exaggeration, pivot, slopes } from './terrain.ts';

function element<T extends Element = HTMLElement>(selector: string) {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error('Missing element ' + selector);
  return found;
}

export function start() {
  const canvas = element<HTMLCanvasElement>('canvas');
  const dialog = element<HTMLDialogElement>('dialog');
  element('#about').onclick = () => dialog.showModal();
  element('#close').onclick = () => dialog.close();
  const fullscreen = element('#fullscreen');
  if (!document.fullscreenEnabled) fullscreen.hidden = true;
  fullscreen.onclick = () => {
    const action = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    void action.catch(() => {
      fullscreen.hidden = true;
    });
  };
  document.onfullscreenchange = () => {
    const label = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
    fullscreen.title = label;
    fullscreen.setAttribute('aria-label', label);
    element('#fullscreen use').setAttribute(
      'href',
      document.fullscreenElement ? '#i-exit' : '#i-full',
    );
  };
  const message = element('#message');
  const spinner = element('.spinner');
  const progress = element('#status');
  const retry = element('#retry');
  const spacing = element('#spacing');
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!context) {
    message.textContent =
      'This map needs WebGL 2. Enable hardware acceleration or try another browser.';
    spinner.hidden = true;
    spacing.textContent = 'WebGL unavailable';
    return;
  }
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const camera = new PerspectiveCamera(32, 1, 2, 160000);
  const scene = new Scene();
  const controls = new OrbitControls(camera, canvas);
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI * 0.463;
  controls.minDistance = 24;
  controls.zoomToCursor = true;
  controls.zoomSpeed = 1.35;
  controls.listenToKeyEvents(canvas);
  let ready = false;
  let layer: Layer = 'dtm';
  let scheduled = false;
  let moving = false;
  let settle = 0;
  let atHome = true;
  let tween = 0;
  const compass = element('#compass');
  const markers = Array.from(document.querySelectorAll<HTMLButtonElement>('.marker'));
  const places = element('#places');
  const stream = createStream(scene, refresh, (state) => {
    ready = !state.loading || state.failed;
    progress.hidden = !state.failed && !state.loading;
    progress.classList.toggle('partial', state.visible);
    spinner.hidden = state.failed;
    retry.hidden = !state.failed;
    message.textContent = state.failed
      ? state.visible
        ? 'Some data unavailable'
        : 'Could not load LiDAR'
      : state.visible
        ? 'Loading detail'
        : layer === 'dtm'
          ? 'Loading terrain'
          : 'Loading surface';
    spacing.textContent = state.visible
      ? 16 / 2 ** state.depth + ' m grid'
      : state.failed
        ? 'Offline'
        : 'Connecting';
  });
  retry.onclick = stream.retry;

  let streetsLayer: ReturnType<typeof import('./streets').streets> | undefined;
  const streetsButton = element('#streets');
  const streetNotice = element('#street-notice');
  async function toggleStreets(enabled: boolean) {
    streetsButton.setAttribute('aria-pressed', String(enabled));
    element('#osm').hidden = !enabled;
    streetNotice.hidden = true;
    try {
      if (enabled && !streetsLayer) {
        const { streets } = await import('./streets');
        streetsLayer ??= streets(refresh);
      }
      const active = streetsButton.getAttribute('aria-pressed') === 'true';
      streetsLayer?.enable(active);
      // Retry snapping from the original tap after a street service outage.
      if (active && slopes.value && controls.getDistance() < 235) pick ??= ruler.unmappedStart();
    } catch {
      streetNotice.hidden = !enabled;
    }
  }
  streetsButton.onclick = () => {
    void toggleStreets(streetsButton.getAttribute('aria-pressed') !== 'true');
  };
  streetNotice.onclick = () => {
    void toggleStreets(true);
  };

  const mound: Point = [2896.7, -1233.1];
  let pick: Point | undefined;
  let anchor: Point | undefined;
  const ruler = inspector(refresh, (point) => {
    anchor = point;
    // A ten metre step and its reverse keep a constant camera heading.
    const offset = new Vector3(
      point[0],
      stream.precise(...point) ?? stream.sample('dtm', ...point) ?? controls.target.y,
      point[1],
    );
    camera.position.add(offset.clone().sub(controls.target));
    controls.target.copy(offset);
    camera.updateMatrixWorld();
  });
  const streetView = element('#slope-view');
  const cityView = element('#city-view');
  function mode(enabled: boolean) {
    slopes.value = enabled;
    element('main').toggleAttribute('data-slopes', enabled);
    streetView.setAttribute('aria-pressed', String(enabled));
    cityView.setAttribute('aria-pressed', String(!enabled));
    pick = anchor = undefined;
    ruler.clear();
  }
  function inspect(point: Point, initial = false) {
    atHome = false;
    cancelAnimationFrame(tween);
    if (!slopes.value || initial) {
      mode(true);
      if (streetsButton.getAttribute('aria-pressed') !== 'true') void toggleStreets(true);
    }
    ruler.clear();
    pick = point;
    anchor = undefined;
    const h = stream.precise(...point) ?? stream.sample('dtm', ...point) ?? 0;
    const distance =
      initial || controls.getDistance() > 200
        ? innerWidth < 680
          ? 95
          : 74
        : controls.getDistance();
    controls.target.set(point[0], h, point[1]);
    camera.position
      .setFromSphericalCoords(
        distance,
        initial ? 0.86 : Math.min(1.05, controls.getPolarAngle()),
        initial ? -1.98 : controls.getAzimuthalAngle(),
      )
      .add(controls.target);
    controls.update();
    refresh();
  }

  function locate(point: Point) {
    const onRoad = streetsLayer?.nearest(point);
    const angle = controls.getAzimuthalAngle();
    const line = [-200, 200].map((d): Point => [
      point[0] - Math.sin(angle) * d,
      point[1] - Math.cos(angle) * d,
    ]);
    if (onRoad) {
      const a = along(onRoad.line.path, onRoad.start)!,
        b = along(onRoad.line.path, onRoad.start + onRoad.sign * 10)!;
      const direction = (b[0] - a[0]) * Math.sin(angle) + (b[1] - a[1]) * Math.cos(angle);
      const opposite = onRoad.start - onRoad.sign * 10;
      if (direction > 0 && opposite >= 0 && along(onRoad.line.path, opposite))
        onRoad.sign = onRoad.sign === 1 ? -1 : 1;
    }
    ruler.select(onRoad ?? { line: { path: line, name: 'Straight ahead' }, start: 200, sign: 1 });
  }

  function refresh() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(draw);
  }

  function renderLabels() {
    if (slopes.value && controls.getDistance() < 500) return;
    if (places.getAttribute('aria-pressed') === 'false') return;
    const occupied: DOMRect[] = [element('nav').getBoundingClientRect()];
    for (const marker of markers) {
      const x = Number(marker.dataset.east) - 322500;
      const z = 672500 - Number(marker.dataset.north);
      const h = stream.sample('dtm', x, z);
      if (h === undefined) {
        marker.hidden = true;
        continue;
      }
      marker.title = 'Zoom to ' + marker.textContent + ' · ' + Math.round(h) + ' m elevation';
      const point = new Vector3(x, pivot.value + (h - pivot.value) * exaggeration.value, z).project(
        camera,
      );
      const left = ((point.x + 1) * innerWidth) / 2;
      const top = ((1 - point.y) * innerHeight) / 2;
      marker.hidden =
        point.z > 1 ||
        point.z < -1 ||
        top < (innerWidth <= 680 ? 185 : 130) ||
        top > innerHeight - 100 ||
        left < 45 ||
        left > innerWidth - 72;
      if (marker.hidden) continue;
      marker.style.left = left + 'px';
      marker.style.top = top + 'px';
      const rect = marker.getBoundingClientRect();
      if (
        rect.left < 5 ||
        occupied.some(
          (r) =>
            r.left < rect.right + 4 &&
            r.right > rect.left - 4 &&
            r.top < top + 1 &&
            r.bottom > rect.top - 6,
        )
      )
        marker.hidden = true;
      else occupied.push(new DOMRect(rect.x, rect.y, rect.width, rect.height + 12));
    }
  }

  function draw() {
    scheduled = false;
    // Refine the orbit pivot when a more detailed bare-earth patch arrives.
    const target = controls.target;
    element('#markers').classList.toggle('close', slopes.value && controls.getDistance() < 500);
    const ground = stream.precise(target.x, target.z) ?? stream.sample('dtm', target.x, target.z);
    if (ground !== undefined && controls.getDistance() < 5000) {
      camera.position.y += ground - target.y;
      target.y = ground;
    }
    pivot.value = controls.target.y;
    camera.updateMatrixWorld();
    stream.update(layer, camera, innerHeight, moving, controls.target);
    const angle = controls.getAzimuthalAngle();
    compass.style.transform = 'rotate(' + angle + 'rad)';
    renderLabels();
    streetsLayer?.update(camera, controls.target, moving, (x, z) => stream.sample('dtm', x, z));
    if (slopes.value) {
      const streetsReady =
        streetsButton.getAttribute('aria-pressed') !== 'true' ||
        !streetNotice.hidden ||
        (streetsLayer && !streetsButton.hasAttribute('aria-busy'));
      if (
        !moving &&
        controls.getDistance() < 235 &&
        streetsReady &&
        (pick ||
          !anchor ||
          Math.hypot(target.x - anchor[0], target.z - anchor[1]) > controls.getDistance() * 0.25)
      ) {
        locate(pick ?? [target.x, target.z]);
        pick = undefined;
      }
      ruler.update(camera, target, stream.precise, ready);
    }
    renderer.render(scene, camera);
  }
  function move() {
    moving = true;
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      moving = false;
      refresh();
    }, 160);
    refresh();
  }

  function viewOffset() {
    if (innerWidth / innerHeight < 0.85) return innerHeight * 0.02;
    return Math.min(94, innerHeight * 0.11);
  }

  // Fit the rotated footprint inside the space between the header and legend.
  function home() {
    mode(false);
    cancelAnimationFrame(tween);
    const portrait = innerWidth / innerHeight < 0.85;
    const pitch = MathUtils.clamp(0.89 + (camera.aspect - 1.5) * 0.57, 0.79, 1.19);
    const direction = new Vector3().setFromSphericalCoords(
      1,
      portrait ? 0.44 : pitch,
      portrait ? -1.55 : -0.27,
    );
    controls.target.set(0, 0, 0);
    const topMargin = Math.min(0.29, (innerWidth <= 750 ? 136 : 104) / innerHeight);
    const lowerMargin = Math.min(0.32, (innerHeight <= 550 ? 98 : 187) / innerHeight);
    const offset = viewOffset();
    camera.setViewOffset(innerWidth, innerHeight, 0, offset, innerWidth, innerHeight);
    let distance = 5000;
    for (; distance < 110000; distance *= 1.018) {
      camera.position.copy(direction).multiplyScalar(distance);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
      const fits = [-12500, 12500].every((x) =>
        [-7500, 7500].every((z) => {
          const p = new Vector3(x, 0, z).project(camera);
          return (
            Math.abs(p.x) < (portrait ? 0.9 : 0.856) &&
            p.y < 1 - 2 * topMargin &&
            p.y > 2 * lowerMargin - 1
          );
        }),
      );
      if (fits) break;
    }
    controls.maxDistance = distance * 1.65;
    controls.update();
    atHome = true;
    refresh();
  }
  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.setViewOffset(innerWidth, innerHeight, 0, viewOffset(), innerWidth, innerHeight);
    camera.updateProjectionMatrix();
    if (atHome) home();
    refresh();
  }
  canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
  controls.addEventListener('start', () => {
    cancelAnimationFrame(tween);
    atHome = false;
  });
  controls.addEventListener('change', () => {
    const focus = controls.target;
    const dx = MathUtils.clamp(focus.x, -12499, 12499) - focus.x;
    const dz = MathUtils.clamp(focus.z, -7499, 7499) - focus.z;
    camera.position.x += dx;
    camera.position.z += dz;
    focus.x += dx;
    focus.z += dz;
    const ground = stream.precise(focus.x, focus.z) ?? stream.sample('dtm', focus.x, focus.z);
    if (ground !== undefined && controls.getDistance() < 5000) {
      camera.position.y += ground - focus.y;
      focus.y = ground;
    }
    move();
  });
  window.addEventListener('resize', resize);

  function fly(target: Vector3, distance: number, azimuth = controls.getAzimuthalAngle()) {
    atHome = false;
    cancelAnimationFrame(tween);
    const from = controls.target.clone();
    const start = performance.now();
    const initial = controls.getDistance();
    const polar = controls.getPolarAngle();
    const theta = controls.getAzimuthalAngle();
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 430;
    function frame(now: number) {
      const t = MathUtils.smoothstep(now - start, 0, duration);
      controls.target.lerpVectors(from, target, t);
      camera.position
        .setFromSphericalCoords(
          MathUtils.lerp(initial, distance, t),
          polar,
          MathUtils.lerp(theta, azimuth, t),
        )
        .add(controls.target);
      controls.update();
      if (t < 1) tween = requestAnimationFrame(frame);
    }
    tween = requestAnimationFrame(frame);
  }
  function zoom(factor: number) {
    const target = controls.target.clone();
    const h = stream.sample('dtm', target.x, target.z);
    if (h !== undefined) target.y = h;
    fly(
      target,
      MathUtils.clamp(controls.getDistance() * factor, controls.minDistance, controls.maxDistance),
    );
  }
  for (const marker of markers)
    marker.onclick = () => {
      const x = Number(marker.dataset.east) - 322500;
      const z = 672500 - Number(marker.dataset.north);
      fly(new Vector3(x, stream.sample('dtm', x, z) ?? 0, z), 1100);
    };
  places.onclick = () => {
    const show = places.getAttribute('aria-pressed') !== 'true';
    element('#markers').hidden = !show;
    places.setAttribute('aria-pressed', String(show));
    refresh();
  };
  element('#in').onclick = () => zoom(0.55);
  element('#out').onclick = () => zoom(1 / 0.55);
  element('#home').onclick = home;
  compass.onclick = () => fly(controls.target.clone(), controls.getDistance(), 0);
  window.addEventListener('keydown', (event) => {
    if (dialog.open || event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey)
      return;
    if (event.key === 'Home') home();
    if (event.key === '+' || event.key === '=') zoom(0.55);
    if (event.key === '-') zoom(1 / 0.55);
  });
  for (const mode of ['dtm', 'dsm'] as const) {
    element('#' + mode).onclick = () => {
      layer = mode;
      element('#dtm').setAttribute('aria-pressed', String(layer === 'dtm'));
      element('#dsm').setAttribute('aria-pressed', String(layer === 'dsm'));
      refresh();
    };
  }
  const slider = element<HTMLInputElement>('#scale');
  slider.oninput = () => {
    const scale = slider.valueAsNumber;
    exaggeration.value = scale;
    element('output').textContent = scale.toFixed(1) + '×';
    slider.style.setProperty('--fill', ((scale - 1) * 100) / 9 + '%');
    refresh();
  };
  cityView.onclick = home;
  streetView.onclick = () => {
    if (slopes.value && anchor && controls.getDistance() < 235) return;
    if (atHome) inspect(mound, true);
    else inspect([controls.target.x, controls.target.z]);
  };
  // Find the first crossing of the actual ground along the cursor ray.
  // Raycasting the Three.js grid directly would intersect its flat CPU vertices.
  function pickGround(x: number, y: number): Point | undefined {
    const ray = new Vector3((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight, 0.5)
      .unproject(camera)
      .sub(camera.position)
      .normalize();
    const pos = new Vector3();
    const difference = (d: number) => {
      pos.copy(camera.position).addScaledVector(ray, d);
      const h = stream.precise(pos.x, pos.z) ?? stream.sample('dtm', pos.x, pos.z);
      return h === undefined
        ? undefined
        : pos.y - pivot.value - (h - pivot.value) * exaggeration.value;
    };
    const range = controls.getDistance();
    let last: number | undefined;
    for (let i = 0; i <= 600; i++) {
      const d = (range * i) / 200;
      const gap = difference(d);
      if (gap === undefined) {
        last = undefined;
        continue;
      }
      if (gap > 0) {
        last = d;
        continue;
      }
      if (last === undefined) continue;
      let lo: number = last,
        hi = d;
      for (let j = 0; j < 12; j++) {
        const mid = (lo + hi) / 2;
        if ((difference(mid) ?? 0) > 0) lo = mid;
        else hi = mid;
      }
      return [pos.x, pos.z];
    }
    return;
  }
  let press: PointerEvent | undefined;
  canvas.addEventListener('pointerdown', (event) => {
    press = event.isPrimary && event.button === 0 ? event : undefined;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (
      !press ||
      event.pointerId !== press.pointerId ||
      Math.hypot(press.clientX - event.clientX, press.clientY - event.clientY) > 5
    )
      return;
    press = undefined;
    const point = pickGround(event.clientX, event.clientY);
    if (point) inspect(point);
  });
  resize();
  if (location.hash !== '#city') inspect(mound, true);
}
