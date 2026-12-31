// Browser boundary. A host owns the world and supplies a floor query synchronously.
import { cyclingRuntime } from './cycling/web/runtime.ts';
import encoded from '../build/travel/module.ts';
type Surface = (x: number, z: number, previous: number) => number | undefined;
type Exports = {
  vehicle_landing: (x: number, z: number, yaw: number, motorbike: number) => number;
  survey: (...values: number[]) => number;
  flight: (...values: number[]) => number;
  memory: WebAssembly.Memory;
  tick: (...values: number[]) => number;
  start: (id: number) => void;
  view: () => void;
  shift: (direction: number) => void;
  reset_feedback: () => void;
  drive_feedback: (dt: number, controlling: number) => number;
  walk_feedback: (dt: number, distance: number, blocked: number, running: number) => number;
  fly_feedback: (dt: number, speed: number) => number;
  motorbike_tone: (p: number) => number;
  tone: (p: number) => number;
  pace: (g: number) => number;
};
const module = new WebAssembly.Module(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)));
export function travelRuntime(
  surface: (x: number, z: number, previous?: number) => number | undefined,
  roadCover: (x: number, z: number, height: number) => number = () => 3,
) {
  let sample: Surface = surface;
  let driving = false;
  const wasm = new WebAssembly.Instance(module, {
    map: {
      road_cover: roadCover,
      surface: (x: number, z: number, y: number) =>
        (Number.isNaN(y) ? surface(x, z) : sample(x, z, y)) ?? NaN,
    },
  }).exports as Exports;
  const bike = cyclingRuntime(wasm as unknown as WebAssembly.Exports);
  return {
    bike,
    bikeFrame(dt: number, y: number) {
      const ptr = bike.tick(dt, y);
      return ptr ? frame(wasm.memory, ptr) : undefined;
    },
    vehicleLanding(x: number, z: number, yaw: number, motorbike: boolean) {
      const ptr = wasm.vehicle_landing(x, z, yaw, +motorbike);
      return ptr ? new Float32Array(wasm.memory.buffer, ptr, 4) : undefined;
    },
    enter(id: 'walk' | 'drone' | 'car' | 'motorbike') {
      driving = id === 'car' || id === 'motorbike';
      wasm.start(['walk', 'drone', 'car', 'motorbike'].indexOf(id));
    },
    leave() {
      driving = false;
      wasm.start(-1);
    },
    view: wasm.view,
    shift: wasm.shift,
    resetFeedback: wasm.reset_feedback,
    driveFeedback: wasm.drive_feedback,
    walkFeedback: wasm.walk_feedback,
    flyFeedback: wasm.fly_feedback,
    tone: wasm.tone,
    motorbikeTone: wasm.motorbike_tone,
    pace: wasm.pace,
    survey(x: number, y: number, z: number, dx: number, dz: number, query: Surface) {
      sample = query;
      try {
        const ptr = wasm.survey(x, y, z, dx, dz);
        return new Float64Array(wasm.memory.buffer, ptr, 22);
      } finally {
        sample = surface;
      }
    },
    flight(
      yaw: number,
      dt: number,
      f: number,
      s: number,
      keys: ReadonlySet<string>,
      axes: { turn: number; pitch: number; triggers: number; fast: boolean },
    ) {
      const down = (k: string) => +keys.has(k);
      const ptr = wasm.flight(
        yaw,
        dt,
        f,
        s,
        Math.max(-1, Math.min(1, down('ArrowRight') - down('ArrowLeft') + axes.turn)),
        Math.max(-1, Math.min(1, down('ArrowUp') - down('ArrowDown') + axes.pitch)),
        Math.max(-1, Math.min(1, down('KeyE') - down('KeyQ') + axes.triggers)),
        down('ShiftLeft') || down('ShiftRight') || +axes.fast,
      );
      return new Float64Array(wasm.memory.buffer, ptr, 5);
    },
    tick(
      at: { x: number; y: number; z: number },
      yaw: number,
      pitch: number,
      dt: number,
      forward: number,
      right: number,
      keys: ReadonlySet<string>,
      walkSpeed = 0,
      brake = false,
      glance?: number,
      windSpeed = 0,
      windFrom = 270,
    ) {
      const down = (k: string) => +keys.has(k);
      const ptr = wasm.tick(
        at.x,
        at.y,
        at.z,
        yaw,
        pitch,
        dt,
        forward,
        right,
        glance ?? (driving ? down('KeyE') - down('KeyQ') : down('ArrowRight') - down('ArrowLeft')),
        down('ArrowUp') - down('ArrowDown'),
        down('KeyE') - down('KeyQ'),
        down('ShiftLeft') || down('ShiftRight'),
        down('Space') || +brake,
        walkSpeed,
        windSpeed,
        windFrom,
      );
      return frame(wasm.memory, ptr);
    },
  };
}
function frame(memory: WebAssembly.Memory, ptr: number) {
  const values = new Float32Array(memory.buffer, ptr, 31);
  return {
    position: values.subarray(0, 3),
    yaw: values[3]!,
    pitch: values[4]!,
    eye: values.subarray(5, 8),
    eyePitch: values[8]!,
    speed: values[9]!,
    grade: values[10]!,
    blocked: Boolean(values[11]),
    animation: values.subarray(12, 16),
    hz: values[16]!,
    gain: values[17]!,
    fov: values[18]!,
    eyeYaw: values[19]!,
    gear: values[20]!,
    rpm: values[21]!,
    suspension: values.subarray(22, 26),
    wheels: values.subarray(26, 30),
    settling: Boolean(values[30]),
  };
}

export type TravelFrame = ReturnType<ReturnType<typeof travelRuntime>['tick']>;
