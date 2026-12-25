import { Mesh, PerspectiveCamera, Scene, Vector3 } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { cityLayer } from '../map/city/layer.ts';
import { profiles, detailRadius } from '../map/graphics.ts';
import { exaggeration, walking } from '../map/terrainState.ts';
import { visibility } from '../map/city/visibility.ts';
import { ground } from './terrain.ts';
import { routes, presets, extras, timerSamples, type Job } from './scenarios.ts';

import { renderer } from '../map/gpu/renderer.ts';
import { mesh } from '../map/city/geometry.ts';
const api = 'webgpu';
const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const params = new URLSearchParams(location.search);
const status = document.querySelector('#status')!;
const canvas = document.querySelector('canvas')!;
const label = document.querySelector('#label')!;
const startTime = performance.now();
const round = (x: number) => Math.round(x * 1000) / 1000;
function inventory(scene: Scene) {
  let triangles = 0,
    bytes = 0,
    meshes = 0;
  scene.traverseVisible((m) => {
    if (!(m instanceof Mesh)) return;
    const g = (m as Mesh).geometry;
    if (!g.hasAttribute('params') && !g.hasAttribute('packedColour')) return;
    meshes++;
    triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
    const attrs = new Set(Object.values(g.attributes).map((a) => a.array));
    for (const a of attrs) bytes += a.byteLength;
    bytes += g.index?.array.byteLength ?? 0;
  });
  return { triangles, bytes, meshes };
}

