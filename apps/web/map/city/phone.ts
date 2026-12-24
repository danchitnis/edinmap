import { clock } from '../graphics.ts';
import { city } from '#city/index.ts';
import type { PerspectiveCamera } from 'three';
import { visibility } from './visibility.ts';

const clamp = (zoom: number) => Math.min(50, Math.max(0.5, Math.round(zoom * 10) / 10));
const label = (zoom: number) => zoom + '×';

// The live view and capture share the same WebGL canvas. Copy it synchronously
// after the render, before the browser discards the drawing buffer.
function photograph(canvas: HTMLCanvasElement, done: (image: Blob | null) => void) {
  const output = document.createElement('canvas');
  const w = (output.width = canvas.width),
    h = (output.height = canvas.height);
  const ctx = output.getContext('2d');
  if (!ctx) return done(null);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#80b8dc');
  sky.addColorStop(0.38, '#c6dbe6');
  sky.addColorStop(0.58, '#c0cfd6');
  sky.addColorStop(1, '#a7b0aa');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(canvas, 0, 0);
  const size = Math.max(12, Math.round(Math.min(w, h) / 82));
  ctx.font = size + 'px sans-serif';
  ctx.textAlign = 'right';
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 3;
  ctx.fillStyle = '#ffffffdf';
  ctx.fillText(city.photoCredit, w - size, h - size, w - 2 * size);
  output.toBlob(done, 'image/jpeg', 0.96);
}

