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

// Some browsers expose pulse() instead of the standard dual-rumble effect.
// Use only the actuator of the pad selected for input.
type Actuator = {
  playEffect?: (type: 'dual-rumble', params: GamepadEffectParameters) => Promise<unknown>;
  pulse?: (strength: number, ms: number) => Promise<unknown>;
  reset?: () => Promise<unknown>;
};

export class ControllerVibration {
  strength = 100;
  armed = false;
  onAvailability?: () => void;
  private motor: Actuator | undefined;
  private played = false;
  private resetMotion: () => void;
  constructor(resetMotion: () => void) {
    this.resetMotion = resetMotion;
  }

  bind(pad?: Gamepad) {
    const motor: Actuator | undefined =
      pad?.vibrationActuator ??
      (pad as (Gamepad & { hapticActuators?: Actuator[] }) | undefined)?.hapticActuators?.[0];
    if (this.motor !== motor) {
      this.stop();
      this.motor = motor;
      this.onAvailability?.();
    }
  }
  get available() {
    return !!(this.motor?.playEffect || this.motor?.pulse);
  }
  play(effect: number) {
    if (!effect) return;
    // WASM returns -1 for an immediate stop, zero for unchanged levels.
    if (effect === -1) return this.halt();
    this.pulse(effect & 255, (effect >>> 8) & 255, effect >>> 16);
  }
  test() {
    this.pulse(100, 67, 160);
  }
  private pulse(strong: number, weak: number, duration: number) {
    const motor = this.motor;
    if (!motor) return;
    if (!this.strength) return this.halt();
    const gain = Math.min(this.strength, 100);
    const strongMagnitude = (Math.min(strong, 100) * gain) / 10000;
    const weakMagnitude = (Math.min(weak, 100) * gain) / 10000;
    duration = Math.min(duration, 200);
    try {
      this.played = true;
      const result = motor.playEffect
        ? motor.playEffect('dual-rumble', {
            startDelay: 0,
            duration,
            strongMagnitude,
            weakMagnitude,
          })
        : motor.pulse?.(Math.max(strongMagnitude, weakMagnitude), duration);
      void result?.catch(() => {});
    } catch {
      // A connected controller can still deny output or disappear mid-frame.
    }
  }
  stop() {
    this.resetMotion();
    this.halt();
  }
  private halt() {
    if (!this.played) return;
    this.played = false;
    try {
      const result = this.motor?.reset ? this.motor.reset() : this.motor?.pulse?.(0, 0);
      void result?.catch(() => {});
    } catch {
      // Already disconnected.
    }
  }
}

// The map renders on demand. Poll separately so a stationary view can start moving,
// and never keep a render loop alive just because a controller is plugged in.
export function connectGamepads(
  vibration: ControllerVibration,
  enabled: () => boolean,
  update: (pad: Controls, previous: Controls, connected: boolean, seconds: number) => void,
) {
  // Only top-level browser tabs should start gamepad discovery. Embedded
  // Chromium hosts can retain a USB claim even after a page stops polling.
  if (window.top !== window || /\b(Electron|ChatGPT|Codex)\//i.test(navigator.userAgent)) return;
  const hints = (
    navigator as Navigator & {
      userAgentData?: { brands: readonly { brand: string }[] };
    }
  ).userAgentData;
  const standalone =
    hints?.brands.some(({ brand }) => brand === 'Google Chrome' || brand === 'Microsoft Edge') ||
    /\b(?:Firefox|Version)\/[\d.]+(?:.*Safari\/|$)/.test(navigator.userAgent);
  if (!standalone || !navigator.getGamepads) return;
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
    const wasArmed = armed;
    if (!pad || !document.hasFocus() || document.hidden || !enabled()) armed = false;
    else if (!active(raw)) armed = true;
    else if (changed) armed = false;
    // Keep the motor available to the Test button while gameplay is paused.
    if (changed) vibration.bind(pad);
    if (wasArmed && !armed) vibration.stop();
    vibration.armed = armed;
    const next = armed ? raw : neutral;
    if (changed || active(previous) || active(next))
      update(next, changed ? neutral : previous, !!pad, dt);
    previous = next;
  }
  function suspend() {
    vibration.armed = false;
    vibration.bind();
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
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', focusChanged);
  document.addEventListener('visibilitychange', focusChanged);
  schedule();
}
