import { travelMap } from './travelMap.ts';
import { cyclingPanel } from '../../../modes/cycling/web/ui.ts';
import {
  active as padActive,
  ControllerVibration,
  neutral,
  type Controls,
} from '../../../controllers/gamepad.ts';
import { travelRuntime } from '../../../modes/runtime.ts';
import { vehicle } from './gpu/vehicle.ts';
import { engineAudio } from './engine.ts';
import carStart from '../../../modes/car/demo.json' with { type: 'json' };
import walkStart from '../../../modes/walking/demo.json' with { type: 'json' };
import droneStart from '../../../modes/drone/demo.json' with { type: 'json' };
import { angle, type View } from '../../../shared/view-link.ts';
import { flightInstruments } from '../../../modes/drone/instruments.ts';
import ui from '../../../shared/interface.json' with { type: 'json' };
import { city as region } from '#city/index.ts';
import { advanceFlight } from '../../../modes/drone/flight.ts';
import { movementKeys, walkingInput } from '../../../controllers/keyboard.ts';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { MapControls } from 'three/addons/controls/MapControls.js';
import { exaggeration, walking } from './terrain.ts';
import { profileOverlay, walkProfile } from '../../../modes/walking/walkProfile.ts';
import { phoneCamera } from './city/phone.ts';
import { visibility } from './city/visibility.ts';
import type { cityLayer } from './city/layer.ts';

