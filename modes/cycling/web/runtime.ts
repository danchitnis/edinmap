type BikeExports = {
  memory: WebAssembly.Memory;
  bike_street: (x: number, z: number, u: number, v: number, width: number, path?: boolean) => void;
  bike_area_buffer: (length: number) => number;
  bike_area: (road: boolean) => void;
  bike_edit: (x: number, z: number, i: number) => boolean;
  bike_path: () => number;
  bike_action: (id: number, x: number, y: number, z: number) => boolean;
  bike_tick: (dt: number, now: number, y: number) => number;
  bike_state: (time: number) => number;
  bike_packet: (id: number, len: number, now: number) => void;
  bike_buffer: () => number;
  bike_poll: (time: number) => number;
};
export const seconds = () => performance.now() / 1000;
export function cyclingRuntime(exports: WebAssembly.Exports) {
  const w = exports as unknown as BikeExports;
  const action = (id: number, x = 0, y = 0, z = 0) => w.bike_action(id, x, y, z);
  return {
    street: w.bike_street,
    area(rings: number[][], road: boolean) {
      const n = rings.reduce((sum, r) => sum + 1 + r.length, 0);
      const ptr = w.bike_area_buffer(n);
      const out = new Float32Array(w.memory.buffer, ptr, n);
      let i = 0;
      for (const ring of rings) {
        out[i++] = ring.length;
        out.set(ring, i);
        i += ring.length;
      }
      w.bike_area(road);
    },
    edit: w.bike_edit,
    snap: (on: boolean) => w.bike_edit(+on, 0, -7),
    undo: () => w.bike_edit(0, 0, -6),
    beginDrag: (index: number) => w.bike_edit(index, 0, -3),
    dragTo: (x: number, z: number) => w.bike_edit(x, z, -4),
    endDrag: (commit: boolean) => w.bike_edit(+commit, 0, -5),
    clear: () => w.bike_edit(0, 0, -2),
    confirm: () => action(0),
    resume: (live: boolean) => action(1, seconds(), +live),
    pause: () => action(2),
    erg: (enabled: boolean) => action(12, +enabled),
    automatic: (enabled: boolean) => action(11, +enabled),
    shift: (dir: number) => action(3, dir),
    select: (preset: number, f: number, r: number) => action(4, preset, f, r),
    cadence: (rpm: number) => action(5, rpm),
    settings: (kg: number, wheel: number, inertia: boolean) => action(6, kg, wheel, +inertia),
    environment: (wind: number, rolling: number, drag: number) => action(9, wind, rolling, drag),
    customize(rings: number[], cogs: number[]) {
      if (
        rings.length !== this.state().rings.length ||
        cogs.length < 9 ||
        cogs.length > 12 ||
        ![...rings, ...cogs].every((n) => Number.isInteger(n) && n >= 9 && n <= 60)
      )
        return false;
      new Uint8Array(w.memory.buffer, w.bike_buffer(), rings.length + cogs.length).set([
        ...rings,
        ...cogs,
      ]);
      return !!action(10, cogs.length);
    },
    lost: () => action(7),
    reset: () => action(8),
    tick: (dt: number, y: number) => w.bike_tick(dt, seconds(), y),
    packet(id: number, data: DataView) {
      if (data.byteLength > 128) return;
      const ptr = w.bike_buffer();
      new Uint8Array(w.memory.buffer, ptr, data.byteLength).set(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
      w.bike_packet(id, data.byteLength, seconds());
    },
    poll() {
      const n = w.bike_poll(seconds());
      return n ? new Uint8Array(w.memory.buffer, w.bike_buffer(), n).slice() : undefined;
    },
    path() {
      const p = w.bike_path(),
        a = new Float32Array(w.memory.buffer, p, 5);
      const n = a[0]! * 2,
        m = a[1]! * 3;
      return {
        pins: new Float32Array(w.memory.buffer, p + 20, n).slice(),
        curve: new Float32Array(w.memory.buffer, p + 20 + n * 4, m).slice(),
        length: a[2]!,
        valid: !!a[3],
        canUndo: !!a[4],
      };
    },
    state() {
      const p = w.bike_state(seconds()),
        a = new Float32Array(w.memory.buffer, p, 36),
        n = a[18]!;
      const teeth = new Float32Array(w.memory.buffer, p + a.byteLength, n + a[30]!);
      return {
        distance: a[0]!,
        watts: a[1]!,
        rpm: a[2]!,
        speed: a[3]!,
        front: a[4]!,
        rear: a[5]!,
        preset: a[6]!,
        coast: !!a[7],
        paused: !!a[8],
        done: !!a[9],
        ready: !!a[10],
        stopping: !!a[11],
        warning: !!a[12],
        fresh: !!a[13],
        live: !!a[14],
        active: !!a[15],
        blocked: !!a[16],
        commands: a[17]!,
        demand: a[19]!,
        floor: a[20]!,
        torque: a[21]!,
        usable: a[22]!,
        resistance: a[23]!,
        crank: a[24]!,
        automatic: !!a[25],
        erg: !!a[26],
        target: a[27]!,
        ergReady: !!a[28],
        trainerKg: a[29]!,
        atMinimum: !!a[31],
        canDownshift: !!a[32],
        minimumRatio: a[33]!,
        chainPhase: a[34]!,
        rearAngle: a[35]!,
        profile: new Float32Array(w.memory.buffer, p + a.byteLength + teeth.byteLength, 21).slice(),
        rings: teeth.slice(0, n),
        cogs: teeth.slice(n),
      };
    },
  };
}
export type Cycling = ReturnType<typeof cyclingRuntime>;
