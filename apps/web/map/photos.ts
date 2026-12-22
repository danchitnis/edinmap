import { CanvasTexture, Frustum, Matrix4, Box3, Vector3, type PerspectiveCamera } from 'three';
import {
  atlas,
  blocks,
  basis,
  centre,
  imagePoint,
  type Block,
  type PhotoResult,
} from './imagery.ts';
import { photo, exaggeration } from './terrain.ts';

export function createPhotos(refresh: () => void) {
  const notice = document.querySelector<HTMLButtonElement>('#photo-notice')!;
  const loaded = new Set<Block>();
  const failed = new Set<Block>();
  const frustum = new Frustum(),
    matrix = new Matrix4();
  const boxes = blocks.map(({ x, y, width, height }) => {
    const corners = [x, x + width].flatMap((u) =>
      [y, y + height].map((v) => {
        const a = u - centre[0],
          b = v - centre[1],
          div = basis[0] ** 2 + basis[1] ** 2;
        return new Vector3(
          (a * basis[0] - b * basis[1]) / div,
          0,
          (a * basis[1] + b * basis[0]) / div,
        );
      }),
    );
    return new Box3().setFromPoints(corners);
  });
  let active: Block | undefined, worker: Worker | undefined;
  let context: CanvasRenderingContext2D | null = null;
  function stop() {
    if (worker) {
      worker.onmessage = worker.onerror = null;
      worker.terminate();
    }
    worker = active = undefined;
  }
  function fail() {
    if (active) failed.add(active);
    stop();
    refresh();
  }
  notice.onclick = () => {
    failed.clear();
    refresh();
  };
  function receive({ data }: MessageEvent<PhotoResult>) {
    if (!active || active.x !== data.block.x || active.y !== data.block.y) return;
    if ('error' in data) {
      console.warn('Imagery unavailable', data.error);
      fail();
      return;
    }
    if (!context) {
      const canvas = document.createElement('canvas');
      canvas.width = atlas.width;
      canvas.height = atlas.height;
      context = canvas.getContext('2d');
      if (!context) {
        fail();
        return;
      }
      const texture = new CanvasTexture(canvas);
      texture.flipY = false;
      photo.value = texture;
    }
    const { pixels, block } = data;
    context.putImageData(new ImageData(pixels, block.width, block.height), block.x, block.y);
    photo.value!.needsUpdate = true;
    loaded.add(active);
    active = undefined;
    refresh();
  }
  return (camera: PerspectiveCamera, target: Vector3, enabled: boolean, moving: boolean) => {
    // At street scale the local 2 m mosaic replaces the Sentinel overview. Retain drawn blocks
    // while the page is open, in a single fixed-size texture (~21 MiB).
    notice.hidden = true;
    if (!enabled || camera.position.distanceTo(target) < 450) {
      stop();
      return;
    }
    if (moving) return;
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const [u, v] = imagePoint(target.x, target.z);
    const distance = (b: Block) => Math.hypot(b.x + b.width / 2 - u, b.y + b.height / 2 - v);
    // The height range of the survey, including the current exaggeration.
    for (const box of boxes) {
      box.min.y = target.y + (-15 - target.y) * exaggeration.value;
      box.max.y = target.y + (450 - target.y) * exaggeration.value;
    }
    const visible = blocks.filter((b, i) => !loaded.has(b) && frustum.intersectsBox(boxes[i]!));
    notice.hidden = !visible.some((b) => failed.has(b));
    if (active && !visible.includes(active)) stop();
    if (active) return;
    const next = visible.filter((b) => !failed.has(b)).sort((a, b) => distance(a) - distance(b))[0];
    if (!next) {
      stop();
      return;
    }
    active = next;
    if (!worker) {
      worker = new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = receive;
      worker.onerror = fail;
    }
    worker.postMessage(next);
  };
}
