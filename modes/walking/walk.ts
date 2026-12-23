import { angle, type View } from '../../shared/view-link.ts';
import { flightInstruments } from '../drone/instruments.ts';
import ui from '../../shared/interface.json' with { type: 'json' };
import { city as region } from '#city/index.ts';
import { advanceFlight } from '../drone/flight.ts';
import { movementKeys, walkingInput } from './input.ts';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import type { MapControls } from 'three/addons/controls/MapControls.js';
import { exaggeration, walking } from '../../apps/web/map/terrain.ts';
import { maxStep, paceFactor, profileOverlay, walkProfile } from './walkProfile.ts';
import { phoneCamera } from '../../apps/web/map/city/phone.ts';
import { visibility } from '../../apps/web/map/city/visibility.ts';
import type { cityLayer } from '../../apps/web/map/city/layer.ts';

type Options = {
  camera: PerspectiveCamera;
  controls: MapControls;
  canvas: HTMLCanvasElement;
  city: ReturnType<typeof cityLayer>;
  ground: (x: number, z: number) => number | undefined;
  refresh: () => void;
  resize: () => void;
  prepare: () => void;
  restore: () => void;
};
export function walker({
  camera,
  controls,
  canvas,
  city,
  ground,
  refresh,
  resize,
  prepare,
  restore,
}: Options) {
  const button = document.querySelector<HTMLButtonElement>('#walk')!;
  const drone = document.querySelector<HTMLButtonElement>('#drone')!;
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
  const sliders = [speed, eyeHeight, distance];
  const main = document.querySelector('main')!;
  const target = controls.target;
  const overlay = profileOverlay();
  const surface = (x: number, z: number, previous: number) =>
    city.floor(x, z, ground(x, z), previous);
  let lastProfile: { dx: number; dz: number; grade: number | undefined } | undefined;
  const keys = new Set<string>();
  const instruments = flightInstruments(keys, faceForward, refresh, (metres) => {
    if (flying) {
      visibility.value = metres;
      refresh();
    }
  });
  let yaw = 0,
    pitch = 0,
    forward = 0,
    side = 0,
    previous = 0;
  let range = 0,
    polar = 0,
    scale = 1,
    ready = false,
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
        input === speed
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
  settings.oninput = updateSettings;
  document.querySelector('#walk-reset')!.addEventListener('click', () => {
    for (const input of sliders) input.value = input.defaultValue;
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
    matchMedia('(pointer: coarse)').matches ? 'Drag to look · Use the pad to walk' : ui.walkHint;
  function enter(fly = false, view?: View) {
    if (walking.value) {
      if (flying === fly) {
        leave();
        return;
      }
      leave(true);
    }
    shared = view;
    fov = view ? MathUtils.radToDeg(view.fov) : 71;
    if (view && !fly) {
      previousEye = eyeHeight.valueAsNumber;
      eyeHeight.value = String(view.eye);
      updateSettings();
    }
    flying = fly;
    if (flying) visibility.value = instruments.range();
    main.toggleAttribute('data-drone', flying);
    mode.textContent = flying ? 'Drone' : 'Walking';
    range = controls.getDistance();
    polar = controls.getPolarAngle();
    yaw = controls.getAzimuthalAngle();
    heading = view ? -view.heading : yaw;
    pitch = view?.pitch ?? (flying ? ui.flight.pitch : -0.09);
    scale = exaggeration.value;
    controls.enabled = false;
    walking.value = true;
    returning = ready = false;
    transition = 0;
    previous = 0;
    prepare();
    resize();
    main.dataset.walking = '';
    const active = flying ? drone : button;
    active.setAttribute('aria-pressed', 'true');
    active.title = 'Return to map';
    active.setAttribute('aria-label', active.title);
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
    walking.value = false;
    overlay.hide();
    lastProfile = undefined;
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
    mode.textContent = '';
    for (const item of [button, drone]) {
      item.title = ui.rail.find((c) => c.id === item.id)!.label;
      item.setAttribute('aria-label', item.title);
      item.setAttribute('aria-pressed', 'false');
    }
    flying = false;
    visibility.value = distance.valueAsNumber;
    restore();
    resize();
    refresh();
  }
  function leave(immediate = false) {
    if (!walking.value) return;
    phone.close();
    trigger.disabled = true;
    showSettings(false);
    if (immediate || !ready || returning || reduced.matches) {
      finish();
      return;
    }
    returning = true;
    transition = performance.now();
    clear();
    refresh();
  }
  function landing() {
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
  function step(dx: number, dz: number) {
    const x = target.x + dx,
      z = target.z + dz;
    const h = surface(x, z, target.y);
    if (h === undefined || Math.abs(h - target.y) > maxStep) return false;
    target.set(x, h, z);
    return true;
  }
  function frame(loaded: boolean) {
    const now = performance.now();
    if (!ready) {
      if (!loaded) {
        if (!document.querySelector('#status:not([hidden])'))
          tip.textContent = 'Waiting for a walkable surface…';
        return;
      }
      if (flying) {
        target.y = ground(target.x, target.z) ?? target.y;
        altitude = shared?.y ?? target.y + ui.flight.height;
      } else if (!landing()) {
        tip.textContent = shared
          ? 'Shared walking surface unavailable · Return to the map'
          : 'No open ground here · Return to the map';
        return;
      }
      transition = shared ? now - 820 : now;
      shared = undefined;
      ready = true;
      refresh();
      tip.textContent = flying
        ? matchMedia('(pointer: coarse)').matches
          ? 'Drag to look · Use the pad to fly · ↑ ↓ altitude'
          : ui.flightHint
        : hint();
    }
    const dt = Math.min(0.08, (now - (previous || now)) / 1000);
    previous = now;
    const t = reduced.matches ? 1 : MathUtils.smoothstep(now - transition, 0, 820);
    const blend = returning ? 1 - t : t;
    if (returning && t === 1) {
      finish();
      return;
    }
    if (!flying && !returning && blend === 1 && trigger.disabled) trigger.disabled = false;
    if (phone.active()) {
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.far = visibility.value + 500;
      camera.near = 0.05;
      camera.updateProjectionMatrix();
      phone.heading(yaw);
      return;
    }
    if (flying) {
      const delta = advanceFlight(heading, keys, forward, side, blend === 1 && !returning ? dt : 0);
      heading = delta.yaw;
      yaw += delta.turn;
      pitch = MathUtils.clamp(pitch + delta.pitch, -1.5, 1.5);
      target.x = MathUtils.clamp(target.x + delta.dx, region.grid.west + 1, region.east - 1);
      target.z = MathUtils.clamp(target.z + delta.dz, region.top + 1, region.south - 1);
      target.y = ground(target.x, target.z) ?? target.y;
      altitude = MathUtils.clamp(altitude + delta.dy, Math.max(1, target.y + 1), ui.flight.ceiling);
      instruments.show(altitude - target.y, heading, yaw);
      if (keys.size || forward || side) refresh();
    } else {
      const { f, s, sprint } = walkingInput(keys, forward, side);
      const input = Math.hypot(f, s);
      const sin = Math.sin(yaw),
        cos = Math.cos(yaw);
      const dirX = input ? (s * cos - f * sin) / input : -sin;
      const dirZ = input ? (-f * cos - s * sin) / input : -cos;
      const fromX = target.x,
        fromZ = target.z;
      if (input && blend === 1 && !returning) {
        // Reuse the sample taken at the end of the previous frame unless
        // the player turned, strafed or reversed.
        const grade =
          lastProfile?.dx === dirX && lastProfile.dz === dirZ
            ? lastProfile.grade
            : walkProfile(target, dirX, dirZ, surface).grade;
        const base = speed.valueAsNumber * (sprint ? 5 / Number(speed.defaultValue) : 1);
        let distance = dt * base * paceFactor(grade) * Math.min(input, 1);
        let blocked = false;
        while (distance > 0) {
          const stride = Math.min(0.12, distance);
          distance -= stride;
          const dx = dirX * stride,
            dz = dirZ * stride;
          if (!step(dx, dz) && !(dx && step(dx, 0)) && !(dz && step(0, dz))) blocked = true;
        }
        const note = blocked ? 'Route blocked · Try another direction' : hint();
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
        const profile = walkProfile(target, dirX, dirZ, surface);
        lastProfile = { dx: dirX, dz: dirZ, grade: profile.grade };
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
  button.onclick = () => enter(false);
  drone.onclick = () => enter(true);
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
      if (!flying && (e.code === 'KeyQ' || e.code === 'KeyE')) {
        e.preventDefault();
        eyeHeight.stepUp(e.code === 'KeyE' ? 5 : -5);
        updateSettings();
        return;
      }
      if (movementKeys.has(e.code) || (flying && ['KeyQ', 'KeyE'].includes(e.code))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        keys.add(e.code);
        refresh();
      }
    },
    true,
  );
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  canvas.addEventListener('pointerdown', (e) => {
    if (!walking.value || phone.active()) return;
    showSettings(false);
    pointer = e;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointer?.pointerId !== e.pointerId) return;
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
    stick = e.pointerId;
    pad.setPointerCapture(stick);
    steer(e);
  };
  pad.onpointermove = steer;
  pad.onlostpointercapture = clear;
  return {
    phone,
    frame,
    leave,
    enter,
    north: () => {
      yaw = 0;
      refresh();
    },
    snapshot() {
      clear();
      showSettings(false);
      if (!ready || returning) return;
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
    heading: () => yaw,
  };
}
