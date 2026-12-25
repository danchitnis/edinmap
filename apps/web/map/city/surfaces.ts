import { airfield } from '#city/survey/airport.ts';
import { drawCell } from '#city/streets.ts';
import { CanvasTexture, Vector3 } from 'three';
import { origin, span, type Tile } from '#city/data.ts';

// Ground and elevated decks share a small, moving plan of the actual streets.
// Colour is the base material, with surface grain added at fragment resolution.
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
  float weight=smoothstep(0.,.12,min(border.x,border.y));
  // The walk fade ends before either snapped canvas can move under it.
  if(nearArea.z==192. || nearArea.z==96.)
    weight*=1.-smoothstep(.18,.25,distance(p,cameraPosition.xz)/nearArea.z);
  return mix(base,texture2D(nearPlan,local),weight);
}
`;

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
    const key = [x, z, size, pixels, revision].join('/');
    if (selection === key) return;
    selection = key;
    if (!ctx || ctx.canvas.width !== pixels) {
      textureSlot.value?.dispose();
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
    let any = airfield(ctx, x, z, size);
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
    // Keep a sharp centre even on high-density desktop displays. The outer
    // plan still covers oblique views and provides the lower-detail fallback.
    const close = radius < 110 ? 144 : radius < 210 ? 272 : radius < 365 ? 480 : 0;
    near(tiles, cx, cz, walk ? (low ? 96 : 192) : close, low ? 1536 : 3072, revision);
  };
}
