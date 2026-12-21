import { CanvasTexture, Vector3 } from 'three';
import { origin, span, type Street, type Tile } from './data.ts';

// Ground and elevated decks share a small, moving plan of the actual streets.
// Colour is the base material, with surface grain added at fragment resolution.
const palette = {
  tar: '#50555a',
  slab: '#b6ad9e',
  sett: '#88786a',
  earth: '#a08764',
  water: '#406785',
  grass: '#738d48',
};
const plan = { value: null as CanvasTexture | null };
const planArea = { value: new Vector3() };
const nearPlan = { value: null as CanvasTexture | null };
const nearArea = { value: new Vector3() };
export const surfaceUniforms = { plan, planArea, nearPlan, nearArea };
export const planShader = `
uniform sampler2D plan;
uniform vec3 planArea;
uniform sampler2D nearPlan;
uniform vec3 nearArea;
vec4 streetPlan(vec2 p) {
  vec2 uv=(p-planArea.xy)/max(1.,planArea.z);
  vec2 d=min(uv,1.-uv);
  if(planArea.z<=0. || min(d.x,d.y)<=0.)return vec4(0.);
  vec4 base=texture2D(plan,uv);
  if(nearArea.z<=0.)return base;
  vec2 local=(p-nearArea.xy)/nearArea.z;
  vec2 border=min(local,1.-local);
  return mix(base,texture2D(nearPlan,local),smoothstep(0.,.12,min(border.x,border.y)));
}
`;

// Leave room for turning traffic at way ends. Coordinates are decimetres.
function lanePath(points: number[], setback: number) {
  const path = new Path2D();
  const lengths = [0];
  let total = 0;
  for (let i = 2; i < points.length; i += 2) {
    total += Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!);
    lengths.push(total);
  }
  for (let i = 1; i < lengths.length; i++) {
    const from = lengths[i - 1]!,
      to = lengths[i]!;
    const a = Math.max(setback, from),
      b = Math.min(total - setback, to);
    if (a >= b) continue;
    const x = points[2 * i - 2]!,
      z = points[2 * i - 1]!;
    const dx = (points[2 * i]! - x) / (to - from),
      dz = (points[2 * i + 1]! - z) / (to - from);
    if (a === setback) path.moveTo((x + (a - from) * dx) / 10, (z + (a - from) * dz) / 10);
    path.lineTo((x + (b - from) * dx) / 10, (z + (b - from) * dz) / 10);
  }
  return path;
}
function drawCell(
  ctx: CanvasRenderingContext2D,
  streets: Street[],
  x: number,
  z: number,
  size: number,
) {
  const paths = streets.flatMap(([kind, surface, dm, lanes, rings]) => {
    const path = new Path2D();
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const u = ring[i]! / 10,
          v = ring[i + 1]! / 10;
        left = Math.min(left, u);
        right = Math.max(right, u);
        top = Math.min(top, v);
        bottom = Math.max(bottom, v);
        if (!i) path.moveTo(u, v);
        else path.lineTo(u, v);
      }
      if (!dm) path.closePath();
    }
    const w = dm / 10;
    if (right + w < x || left - w > x + size || bottom + w < z || top - w > z + size) return [];
    return [{ kind, surface, w, lanes, path, points: rings[0]! }];
  });
  function stroke(path: Path2D, w: number, colour: string) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w;
    ctx.stroke(path);
  }
  // Paint passes across all ways so a junction never has a kerb across it.
  for (const category of ['area', 'plaza']) {
    for (const { kind, surface, path } of paths)
      if (kind === category) {
        ctx.fillStyle = palette[surface];
        ctx.fill(path, 'evenodd');
      }
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const { kind, w, path } of paths)
    if (kind === 'walk' || kind === 'steps') stroke(path, w + 0.16, '#776f62');
  for (const { kind, w, path, surface } of paths)
    if (kind === 'walk' || kind === 'steps' || kind === 'zebra')
      stroke(path, w, surface === 'tar' ? '#777a79' : palette[surface]);
  ctx.lineCap = 'butt';
  ctx.setLineDash([0.07, 0.26]);
  for (const { kind, w, path } of paths) if (kind === 'steps') stroke(path, w, '#6f685d');
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  const roads = paths.filter((p) => p.kind === 'road').sort((a, b) => a.w - b.w);
  for (const { w, path } of roads) stroke(path, w + 0.54, '#716e66');
  for (const { w, path } of roads) stroke(path, w + 0.42, '#d1c9ba');
  for (const { w, path } of roads) stroke(path, w + 0.12, '#373a3d');
  for (const { w, path, surface } of roads) stroke(path, w, palette[surface]);
  // Adopted road boundaries refine estimated widths on steep streets.
  for (const category of ['verge', 'pavement', 'carriageway']) {
    for (const { kind, surface, path } of paths) {
      if (kind !== category) continue;
      ctx.fillStyle = kind === 'pavement' && surface === 'tar' ? '#777a79' : palette[surface];
      ctx.fill(path, 'evenodd');
    }
  }
  ctx.setLineDash([0.6, 0.5]);
  for (const { kind, path } of paths) if (kind === 'bay') stroke(path, 0.11, '#dddcd0');
  // Use only tagged lane counts and marked zebra crossings.
  ctx.lineCap = 'butt';
  ctx.setLineDash([2, 4]);
  for (const { w, points, surface, lanes } of roads)
    if (lanes === 2 && w >= 5 && surface === 'tar')
      stroke(lanePath(points, w * 5), 0.14, '#e5e3d6');
  ctx.setLineDash([0.45, 0.48]);
  for (const { kind, w, path } of paths)
    if (kind === 'zebra') stroke(path, Math.max(2.4, w), '#e6e4dc');
  ctx.setLineDash([]);
  // These are paint and flush rails. No change to the ground or obstacle grid.
  for (const { kind, path, w } of paths) {
    if (kind === 'kerb') stroke(path, w, '#b7b2a8');
    if (kind === 'single') stroke(path, 0.11, '#d5b954');
    if (kind === 'double') {
      stroke(path, 0.33, '#d5b954');
      stroke(path, 0.11, palette.tar);
    }
    if (kind === 'cross') {
      ctx.setLineDash([0.26, 0.48]);
      stroke(path, w + 0.28, '#ebe8db');
      stroke(path, w, palette.tar);
      ctx.setLineDash([]);
    }
    if (kind === 'rail') {
      stroke(path, 1.65, '#393939');
      stroke(path, 1.52, '#b5b4ae');
      stroke(path, 1.36, '#343637');
      stroke(path, 1.26, '#777777');
    }
  }
}

