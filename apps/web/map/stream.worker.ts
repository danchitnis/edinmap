import { key, type Patch, type Result } from '#city/grid.ts';
import { readPatch } from './source.ts';

const pending = new Map<string, AbortController>();
self.onmessage = ({ data }: MessageEvent<{ patch: Patch; cancel?: boolean }>) => {
  const { patch, cancel } = data;
  const id = key(patch);
  if (cancel) {
    pending.get(id)?.abort();
    return;
  }
  const controller = new AbortController();
  pending.set(id, controller);
  void readPatch(patch, controller.signal)
    .then((samples) => {
      self.postMessage({ patch, samples } satisfies Result, { transfer: [samples.buffer] });
    })
    .catch((error: unknown) => {
      const message = controller.signal.aborted ? 'cancelled' : String(error);
      self.postMessage({ patch, error: message } satisfies Result);
    })
    .finally(() => pending.delete(id));
};
