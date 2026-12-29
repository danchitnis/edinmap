import type { Cycling } from './runtime.ts';

// Only the Web Bluetooth surface used by this adapter.
type Characteristic = EventTarget & {
  value?: DataView;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse?(command: Uint8Array): Promise<void>;
  writeValue(command: Uint8Array): Promise<void>;
};
type Service = { getCharacteristic(id: number): Promise<Characteristic> };
type Device = EventTarget & {
  name?: string;
  gatt: {
    connect(): Promise<{ getPrimaryService(id: number): Promise<Service> }>;
    disconnect(): void;
  };
};
type Picker = {
  requestDevice(options: {
    filters: { services: number[] }[];
    optionalServices: number[];
  }): Promise<Device>;
};

export function bluetooth(bike: Cycling, notify: (text: string) => void) {
  let device: Device | undefined, point: Characteristic | undefined;
  let generation = 0,
    timer = 0,
    closing = false;
  function release(message: string) {
    generation++;
    const previous = device;
    device = point = undefined;
    clearInterval(timer);
    bike.lost();
    previous?.gatt.disconnect();
    notify(bike.state().warning ? 'Load unconfirmed · Check trainer before riding' : message);
  }
  function service() {
    if (!point) return;
    const cmd = bike.poll();
    const state = bike.state();
    if (state.warning && !state.stopping) {
      release('Check trainer');
      return;
    }
    if (closing && !state.stopping) {
      release('Disconnected');
      return;
    }
    if (!cmd) return;
    const token = generation;
    const write = point.writeValueWithResponse
      ? point.writeValueWithResponse(cmd)
      : point.writeValue(cmd);
    void write.catch(() => {
      if (token === generation) release('Trainer write failed');
    });
  }
  function pause() {
    bike.pause();
    service();
  }
  function disconnect() {
    closing = true;
    if (point) pause();
    else release('Disconnected');
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  window.addEventListener('pagehide', disconnect);
  async function connect() {
    const bluetooth = (navigator as Navigator & { bluetooth?: Picker }).bluetooth;
    if (!bluetooth) {
      notify('Web Bluetooth requires Chrome on HTTPS or localhost');
      return;
    }
    if (device || bike.state().stopping) return;
    const token = ++generation;
    closing = false;
    try {
      notify('Choose your KICKR CORE…');
      const selected = await bluetooth.requestDevice({
        filters: [{ services: [0x1826] }],
        optionalServices: [0x1818, 0x181c],
      });
      if (token !== generation) return;
      device = selected;
      bike.reset();
      selected.addEventListener(
        'gattserverdisconnected',
        () => {
          if (token === generation) release('Trainer disconnected');
        },
        { once: true },
      );
      const server = await selected.gatt.connect();
      if (token !== generation) {
        selected.gatt.disconnect();
        return;
      }
      try {
        const profile = await server.getPrimaryService(0x181c);
        const weight = await (await profile.getCharacteristic(0x2a98)).readValue();
        if (token !== generation) return;
        bike.packet(0x2a98, weight);
      } catch {
        /* Optional profile. Unavailable devices use the selected system mass. */
      }
      if (token !== generation) return;
      const ftms = await server.getPrimaryService(0x1826);
      const features = await (await ftms.getCharacteristic(0x2acc)).readValue();
      if (features.byteLength < 8 || (features.getUint32(4, true) & 0x2004) !== 0x2004)
        throw Error('Trainer must support simulation and minimum resistance');
      bike.packet(0x2acc, features);
      if (features.getUint32(4, true) & 8) {
        try {
          const range = await (await ftms.getCharacteristic(0x2ad8)).readValue();
          if (token !== generation) return;
          bike.packet(0x2ad8, range);
        } catch {
          /* Virtual shifting remains available without target power. */
        }
      }
      const min = await (await ftms.getCharacteristic(0x2ad6)).readValue();
      async function watch(service: Service, id: number) {
        const ch = await service.getCharacteristic(id);
        ch.addEventListener('characteristicvaluechanged', () => {
          if (ch.value && token === generation) {
            bike.packet(id, ch.value);
            if (id === 0x2ad9 || id === 0x2ada) serviceQueue();
          }
        });
        await ch.startNotifications();
        return ch;
      }
      const serviceQueue = service;
      await watch(ftms, 0x2ad2);
      const cp = await watch(ftms, 0x2ad9);
      try {
        await watch(ftms, 0x2ada);
      } catch {
        /* Optional machine status notifications. */
      }
      try {
        await watch(await server.getPrimaryService(0x1818), 0x2a63);
      } catch {
        /* Optional cycling power service. */
      }
      if (token !== generation) return;
      bike.packet(0x2ad6, min);
      if (!bike.state().ready) throw Error('Missing resistance range');
      point = cp;
      timer = window.setInterval(service, 100);
      notify(selected.name ?? 'KICKR connected');
    } catch (error) {
      if (token === generation)
        release(error instanceof Error ? error.message : 'Could not connect');
    }
  }
  return { connect, disconnect, pause, service, connected: () => !!device };
}
