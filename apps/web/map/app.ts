import { connectGamepads } from '../../../controllers/gamepad.ts';
import './graphics.css';
import { publicLayers } from './publicLayers.ts';
import { graphics, clock } from './graphics.ts';
import { startGPU } from './gpu/start.ts';
import { angle, decodeView, encodeView, type View } from '../../../shared/view-link.ts';
import { city as region } from '#city/index.ts';
import { MathUtils, PerspectiveCamera, Scene, Vector3 } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { openingView, terrainView } from '#city/view.ts';
import ui from '../../../shared/interface.json' with { type: 'json' };
import { placeSearch } from './search.ts';
import { gestures } from './gestures.ts';
import { createPhotos } from './photos.ts';
import { createMosaic } from './vhr.ts';
import { inspector } from './inspector.ts';
import type { Point } from './slope.ts';
import type { Layer } from '#city/grid.ts';
import { createStream } from './stream.ts';
import { addWater, waterSample } from './water.ts';
import { bridgeFloor } from '#city/dean.ts';
import { transport } from './city/transport.ts';
import { crossingAt, roadFloor } from '#city/forth.ts';
import { cityLayer } from './city/layer.ts';
import { walkingView } from './city/visibility.ts';
import { travelController } from './travel.ts';
import { walking, exaggeration, pivot, slopes, natural, satellite, photoMix } from './terrain.ts';

function element<T extends Element = HTMLElement>(selector: string) {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error('Missing element ' + selector);
  return found;
}