async function replay(job: Job) {
  const { profile, route, extra, seconds } = job;
  const boost: { radius?: number; shadow?: number; glass?: number; leaves?: number } = extra
    ? extras[extra]
    : {};
  const levels = profiles[profile].slice();
  levels[1] = boost.radius ?? levels[1]!;
  levels[4] = boost.shadow ?? levels[4]!;
  levels[3] = boost.glass ?? levels[3]!;
  levels[5] = boost.leaves ?? levels[5]!;
  detailRadius.value = levels[1]!;
  const aerial = route === 'aerial',
    summit = route.startsWith('seat') || route === 'turn',
    village = route === 'dean';
  const range = summit ? Number(route.slice(4)) || 5000 : aerial ? 10000 : 500;
  visibility.value = range;
  walking.value = !aerial;
  exaggeration.value = 1;
  const utc = route === 'night' ? Date.UTC(2026, 11, 21, 20) / 1000 : 1782044100;
  const scene = new Scene(),
    camera = new PerspectiveCamera(aerial ? 45 : 67, 1.6, 0.15, 15000);
  const scale = levels[0]! / 100;
  canvas.width = Math.round(1280 * scale);
  canvas.height = Math.round(800 * scale);
  label.textContent = api + ' · ' + profile + ' · ' + route + (extra ? ' · ' + extra : '');
  let failure = '';
  const driver = await renderer(
    canvas,
    () => {},
    (reason) => {
      failure = reason;
    },
  );
  await driver.ready;
  const gpu: number[] = [];
  async function finish() {
    await driver.finish();
    if (failure) throw Error(failure);
  }
  if (/swiftshader|llvmpipe|software rasterizer/i.test(driver.adapter))
    throw Error('Software rendering: ' + driver.adapter);
  const init = performance.now() - startTime;
  const terrain = await ground(summit ? 'seat' : village ? 'dean' : 'mile', mesh);
  scene.add(...terrain.meshes);
  const notice = document.createElement('button');
  const layer = cityLayer(scene, () => {}, notice);
  const target = new Vector3();
  const controls = new MapControls(camera, canvas);
  controls.enabled = false;
  function pose(t: number) {
    const a = t * 2 * Math.PI;
    if (aerial) {
      target.set(3970 + 85 * Math.sin(a), 47, -1350);
      camera.position.set(target.x + 310 * Math.sin(a), 410, target.z + 310 * Math.cos(a));
      camera.lookAt(target);
    } else {
      const stride = route === 'sustained' ? 28 * (1 - Math.cos(a)) : 5 * t;
      const x = summit ? 5029 : village ? 1729 + 3 * t : 4315.2 - stride;
      const z = summit ? -446 : village ? -1457 - 2 * t : -1428 + stride * 0.13;
      const elevation = terrain.height(x, z);
      const surface = layer.street(x, z, false);
      const y = surface !== undefined && Math.abs(surface - elevation) < 3 ? surface : elevation;
      camera.position.set(x, y + 1.72, z);
      const yaw = summit
        ? 1.2 + (route === 'turn' ? a : 0.22 * Math.sin(a))
        : village
          ? 2.8 + 0.3 * Math.sin(a)
          : 1.48 + 0.23 * Math.sin(a);
      camera.rotation.set(summit ? -0.13 : village ? 0.04 : 0.1, yaw, 0, 'YXZ');
      target.set(x, y, z);
    }
    camera.updateMatrixWorld();
  }
  function render(t: number, measure = false, manual = false) {
    if (!manual) pose(t);
    const focus = manual ? controls.target : target;
    layer.update(focus.x, focus.z, aerial ? 480 : 1, true, !aerial, levels[1]! < 210, camera);
    if (failure) throw Error(failure);
    driver.draw(
      scene,
      camera,
      aerial ? focus : camera.position,
      utc,
      levels,
      true,
      false,
      measure ? (ms) => gpu.push(ms) : undefined,
    );
  }
  let stable = 0;
  do {
    await frame();
    render(0);
    if (performance.now() - startTime > 90000) throw Error('Timed out streaming ' + route);
    stable = layer.settled() ? stable + 1 : 0;
  } while (stable < 3);
  status.textContent = 'Waiting for initial frame';
  await finish();
  const ready = performance.now() - startTime;
  const before = layer.inventory();
  if (before.failed.length) throw Error('Missing cells: ' + before.failed.join(','));
  const geometry = inventory(scene);
  if (!before.near.length || !geometry.triangles) throw Error('No local city geometry');
  if (!params.has('job')) {
    controls.target.copy(target);
    if (!aerial)
      controls.target
        .copy(camera.position)
        .addScaledVector(camera.getWorldDirection(new Vector3()), 4);
    controls.enabled = true;
    controls.update();
    status.textContent = 'Drag to explore · Scroll to zoom';
    const play = document.querySelector<HTMLButtonElement>('#play')!;
    play.disabled = false;
    let started: number | undefined;
    play.onclick = () => {
      started = performance.now();
      controls.enabled = false;
      play.disabled = true;
      status.textContent = 'Replaying camera path';
    };
    function loop(now: number) {
      if (started === undefined) {
        controls.update();
        camera.updateMatrixWorld();
        render(0, false, true);
      } else {
        const t = Math.min(1, Math.max(0, (now - started) / (1000 * seconds)));
        render(t);
        if (t === 1) {
          started = undefined;
          controls.target.copy(target);
          if (!aerial)
            controls.target
              .copy(camera.position)
              .addScaledVector(camera.getWorldDirection(new Vector3()), 4);
          controls.enabled = true;
          play.disabled = false;
          status.textContent = 'Drag to explore · Scroll to zoom';
        }
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    return;
  }
  status.textContent = 'Ready';
  // Save a view before timing. No readbacks, stats overlay or screenshots during movement.
  render(0);
  if (job.repeat === 0) {
    const image = await driver.capture();
    const output = document.createElement('canvas');
    output.width = image.width;
    output.height = image.height;
    output.getContext('2d')!.putImageData(image, 0, 0);
    const screenshot = await new Promise<Blob>((ok, fail) =>
      output.toBlob((b) => (b ? ok(b) : fail(Error('Image capture failed'))), 'image/jpeg', 0.94),
    );
    await send('image', screenshot);
  }
  const cadence: number[] = [];
  let last = await frame();
  for (let i = 0; i < 14; i++) {
    const now = await frame();
    cadence.push(now - last);
    last = now;
  }
  for (let i = 0; i < 8; i++) {
    await frame();
    render(0);
  }
  const samples: number[] = [],
    cpu: number[] = [],
    streaming: number[] = [];
  status.textContent = 'Measuring';
  const start = await frame();
  last = start;
  let hidden = document.hidden;
  render(0);
  for (;;) {
    const now = await frame();
    hidden ||= document.hidden;
    samples.push(round(now - last));
    last = now;
    const elapsed = (now - start) / 1000;
    if (elapsed >= seconds) break;
    const clock = performance.now();
    render(elapsed / seconds);
    cpu.push(round(performance.now() - clock));
    if (!layer.settled()) streaming.push(samples.length);
  }
  status.textContent = 'Finishing motion';
  await finish();
  const after = layer.inventory();
  const finalGeometry = inventory(scene);
  const uploaded = driver.bytes();
  if (hidden) throw Error('Background tab during timing');
  // Separate GPU timer sample at the starting view, outside the motion run.
  status.textContent = 'Sampling GPU';
  for (let i = 0; i < timerSamples; i++) {
    await frame();
    render(0, true);
  }
  status.textContent = 'Reading GPU timings';
  await finish();
  const result = {
    ...job,
    api,
    adapter: driver.adapter,
    samples: 4,
    dimensions: [canvas.width, canvas.height],
    levels,
    utc,
    range,
    init: round(init),
    ready: round(ready),
    cadence: cadence.map(round),
    geometry,
    before,
    after,
    finalGeometry,
    uploadBytes: uploaded,
    attachmentEstimate: driver.textures(),
    intervals: samples,
    cpu,
    streaming,
    gpu: gpu.map(round),
    browser: navigator.userAgent,
  };
  driver.dispose();
  status.textContent = 'Complete';
  await send('result', JSON.stringify(result));
}
async function send(kind: string, body: BodyInit) {
  const r = await fetch('/' + kind + location.search, { method: 'POST', body });
  if (!r.ok) throw Error(kind + ' upload failed');
  if (kind === 'result') {
    const next = await r.text();
    if (next.startsWith('/')) location.replace(next);
  }
}
function preview(): Job {
  const form = document.querySelector('form')!;
  form.hidden = false;
  const route = routes.find((x) => x === params.get('route')) ?? 'mile';
  const profile = presets.find((x) => x === params.get('profile')) ?? 'Ultra';
  const titles: Record<Job['route'], string> = {
    mile: 'Royal Mile',
    night: 'Royal Mile · night',
    aerial: 'City flyover',
    dean: 'Dean Village',
    seat500: 'Arthur’s Seat · 500 m',
    seat5000: 'Arthur’s Seat · 5 km',
    seat10000: 'Arthur’s Seat · 10 km',
    turn: 'Fast turn',
    sustained: 'Sustained walk',
  };
  const selectRoute = form.querySelector('[name=route]')!;
  for (const item of routes)
    selectRoute.appendChild(new Option(titles[item], item, false, route === item));
  const selectProfile = form.querySelector('[name=profile]')!;
  for (const item of presets)
    selectProfile.appendChild(new Option(item, item, false, profile === item));
  return { route, profile, repeat: 0, seconds: route === 'sustained' ? 20 : 4 };
}
function start() {
  const job = JSON.parse(params.get('job') ?? 'null') as Job | null;
  void replay(job ?? preview()).catch((e) => {
    status.textContent = String(e);
    console.error(e);
    if (job) void send('error', e instanceof Error ? (e.stack ?? e.message) : String(e));
  });
}

start();
