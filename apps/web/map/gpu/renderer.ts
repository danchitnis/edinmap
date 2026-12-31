import { drawGround } from '../terrainDetail.ts';
import { drawRanges } from '../city/ranges.ts';
import { vehicle, vehiclePass } from './vehicle.ts';
import {
  Mesh,
  Matrix4,
  OrthographicCamera,
  Vector3,
  Frustum,
  type Scene,
  type PerspectiveCamera,
  type BufferGeometry,
  type InterleavedBufferAttribute,
} from 'three';
import { skyAt } from '../../../../shared/daylight.ts';
import outputShader from '../../../../shared/shaders/output.wgsl?raw';
import shared from '../../../../shared/shaders/city.wgsl?raw';
import web from './map.wgsl?raw';
import terrain from './ground.wgsl?raw';
import { lampIndex, nearestLights } from '../lamps.ts';
import { visibility } from '../city/visibility.ts';
import { tileAt } from '#city/data.ts';
import { TerrainPatch } from '../terrain.ts';
import { sea } from '../water.ts';
import { markLight, lampSide } from './lightGrid.ts';
import { installations, cones, siteGrid } from '../floodlights.ts';
import { maps, resources, uploadBuffer } from './resources.ts';
import { sceneBuffer, mapState, openings } from './scene.ts';
import { requestedMaterials, type DisplayMode, type Timing } from '../graphics.ts';
import { blender } from './blender.ts';
import { readFrame } from './capture.ts';
import { timestamps } from './timing.ts';

type Sampling = 'single' | 'multi' | 'extended' | 'extendedMulti';
type Draw = {
  buffers: GPUBuffer[];
  index?: GPUBuffer;
  format: GPUIndexFormat;
  count: number;
  pipeline: Record<Sampling, GPURenderPipeline>;
  cell: number;
  dispose: () => void;
};