export function start() {
  const canvas = element<HTMLCanvasElement>('#world');
  const dialog = element<HTMLDialogElement>('dialog');
  element('#about').onclick = () => dialog.showModal();
  element('#close').onclick = () => dialog.close();
  let showSurvey: (() => void) | undefined;
  const surveyButton = element<HTMLButtonElement>('#open-survey');
  surveyButton.onclick = async () => {
    surveyButton.disabled = true;
    try {
      showSurvey ??= await (
        await import('./survey.ts')
      ).survey(dialog, (x, z) => {
        dialog.close();
        if (walking.value) walk.leave(true);
        showPanel(false);
        if (measuring) setMeasuring(false);
        if (layer !== 'dsm') buildings.click();
        // Preserve the selected layer. A camera jump must not opt into aerial imagery.
        fly(new Vector3(x, focusGround(x, z) ?? controls.target.y, z), 180);
      });
      if (dialog.open) showSurvey();
    } catch {
      surveyButton.textContent = 'Survey unavailable · Retry';
    } finally {
      surveyButton.disabled = false;
    }
  };
  element('#survey-tool').onclick = () => {
    dialog.showModal();
    surveyButton.click();
  };
  const resolution = element<HTMLInputElement>('#retina');
  const pixelRatio = () => (resolution.checked ? devicePixelRatio : 1);
  resolution.onchange = () => resize();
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
  const gpu = startGPU(canvas, refresh);
  function size(w: number, h: number, ratio: number) {
    const width = Math.max(1, Math.round(w * ratio)),
      height = Math.max(1, Math.round(h * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }
  const camera = new PerspectiveCamera(32, 1, 2, 160000);
  const scene = new Scene();
  const controls = new MapControls(camera, canvas);
  const maxTilt = 1.25;
  controls.maxPolarAngle = maxTilt;
  controls.minDistance = 24;
  const photos = createPhotos(refresh);
  const mosaic = createMosaic(refresh);
  controls.listenToKeyEvents(canvas);
  let layer: Layer = 'dtm';
  let scheduled = false;
  let moving = false;
  let settle = 0;
  let atHome = true;
  let acquireHeight = false;
  // A shared orbit has its own fixed pan plane even before any DEM loads.
  let sharedPivot: Vector3 | undefined;
  let tween = 0;
  let requestedZoom: number | undefined;
  function stopFlight() {
    cancelAnimationFrame(tween);
    requestedZoom = undefined;
  }
  const compass = element('#compass');
  let loadingTerrain = false;
  const stream = createStream(scene, refresh, (state) => {
    loadingTerrain = state.loading;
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
  const names = element<HTMLInputElement>('#names');
  const roads = element<HTMLInputElement>('#network');
  roads.onchange = () => void toggleStreets(names.checked);
  names.onchange = () => void toggleStreets(names.checked);
  const streetsButton = element('#streets');
  const streetNotice = element('#street-notice');
  async function toggleStreets(enabled: boolean) {
    names.checked = enabled;
    streetsButton.setAttribute('aria-pressed', String(enabled));
    streetNotice.hidden = true;
    try {
      if ((enabled || (!natural.value && roads.checked)) && !streetsLayer) {
        const { streets } = await import('./streets');
        streetsLayer ??= streets(refresh);
      }
      const active = streetsButton.getAttribute('aria-pressed') === 'true';
      streetsLayer?.enable(active, roads.checked);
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

  const ruler = inspector(refresh);
  let measuring = false;
  const main = element('main');
  const tool = element('#measure-tool');
  const panel = element('#layer-panel');
  const layers = element('#layers');
  const search = element('#search-panel');
  const preferences = element('#preferences');
  const sharePanel = element('#share-panel');
  const shareUrl = element<HTMLInputElement>('#share-url');
  const note = element('#share-note');
  const copy = element<HTMLButtonElement>('#copy-view');
  const openSearch = placeSearch((x, z, range) => {
    dismiss();
    canvas.focus();
    fly(new Vector3(x, focusGround(x, z) ?? controls.target.y, z), range);
  });
  const popovers = new Map<HTMLElement, HTMLElement>();
  function dismiss() {
    for (const [button, box] of popovers) {
      box.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }
  }
  function popover(id: string, box: HTMLElement, onOpen?: () => void) {
    const button = element('#' + id);
    popovers.set(button, box);
    button.classList.add('popover-toggle');
    button.setAttribute('aria-controls', box.id);
    button.setAttribute('aria-expanded', 'false');
    button.onclick = () => {
      const open = box.hidden;
      dismiss();
      showPanel(false);
      if (open) {
        box.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        onOpen?.();
      }
    };
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || dialog.open || main.inert) return;
      for (const [button, box] of popovers) {
        if (!box.hidden) {
          event.stopImmediatePropagation();
          dismiss();
          if (box === search || box === preferences || box === sharePanel) canvas.focus();
          else button.focus();
          return;
        }
      }
    },
    true,
  );
  popover('search', search, () => void openSearch());
  popover('settings', preferences);
  popover('share', sharePanel, shareView);
  element('#close-share').onclick = dismiss;
  shareUrl.onclick = () => shareUrl.select();
  copy.onclick = async () => {
    const value = shareUrl.value;
    try {
      await navigator.clipboard.writeText(value);
      if (shareUrl.value === value) note.textContent = 'Link copied';
    } catch {
      shareUrl.focus();
      shareUrl.select();
      note.textContent = 'Select Copy to copy the highlighted link.';
    }
  };
  element('#close-settings').onclick = dismiss;
  const library = publicLayers(refresh, (x, z, distance, street) => {
    if (street) {
      element('#city-view').click();
      if (layer !== 'dsm') buildings.click();
      showPanel(false);
    }
    fly(new Vector3(x, focusGround(x, z) ?? controls.target.y, z), distance);
  });
  function showPanel(open: boolean) {
    if (open) void library?.open();
    if (open) dismiss();
    layers.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
    refresh();
  }
  layers.onclick = () => showPanel(!!panel.hidden);
  element('#close-layers').onclick = () => {
    showPanel(false);
    layers.focus();
  };
  document.addEventListener('pointerdown', (e) => {
    if (e.target instanceof Element && !e.target.closest('.popover,.popover-toggle')) dismiss();
    if (e.target !== canvas) cancelTap();
    if (
      e.target instanceof Node &&
      !panel.hidden &&
      !panel.contains(e.target) &&
      !layers.contains(e.target)
    )
      showPanel(false);
  });
  function setMeasuring(enabled: boolean) {
    cancelTap();
    measuring = enabled;
    main.toggleAttribute('data-measuring', enabled);
    tool.setAttribute('aria-pressed', String(enabled));
    element('#measure-tool span').textContent = enabled ? 'Done' : 'Measure';
    element('#measure-tool use').setAttribute('href', enabled ? '#i-check' : '#i-ruler');
    ruler.clear();
  }

  function refresh() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(draw);
  }

  void addWater(scene, refresh).catch((error: unknown) => console.warn(error));
  const network = transport(scene, refresh);
  function focusGround(x: number, z: number) {
    for (const id of city.grades.cells.keys()) {
      const height = bridgeFloor(id, x, z);
      if (height !== undefined) return height;
    }
    const bridge = crossingAt(x, z);
    if (bridge) return bridge.height(bridge.along(x, z));
    const sample = waterSample(x, z);
    if (sample >= 208) return 0;
    return z < region.grid.north ? sample : stream.ground(x, z);
  }
  const city = cityLayer(scene, refresh, element('#city-notice'));
  const walk = travelController({
    camera,
    controls,
    canvas,
    city,
    ground: stream.ground,
    pickGround,
    drivePoint() {
      // After panning over a hill the horizontal pan plane may no longer
      // meet the terrain under the centre ring. Respect explicit map links.
      const { x, y, z } = controls.target;
      if (sharedPivot || !natural.value || Math.abs((focusGround(x, z) ?? y) - y) < 1) return;
      camera.updateMatrixWorld();
      return pickGround(innerWidth / 2, innerHeight / 2);
    },
    resize,
    refresh,
    prepare(routeEditor = false) {
      sharedPivot = undefined;
      dismiss();
      atHome = false;
      stopFlight();
      cancelTap();
      showPanel(false);
      if (routeEditor && controls.maxPolarAngle !== 0) togglePerspective();
      buildings.setAttribute('aria-pressed', 'true');
    },
    restore() {
      buildings.setAttribute('aria-pressed', String(layer === 'dsm'));
    },
  });
  const hud = graphics(refresh);
  popover('clock-toggle', element('#clock-panel'), hud.displayTime);
  popover('render-toggle', element('#render-settings'), hud.sync);
  for (const box of [preferences, element('#walk-settings'), element('#render-settings')]) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'expand-settings';
    toggle.textContent = 'Expand';
    toggle.setAttribute('aria-controls', box.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.onclick = () => {
      const expanded = box.toggleAttribute('data-expanded');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? 'Restore' : 'Expand';
    };
    if (box === preferences)
      box.querySelector('.heading')!.insertBefore(toggle, element('#close-settings'));
    else box.insertBefore(toggle, box.firstChild);
  }
  let lastMotion = 0;
  let signalTimer: number | undefined;
  const lastPosition = new Vector3(),
    lastDirection = new Vector3();

  function draw() {
    const start = performance.now();
    scheduled = false;
    // During review the JPEG replaces the live frame entirely.
    const renderer = gpu.current;
    if (!renderer || walk.phone.frozen()) return;
    if (renderer.busy()) {
      refresh();
      return;
    }
    const phone = walk.phone.active();

    // Apply look/slider changes before deciding which distant cells are visible.
    if (walking.value && walk.ready()) walk.frame(true);
    const target = controls.target;
    pivot.value = target.y;
    camera.updateMatrixWorld();
    const inWalk = walking.value;
    const enabled = layer === 'dsm' || inWalk;
    const now = performance.now();
    const direction = camera.getWorldDirection(new Vector3());
    if (!camera.position.equals(lastPosition) || !direction.equals(lastDirection) || moving) {
      lastMotion = now;
      lastPosition.copy(camera.position);
      lastDirection.copy(direction);
    }
    const levels = hud.begin(now, phone, now - lastMotion > 350);

    const ratio = (Math.min(pixelRatio(), 2) * levels[0]!) / 100;
    size(canvas.clientWidth, canvas.clientHeight, phone ? Math.min(pixelRatio(), 2) : ratio);
    const lens = phone ? walkingView(camera) : undefined;
    network(target.x, target.z, inWalk ? 1 : controls.getDistance(), enabled, inWalk, lens);
    const cityReady = city.update(
      target.x,
      target.z,
      inWalk ? 1 : controls.getDistance(),
      enabled,
      inWalk,
      innerWidth < 750 || levels[1]! < 210,
      camera,
      lens,
    );
    if (main.hasAttribute('data-city') !== enabled) main.toggleAttribute('data-city', enabled);
    const ready = stream.update(
      layer,
      camera,
      canvas.clientHeight,
      moving,
      target,
      phone ? [] : ruler.patches,
      city.grades,
      lens,
    );
    const ground = focusGround(target.x, target.z);
    // Refine the orbit pivot when a more detailed bare-earth patch arrives.
    if (
      !inWalk &&
      !sharedPivot &&
      (!natural.value || acquireHeight) &&
      ground !== undefined &&
      controls.getDistance() < 5000
    ) {
      if (!loadingTerrain) acquireHeight = false;
      camera.position.y += ground - target.y;
      target.y = ground;
    }
    if (inWalk && !walk.ready())
      walk.frame(
        cityReady &&
          (roadFloor(target.x, target.z) !== undefined ||
            stream.groundCell(target.x, target.z, 5) !== undefined ||
            progress.hidden === true),
      );
    pivot.value = target.y;
    camera.updateMatrixWorld();
    const distance = controls.getDistance();
    photoMix.value = MathUtils.smoothstep(distance, 450, 3600);
    const aerial = satellite.value && !walking.value;
    photos(camera, target, aerial, moving);
    element('#copernicus').hidden = !aerial || photoMix.value === 0;
    mosaic(target.x, target.z, walking.value ? 0 : distance, aerial || walking.value, moving);
    const angle = inWalk ? walk.heading() : controls.getAzimuthalAngle();
    compass.style.transform = 'rotate(' + angle + 'rad)';
    if (measuring && !phone)
      ruler.update(camera, stream.groundCell, stream.ground, ready, city.street, city.revision);
    walk.bike.draw();
    walk.minimap();
    library?.draw(camera, controls.target, stream.ground, inWalk);
    if (!inWalk)
      streetsLayer?.update(camera, controls.target, moving, stream.ground, library?.hits);
    const capture = phone && walk.phone.captureReady(city.settled() && !loadingTerrain);
    if (capture)
      size(
        canvas.clientWidth,
        canvas.clientHeight,
        2400 / Math.max(canvas.clientWidth, canvas.clientHeight),
      );
    const shutter = walk.phone.shutterTime();
    try {
      hud.draw(start, (timing) =>
        renderer.draw(
          scene,
          camera,
          inWalk ? camera.position : target,
          shutter ?? clock.instant(),
          levels,
          inWalk || natural.value,
          shutter !== undefined,
          hud.hdr,
          timing,
        ),
      );
      gpu.presented();
      // A stationary driver still needs to see the phase change. Wake only
      // at the four transitions of a half-cycle, even with the map clock paused.
      if (signalTimer === undefined && inWalk && city.hasSignals()) {
        const phase = performance.now() % 20000;
        const next = [2000, 16000, 19000, 20000].find((t) => t > phase)!;
        signalTimer = window.setTimeout(
          () => {
            signalTimer = undefined;
            if (walking.value) refresh();
          },
          next - phase + 5,
        );
      }
    } catch (error) {
      gpu.failed(error);
      return;
    }
    if (capture) {
      walk.phone.capture(renderer.capture());
      // The readback has its own copy. Release the large multisampled targets
      // immediately, even if the user stays in review for a long time.
      renderer.releaseFrame();
    }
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
    return natural.value || walking.value ? 0 : Math.min(45, innerHeight * 0.045);
  }

  // Fit the rotated footprint inside the space between the header and legend.
  function home() {
    if (walking.value) walk.leave(true);
    setFlat(false);
    stopFlight();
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
      const fits = [region.grid.west, region.east].every((x) =>
        [region.top, region.south].every((z) => {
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
    const w = canvas.clientWidth,
      h = canvas.clientHeight;

    camera.setViewOffset(w, h, 0, walk.phone.active() ? 0 : viewOffset(), w, h);
    camera.updateProjectionMatrix();
    if (atHome) home();
    refresh();
  }

  controls.addEventListener('start', () => {
    stopFlight();
    atHome = false;
  });
  controls.addEventListener('change', () => {
    const focus = controls.target;
    if (sharedPivot && !sharedPivot.equals(focus)) sharedPivot = undefined;
    const dx = MathUtils.clamp(focus.x, region.grid.west, region.east - 0.001) - focus.x;
    const dz = MathUtils.clamp(focus.z, region.top, region.south - 0.001) - focus.z;
    camera.position.x += dx;
    camera.position.z += dz;
    focus.x += dx;
    focus.z += dz;
    const ground = focusGround(focus.x, focus.z);
    if (
      !sharedPivot &&
      !walking.value &&
      !natural.value &&
      ground !== undefined &&
      controls.getDistance() < 5000
    ) {
      camera.position.y += ground - focus.y;
      focus.y = ground;
    }
    move();
  });
  window.addEventListener('resize', resize);

  function fly(target: Vector3, distance: number, azimuth = controls.getAzimuthalAngle()) {
    atHome = false;
    stopFlight();
    sharedPivot = undefined;
    acquireHeight = false;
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
      else {
        requestedZoom = undefined;
        acquireHeight = true;
        refresh();
      }
    }
    tween = requestAnimationFrame(frame);
  }
  function zoom(factor: number) {
    if (walking.value) {
      if (factor > 1) walk.leave();
      return;
    }
    if (factor < 1 && controls.getDistance() <= 24.1 && !measuring && controls.maxPolarAngle > 0) {
      walk.selectTravel('walk');
      return;
    }
    const target = controls.target.clone();
    const h = stream.ground(target.x, target.z);
    if (h !== undefined) target.y = h;
    const next = MathUtils.clamp(
      (requestedZoom ?? controls.getDistance()) * factor,
      controls.minDistance,
      controls.maxDistance,
    );
    fly(target, next);
    requestedZoom = next;
  }
  element('#in').onclick = () => zoom(ui.zoom);
  element('#out').onclick = () => zoom(1 / ui.zoom);
  function fitCity() {
    home();
    setFlat(true);
    controls.target.set((region.grid.west + region.east) / 2, 0, (region.top + region.south) / 2);
    const range =
      Math.max((region.east - region.grid.west) / camera.aspect, region.south - region.top) * 2.05;
    controls.maxDistance = Math.max(controls.maxDistance, range * 1.1);
    camera.position.setFromSphericalCoords(range, 0.000001, 0).add(controls.target);
    controls.update();
    atHome = false;
  }
  element('#home').onclick = fitCity;
  compass.onclick = () =>
    walking.value ? walk.north() : fly(controls.target.clone(), controls.getDistance(), 0);
  window.addEventListener('keydown', (event) => {
    if (
      dialog.open ||
      ((event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) &&
        event.key !== 'Escape') ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    if (walk.phone.active() || !sharePanel.hidden) return;
    if (walk.bike.editing() && event.key === 'Escape') {
      walk.leave(true);
      return;
    }
    if (event.code === 'KeyP' && !event.repeat) {
      dismiss();
      element('#survey-tool').click();
      return;
    }
    if (walking.value) return;
    if (event.code === 'KeyR') opening();
    if (event.key === 'Escape') {
      if (!panel.hidden) {
        showPanel(false);
        layers.focus();
      } else if (measuring) {
        setMeasuring(false);
        tool.focus();
      }
    }
    if (event.key === 'Home') fitCity();
    if (event.key === '+' || event.key === '=') zoom(ui.zoom);
    if (event.key === '-') zoom(1 / ui.zoom);
  });
  const perspective = element('#perspective');
  let tilt: number = openingView.tilt;
  function setFlat(flat: boolean) {
    const label = flat ? '3D' : '2D';
    perspective.textContent = label;
    perspective.title = 'Switch to ' + label;
    perspective.setAttribute('aria-label', perspective.title);
    controls.maxPolarAngle = flat ? 0 : maxTilt;
  }
  perspective.onclick = togglePerspective;
  function togglePerspective() {
    stopFlight();
    atHome = false;
    const flat = controls.maxPolarAngle !== 0;
    if (flat) tilt = controls.getPolarAngle() > 0.05 ? controls.getPolarAngle() : openingView.tilt;
    const angle = controls.getAzimuthalAngle();
    const distance = controls.getDistance();
    setFlat(flat);
    camera.position
      .setFromSphericalCoords(distance, flat ? 0.000001 : tilt, angle)
      .add(controls.target);
    controls.update();
    refresh();
  }
  const buildings = element('#buildings');
  element('#measure-source').addEventListener('change', () => {
    if (ruler.surfaceMode !== 'terrain' && layer !== 'dsm') buildings.click();
  });
  buildings.onclick = () => {
    layer = layer === 'dtm' ? 'dsm' : 'dtm';
    buildings.setAttribute('aria-pressed', String(layer === 'dsm'));
    refresh();
  };
  const modes = [...ui.layers.map((item) => item.id), 'satellite'];
  for (const id of modes)
    element('#' + id).onclick = () => {
      const wasNatural = natural.value;
      natural.value = id === 'city-view';
      main.toggleAttribute('data-natural', natural.value);
      if (natural.value !== wasNatural) {
        void toggleStreets(names.checked);
        if (id !== 'satellite' && natural.value !== (layer === 'dsm')) buildings.click();
        updateScale();
        resize();
      }
      slopes.value = id === 'slope-view';
      satellite.value = id === 'satellite';
      main.toggleAttribute('data-slopes', slopes.value);
      main.toggleAttribute('data-elevation', id === 'elevation');
      for (const mode of modes)
        element('#' + mode).setAttribute('aria-pressed', String(mode === id));
      refresh();
    };
  for (const choice of dialog.querySelectorAll<HTMLButtonElement>('[data-view]')) {
    choice.onclick = () => {
      const view = choice.dataset.view!;
      dialog.close();
      if (walking.value) walk.leave(true);
      showPanel(false);
      if (!natural.value && (layer === 'dsm') !== (view === 'satellite')) buildings.click();
      element('#' + view).click();
    };
  }
  const slider = element<HTMLInputElement>('#scale');
  function updateScale() {
    const scale = slider.valueAsNumber;
    exaggeration.value = natural.value ? 1 : scale;
    element('output[for="scale"]').textContent = scale.toFixed(1) + '×';
    slider.style.setProperty('--fill', ((scale - 1) * 100) / 9 + '%');
    refresh();
  }
  slider.oninput = updateScale;
  updateScale();
  tool.onclick = () => {
    showPanel(false);
    setMeasuring(!measuring);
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
      const h =
        measuring && ruler.surfaceMode !== 'terrain'
          ? (city.street(pos.x, pos.z, ruler.surfaceMode === 'lower') ??
            stream.ground(pos.x, pos.z))
          : stream.ground(pos.x, pos.z);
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
  const cancelTap = gestures(canvas, controls, {
    editing: walk.bike.editing,
    edit: (x, y, remove) => walk.bike.click(x, y, remove, pickGround(x, y)),
    begin() {
      atHome = false;
      stopFlight();
    },
    tap(x, y) {
      if (!measuring && library?.pick(x, y)) {
        showPanel(true);
        return;
      }
      const point = pickGround(x, y);
      if (measuring) ruler.pick(point);
      else if (point)
        fly(
          new Vector3(point[0], focusGround(...point) ?? controls.target.y, point[1]),
          controls.getDistance(),
        );
    },
    zoom(x, y, factor) {
      if (
        factor < 1 &&
        controls.getDistance() <= 24.1 &&
        !measuring &&
        controls.maxPolarAngle > 0
      ) {
        walk.selectTravel('walk');
        return;
      }
      const distance = controls.getDistance();
      const ratio =
        MathUtils.clamp(distance * factor, controls.minDistance, controls.maxDistance) / distance;
      const focus = controls.target;
      camera.updateMatrixWorld();
      const point = pickGround(x, y);
      acquireHeight = true;
      camera.position.sub(focus).multiplyScalar(ratio);
      if (point) {
        focus.x += (point[0] - focus.x) * (1 - ratio);
        focus.z += (point[1] - focus.z) * (1 - ratio);
      }
      camera.position.add(focus);
      controls.update();
    },
  });
  function opening(route = '') {
    if (walking.value) walk.leave(true);
    stopFlight();
    sharedPivot = undefined;
    acquireHeight = false;
    dismiss();
    showPanel(false);
    if (measuring) setMeasuring(false);
    atHome = false;
    setFlat(false);
    roads.checked = true;
    slider.value = slider.defaultValue;
    const pilot = import.meta.env.PUBLIC_CITY_PILOT === '1' && route.startsWith('#pilot=');
    const view = pilot || route === terrainView.hash ? terrainView : openingView;
    if (view === openingView) element('#city-view').click();
    updateScale();
    void toggleStreets(true);
    controls.target.fromArray(view.target);
    let distance: number = view.distance;
    tilt = view.tilt;
    let yaw = -view.bearing;
    if (pilot) {
      const [east, north, height, bearing = 0, range = 325] = location.hash
        .slice(7)
        .split(',')
        .map(Number);
      if (east && north && height !== undefined && Number.isFinite(height)) {
        controls.target.set(east - region.centre[0], height, region.centre[1] - north);
        distance = Number.isFinite(range) ? MathUtils.clamp(range, 90, 8500) : 325;
        if (Number.isFinite(bearing)) yaw = bearing;
      }
    }
    camera.position.setFromSphericalCoords(distance, tilt, yaw).add(controls.target);
    controls.update();
  }
  function shareView() {
    const { x, y, z } = controls.target;
    const flat = controls.maxPolarAngle === 0;
    const bearing = angle(-controls.getAzimuthalAngle());
    const pose = walking.value
      ? walk.snapshot()
      : {
          mode: 'map' as const,
          y,
          bearing,
          heading: bearing,
          pitch: 0,
          distance: controls.getDistance(),
          tilt: controls.getPolarAngle(),
          eye: 1.68,
          fov: MathUtils.degToRad(71),
        };
    const layerId = natural.value
      ? 'city-view'
      : satellite.value
        ? 'satellite'
        : slopes.value
          ? 'slope-view'
          : 'elevation';
    if (!pose) {
      showShareError('Wait for the view to finish loading, then share again.');
      return;
    }
    const view: View = {
      x,
      z,
      ...pose,
      flat,
      tilt: flat ? tilt : pose.tilt,
      layer: layerId,
      scale: slider.valueAsNumber,
      names: names.checked,
      network: roads.checked,
      buildings: layer === 'dsm',
    };
    try {
      shareUrl.value = location.origin + location.pathname + encodeView(region, view);
      copy.hidden = shareUrl.hidden = false;
      note.textContent = 'Open this view on the web or paste the link into Edinmap on desktop.';
    } catch {
      showShareError('This position is outside the city.');
    }
  }
  function showShareError(message: string) {
    copy.hidden = shareUrl.hidden = true;
    shareUrl.value = '';
    note.textContent = message;
    sharePanel.hidden = false;
    element('#share').setAttribute('aria-expanded', 'true');
  }
  function openShared(initial = false) {
    const v = decodeView(region, location.hash);
    if (!v) {
      if (initial) opening();
      showShareError('This view link is invalid or belongs to another city.');
      return;
    }
    if (walking.value) walk.leave(true);
    stopFlight();
    cancelTap();
    dismiss();
    showPanel(false);
    if (measuring) setMeasuring(false);
    atHome = acquireHeight = false;
    names.checked = v.names;
    roads.checked = v.network;
    element('#' + v.layer).click();
    if (v.buildings !== (layer === 'dsm')) buildings.click();
    void toggleStreets(v.names);
    slider.value = String(v.scale);
    updateScale();
    setFlat(v.flat);
    tilt = v.tilt;
    controls.target.set(v.x, v.y, v.z);
    sharedPivot = controls.target.clone();
    controls.maxDistance = Math.max(controls.maxDistance, v.distance);
    camera.position
      .setFromSphericalCoords(v.distance, v.flat ? 0.000001 : Math.max(0.000001, tilt), -v.bearing)
      .add(controls.target);
    controls.update();
    if (v.mode !== 'map') walk.selectTravel(v.mode, { view: v });
    refresh();
  }
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#view=')) openShared();
    else if (!location.hash) opening();
  });
  element('#opening').onclick = element('#reset-map').onclick = () => opening();
  resize();
  if (location.hash.startsWith('#view=')) openShared(true);
  else if (location.hash === '#city') void toggleStreets(true);
  else opening(location.hash);
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo) walk.demo(demo);
  connectGamepads(
    walk.vibration,
    () =>
      !main.inert &&
      !walk.phone.active() &&
      !document.querySelector(
        'dialog[open], #preferences:not([hidden]), #share-panel:not([hidden]), #walk-settings:not([hidden]), input:focus, select:focus, textarea:focus',
      ),
    (pad, previous, connected, dt) => {
      main.toggleAttribute('data-gamepad', connected);
      walk.gamepad(pad, previous, connected);
      if (walking.value || walk.bike.editing() || previous.east || pad.east) return;
      if (pad.west && !previous.west) walk.selectTravel('car');
      else if (pad.rightBumper && !previous.rightBumper) walk.selectTravel('motorbike');
      else if (pad.north && !previous.north) walk.demo('drone');
      else if (pad.south && !previous.south) walk.demo('walk');
      else if (pad.x || pad.y || pad.pitch || pad.turn || pad.triggers) {
        atHome = false;
        stopFlight();
        const yaw = controls.getAzimuthalAngle();
        const distance = controls.getDistance();
        const step = distance * dt * 0.55;
        controls.target.x += step * (pad.x * Math.cos(yaw) - pad.y * Math.sin(yaw));
        controls.target.z -= step * (pad.y * Math.cos(yaw) + pad.x * Math.sin(yaw));
        if (pad.pitch && !controls.maxPolarAngle) setFlat(false);
        camera.position
          .setFromSphericalCoords(
            distance * Math.exp(-pad.triggers * dt * 1.8),
            controls.getPolarAngle() + pad.pitch * dt,
            yaw - pad.turn * dt * 1.7,
          )
          .add(controls.target);
        controls.update();
        refresh();
      }
    },
  );
  // Keep the heat map legend out of the static first paint while scripts load.
  main.toggleAttribute('data-slopes', slopes.value);
}
