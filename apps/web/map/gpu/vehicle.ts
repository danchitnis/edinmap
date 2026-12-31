import { streetProbe } from './reflections.ts';
import type { TravelFrame } from '../../../../modes/runtime.ts';
import { Matrix4, Vector3 } from 'three';
import { uploadBuffer } from './resources.ts';
type Visual = {
  cycling?: boolean;
  motorbike?: boolean;
  shader: string;
  mesh: { vertices: number[]; indices: number[]; cabin?: number[] };
  contactShadow: boolean;
};

export const vehicle: { frame?: TravelFrame; visual?: Visual } = {};

export function vehiclePass(
  device: GPUDevice,
  format: GPUTextureFormat,
  { mesh, shader, contactShadow, motorbike }: Visual,
  bytes: number,
) {
  const module = device.createShaderModule({ code: shader });
  const create = (count: number, target: GPUTextureFormat) =>
    device.createRenderPipeline({
      layout: 'auto',
      multisample: { count },
      vertex: {
        module,
        entryPoint: 'vertex',
        buffers: [
          {
            arrayStride: 40,
            attributes: [
              { shaderLocation: 0, format: 'float32x3', offset: 0 },
              { shaderLocation: 1, format: 'float32x3', offset: 12 },
              { shaderLocation: 2, format: 'float32x4', offset: 24 },
            ],
          },
        ],
      },
      fragment: {
        module,
        entryPoint: 'fragment',
        targets: [
          {
            format: target,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            },
          },
        ],
      },
      depthStencil: { format: 'depth32float', depthCompare: 'greater', depthWriteEnabled: true },
    });
  const vertices = uploadBuffer(device, new Float32Array(mesh.vertices));
  const indices = uploadBuffer(device, new Uint32Array(mesh.indices), GPUBufferUsage.INDEX);
  const params = new Float32Array(56);
  const buffer = device.createBuffer({
    size: params.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const probe = mesh.cabin || motorbike ? streetProbe(device, format, bytes) : undefined;
  function variant(count: number, target: GPUTextureFormat = format) {
    const pipeline = create(count, target);
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer } },
        ...(probe
          ? [
              { binding: 1, resource: probe.view },
              { binding: 3, resource: probe.rearView },
              {
                binding: 2,
                resource: device.createSampler({ minFilter: 'linear', magFilter: 'linear' }),
              },
            ]
          : []),
      ],
    });
    return { pipeline, group };
  }
  let extended: ReturnType<typeof variant> | undefined,
    extendedMulti: ReturnType<typeof variant> | undefined;
  const variants = {
    single: variant(1),
    multi: variant(4),
    get extended() {
      return (extended ??= variant(1, 'rgba16float'));
    },
    get extendedMulti() {
      return (extendedMulti ??= variant(4, 'rgba16float'));
    },
  };
  return {
    capture: probe?.capture,
    draw(
      pass: GPURenderPassEncoder,
      frame: TravelFrame,
      projection: Float32Array,
      eye: Vector3,
      sun: Vector3,
      sampling: keyof typeof variants,
    ) {
      params.set(projection.subarray(0, 16));
      new Matrix4()
        .makeRotationY(-frame.yaw)
        .multiply(new Matrix4().makeRotationX(frame.pitch))
        .toArray(params, 16);
      params.set(
        [
          frame.position[0]! - eye.x,
          frame.position[1]! - eye.y,
          frame.position[2]! - eye.z,
          frame.speed,
        ],
        32,
      );
      params.set(frame.animation, 36);
      sun.toArray(params, 40);
      params[44] = frame.rpm;
      params[45] = frame.gear;
      params.set(frame.suspension, 48);
      params.set(frame.wheels, 52);
      device.queue.writeBuffer(buffer, 0, params);
      const { pipeline, group } = variants[sampling];
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.setVertexBuffer(0, vertices);
      pass.setIndexBuffer(indices, 'uint32');
      if (contactShadow) pass.draw(6, 1, 0, 1);
      if (mesh.cabin && !frame.animation[3]) {
        const [start, end] = mesh.cabin;
        pass.drawIndexed(start!);
        pass.drawIndexed(mesh.indices.length - end!, 1, end!);
      } else pass.drawIndexed(mesh.indices.length);
    },
    dispose() {
      probe?.dispose();
      vertices.destroy();
      indices.destroy();
      buffer.destroy();
    },
  };
}
