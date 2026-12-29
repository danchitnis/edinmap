import type { MapControls } from 'three/addons/controls/MapControls.js';

type Position = { x: number; y: number };
type Actions = {
  editing?: () => boolean;
  edit?: (x: number, y: number, remove: boolean) => void;
  begin: () => void;
  tap: (x: number, y: number) => void;
  zoom: (x: number, y: number, factor: number) => void;
};
export function twoFinger(a: Position, b: Position) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

// MapControls handles mouse pan and orbit. Track touch points ourselves so a
// twist changes bearing and a parallel swipe changes pitch, independently.
export function gestures(canvas: HTMLCanvasElement, controls: MapControls, actions: Actions) {
  const touches = new Map<number, Position>();
  let down: PointerEvent | undefined;
  let first: PointerEvent | undefined;
  let timer = 0;
  function cancel() {
    clearTimeout(timer);
    first = down = undefined;
  }
  const coord = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
  const pair = () => {
    const [a, b] = touches.values();
    return a && b ? twoFinger(a, b) : undefined;
  };
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!controls.enabled) return;
      actions.begin();
      canvas.focus({ preventScroll: true });
      if (e.pointerType === 'touch') {
        e.stopImmediatePropagation();
        canvas.setPointerCapture(e.pointerId);
        touches.set(e.pointerId, coord(e));
      }
      if (
        touches.size > 1 ||
        !e.isPrimary ||
        e.button !== 0 ||
        e.ctrlKey ||
        (e.shiftKey && !actions.editing?.()) ||
        e.metaKey
      ) {
        cancel();
        return;
      }
      down = e;
    },
    true,
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!controls.enabled) return;
      if (down && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5) cancel();
      const old = touches.get(e.pointerId);
      if (!old) return;
      e.stopImmediatePropagation();
      const before = pair();
      touches.set(e.pointerId, coord(e));
      const after = pair();
      if (before && after) {
        const factor = before.distance / after.distance;
        if (Math.abs(factor - 1) > 0.0001) actions.zoom(after.x, after.y, factor);
        // Screen y increases downwards. A clockwise twist should turn north right.
        controls.rotateLeft(before.angle - after.angle);
        controls.rotateUp(((after.y - before.y) * Math.PI) / canvas.clientHeight);
      } else
        controls.pan(
          e.clientX - old.x,
          (e.clientY - old.y) / Math.max(0.25, Math.cos(controls.getPolarAngle())),
        );
    },
    true,
  );
  function end(e: PointerEvent) {
    if (!controls.enabled) {
      touches.clear();
      cancel();
      return;
    }
    if (touches.delete(e.pointerId)) e.stopImmediatePropagation();
    if (e.type === 'pointercancel') {
      cancel();
      return;
    }
    if (!down || down.pointerId !== e.pointerId) return;
    const { clientX: x, clientY: y } = e;
    if (Math.hypot(x - down.clientX, y - down.clientY) > 5) {
      cancel();
      return;
    }
    if (actions.editing?.()) {
      const remove = down.shiftKey;
      cancel();
      actions.edit?.(x, y, remove);
      return;
    }
    down = undefined;
    clearTimeout(timer);
    if (
      first &&
      first.pointerType === e.pointerType &&
      Math.hypot(x - first.clientX, y - first.clientY) < 24
    ) {
      first = undefined;
      actions.zoom(x, y, 0.5);
    } else {
      // Two quick taps in different places are two measurement points.
      if (first) actions.tap(first.clientX, first.clientY);
      first = e;
      timer = window.setTimeout(() => {
        first = undefined;
        actions.tap(x, y);
      }, 280);
    }
  }
  canvas.addEventListener('pointerup', end, true);
  canvas.addEventListener('pointercancel', end, true);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!controls.enabled) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      cancel();
      actions.begin();
      const delta =
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : e.ctrlKey ? 8 : 1);
      actions.zoom(e.clientX, e.clientY, Math.exp(Math.max(-1, Math.min(1, delta * 0.002))));
    },
    { capture: true, passive: false },
  );
  return cancel;
}
