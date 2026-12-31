import { Frustum, PerspectiveCamera, Vector3 } from 'three';
import type { TravelFrame } from '../../../../modes/runtime.ts';

// Capture the city without drawing the vehicle recursively. Copy scene constants
// within the command buffer so the city pipelines and bind groups can be reused.
export function streetProbe(device: GPUDevice, format: GPUTextureFormat, bytes: number) {
  const size = 320;
  const texture = device.createTexture({
    size: [size, size, 6],
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const faces = Array.from({ length: 6 }, (_, baseArrayLayer) =>
    texture.createView({ dimension: '2d', arrayLayerCount: 1, baseArrayLayer }),
  );
  // One wide rear camera covers the three mirrors at the driver's eye.
  // Match the projection and aspect used by rearStreet in paint.wgsl.
  const rearSize: [number, number] = [1536, 512];
  const rear = device.createTexture({
    size: rearSize,
    format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const rearView = rear.createView();
  const attachment = (format: GPUTextureFormat, dimensions: [number, number] = [size, size]) =>
    device.createTexture({
      size: dimensions,
      format,
      sampleCount: 4,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  const color = attachment(format),
    depth = attachment('depth32float'),
    rearColor = attachment(format, rearSize),
    rearDepth = attachment('depth32float', rearSize);
  const scratch = device.createBuffer({
    size: bytes * 8,
    usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  });
  const camera = new PerspectiveCamera(90, 1, 0.16, 200);
  const directions = [
    new Vector3(1, 0, 0),
    new Vector3(-1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, -1, 0),
    new Vector3(0, 0, -1),
    new Vector3(0, 0, 1),
  ];
  const frustum = new Frustum();
  const last = new Vector3(Infinity, Infinity, Infinity);
  let next = 0,
    daylight = -2,
    previousKey = '',
    lastPose = '',
    remaining = 0,
    lastUpdate = -Infinity;
  return {
    rearView,
    view: texture.createView({ dimension: 'cube' }),
    capture(
      this: void,
      encoder: GPUCommandEncoder,
      uniform: GPUBuffer,
      data: Float32Array<ArrayBuffer>,
      frame: TravelFrame,
      key: string,
      draw: (pass: GPURenderPassEncoder, bounds: Frustum) => void,
    ) {
      const eye = camera.position.fromArray(frame.position);
      eye.y += 1.09;
      // Fill all sides on entry, large light changes and arrival of new geometry.
      // While driving, refresh one pair per frame to limit city draw calls.
      const full =
        last.distanceToSquared(eye) > 25 ||
        key !== previousKey ||
        Math.abs(daylight - data[53]!) > 0.035;
      const cabin = frame.animation[3]! > 0.5;
      const now = performance.now();
      // Signal transitions are on whole seconds. Finish each rolling update
      // before parking, and bound the lifetime of changes to streamed textures.
      const pose = [
        cabin,
        frame.yaw,
        frame.pitch,
        Math.floor(data[387]!),
        ...data.subarray(68, 75),
      ].join('/');
      if (full || !last.equals(eye) || pose !== lastPose || now - lastUpdate >= 500) {
        remaining = 6;
        lastUpdate = now;
        lastPose = pose;
      }
      if (!remaining) return;
      daylight = data[53]!;
      previousKey = key;
      last.copy(eye);
      const scene = data.slice();
      scene[388] = Math.min(1, scene[388]!); // Mirror textures stay 8-bit.
      device.queue.writeBuffer(scratch, 7 * bytes, data);
      scene.set([eye.x, eye.y, eye.z, 220], 48);
      const updates = full ? 6 : 2;
      remaining -= updates;
      for (let j = 0; j < updates + Number(cabin); j++) {
        const mirror = j === updates;
        const face = mirror ? 6 : next;
        if (!mirror) next = (next + 1) % 6;
        const dir = mirror
          ? new Vector3(0, 0, 1)
              .applyAxisAngle(new Vector3(1, 0, 0), frame.pitch + frame.suspension[1]!)
              .applyAxisAngle(new Vector3(0, 1, 0), -frame.yaw)
          : directions[face]!;
        scene.set(mirror ? rearSize : [size, size], 384);
        camera.fov = mirror ? (2 * Math.atan(0.88 / 3) * 180) / Math.PI : 90;
        camera.aspect = mirror ? 3 : 1;
        camera.updateProjectionMatrix();
        if (mirror) camera.up.set(0, 1, 0);
        else camera.up.set(0, 1 - Math.abs(dir.y), dir.y);
        camera.lookAt(eye.clone().add(dir));
        camera.updateMatrixWorld();
        const vp = camera.projectionMatrix.clone();
        frustum.setFromProjectionMatrix(vp.clone().multiply(camera.matrixWorldInverse));
        vp.elements[10] = camera.near / (camera.far - camera.near);
        vp.elements[14] = camera.far * vp.elements[10]!;
        vp.multiply(camera.matrixWorldInverse.clone().setPosition(0, 0, 0)).toArray(scene);
        vp.invert().toArray(scene, 16);
        device.queue.writeBuffer(scratch, face * bytes, scene);
        encoder.copyBufferToBuffer(scratch, face * bytes, uniform, 0, bytes);
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: (mirror ? rearColor : color).createView(),
              resolveTarget: mirror ? rearView : faces[face]!,
              loadOp: 'clear',
              storeOp: 'discard',
            },
          ],
          depthStencilAttachment: {
            view: (mirror ? rearDepth : depth).createView(),
            depthLoadOp: 'clear',
            depthClearValue: 0,
            depthStoreOp: 'discard',
          },
        });
        draw(pass, frustum);
        pass.end();
      }
      encoder.copyBufferToBuffer(scratch, 7 * bytes, uniform, 0, bytes);
    },
    dispose() {
      rear.destroy();
      rearColor.destroy();
      rearDepth.destroy();
      texture.destroy();
      scratch.destroy();
      depth.destroy();
      color.destroy();
    },
  };
}
