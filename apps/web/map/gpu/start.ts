import { renderer } from './renderer.ts';

// Keep the cameras, workers and CPU-side tile cache alive across device loss.
export function startGPU(canvas: HTMLCanvasElement, refresh: () => void) {
  let current: Awaited<ReturnType<typeof renderer>> | undefined;
  let pending = false,
    recovering = false,
    confirming = false;
  const dialog = document.createElement('dialog');
  dialog.id = 'gpu-requirements';
  dialog.setAttribute('aria-labelledby', 'gpu-title');
  dialog.innerHTML =
    '<h2 id="gpu-title">WebGPU required</h2><p></p><p>Use a browser with WebGPU support, such as a recent Chrome or Safari, with hardware acceleration enabled. Open Edinmap over HTTPS or localhost.</p><button type="button">Retry</button>';

  dialog.oncancel = (e) => e.preventDefault();
  const retry = dialog.querySelector('button')!;
  retry.onclick = () => void connect(false);
  function unavailable(recovery: boolean) {
    dialog.querySelector('p')!.textContent = recovery
      ? 'Edinmap lost access to the graphics device and could not restore the map. Your view is saved in this tab.'
      : 'Edinmap could not start WebGPU. Your link and requested view are unchanged.';
    if (!dialog.open) {
      document.body.appendChild(dialog);
      dialog.showModal();
    }
    retry.disabled = false;
    retry.focus();
  }
  function lost(reason: string) {
    console.warn('WebGPU device lost', reason);
    current?.dispose();
    current = undefined;
    confirming = false;
    if (recovering) unavailable(true);
    else void connect(true);
  }
  async function connect(recovery: boolean) {
    if (pending) return;
    pending = true;
    retry.disabled = true;
    recovering = recovery;
    try {
      // A device can already be lost when the pipeline promises resolve.
      // Reject that attempt before publishing it or dismissing the dialog.
      let startupLoss: string | undefined;
      const next = await renderer(canvas, refresh, (message) => {
        if (pending) startupLoss = message;
        else lost(message);
      });
      if (startupLoss !== undefined) {
        next.dispose();
        throw Error(startupLoss);
      }
      current = next;
      dialog.close();
      dialog.remove();
      refresh();
    } catch (e) {
      console.warn('WebGPU initialization failed', e);
      unavailable(recovery);
    } finally {
      pending = false;
    }
  }
  void connect(false);
  return {
    get current() {
      return current;
    },
    presented() {
      // Submission alone does not guarantee a valid replacement. Wait for
      // the first frame to complete before allowing another automatic retry.
      if (!recovering || confirming || !current) return;
      confirming = true;
      const replacement = current;
      void replacement.finish().then(
        () => {
          if (current === replacement) {
            recovering = false;
            confirming = false;
          }
        },
        () => {
          if (current === replacement) lost('Could not complete the first frame');
        },
      );
    },
    failed(error: unknown) {
      lost(String(error));
    },
  };
}
