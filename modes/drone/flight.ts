import { travelRuntime } from '../runtime.ts';
const runtime = travelRuntime(() => undefined);

// Three's yaw increases to the left. Keep free look separate from the aircraft heading.
export function advanceFlight(
  heading: number,
  keys: ReadonlySet<string>,
  forward: number,
  side: number,
  dt: number,
  axes = { turn: 0, pitch: 0, triggers: 0, fast: false },
) {
  const f = forward + Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
  const s = side + Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  const frame = runtime.flight(-heading, dt, f, s, keys, axes);
  const yaw = -frame[3]!;
  return {
    yaw,
    turn: yaw - heading,
    pitch: frame[4]!,
    dx: frame[0]!,
    dy: frame[1]!,
    dz: frame[2]!,
  };
}