export function phoneCamera(
  canvas: HTMLCanvasElement,
  camera: PerspectiveCamera,
  aim: (yaw: number, pitch: number) => void,
  resize: () => void,
  refresh: () => void,
) {
  const main = document.querySelector('main')!;
  const mapLabel = canvas.getAttribute('aria-label')!;
  const phone = document.querySelector<HTMLElement>('#phone')!;
  const finder = document.querySelector<HTMLElement>('#finder')!;
  const closeButton = document.querySelector<HTMLButtonElement>('#camera-close')!;
  const trigger = document.querySelector<HTMLButtonElement>('#open-camera')!;
  const shutter = document.querySelector<HTMLButtonElement>('#shutter')!;
  const grid = document.querySelector<HTMLButtonElement>('#camera-grid')!;
  const presets = phone.querySelectorAll<HTMLButtonElement>('[data-lens]');
  const slider = document.querySelector<HTMLInputElement>('#lens-zoom')!;
  const magnification = document.querySelector<HTMLOutputElement>('#magnification')!;
  const bearing = document.querySelector<HTMLElement>('#bearing')!;
  const status = document.querySelector<HTMLElement>('#camera-status')!;
  const preview = document.querySelector<HTMLImageElement>('#photo')!;
  const save = document.querySelector<HTMLAnchorElement>('#save-photo')!;
  const last = document.querySelector<HTMLButtonElement>('#last-photo')!;
  const pointers = new Map<number, PointerEvent>();
  let shutterTime = 0;
  let zoom = 1,
    requested = false,
    session = 0,
    previousRange = 0,
    timeout = 0;
  const active = () => !phone.hidden;
  const live = () => active() && preview.hidden && !shutter.disabled;

  function setZoom(value: number) {
    if (!live()) return;
    zoom = Math.min(50, Math.max(0.5, value));
    camera.zoom = clamp(zoom);
    const text = label(camera.zoom);
    slider.value = String(camera.zoom);
    slider.style.setProperty('--fill', ((camera.zoom - 0.5) / 49.5) * 100 + '%');
    slider.setAttribute('aria-valuetext', text);
    magnification.value = text;
    for (const preset of presets)
      preset.setAttribute('aria-pressed', String(Number(preset.dataset.lens) === camera.zoom));
    visibility.value = Math.max(previousRange, Math.min(10000, 3500 + camera.zoom * 650));
    refresh();
  }
  let centreShift = 0;
  function open() {
    if (active() || trigger.disabled) return;
    // Account for the map's vertical view offset when centring the lens.
    const view = camera.view;
    centreShift = view
      ? Math.atan(((2 * view.offsetY) / view.fullHeight) * Math.tan((camera.fov * Math.PI) / 360))
      : 0;
    aim(0, -centreShift);
    previousRange = visibility.value;
    phone.hidden = false;
    finder.insertBefore(canvas, finder.firstChild);
    canvas.setAttribute(
      'aria-label',
      'Camera view. Drag or use arrows to aim. Scroll or pinch to zoom. Space to capture. Escape to close.',
    );
    main.inert = true;
    setZoom(1);
    resize();
    shutter.focus({ preventScroll: true });
  }
  function review(show: boolean) {
    preview.hidden = !show;
    canvas.inert = show;
    phone.toggleAttribute('data-review', show);
    (show ? save : shutter).focus({ preventScroll: true });
    if (!show) resize();
  }
  function close() {
    if (!active()) return;
    ++session;
    clearTimeout(timeout);
    requested = false;
    pointers.clear();
    phone.hidden = true;
    preview.hidden = true;
    canvas.inert = false;
    phone.removeAttribute('data-review');
    status.hidden = true;
    shutter.disabled = false;
    main.inert = false;
    main.insertBefore(canvas, main.firstChild);
    canvas.setAttribute('aria-label', mapLabel);
    aim(0, centreShift);
    camera.zoom = 1;
    visibility.value = previousRange;
    resize();
    trigger.focus({ preventScroll: true });
  }
  function shoot() {
    if (!live()) return;
    pointers.clear();
    shutter.disabled = true;
    shutterTime = clock.instant();
    requested = true;
    status.hidden = false;
    status.textContent = 'Capturing…';
    timeout = window.setTimeout(() => {
      timeout = 0;
      refresh();
    }, 4000);
    refresh();
  }

  // Give in-flight terrain and city cells time to finish, but never wait
  // indefinitely on an unavailable source.
  function captureReady(loaded: boolean) {
    if (!active()) return false;
    if (!requested) {
      status.hidden = loaded || shutter.disabled;
      if (!status.hidden) status.textContent = 'Loading detail…';
      return false;
    }
    return loaded || !timeout;
  }
  function capture() {
    clearTimeout(timeout);
    requested = false;
    const id = session;
    photograph(canvas, (blob) => {
      if (id !== session) return;
      shutter.disabled = false;
      if (!blob) {
        resize();
        status.textContent = 'Photo failed. Try again.';
        return;
      }
      if (!last.disabled) URL.revokeObjectURL(save.href);
      preview.src = save.href = URL.createObjectURL(blob);
      save.download =
        city.name +
        '-' +
        new Date().toISOString().slice(0, 19).replaceAll(':', '-') +
        '-' +
        camera.zoom +
        'x.jpg';
      last.style.backgroundImage = 'url(' + save.href + ')';
      last.disabled = false;
      status.hidden = true;
      review(true);
    });
  }
  function heading(yaw: number) {
    const deg = ((Math.round((-yaw * 180) / Math.PI) % 360) + 360) % 360;
    const direction = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
    const text = direction + ' ' + String(deg).padStart(3, '0') + '°';
    if (bearing.textContent !== text) bearing.textContent = text;
  }
  closeButton.onclick = close;
  grid.onclick = () =>
    grid.setAttribute('aria-pressed', String(grid.getAttribute('aria-pressed') !== 'true'));
  slider.oninput = () => setZoom(slider.valueAsNumber);
  for (const preset of presets) preset.onclick = () => setZoom(Number(preset.dataset.lens));
  document
    .querySelector('#lens-minus')!
    .addEventListener('click', () => setZoom(camera.zoom / 1.25));
  document
    .querySelector('#lens-plus')!
    .addEventListener('click', () => setZoom(camera.zoom * 1.25));
  shutter.onclick = shoot;
  last.onclick = () => {
    if (live()) review(true);
  };
  document.querySelector('#retake')!.addEventListener('click', () => review(false));
  document.querySelector('#photo-done')!.addEventListener('click', close);
  phone.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta =
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : e.ctrlKey ? 6 : 1);
      setZoom(zoom * Math.exp(-Math.max(-1, Math.min(1, delta * 0.0025))));
    },
    { passive: false },
  );
  function separation() {
    const [a, b] = pointers.values();
    return a && b ? Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) : 0;
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!live()) return;
    pointers.set(e.pointerId, e);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const old = pointers.get(e.pointerId);
    if (!old || !live()) return;
    const before = separation();
    pointers.set(e.pointerId, e);
    if (before) setZoom((zoom * separation()) / before);
    else {
      const angle =
        (2 * Math.tan((camera.fov * Math.PI) / 360)) / (canvas.clientHeight * camera.zoom);
      aim((old.clientX - e.clientX) * angle, (old.clientY - e.clientY) * angle);
    }
  });
  canvas.addEventListener('lostpointercapture', (e) => pointers.delete(e.pointerId));
  window.addEventListener(
    'keydown',
    (e) => {
      if (!active() || e.metaKey || e.ctrlKey || e.altKey) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!preview.hidden) review(false);
        else close();
        return;
      }
      if (!live()) return;
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement && e.target !== shutter)) {
        if (!e.repeat) shoot();
      } else if (e.key === '+' || e.key === '=') setZoom(camera.zoom * 1.25);
      else if (e.key === '-') setZoom(camera.zoom / 1.25);
      else if (e.key.startsWith('Arrow') && e.target !== slider) {
        const step = 0.04 / camera.zoom;
        aim(
          e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0,
          e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0,
        );
      } else return;
      e.preventDefault();
    },
    true,
  );
  return {
    open,
    close,
    active,
    heading,
    shutterTime: () => (requested ? shutterTime : undefined),
    captureReady,
    capture,
    frozen: () => !preview.hidden || (shutter.disabled && !requested),
  };
}