type Options = {
  camera: PerspectiveCamera;
  controls: MapControls;
  canvas: HTMLCanvasElement;
  city: ReturnType<typeof cityLayer>;
  ground: (x: number, z: number) => number | undefined;
  pickGround: (x: number, y: number) => [number, number] | undefined;
  drivePoint: () => [number, number] | undefined;
  refresh: () => void;
  resize: () => void;
  prepare: (routeEditor?: boolean) => void;
  restore: () => void;
};
export function travelController({
  camera,
  controls,
  canvas,
  city,
  ground,
  pickGround,
  drivePoint,
  refresh,
  resize,
  prepare,
  restore,
}: Options) {
  type VehicleMode = 'car' | 'motorbike';
  type TravelChoice = VehicleMode | 'bike' | 'walk' | 'drone';
  const choices = ui.travel.map(({ id, name, label }) => ({
    id: id as TravelChoice,
    name,
    label,
    button: document.querySelector<HTMLButtonElement>('#travel-modes #' + id)!,
  }));
  for (const { id, button } of choices) button.onclick = () => selectTravel(id);
  const viewButton = document.querySelector<HTMLButtonElement>('#car-view')!;
  const speedometer = document.querySelector<HTMLElement>('#car-speed')!;
  let controller = neutral,
    connected = false;
  let waitForNeutral = false;
  const driveHint = () =>
    connected
      ? 'RT/LT drive · Stick steer · A brake · LB/RB shift · Y view · B map'
      : 'W/S drive · A/D steer · Space brake · [ ] shift · V view';
  let driving: VehicleMode | false = false,
    demoFlight = false;
  let audio: ReturnType<typeof engineAudio> | undefined;
  const mode = document.querySelector<HTMLElement>('#travel-mode')!;
  let shared: View | undefined;
  let fov = 71;
  let previousEye: number | undefined;
  let flying = false,
    heading = 0,
    altitude = 0;
  const tip = document.querySelector<HTMLElement>('#walk-hint')!;
  const pad = document.querySelector<HTMLElement>('#walk-pad')!;
  const adjust = document.querySelector<HTMLButtonElement>('#walk-adjust')!;
  const settings = document.querySelector<HTMLElement>('#walk-settings')!;
  const speed = document.querySelector<HTMLInputElement>('#walk-speed')!;
  const eyeHeight = document.querySelector<HTMLInputElement>('#walk-height')!;
  const distance = document.querySelector<HTMLInputElement>('#walk-visibility')!;
  const windSpeed = document.querySelector<HTMLInputElement>('#wind-speed')!;
  const windFrom = document.querySelector<HTMLInputElement>('#wind-from')!;
  const strength = document.querySelector<HTMLInputElement>('#vibration-strength')!;
  const sliders = [speed, eyeHeight, distance, windSpeed, windFrom, strength];
  const visibilityControl = document.querySelector<HTMLElement>('#travel-visibility')!;
  const resetTravel = document.querySelector<HTMLButtonElement>('#walk-reset')!;
  const resetMap = document.querySelector<HTMLButtonElement>('#reset-map')!;
  const imagery = document.querySelector<HTMLButtonElement>('#vhr-notice')!;
  const notices = imagery.parentElement!;
  const retryLabel = imagery.textContent;
  function travelSettings(active: boolean) {
    const label = driving ? 'Driving settings' : flying ? 'Drone settings' : 'Walk settings';
    document.querySelector<HTMLElement>('#car-wind')!.hidden = !active || !driving;
    adjust.title = label;
    adjust.setAttribute('aria-label', label);
    settings.setAttribute('aria-label', label);
    // The same slider and live value serve all three modes. Keep the
    // optional imagery retry action reachable without covering the view.
    visibilityControl.querySelector('label')!.textContent = active
      ? 'Visibility'
      : 'Travel visibility';
    const reset = active ? resetTravel : resetMap;
    reset.parentElement!.insertBefore(visibilityControl, reset);
    if (active) {
      imagery.textContent = 'Using local map · Retry 2 m imagery';
      settings.appendChild(imagery);
    } else {
      imagery.textContent = retryLabel;
      notices.appendChild(imagery);
    }
  }
  const main = document.querySelector('main')!;
  const target = controls.target;
  const minimap = travelMap(refresh);
  const overlay = profileOverlay();
  const chart = document.querySelector<HTMLElement>('#walk-profile')!;
  const chartParent = chart.parentElement!;
  const chartNext = chart.nextSibling;
  const chartLabel = chart.getAttribute('aria-label')!;
  const chartImage = chart.querySelector('.walk-chart')!;
  const imageLabel = chartImage.getAttribute('aria-label')!;
  const surface = (x: number, z: number, previous?: number) =>
    city.floor(x, z, ground(x, z), previous);
  // Wheel contacts stop at the first failed probe. Chase-camera probes
  // later in the same tick must not overwrite the reason for that stop.
  const blockedHint = 'Blocked · Reverse or steer away';
  let contactNotice: string | undefined;
  const runtime = travelRuntime((x, z, previous) => {
    const height = surface(x, z, previous);
    if (height === undefined) contactNotice ??= city.floorNotice ?? blockedHint;
    return height;
  }, city.roadCover);
  const vibration = new ControllerVibration(runtime.resetFeedback);
  const vibrationOption = document.querySelector<HTMLInputElement>('#controller-vibration')!;
  const vibrationControls = document.querySelector<HTMLElement>('#vibration-controls')!;
  const vibrationTest = document.querySelector<HTMLButtonElement>('#vibration-test')!;
  const vibrationKey = 'edinmap.controllerVibration';
  try {
    vibrationOption.checked = localStorage.getItem(vibrationKey) !== 'off';
    strength.value = localStorage.getItem(vibrationKey + '.strength') ?? strength.defaultValue;
  } catch {
    // Storage is optional in private sessions.
  }
  function syncVibration() {
    vibration.strength = vibrationOption.checked ? strength.valueAsNumber : 0;
    vibrationControls.hidden = !vibrationOption.checked;
    vibrationTest.disabled =
      !vibration.available || !vibrationOption.checked || !strength.valueAsNumber;
  }
  vibration.onAvailability = syncVibration;
  vibrationTest.onclick = () => vibration.test();
  syncVibration();
  function saveVibration() {
    vibration.stop();
    syncVibration();
    try {
      localStorage.setItem(vibrationKey, vibrationOption.checked ? 'on' : 'off');
      localStorage.setItem(vibrationKey + '.strength', strength.value);
    } catch {
      // Keep the current session's selection.
    }
  }
  vibrationOption.onchange = saveVibration;
  strength.onchange = saveVibration;
  const streets = new Set<number>();
  const bike = cyclingPanel(runtime.bike, {
    visibility(slot) {
      visibilityControl.querySelector('label')!.textContent = slot
        ? 'Visibility'
        : 'Travel visibility';
      if (slot) slot.appendChild(visibilityControl);
      else resetMap.parentElement!.insertBefore(visibilityControl, resetMap);
    },
    refresh,
    exit: () => leave(true),
    profile(slot, heights, grade, speed) {
      if (chart.parentElement !== slot) {
        slot.appendChild(chart);
        chart.setAttribute('aria-label', 'Cycling slope');
        chartImage.setAttribute(
          'aria-label',
          'Route surface up to five metres behind and ahead of the rider.',
        );
      }
      const points: { distance: number; rise: number }[] = [];
      heights.forEach((rise, i) => {
        if (Number.isFinite(rise)) points.push({ distance: (i - 10) * 0.5, rise });
      });
      if (points.length) overlay.show({ points, grade }, speed);
      else overlay.hide();
    },
    pickGround,
    streets([x, z]) {
      const tile = city.streetsAt(x, z);
      if (!tile) return false;
      for (const dx of [-20, 0, 20])
        for (const dz of [-20, 0, 20]) {
          const cell = city.streetsAt(x + dx, z + dz);
          if (!cell || streets.has(cell.id)) continue;
          for (const [kind, , width, , paths] of cell.streets) {
            if ((kind === 'pavement' || kind === 'carriageway') && !width) {
              runtime.bike.area(
                paths.map((ring) => ring.map((v) => v / 10)),
                kind === 'carriageway',
              );
              continue;
            }
            if (!['road', 'cycle_lane', 'cycle_track', 'walk', 'pavement', 'zebra'].includes(kind))
              continue;
            for (const path of paths)
              for (let i = 2; i < path.length; i += 2)
                runtime.bike.street(
                  path[i - 2]! / 10,
                  path[i - 1]! / 10,
                  path[i]! / 10,
                  path[i + 1]! / 10,
                  width / 10,
                  kind !== 'road',
                );
          }
          streets.add(cell.id);
        }
      return true;
    },
    project(x, z) {
      const h = ground(x, z);
      if (h === undefined) return;
      const q = new Vector3(x, target.y + (h - target.y) * exaggeration.value, z).project(camera);
      if (q.z > 1) return;
      return [((q.x + 1) * innerWidth) / 2, ((1 - q.y) * innerHeight) / 2];
    },
    start(x, z) {
      begin('bike');
      target.set(x, ground(x, z) ?? target.y, z);
      camera.position.set(x, target.y + 2, z + 3);
    },
  });
  function switchView() {
    audio?.resume();
    runtime.view();
    refresh();
  }
  viewButton.onclick = switchView;

  const keys = new Set<string>();
  const instruments = flightInstruments(keys, faceForward, refresh);
  let yaw = 0,
    pitch = 0,
    forward = 0,
    side = 0,
    previous = 0;
  let range = 0,
    polar = 0,
    scale = 1,
    ready = false,
    switching = false,
    transition = 0,
    returning = false;
  let pointer: PointerEvent | undefined;
  let pinchDistance = 0;
  let stick: number | undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  function showSettings(open: boolean) {
    settings.hidden = !open;
    adjust.setAttribute('aria-expanded', String(open));
  }
  function updateSettings() {
    visibility.value = distance.valueAsNumber;
    for (const input of sliders) {
      const value = input.valueAsNumber;
      const label =
        input === strength
          ? value + '%'
          : input === windSpeed
            ? value + ' m/s'
            : input === windFrom
              ? value +
                '° ' +
                ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(value / 45) % 8]
              : input === speed
                ? value.toFixed(1) + ' m/s'
                : input === eyeHeight
                  ? value.toFixed(2) + ' m'
                  : value >= 1000
                    ? value / 1000 + ' km'
                    : value + ' m';
      const fill = (value - Number(input.min)) / (Number(input.max) - Number(input.min));
      input.style.setProperty('--fill', fill * 100 + '%');
      input.setAttribute('aria-valuetext', label);
      document.getElementById(input.id + '-value')!.textContent = label;
    }
    if (walking.value) refresh();
  }
  adjust.onclick = () => showSettings(settings.hidden === true);
  for (const input of sliders) input.oninput = updateSettings;
  strength.oninput = () => {
    vibration.stop();
    syncVibration();
    updateSettings();
  };
  travelSettings(false);
  resetTravel.addEventListener('click', () => {
    const fields = driving
      ? [distance, windSpeed, windFrom]
      : flying
        ? [distance]
        : [speed, eyeHeight, distance];
    for (const input of fields) input.value = input.defaultValue;
    // Reset only the current mode. Vibration is a shared device preference.
    updateSettings();
  });
  updateSettings();
  function clear() {
    keys.clear();
    forward = side = 0;
    pointer = undefined;
    stick = undefined;
    pad.style.setProperty('--dx', '0px');
    pad.style.setProperty('--dy', '0px');
  }
  const trigger = document.querySelector<HTMLButtonElement>('#open-camera')!;
  const phone = phoneCamera(
    canvas,
    camera,
    (dx, dy) => {
      yaw += dx;
      pitch = MathUtils.clamp(pitch + dy, -1.53, 1.53);
      refresh();
    },
    resize,
    refresh,
  );
  function raiseCamera() {
    if (trigger.disabled || !walking.value || returning || phone.active()) return;
    showSettings(false);
    clear();
    phone.open();
  }
  trigger.onclick = raiseCamera;
  const hint = () =>
    connected
      ? 'Sticks move / look · LB run · B map'
      : matchMedia('(pointer: coarse)').matches
        ? 'Drag to look · Use the pad to walk'
        : ui.walkHint;
  // The editor and the ride are two phases of the same selection.
  function currentTravel(): TravelChoice | undefined {
    if (bike.editing() || bike.riding()) return 'bike';
    if (!walking.value) return undefined;
    return driving || (flying ? 'drone' : 'walk');
  }
  function updateSelector() {
    const current = currentTravel();
    mode.textContent = '';
    for (const { id, name, label, button } of choices) {
      const active = id === current;
      if (active && walking.value) mode.textContent = name;
      button.title = active ? 'Return to map' : label;
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  function selectTravel(
    next: TravelChoice,
    { view, demo = false }: { view?: View; demo?: boolean } = {},
  ) {
    const previousMode = currentTravel();
    if (previousMode === next && !demo && !view) return leave();
    switching = !!previousMode && !demo;
    // Restore the live travel position before flattening the route editor.
    if (walking.value && next === 'bike') range = Math.min(range, 180);
    leave(true);
    if (next === 'bike') {
      prepare(true);
      bike.open();
      updateSelector();
      refresh();
      return;
    }
    if (!previousMode && !demo && (next === 'car' || next === 'motorbike')) {
      const point = drivePoint();
      if (point) {
        // Translate the orbit with its target so its bearing is unchanged.
        camera.position.x += point[0] - target.x;
        camera.position.z += point[1] - target.z;
        target.x = point[0];
        target.z = point[1];
      }
    }
    begin(next, view, demo);
  }
  function begin(next: TravelChoice, view?: View, demo = false) {
    const cycle = next === 'bike';
    const fly = next === 'drone';
    const drive = next === 'car' || next === 'motorbike' ? next : false;
    shared = view;
    fov = view ? MathUtils.radToDeg(view.fov) : 71;
    if (view && !fly) {
      previousEye = eyeHeight.valueAsNumber;
      eyeHeight.value = String(view.eye);
      updateSettings();
    }
    vibration.stop();
    flying = fly;
    driving = drive;
    waitForNeutral = waitForNeutral || padActive(controller);
    controller = neutral;
    main.toggleAttribute('data-bike', cycle);
    if (cycle) {
      void import('../../../shared/models/cycling/visual.ts')
        .then(({ visual }) => {
          if (bike.riding()) {
            vehicle.visual = visual;
            refresh();
          }
        })
        .catch(() => {
          if (!bike.riding()) return;
          leave(true);
          window.alert('Could not load the cyclist model.');
        });
    }
    if (!cycle && !fly) runtime.enter(drive || 'walk');
    main.toggleAttribute('data-car', !!drive);
    if (!cycle) travelSettings(true);
    if (drive) {
      void (
        drive === 'motorbike'
          ? import('../../../shared/models/motorbike/visual.ts')
          : import('../../../modes/car/visual.ts')
      )
        .then(({ visual }) => {
          if (driving === drive) {
            vehicle.visual = visual;
            refresh();
          }
        })
        .catch(() => {
          if (driving === drive)
            tip.textContent = 'Could not load the ' + drive + ' · Return to the map and retry';
        });
      try {
        audio = engineAudio(drive === 'motorbike' ? runtime.motorbikeTone : runtime.tone);
      } catch {
        console.warn('No audio output available');
      }
    }

    main.toggleAttribute('data-drone', flying);
    range = controls.getDistance();
    polar = controls.getPolarAngle();
    yaw = controls.getAzimuthalAngle();
    heading = view ? -view.heading : yaw;
    pitch = view?.pitch ?? (flying ? ui.flight.pitch : -0.09);
    if (demo) {
      const start = drive ? carStart : fly ? droneStart : walkStart;
      target.set(start[0]!, start[1]!, start[2]!);
      yaw = heading = -start[3]!;
      pitch = start[4]!;
      camera.position.setFromSphericalCoords(range, polar, yaw).add(target);
      if (fly) altitude = start[1]!;
    }
    demoFlight = demo && fly;
    scale = exaggeration.value;
    controls.enabled = false;
    walking.value = true;
    returning = ready = false;
    transition = 0;
    previous = 0;
    prepare();
    resize();
    main.dataset.walking = '';
    updateSelector();
    tip.textContent = flying ? 'Preparing flight…' : 'Finding open ground…';
    refresh();
  }
  function finish() {
    shared = undefined;
    if (previousEye !== undefined) {
      eyeHeight.value = String(previousEye);
      previousEye = undefined;
      updateSettings();
    }
    if (bike.riding()) {
      bike.close();
      chartParent.insertBefore(chart, chartNext);
      chart.setAttribute('aria-label', chartLabel);
      chartImage.setAttribute('aria-label', imageLabel);
    }
    minimap.hide();
    delete main.dataset.bike;
    walking.value = false;
    overlay.hide();
    runtime.leave();
    delete vehicle.frame;
    delete vehicle.visual;
    audio?.close();
    audio = undefined;
    travelSettings(false);
    driving = false;
    delete main.dataset.car;
    returning = ready = false;
    clear();
    controls.enabled = true;
    camera.near = 2;
    camera.fov = 32;
    camera.far = 160000;
    camera.updateProjectionMatrix();
    exaggeration.value = scale;
    camera.position.setFromSphericalCoords(range, polar, yaw).add(target);
    controls.update();
    delete main.dataset.walking;
    delete main.dataset.drone;
    flying = false;
    updateSelector();
    visibility.value = distance.valueAsNumber;
    restore();
    resize();
    refresh();
  }
  function leave(immediate = false) {
    vibration.stop();
    if (bike.editing()) {
      bike.close();
      updateSelector();
      refresh();
      return;
    }
    if (!walking.value) return;
    phone.close();
    trigger.disabled = true;
    showSettings(false);
    if (bike.riding() || driving || immediate || !ready || returning || reduced.matches) {
      finish();
      return;
    }
    returning = true;
    transition = performance.now();
    clear();
    refresh();
  }
  function landing() {
    if (bike.riding()) {
      const y = surface(target.x, target.z);
      if (y === undefined) {
        bike.dashboard(0, true);
        return false;
      }
      target.y = y;
      return true;
    }
    if (driving) {
      const pose = runtime.vehicleLanding(target.x, target.z, -yaw, driving === 'motorbike');
      if (!pose) return false;
      target.fromArray(pose);
      pitch = pose[3]!;
      return true;
    }
    if (shared) {
      const h = surface(target.x, target.z, shared.y);
      if (h === undefined || Math.abs(h - shared.y) > 2) return false;
      target.y = Math.abs(h - shared.y) < 0.01 ? shared.y : h;
      return true;
    }
    for (let r = 0; r <= 60; r += 1.5) {
      const steps = Math.max(1, Math.ceil(r * 3));
      for (let i = 0; i < steps; i++) {
        const x = target.x + r * Math.cos((i * 2 * Math.PI) / steps),
          z = target.z + r * Math.sin((i * 2 * Math.PI) / steps);
        const h = city.floor(x, z, ground(x, z));
        if (h !== undefined) {
          target.set(x, h, z);
          return true;
        }
      }
    }
    return false;
  }
  let showingGamepad: boolean | undefined;
  function frame(loaded: boolean) {
    const now = performance.now();
    if (!ready) {
      if ((driving || bike.riding()) && !vehicle.visual) return;
      if (!loaded) {
        if (!document.querySelector('#status:not([hidden])'))
          tip.textContent = 'Waiting for a walkable surface…';
        return;
      }
      if (flying) {
        target.y = ground(target.x, target.z) ?? target.y;
        if (!demoFlight) altitude = shared?.y ?? target.y + ui.flight.height;
      } else if (!landing()) {
        tip.textContent =
          city.floorNotice ??
          (shared
            ? 'Shared walking surface unavailable · Return to the map'
            : 'No open ground here · Return to the map');
        return;
      }
      transition = shared || driving || switching ? now - 820 : now;
      shared = undefined;
      ready = true;
      showingGamepad = undefined;
      refresh();
    }
    const note = driving
      ? driveHint()
      : flying
        ? connected
          ? 'Sticks fly / look · RT/LT altitude · LB boost · Y forward · B map'
          : matchMedia('(pointer: coarse)').matches
            ? 'Drag to look · Use the pad to fly · ↑ ↓ altitude'
            : ui.flightHint
        : hint();
    if (connected !== showingGamepad) {
      tip.textContent = note;
      showingGamepad = connected;
    }
    const dt = Math.min(0.08, (now - (previous || now)) / 1000);
    previous = now;
    const t = reduced.matches ? 1 : MathUtils.smoothstep(now - transition, 0, 820);
    const blend = returning ? 1 - t : t;
    if (returning && t === 1) {
      finish();
      return;
    }
    if (!driving && !flying && !returning && blend === 1 && trigger.disabled)
      trigger.disabled = false;
    if (phone.active()) {
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.far = visibility.value + 500;
      camera.near = 0.05;
      camera.updateProjectionMatrix();
      phone.heading(yaw);
      return;
    }
    if (bike.riding()) {
      trigger.disabled = true;
      const state = runtime.bikeFrame(dt, target.y);
      bike.dashboard(state?.grade ?? 0, !state);
      if (state) {
        vehicle.frame = state;
        target.fromArray(state.position);
        yaw = -state.yaw;
        pitch = state.pitch;
        camera.position.fromArray(state.eye);
        camera.rotation.set(state.eyePitch, -state.eyeYaw, 0, 'YXZ');
        camera.fov = state.fov;
        camera.near = 0.05;
        camera.far = Math.max(1600, visibility.value + 500);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        exaggeration.value = 1;
      }
      refresh();
      return;
    }
    const feedback =
      vibrationOption.checked &&
      vibration.strength > 0 &&
      vibration.armed &&
      vibration.available &&
      !returning &&
      !waitForNeutral &&
      blend === 1;
    if (driving) {
      const { f, s } = walkingInput(
        keys,
        forward + (controller.triggers || controller.y),
        side + controller.x,
      );
      contactNotice = undefined;
      const frame = runtime.tick(
        target,
        -yaw,
        pitch,
        dt,
        f,
        s,
        keys,
        0,
        controller.south,
        controller.turn + +keys.has('KeyE') - +keys.has('KeyQ'),
        windSpeed.valueAsNumber,
        windFrom.valueAsNumber,
      );
      if (feedback) {
        const controlling = !!(
          controller.triggers ||
          controller.y ||
          controller.x ||
          controller.south ||
          controller.leftBumper ||
          controller.rightBumper
        );
        vibration.play(runtime.driveFeedback(dt, +controlling));
      }
      vehicle.frame = frame;
      target.fromArray(frame.position);
      yaw = -frame.yaw;
      pitch = frame.pitch;
      camera.position.fromArray(frame.eye);
      const bank = driving === 'motorbike' && frame.animation[3] ? frame.suspension[3]! : 0;
      camera.rotation.set(frame.eyePitch, -frame.eyeYaw, -bank, 'YXZ');
      camera.fov = frame.fov;
      camera.near = 0.05;
      camera.far = Math.max(1600, visibility.value + 500);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      exaggeration.value = 1;
      audio?.update(frame.hz, document.hidden ? 0 : frame.gain);
      const display =
        Math.round(Math.abs(frame.speed) * 2.23694) +
        ' mph · ' +
        (frame.gear < 0 ? 'R' : (driving === 'motorbike' ? 'G' : 'D') + frame.gear) +
        ' · ' +
        (frame.grade * 100).toFixed(1) +
        '%' +
        (frame.animation[2] ? ' · Brake' : '');
      if (speedometer.textContent !== display) speedometer.textContent = display;
      viewButton.textContent = frame.animation[3]
        ? 'Chase'
        : driving === 'motorbike'
          ? 'Cockpit'
          : 'Driver';
      tip.textContent = frame.blocked ? (contactNotice ?? blockedHint) : driveHint();
      if (
        keys.size ||
        forward ||
        side ||
        frame.speed ||
        frame.settling ||
        Math.abs(frame.animation[0]!) > 0.001
      )
        refresh();
      return;
    }
    if (flying) {
      const delta = advanceFlight(
        heading,
        keys,
        forward + controller.y,
        side + controller.x,
        blend === 1 && !returning ? dt : 0,
        controller,
      );
      const startX = target.x,
        startZ = target.z,
        startAltitude = altitude;
      heading = delta.yaw;
      yaw += delta.turn;
      pitch = MathUtils.clamp(pitch + delta.pitch, -1.5, 1.5);
      target.x = MathUtils.clamp(target.x + delta.dx, region.grid.west + 1, region.east - 1);
      target.z = MathUtils.clamp(target.z + delta.dz, region.top + 1, region.south - 1);
      target.y = ground(target.x, target.z) ?? target.y;
      altitude = MathUtils.clamp(altitude + delta.dy, Math.max(1, target.y + 1), ui.flight.ceiling);
      if (feedback) {
        const moving = controller.x || controller.y || controller.triggers;
        const speed =
          moving && dt > 0
            ? Math.hypot(target.x - startX, target.z - startZ, altitude - startAltitude) / dt
            : 0;
        vibration.play(runtime.flyFeedback(dt, speed));
      }
      instruments.show(altitude - target.y, heading, yaw);
      if (keys.size || forward || side) refresh();
    } else {
      if (!returning && blend === 1) {
        yaw -= controller.turn * dt * 1.9;
        pitch = MathUtils.clamp(pitch + controller.pitch * dt * 1.45, -1.5, 1.5);
      }
      const { f, s, sprint } = walkingInput(keys, forward + controller.y, side + controller.x);
      const input = Math.hypot(f, s);
      const sin = Math.sin(yaw),
        cos = Math.cos(yaw);
      const dirX = input ? (s * cos - f * sin) / input : -sin;
      const dirZ = input ? (-f * cos - s * sin) / input : -cos;
      const fromX = target.x,
        fromZ = target.z;
      let stopped = false;
      if (input && blend === 1 && !returning) {
        const base =
          speed.valueAsNumber * (sprint || controller.fast ? 2.5 / Number(speed.defaultValue) : 1);
        const frame = runtime.tick(target, -yaw, pitch, dt, f, s, keys, base);
        target.fromArray(frame.position);
        const blocked = frame.blocked;
        stopped = blocked;
        const note = blocked
          ? (city.floorNotice ?? 'Route blocked · Try another direction')
          : hint();
        if (tip.textContent !== note) tip.textContent = note;
        refresh();
      }
      const floor = surface(target.x, target.z, target.y);
      if (
        floor !== undefined &&
        Math.abs(floor - target.y) >= 0.01 &&
        Math.abs(floor - target.y) < 1.5
      )
        target.y = floor;
      if (blend === 1 && !returning) {
        if (feedback) {
          const stepping = !!(controller.x || controller.y);
          const distance = stepping ? Math.hypot(target.x - fromX, target.z - fromZ) : 0;
          vibration.play(
            runtime.walkFeedback(dt, distance, +(stepping && stopped), +controller.fast),
          );
        }
        const profile = walkProfile(target, dirX, dirZ, surface);

        overlay.show(profile, dt ? Math.hypot(target.x - fromX, target.z - fromZ) / dt : 0);
      }
    }
    exaggeration.value = MathUtils.lerp(scale, 1, blend);
    const start = new Vector3().setFromSphericalCoords(range, polar, yaw);
    const lift = flying ? altitude - target.y : eyeHeight.valueAsNumber;
    const height = lift + (start.y - lift) * Math.pow(1 - blend, 3);
    const k = Math.pow(1 - blend, 4);
    camera.position.set(target.x + start.x * k, target.y + height, target.z + start.z * k);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(MathUtils.lerp(polar - Math.PI / 2, pitch, blend), yaw, 0);
    camera.fov = MathUtils.lerp(32, fov, blend);
    camera.near = blend > 0.3 ? 0.05 : 2;
    camera.far = blend > 0.95 ? Math.max(1600, visibility.value + 500) : 160000;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (t < 1) refresh();
  }
  function demo(name: string) {
    const mode = choices.find(({ id }) => id === name);
    if (mode && mode.id !== 'bike') selectTravel(mode.id, { demo: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (driving) {
      clear();
      audio?.update(32, 0);
      refresh();
    }
  });
  function faceForward() {
    yaw = heading;
    refresh();
  }
  document.querySelector('#walk-exit')!.addEventListener('click', () => leave());
  window.addEventListener('blur', clear);
  document.querySelector('dialog')!.addEventListener('focusin', clear);
  document.querySelector('#settings')!.addEventListener('click', clear);
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        !walking.value ||
        document.querySelector(
          'dialog[open], #preferences:not([hidden]), #share-panel:not([hidden])',
        ) ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey
      )
        return;
      if (phone.active()) return;
      if (e.target instanceof HTMLInputElement && e.key.startsWith('Arrow')) return;
      if (bike.riding()) {
        if (!e.repeat && (e.code === 'BracketLeft' || e.code === 'BracketRight'))
          bike.shift(e.code === 'BracketRight' ? 1 : -1);
        if (e.key === 'Escape' || e.code === 'KeyM') leave(true);
        return;
      }
      if (driving) {
        audio?.resume();
        if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
          e.preventDefault();
          if (!e.repeat) runtime.shift(e.code === 'BracketRight' ? 1 : -1);
          refresh();
          return;
        }
        if (e.code === 'KeyV') {
          e.preventDefault();
          if (!e.repeat) switchView();
          return;
        }
      }
      if (flying && e.code === 'KeyF') {
        faceForward();
        return;
      }
      if (e.code === 'KeyC' || e.key === '+' || e.key === '=') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) raiseCamera();
        return;
      }
      if (e.key === 'Escape' || e.key === '-' || e.code === 'KeyM') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Escape' && !settings.hidden) {
          showSettings(false);
          adjust.focus();
          return;
        }
        leave();
        return;
      }
      if (e.target instanceof HTMLInputElement && e.key.startsWith('Arrow')) return;
      if (!driving && !flying && (e.code === 'KeyQ' || e.code === 'KeyE')) {
        e.preventDefault();
        eyeHeight.stepUp(e.code === 'KeyE' ? 5 : -5);
        updateSettings();
        return;
      }
      if (
        (driving && e.code === 'Space') ||
        movementKeys.has(e.code) ||
        ((flying || driving) && ['KeyQ', 'KeyE'].includes(e.code))
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        keys.add(e.code);
        refresh();
      }
    },
    true,
  );
  window.addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) refresh();
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!walking.value || phone.active()) return;
    showSettings(false);
    pointer = e;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (bike.riding() || driving || pointer?.pointerId !== e.pointerId) return;
    yaw -= (e.clientX - pointer.clientX) * 0.005;
    pitch = MathUtils.clamp(pitch - (e.clientY - pointer.clientY) * 0.005, -1.45, 1.45);
    pointer = e;
    refresh();
  });
  canvas.addEventListener('lostpointercapture', () => {
    pointer = undefined;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!walking.value || phone.active()) return;
      e.preventDefault();
      if (e.deltaY < 0) raiseCamera();
      if (e.deltaY > 0 && !returning) leave();
    },
    { passive: false },
  );
  function steer(e: PointerEvent) {
    if (e.pointerId !== stick) return;
    const rect = pad.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2,
      y = e.clientY - rect.top - rect.height / 2;
    const d = Math.max(28, Math.hypot(x, y));
    side = x / d;
    forward = -y / d;
    pad.style.setProperty('--dx', side * 28 + 'px');
    pad.style.setProperty('--dy', -forward * 28 + 'px');
    refresh();
  }
  // Pinching in while at eye level returns to the overhead camera.
  function pinch(e: TouchEvent) {
    const a = e.touches[0],
      b = e.touches[1];
    return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0;
  }
  canvas.addEventListener(
    'touchstart',
    (e) => {
      if (walking.value && !phone.active() && e.touches.length === 2) {
        pointer = undefined;
        pinchDistance = pinch(e);
      }
    },
    { passive: true },
  );
  canvas.addEventListener(
    'touchmove',
    (e) => {
      if (
        walking.value &&
        !phone.active() &&
        !returning &&
        e.touches.length === 2 &&
        pinch(e) < pinchDistance * 0.73
      )
        leave();
    },
    { passive: true },
  );
  pad.onpointerdown = (e) => {
    audio?.resume();
    stick = e.pointerId;
    pad.setPointerCapture(stick);
    steer(e);
  };
  pad.onpointermove = steer;
  pad.onlostpointercapture = clear;
  return {
    phone,
    bike,
    vibration,
    gamepad(next: Controls, before: Controls, available: boolean) {
      connected = available;
      if (waitForNeutral && padActive(next)) return;
      waitForNeutral = false;
      controller = next;
      if (!walking.value || returning) return;
      if (next.east && !before.east) {
        leave();
        return;
      }
      if (bike.riding()) {
        if (next.leftBumper && !before.leftBumper) bike.shift(-1);
        if (next.rightBumper && !before.rightBumper) bike.shift(1);
        return;
      }
      if (driving && next.leftBumper !== next.rightBumper) {
        if (next.leftBumper && !before.leftBumper) runtime.shift(-1);
        if (next.rightBumper && !before.rightBumper) runtime.shift(1);
      }
      if (driving && next.north && !before.north) switchView();
      if (flying && next.north && !before.north) faceForward();
      if (driving && next.triggers && !before.triggers) audio?.resume();
      refresh();
    },
    demo,
    selectTravel,
    frame,
    leave,
    north: () => {
      if (driving) return;
      yaw = 0;
      refresh();
    },
    snapshot() {
      clear();
      showSettings(false);
      if (bike.riding() || driving || !ready || returning) return;
      return {
        mode: flying ? ('drone' as const) : ('walk' as const),
        y: flying ? altitude : target.y,
        bearing: angle(-yaw),
        pitch,
        heading: angle(flying ? -heading : -yaw),
        distance: range,
        tilt: polar,
        eye: eyeHeight.valueAsNumber,
        fov: MathUtils.degToRad(fov),
      };
    },
    ready: () => ready,
    minimap() {
      if (!walking.value || !ready || returning || phone.active()) return minimap.hide();
      const ranges = ui.minimap;
      const ahead = flying
        ? ranges.drone
        : driving
          ? ranges.drive
          : bike.riding()
            ? ranges.bike
            : ranges.walk;
      minimap.draw(
        target.x,
        target.z,
        flying ? -heading : -yaw,
        ahead,
        bike.riding() ? bike.route() : undefined,
      );
    },
    heading: () => yaw,
  };
}