export async function renderer(
  canvas: HTMLCanvasElement,
  refresh: () => void,
  lost: (message: string) => void,
) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('No WebGPU adapter available');
  // Timestamp queries are optional. A rejected feature request may consume
  // the adapter, so retry once on a fresh one with no extra requirements.
  let device: GPUDevice;
  if (adapter.features.has('timestamp-query')) {
    try {
      device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] });
    } catch (error) {
      const basic = await navigator.gpu.requestAdapter();
      if (!basic) throw error;
      device = await basic.requestDevice();
    }
  } else device = await adapter.requestDevice();
  try {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw Error('No WebGPU canvas');
    device.pushErrorScope('validation');
    const result = await setup(device, ctx, canvas, refresh);
    const error = await device.popErrorScope();
    if (error) throw Error(error.message);
    let disposed = false;
    device.onuncapturederror = (e) => {
      if (!disposed) lost(e.error.message);
    };
    void device.lost.then((info) => {
      if (!disposed) lost(info.message);
    });
    return {
      ...result,
      adapter: adapter.info?.description || adapter.info?.architecture || 'WebGPU',
      dispose() {
        disposed = true;
        result.dispose();
        ctx.unconfigure();
        device.destroy();
      },
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
async function setup(
  device: GPUDevice,
  ctx: GPUCanvasContext,
  canvas: HTMLCanvasElement,
  refresh: () => void,
) {
  const format = navigator.gpu.getPreferredCanvasFormat();
  const standard: GPUCanvasConfiguration = {
    device,
    format,
    alphaMode: 'premultiplied',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  };
  ctx.configure(standard);
  const screenRange = matchMedia('(dynamic-range: high)');
  let extended = false;
  let supported = typeof ctx.getConfiguration === 'function';
  function configureDisplay(request: boolean) {
    if (extended === (request && supported)) return;
    releaseFrame();
    if (request && supported) {
      // A browser can silently ignore unknown dictionary members. Check the
      // negotiated mode before drawing extended values into its canvas.
      try {
        ctx.configure({ ...standard, format: 'rgba16float', toneMapping: { mode: 'extended' } });
        if (ctx.getConfiguration()?.toneMapping?.mode === 'extended') {
          extended = true;
          return;
        }
      } catch {
        /* Fall back to the same HDR lighting mapped to SDR. */
      }
      supported = false;
    }
    ctx.configure(standard);
    extended = false;
  }
  const code = [
    'const OPENINGS = ' + openings.length + 'u;',
    web,
    terrain,
    shared,
    outputShader,
  ].join('\n');
  const module = device.createShaderModule({ code });
  const errors = (await module.getCompilationInfo()).messages.filter((x) => x.type === 'error');
  if (errors.length) throw Error(errors.map((x) => x.lineNum + ' ' + x.message).join('\n'));
  const data = sceneBuffer();
  const uniform = device.createBuffer({
    size: data.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const sites = uploadBuffer(device, installations, GPUBufferUsage.STORAGE),
    beams = uploadBuffer(device, cones, GPUBufferUsage.STORAGE);
  const lampGrid = new Uint32Array(lampSide * lampSide);
  const lampBins = uploadBuffer(device, lampGrid, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
  const siteBins = uploadBuffer(device, siteGrid, GPUBufferUsage.STORAGE);
  const timer = timestamps(device);
  const pending = new Set<Promise<void>>();
  const vertex = GPUShaderStage.VERTEX,
    fragment = GPUShaderStage.FRAGMENT,
    both = vertex | fragment;
  const patchLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: {} },
      { binding: 1, visibility: vertex, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: vertex, texture: { sampleType: 'unfilterable-float' } },
    ],
  });
  const images = resources(device, patchLayout);
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: both, buffer: {} },
      { binding: 1, visibility: fragment, texture: { sampleType: 'depth' } },
      { binding: 2, visibility: fragment, sampler: { type: 'comparison' } },
      { binding: 5, visibility: both, sampler: {} },
      ...maps().map((_, i) => ({ binding: i < 2 ? i + 3 : i + 4, visibility: both, texture: {} })),
      { binding: 14, visibility: fragment, buffer: { type: 'read-only-storage' } },
      { binding: 15, visibility: fragment, buffer: { type: 'read-only-storage' } },
      { binding: 16, visibility: fragment, buffer: { type: 'read-only-storage' } },
      { binding: 17, visibility: fragment, buffer: { type: 'read-only-storage' } },
      { binding: 18, visibility: fragment, texture: { viewDimension: '2d-array' } },
      { binding: 19, visibility: fragment, sampler: {} },
    ],
  });
  const main = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const ground = device.createPipelineLayout({ bindGroupLayouts: [layout, patchLayout] });
  const position: GPUVertexBufferLayout = {
    arrayStride: 12,
    attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }],
  };
  const near: GPUVertexBufferLayout[] = [
    position,
    {
      arrayStride: 20,
      attributes: [
        { shaderLocation: 1, offset: 0, format: 'float32x3' },
        { shaderLocation: 2, offset: 12, format: 'float32x2' },
      ],
    },
  ];
  const packed: GPUVertexBufferLayout = {
    arrayStride: 8,
    attributes: [{ shaderLocation: 0, offset: 0, format: 'sint16x4' }],
  };
  async function pipeline(entryPoint: string, fragment: string, buffers: GPUVertexBufferLayout[]) {
    const shadow = entryPoint === 'caster',
      sprite = entryPoint === 'bulb';
    const blend: GPUBlendState | undefined = sprite
      ? {
          color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
        }
      : undefined;
    const descriptor = (count: number, format: GPUTextureFormat): GPURenderPipelineDescriptor => ({
      label: entryPoint,
      layout: shadow ? 'auto' : entryPoint === 'survey' ? ground : main,
      // Only the survey and water grids have consistent outward winding.
      primitive: {
        cullMode: entryPoint === 'survey' || entryPoint === 'coast' ? 'back' : 'none',
      },
      vertex: { module, entryPoint, buffers },
      fragment: {
        module,
        entryPoint: fragment,
        targets: shadow ? [] : [blend ? { format, blend } : { format }],
      },
      depthStencil: {
        format: 'depth32float',
        depthCompare: shadow ? 'less-equal' : 'greater-equal',
        depthWriteEnabled: entryPoint !== 'sky' && !sprite,
      },
      multisample: { count },
    });
    const single = device.createRenderPipelineAsync(descriptor(1, format));
    const multi = shadow ? single : device.createRenderPipelineAsync(descriptor(4, format));
    const [direct, antialiased] = await Promise.all([single, multi]);
    let hdr: GPURenderPipeline | undefined, hdrMulti: GPURenderPipeline | undefined;
    return {
      single: direct,
      multi: antialiased,
      get extended() {
        return (hdr ??= device.createRenderPipeline(descriptor(1, 'rgba16float')));
      },
      get extendedMulti() {
        return (hdrMulti ??= device.createRenderPipeline(descriptor(4, 'rgba16float')));
      },
    };
  }
  const packedModel: GPUVertexAttribute[] = [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'uint32' },
  ];
  const [local, plain, walls, caster, sky, grid, water, sprites, trim, site] = await Promise.all([
    pipeline('local', 'shadeCity', near),
    pipeline('skyline', 'shadeSkyline', [packed]),
    pipeline('wall', 'shadeWall', [
      {
        arrayStride: 16,
        attributes: [...packed.attributes, { shaderLocation: 1, offset: 8, format: 'sint16x4' }],
      },
    ]),
    pipeline('caster', 'cut', near),
    pipeline('sky', 'skyPixel', []),
    pipeline('survey', 'groundPixel', [position]),
    pipeline('coast', 'seaPixel', [position]),
    pipeline('bulb', 'glow', []),
    pipeline('profileVertex', 'shadeCity', [
      {
        arrayStride: 24,
        attributes: [...packedModel, { shaderLocation: 2, offset: 16, format: 'float32x2' }],
      },
      {
        arrayStride: 32,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 3, offset: 0, format: 'float32x4' },
          { shaderLocation: 4, offset: 16, format: 'float32x4' },
        ],
      },
    ]),
    pipeline('landmarkVertex', 'shadeCity', [{ arrayStride: 16, attributes: packedModel }]),
  ]);
  const detail = blender(device, refresh);
  const shadowGroup = device.createBindGroup({
    layout: caster.single.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }],
  });
  const compare = device.createSampler({ compare: 'less-equal' }),
    sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  let color: GPUTexture | undefined,
    depth: GPUTexture | undefined,
    shadow: GPUTexture | undefined,
    group: GPUBindGroup | undefined;
  let bound: GPUTextureView[] = [];
  function releaseFrame() {
    color?.destroy();
    depth?.destroy();
    color = depth = undefined;
  }
  function targets(
    shadowSize: number,
    cascades: number,
    materials: GPUTextureView,
    samples: number,
  ) {
    const size = [canvas.width, canvas.height];
    if (
      !depth ||
      depth.width !== canvas.width ||
      depth.height !== canvas.height ||
      depth.sampleCount !== samples
    ) {
      releaseFrame();
      const target = (format: GPUTextureFormat) =>
        device.createTexture({
          size,
          format,
          sampleCount: samples,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
      if (samples > 1) color = target(extended ? 'rgba16float' : format);
      depth = target('depth32float');
    }
    if (!shadow || shadow.width !== shadowSize * cascades || shadow.height !== shadowSize) {
      shadow?.destroy();
      shadow = device.createTexture({
        size: [shadowSize * cascades, shadowSize],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      group = undefined;
      previous = '';
    }
    const views = maps().map(images.image);
    if (!group || materials !== bound[views.length] || views.some((view, i) => view !== bound[i])) {
      bound = [...views, materials];
      group = device.createBindGroup({
        layout,
        entries: [
          { binding: 0, resource: { buffer: uniform } },
          { binding: 1, resource: shadow.createView() },
          { binding: 2, resource: compare },
          { binding: 5, resource: sampler },
          ...views.map((resource, i) => ({ binding: i < 2 ? i + 3 : i + 4, resource })),
          { binding: 14, resource: { buffer: sites } },
          { binding: 15, resource: { buffer: beams } },
          { binding: 16, resource: { buffer: lampBins } },
          { binding: 17, resource: { buffer: siteBins } },
          { binding: 18, resource: materials },
          { binding: 19, resource: detail.sampler },
        ],
      });
    }
    return { color, depth: depth!, shadow, group };
  }
  const cache = new Map<BufferGeometry, Draw>();
  const buffer = (a: ArrayBufferView, usage?: number) => uploadBuffer(device, a, usage);
  function upload(m: Mesh): Draw {
    const g = m.geometry;
    const old = cache.get(g);
    if (old) return old;
    const pos = g.getAttribute('position');
    const params = g.getAttribute('params') as InterleavedBufferAttribute | undefined;
    let pipeline = local,
      buffers: GPUBuffer[],
      cell = 0;
    if (m.material instanceof TerrainPatch || m.material === sea) {
      pipeline = m.material === sea ? water : grid;
      buffers = [buffer(pos.array)];
    } else if (params) buffers = [buffer(pos.array), buffer(params.data.array)];
    else {
      const raw = (pos as InterleavedBufferAttribute).data.array;
      cell = tileAt(m.position.x, m.position.z);
      if (g.hasAttribute('wall')) {
        // WebGPU vertex strides must be multiples of four bytes. Preserve all seven fields.
        const padded = new Int16Array(pos.count * 8);
        for (let i = 0; i < pos.count; i++)
          for (let j = 0; j < 7; j++) padded[i * 8 + j] = raw[i * 7 + j]!;
        buffers = [buffer(padded)];
        pipeline = walls;
      } else {
        buffers = [buffer(raw)];
        pipeline = plain;
      }
    }
    const draw: Draw = {
      pipeline,
      buffers,
      cell,
      dispose,
      format: g.index?.array instanceof Uint16Array ? 'uint16' : 'uint32',
      count: g.index?.count ?? pos.count,
    };
    if (g.index) draw.index = buffer(g.index.array, GPUBufferUsage.INDEX);
    cache.set(g, draw);
    g.addEventListener('dispose', dispose);
    function dispose() {
      g.removeEventListener('dispose', dispose);
      cache.delete(g);
      detail.release(g);
      for (const b of buffers) b.destroy();
      draw.index?.destroy();
    }
    return draw;
  }
  function emit(
    pass: GPURenderPassEncoder,
    m: Mesh,
    bounds: Frustum,
    sampling: Sampling,
    cascade?: number,
  ) {
    const draw = upload(m);
    pass.setPipeline(cascade !== undefined ? caster.single : draw.pipeline[sampling]);
    if (m.material instanceof TerrainPatch) pass.setBindGroup(1, images.patch(m.material));
    for (let i = 0; i < draw.buffers.length; i++) pass.setVertexBuffer(i, draw.buffers[i]!);
    if (draw.index) {
      pass.setIndexBuffer(draw.index, draw.format);
      if (m.material instanceof TerrainPatch && Number.isFinite(m.material.maxHeight))
        drawGround(m.material.window, m.material.maxHeight, draw.count, bounds, (first, size) =>
          pass.drawIndexed(size, 1, first),
        );
      else pass.drawIndexed(draw.count, 1, 0, 0, cascade ?? 0);
    } else {
      const ranges = m.geometry.userData.ranges as Float32Array | undefined;
      if (ranges && data[64] === 1)
        drawRanges(ranges, draw.count, bounds, (first, n) =>
          pass.draw(n, 1, first, cascade ?? draw.cell),
        );
      else pass.draw(draw.count, 1, 0, cascade ?? draw.cell);
    }
  }
  let modelSource: typeof vehicle.visual;
  let model: ReturnType<typeof vehiclePass> | undefined;
  const light = new OrthographicCamera(-175, 175, 175, -175, 1, 1200);
  const last = new Vector3(Infinity),
    lightMatrix = new Matrix4(),
    frustum = new Frustum(),
    sunFrustum = new Frustum(),
    districtFrustum = new Frustum();
  // The district cascade uses the same light origin and basis as the near
  // cascade. Keep these clip-space scales in sync with districtClip in WGSL.
  const districtScale = new Matrix4().makeScale(0.25, 0.25, 0.5);
  let previous = '';

  const lastDirection = new Vector3();
  let index: Awaited<ReturnType<typeof lampIndex>> | undefined;
  const ready = lampIndex()
    .then((value) => {
      index = value;
      refresh();
    })
    .catch(() => console.warn('Lamp export unavailable'));
  screenRange.addEventListener('change', refresh);
  let inFlight = 0;
  let exposure = 1,
    previousTime = performance.now();
  return {
    ready,
    // Some WebGPU implementations accept many frames before applying
    // backpressure. Keep at most two queued behind the one being rendered.
    busy: () => inFlight >= 3,
    capture: () => readFrame(device, ctx.getCurrentTexture()),
    releaseFrame,
    async finish() {
      await device.queue.onSubmittedWorkDone();
      await Promise.all(pending);
    },
    dispose() {
      screenRange.removeEventListener('change', refresh);
      releaseFrame();
      shadow?.destroy();
      for (const draw of cache.values()) draw.dispose();
      model?.dispose();
      detail.dispose();
      images.dispose();
    },
    bytes: () =>
      [...cache.values()].reduce(
        (n, d) => n + d.buffers.reduce((v, b) => v + b.size, 0) + (d.index?.size ?? 0),
        detail.bytes(),
      ),

    textures: () =>
      images.bytes() +
      detail.textures() +
      (shadow ? 4 * shadow.width * shadow.height : 0) +
      (color ? (extended ? 48 : 32) : depth ? 4 : 0) * canvas.width * canvas.height,
    draw(
      scene: Scene,
      camera: PerspectiveCamera,
      origin: Vector3,
      utc: number,
      levels: number[],
      active: boolean,
      freeze: boolean,
      hdr: boolean,
      measure?: Timing,
    ): DisplayMode {
      const { sun, moon, phase, lamps, homes, theta, eventDate } = skyAt(utc);
      // Level 4 packs both cascades into one atlas and one timed render pass.
      const shadowSize = [1, 512, 1024, 2048, 2048][levels[4]!]!;
      const cascades = levels[4] === 4 ? 2 : 1;
      const level = active ? levels[2]! : 0;
      const materials = detail.update(level, requestedMaterials.value);
      // On high-density displays the full-size canvas already contains
      // multiple physical pixels per CSS pixel. Reserve the extra 4x
      // multisampled attachments for photos, premium quality and 1x screens.
      const dense = canvas.clientWidth > 0 && canvas.width >= canvas.clientWidth * 1.5;
      // Photo readback always requests 8-bit SDR. Tone map in the fragment
      // shader so even a 4x SDR frame needs no extra HDR colour attachment.
      const lighting = active && hdr;
      configureDisplay(lighting && !freeze && screenRange.matches);
      // A 4x FP16 colour attachment alone would cost 281 MiB at 3840x2400.
      // At high pixel density let the display samples smooth fine edges once
      // that attachment would exceed 128 MiB. Keep full photo and 1x quality.
      const largeHDR = extended && canvas.width * canvas.height > 4 * 1024 * 1024;
      const multi = freeze || (levels[0]! > 85 && (!dense || (levels[2]! >= 3 && !largeHDR)));
      const sampling: Sampling = extended
        ? multi
          ? 'extendedMulti'
          : 'extended'
        : multi
          ? 'multi'
          : 'single';
      const { color, depth, shadow, group } = targets(
        shadowSize,
        cascades,
        materials,
        multi ? 4 : 1,
      );
      const dir = sun.y > 0 ? sun : moon;
      const shadowOn = active && shadowSize > 1 && dir.y > 0 && (sun.y > 0 || phase > 0.08);
      const view = new Matrix4().copy(camera.matrixWorldInverse).setPosition(0, 0, 0);
      // Reversed floating-point depth retains precision at telephoto distances.
      // Keep Three's projection intact for controls, frustum tests and labels.
      const vp = camera.projectionMatrix.clone();
      vp.elements[10] = camera.near / (camera.far - camera.near);
      vp.elements[14] = camera.far * vp.elements[10]!;
      vp.multiply(view);
      vp.toArray(data);
      vp.invert().toArray(data, 16);
      const visible: Mesh[] = [],
        casters: Mesh[] = [];
      frustum.setFromProjectionMatrix(
        vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      // Three's renderer normally updates local-to-world transforms. The
      // WebGPU driver submits draws directly, so update before bounds tests.
      scene.updateMatrixWorld();
      scene.traverseVisible((obj) => {
        if (obj instanceof Mesh) {
          const m = obj as Mesh;
          if (!m.frustumCulled || frustum.intersectsObject(m)) visible.push(m);
          if (m.geometry.hasAttribute('params')) casters.push(m);
        }
      });
      const key = casters.map((m) => m.geometry.id).join('/') + ':' + levels[5];
      const changed =
        shadowOn &&
        (key !== previous ||
          lastDirection.distanceToSquared(dir) > 2.5e-7 ||
          last.distanceTo(origin) >= 28);
      if (changed) {
        previous = key;
        last.copy(origin);
        lastDirection.copy(dir);
        light.position.copy(origin).addScaledVector(dir, 600);
        light.lookAt(origin);
        light.updateMatrixWorld();
        lightMatrix.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
        sunFrustum.setFromProjectionMatrix(lightMatrix);
        if (cascades === 2)
          districtFrustum.setFromProjectionMatrix(
            new Matrix4().multiplyMatrices(districtScale, lightMatrix),
          );
      }
      lightMatrix.toArray(data, 32);
      const eye = camera.position;
      data.set(
        [
          eye.x,
          eye.y,
          eye.z,
          visibility.value,
          sun.x,
          sun.y,
          sun.z,
          lamps,
          moon.x,
          moon.y,
          moon.z,
          phase,
          dir.x,
          dir.y,
          dir.z,
          +shadowOn,
        ],
        48,
      );
      data.set(
        [
          levels[5]!,
          levels[6]!,
          levels[7]!,
          levels[2]!,
          levels[3]!,
          levels[8]!,
          levels[4]!,
          eventDate,
        ],
        68,
      );
      const nearby = nearestLights(index, origin, camera, active && lamps ? levels[7]! : 0);
      data.set([homes, theta, nearby.count, nearby.limit + 16 + eye.distanceTo(origin)], 76);
      if (nearby.count) lampGrid.fill(0);
      for (let i = 0; i < nearby.count; i++) {
        const { light: l, d } = nearby.close[i]!;
        const { x, z } = l.position;
        markLight(lampGrid, lampSide, 16, i, x - 15, z - 15, x + 15, z + 15);
        l.position.toArray(data, 88 + 8 * i);
        data[91 + 8 * i] = Math.min(1, (nearby.limit - d) / 15);
        l.mask.toArray(data, 92 + 8 * i);
      }

      const now = performance.now();
      const gain = 1 + lamps * (0.28 - 0.57 * Math.max(0, 1 - (nearby.close[0]?.d ?? 24) / 24));
      if (!freeze) exposure += (gain - exposure) * (1 - Math.exp(-(now - previousTime) / 400));
      previousTime = now;
      if (nearby.count) device.queue.writeBuffer(lampBins, 0, lampGrid);
      mapState(data, canvas, exposure, active);
      data[387] = (now / 1000) % 40;
      data[388] = extended ? 4 : lighting ? 1 : 0;
      const frame = vehicle.frame;
      data.fill(0, -8);
      if (frame && !vehicle.visual?.cycling) {
        const { yaw } = frame;
        const pitch = frame.pitch + frame.suspension[1]!;
        data.set(
          [
            ...frame.position,
            vehicle.visual?.motorbike ? 2 : 1,
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            -Math.cos(yaw) * Math.cos(pitch),
            frame.animation[2]!,
          ],
          data.length - 8,
        );
      }
      device.queue.writeBuffer(uniform, 0, data);
      const encoder = device.createCommandEncoder();
      const timing = measure && timer?.(measure, changed);
      if (changed) {
        const p = encoder.beginRenderPass({
          ...timing?.shadow,
          colorAttachments: [],
          depthStencilAttachment: {
            view: shadow.createView(),
            depthLoadOp: 'clear',
            depthClearValue: 1,
            depthStoreOp: 'store',
          },
        });
        p.setBindGroup(0, shadowGroup);
        for (let c = 0; c < cascades; c++) {
          const bounds = c === 0 ? sunFrustum : districtFrustum;
          p.setViewport(c * shadowSize, 0, shadowSize, shadowSize, 0, 1);
          p.setScissorRect(c * shadowSize, 0, shadowSize, shadowSize);
          for (const m of casters) if (bounds.intersectsObject(m)) emit(p, m, bounds, 'single', c);
        }
        p.end();
      }
      if (frame && vehicle.visual) {
        if (modelSource !== vehicle.visual) {
          model?.dispose();
          model = undefined;
          modelSource = vehicle.visual;
        }
        model ??= vehiclePass(device, format, vehicle.visual, data.byteLength);
        model.capture?.(encoder, uniform, data, frame, key, (probe, bounds) => {
          probe.setBindGroup(0, group);
          for (const m of casters) if (bounds.intersectsObject(m)) emit(probe, m, bounds, 'multi');
          probe.setPipeline(sky.multi);
          probe.draw(3);
          if (nearby.count) {
            probe.setPipeline(sprites.multi);
            probe.draw(6, nearby.count);
          }
        });
      }
      const output = ctx.getCurrentTexture().createView();
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: color?.createView() ?? output,
            ...(color ? { resolveTarget: output } : {}),
            loadOp: 'clear',
            storeOp: color ? 'discard' : 'store',
          },
        ],
        depthStencilAttachment: {
          view: depth.createView(),
          depthLoadOp: 'clear',
          depthClearValue: 0,
          depthStoreOp: 'discard',
        },

        ...timing?.scene,
      });
      pass.setBindGroup(0, group);
      for (const m of visible) emit(pass, m, frustum, sampling);
      detail.draw(pass, visible, frustum, eye, level, levels[5]!, trim[sampling], site[sampling]);
      if (active) {
        pass.setPipeline(sky[sampling]);
        pass.draw(3);
      }
      if (nearby.count) {
        pass.setPipeline(sprites[sampling]);
        pass.draw(6, nearby.count);
      }
      if (vehicle.frame && vehicle.visual && model) {
        model.draw(pass, vehicle.frame, data, eye, sun, sampling);
      } else if (model) {
        model.dispose();
        model = undefined;
      }
      pass.end();
      timing?.encode(encoder);
      device.queue.submit([encoder.finish()]);
      inFlight++;
      const completed = () => {
        inFlight--;
      };
      void device.queue.onSubmittedWorkDone().then(completed, completed);
      if (timing) {
        const task = timing.collect();
        pending.add(task);
        void task.finally(() => pending.delete(task));
      }
      return extended ? 'extended' : lighting ? 'tone-mapped' : 'standard';
    },
  };
}
