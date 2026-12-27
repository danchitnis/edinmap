// Browser hardware adapter. Use positions, independent of the glyphs on each vendor's buttons.
export const neutral = {
  x: 0,
  y: 0,
  turn: 0,
  pitch: 0,
  triggers: 0,
  south: false,
  east: false,
  west: false,
  north: false,
  fast: false,
  leftBumper: false,
  rightBumper: false,
};
export type Controls = typeof neutral;
export const active = (p: Controls) => Object.values(p).some(Boolean);

function stick(x: number, y: number) {
  const length = Math.hypot(x, y);
  if (!Number.isFinite(length) || length <= 0.16) return [0, 0] as const;
  const scale = (Math.min(length, 1) - 0.16) / (0.84 * length);
  return [x * scale, y * scale] as const;
}

export function readPad(pad: Pick<Gamepad, 'axes' | 'buttons'>): Controls {
  const [x, y] = stick(pad.axes[0] ?? 0, -(pad.axes[1] ?? 0));
  const [turn, pitch] = stick(pad.axes[2] ?? 0, -(pad.axes[3] ?? 0));
  const button = (index: number) => !!pad.buttons[index]?.pressed;
  const trigger = (index: number) => Math.max(0, ((pad.buttons[index]?.value || 0) - 0.04) / 0.96);
  return {
    x: +button(15) - +button(14) || x,
    y: +button(12) - +button(13) || y,
    turn,
    pitch,
    triggers: trigger(7) - trigger(6),
    south: button(0),
    east: button(1),
    west: button(2),
    north: button(3),
    leftBumper: button(4),
    rightBumper: button(5),
    fast: button(4) || button(5) || button(10),
  };
}

// The map renders on demand. Poll separately so a stationary view can start moving,
// and never keep a render loop alive just because a controller is plugged in.
export function connectGamepads(
  enabled: () => boolean,
  update: (pad: Controls, previous: Controls, connected: boolean, seconds: number) => void,
) {
  // Only normal Google Chrome tabs should start gamepad discovery. Embedded
  // Chromium hosts can retain a USB claim even after a page stops polling.
  if (window.top !== window || /\b(Electron|ChatGPT|Codex)\//i.test(navigator.userAgent)) return;
  const hints = (
    navigator as Navigator & {
      userAgentData?: { brands: readonly { brand: string }[] };
    }
  ).userAgentData;
  if (!hints?.brands.some(({ brand }) => brand === 'Google Chrome') || !navigator.getGamepads)
    return;
  let previous = neutral,
    index = -1,
    identity = '',
    last = 0,
    pending: number | undefined,
    armed = true;
  let retry: number | undefined;
  function schedule() {
    clearTimeout(retry);
    if (pending === undefined && !document.hidden && document.hasFocus()) {
      pending = requestAnimationFrame(poll);
    }
  }
  function poll(now: number) {
    pending = undefined;
    if (document.hidden || !document.hasFocus()) return;
    let pads: (Gamepad | null)[] = [];
    let denied = false;
    try {
      pads = navigator.getGamepads();
    } catch {
      // A permissions policy can disable the Gamepad API.
      denied = true;
    }
    const available = Array.from(pads).filter(
      (p): p is Gamepad => !!p?.connected && p.mapping !== 'xr-standard',
    );
    const pad =
      available.find((p) => p.index === index) ??
      available.find((p) => p.mapping === 'standard') ??
      available[0];
    const dt = Math.min(0.08, (now - last) / 1000);
    last = now;
    const changed = (pad?.index ?? -1) !== index || (pad?.id ?? '') !== identity;
    identity = pad?.id ?? '';
    index = pad?.index ?? -1;
    if (pad) schedule();
    else if (!denied) retry = window.setTimeout(schedule, 1000);
    const raw = pad ? readPad(pad) : neutral;
    if (!pad || !document.hasFocus() || document.hidden || !enabled()) armed = false;
    else if (!active(raw)) armed = true;
    else if (changed) armed = false;
    const next = armed ? raw : neutral;
    if (changed || active(previous) || active(next))
      update(next, changed ? neutral : previous, !!pad, dt);
    previous = next;
  }
  function suspend() {
    clearTimeout(retry);
    if (pending !== undefined) cancelAnimationFrame(pending);
    pending = undefined;
    if (index !== -1) update(neutral, previous, false, 0);
    previous = neutral;
    index = -1;
    identity = '';
    armed = false;
  }
  function deviceChanged(event: GamepadEvent) {
    // A replacement can reuse the same index before the next animation frame.
    // Discard held input even when both devices have identical names.
    if (!event.gamepad || event.gamepad.index === index) suspend();
    schedule();
  }
  function focusChanged() {
    if (document.hidden || !document.hasFocus()) suspend();
    else schedule();
  }
  window.addEventListener('gamepadconnected', deviceChanged);
  window.addEventListener('gamepaddisconnected', deviceChanged);
  window.addEventListener('focus', focusChanged);
  window.addEventListener('blur', suspend);
  document.addEventListener('visibilitychange', focusChanged);
  schedule();
}
