import type { Timing } from '../graphics.ts';

// Never wait for a timestamp on the render thread. Drop the measurement
// when all three readbacks are in flight, including on a suspended tab.
export function timestamps(device: GPUDevice) {
  if (!device.features.has('timestamp-query')) return;
  const querySet = device.createQuerySet({ type: 'timestamp', count: 4 });
  const resolve = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  const free = Array.from({ length: 3 }, () =>
    device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
  );
  const writes = (i: number) => ({
    timestampWrites: { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 },
  });
  return (sample: Timing, shadow: boolean) => {
    const read = free.pop();
    if (!read) return;
    return {
      scene: writes(0),
      shadow: writes(2),
      encode(encoder: GPUCommandEncoder) {
        encoder.resolveQuerySet(querySet, 0, shadow ? 4 : 2, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, read, 0, shadow ? 32 : 16);
      },
      async collect() {
        try {
          await read.mapAsync(GPUMapMode.READ);
          const times = new BigUint64Array(read.getMappedRange());
          const ms = (i: number) => Number(times[i + 1]! - times[i]!) / 1e6;
          sample(ms(0), shadow ? ms(2) : 0);
        } catch {
          /* Pending maps are rejected on device loss. */
        } finally {
          read.unmap();
          free.push(read);
        }
      },
    };
  };
}
