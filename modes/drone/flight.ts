import ui from '../../shared/interface.json' with { type: 'json' };

// Three.js yaw increases to the left. Only steering changes this heading.
// The camera can look away without changing the aircraft's course.
export function advanceFlight(
  heading: number,
  keys: ReadonlySet<string>,
  forward: number,
  side: number,
  dt: number,
) {
  const down = (code: string) => Number(keys.has(code));
  const turn = (down('ArrowLeft') - down('ArrowRight')) * dt * ui.flight.turn;
  const pitch = (down('ArrowUp') - down('ArrowDown')) * dt;
  const yaw = heading + turn;
  const f = forward + down('KeyW') - down('KeyS');
  const s = side + down('KeyD') - down('KeyA');
  const lift = down('KeyE') - down('KeyQ');
  const planar = Math.hypot(f, s);
  const { speed, fast } = ui.flight;
  const distance =
    (dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? fast : speed)) /
    (planar && lift ? Math.SQRT2 : 1);
  const k = distance / (planar || 1);
  return {
    yaw,
    turn,
    pitch,
    dx: (s * Math.cos(yaw) - f * Math.sin(yaw)) * k,
    dz: (-f * Math.cos(yaw) - s * Math.sin(yaw)) * k,
    dy: lift * distance,
  };
}