function brush(textureSlot: typeof plan, area: typeof planArea) {
  let ctx: CanvasRenderingContext2D | null = null;
  let selection = '';
  return (
    tiles: Map<number, { data: Tile }>,
    cx: number,
    cz: number,
    size: number,
    pixels: number,
    revision: number,
  ) => {
    if (!size) {
      area.value.z = 0;
      selection = '';
      return;
    }
    const snap = (n: number) => (Math.round((n * 4) / size) * size) / 4 - size / 2;
    const x = snap(cx),
      z = snap(cz);
    const key = [x, z, size, revision].join('/');
    if (selection === key) return;
    selection = key;
    if (!ctx) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = pixels;
      ctx = canvas.getContext('2d');
      if (!ctx) return;
      const texture = new CanvasTexture(canvas);
      texture.flipY = false;
      texture.anisotropy = 4;
      textureSlot.value = texture;
    }
    const scale = ctx.canvas.width / size;
    ctx.setTransform(scale, 0, 0, scale, -x * scale, -z * scale);
    ctx.clearRect(x, z, size, size);
    let any = false;
    for (const [id, { data }] of tiles) {
      if (!data.s) continue;
      const corner = origin(id);
      if (corner.x + span < x || corner.z + span < z || corner.x > x + size || corner.z > z + size)
        continue;
      // Each cell includes a geometry halo. Clip the paint, not individual strokes.
      ctx.save();
      ctx.beginPath();
      ctx.rect(corner.x, corner.z, span, span);
      ctx.clip();
      drawCell(ctx, data.s, x, z, size);
      ctx.restore();
      any = true;
    }
    area.value.set(x, z, any ? size : 0);
    textureSlot.value!.needsUpdate = true;
  };
}

export function surfacePlan() {
  const main = brush(plan, planArea),
    near = brush(nearPlan, nearArea);
  return (
    tiles: Map<number, { data: Tile }>,
    cx: number,
    cz: number,
    radius: number,
    walk: boolean,
    low: boolean,
    revision: number,
  ) => {
    const size = walk
      ? 256
      : radius < 130
        ? 256
        : radius < 245
          ? 512
          : radius < 420
            ? 1024
            : radius < 650
              ? 1536
              : 0;
    main(tiles, cx, cz, size, low ? 1536 : 2048, revision);
    near(tiles, cx, cz, walk ? 48 : 0, 1024, revision);
  };
}
