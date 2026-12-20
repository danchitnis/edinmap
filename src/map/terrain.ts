import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Mesh,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type CanvasTexture,
} from 'three';
import { openingView } from './view.ts';
import { atlas, basis, centre } from './imagery.ts';
import { bounds, rasterWindow, type Raster } from './grid.ts';

// Shared unit grid. Duplicate each edge downwards to seal different levels of detail.
function grid(segments: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  const n = segments + 1;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      positions.push(i / segments, 0, j / segments);
      if (i && j) {
        const a = j * n + i;
        indices.push(a - n - 1, a - 1, a - n, a - 1, a, a - n);
      }
    }
  }
  for (const edge of [
    (i: number) => i,
    (i: number) => i * n + segments,
    (i: number) => n * n - 1 - i,
    (i: number) => (segments - i) * n,
  ]) {
    for (let i = 0; i < n; i++) {
      const a = edge(i);
      const b = positions.length / 3;
      positions.push((a % n) / segments, -1, Math.floor(a / n) / segments);
      if (i) indices.push(edge(i - 1), a, b, edge(i - 1), b, b - 1);
    }
  }
  const mesh = new BufferGeometry();
  mesh.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  mesh.setIndex(indices);
  return mesh;
}

const full = grid(312);
const preview = grid(156);
export const exaggeration: { value: number } = { value: openingView.terrainScale };
export const streetMap: { value: CanvasTexture | null } = { value: null };
export const streetArea = { value: new Vector3() };
export const photo: { value: CanvasTexture | null } = { value: null };
export const satellite = { value: false };
export const photoMix = { value: 1 };
export const slopes = { value: true };
export const pivot = { value: 0 };

const vertexShader = `
uniform sampler2D heights;
uniform sampler2D ground;
uniform bool raised;
uniform bool slopeMode;
uniform vec4 area;
uniform vec2 origin;
uniform float scaleY;
uniform float focusHeight;
varying vec2 worldXZ;
varying float height;
varying float relief;
varying float grade;
varying float valid;
varying float light;
varying float side;
varying float wall;
float sampleAt(ivec2 cell) {
  return texelFetch(heights, clamp(cell, ivec2(0), textureSize(heights,0)-1), 0).r;
}
float neighbour(ivec2 p, float h) {
  float s = sampleAt(p);
  return s < -9000.0 ? h : s;
}
float groundAt(ivec2 p) {
  return texelFetch(ground,clamp(p,ivec2(0),textureSize(ground,0)-1),0).r;
}
float baseHeight(ivec2 p,float fallback) {
  float h=groundAt(p);
  return h < -9000. ? fallback : h;
}
void main() {
  vec2 uv = position.xz;
  vec2 xy = origin + uv * area.w - 0.5;
  ivec2 nearest = ivec2(round(xy));
  float h = sampleAt(nearest);
  valid = h < -9000.0 ? 0.0 : 1.0;
  h = max(h,-10.0);
  ivec2 p = ivec2(floor(xy));
  vec2 f = fract(xy);
  height = mix(mix(neighbour(p,h), neighbour(p+ivec2(1,0),h), f.x),
               mix(neighbour(p+ivec2(0,1),h), neighbour(p+ivec2(1,1),h), f.x), f.y);
  float soil = groundAt(nearest);
  if(soil < -9000.) valid=0.;
  float terrain = raised ?
    mix(mix(baseHeight(p,soil),baseHeight(p+ivec2(1,0),soil),f.x),
        mix(baseHeight(p+ivec2(0,1),soil),baseHeight(p+ivec2(1,1),soil),f.x),f.y) : height;
  relief = max(0.,height-terrain);
  vec2 xz = area.xy + uv * area.z;
  worldXZ = xz;
  float dx = neighbour(nearest+ivec2(1,0),h)-neighbour(nearest-ivec2(1,0),h);
  float dz = neighbour(nearest+ivec2(0,1),h)-neighbour(nearest-ivec2(0,1),h);
  float spacing = area.z / area.w;
  // Use the unscaled terrain for grade. At full detail this spans ten metres.
  grade = -1.;
  if (slopeMode && !raised) {
    int radius = max(1,int(round(5./spacing)));
    ivec2 tx=ivec2(radius,0), tz=ivec2(0,radius);
    ivec2 lo=max(nearest-ivec2(radius),ivec2(0));
    ivec2 hi=min(nearest+ivec2(radius),textureSize(ground,0)-1);
    vec4 ends=vec4(groundAt(nearest+tx),groundAt(nearest-tx),groundAt(nearest+tz),groundAt(nearest-tz));
    if (all(greaterThan(ends,vec4(-9000.)))) {
      grade=100.*length((ends.xz-ends.yw)/(vec2(hi-lo)*spacing));
    }
  }
  vec3 normal = normalize(vec3(-dx,spacing*0.58,-dz));
  light = dot(normal, normalize(vec3(-0.72,0.65,-0.47)));
  bool outer = abs(xz.x)>12499.9 || abs(xz.y)>7499.9;
  wall = -position.y;
  side = outer ? wall : 0.0;
  // Separate the two datums. Buildings and vegetation retain their measured height.
  float y = focusHeight + (terrain - focusHeight)*scaleY + relief;
  float base = outer ? min(y-20.,-400.0) : y - (spacing*3.0+20.0)*scaleY;
  y = mix(y,base,wall);
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x,y,xz.y,1.0);
}`;

const fragmentShader = `
uniform bool satellite;
uniform sampler2D imagery;
uniform vec2 imageCentre;
uniform vec2 imageBasis;
uniform vec2 imageSize;
uniform float photoMix;
uniform sampler2D roads;
uniform bool raised;
uniform bool slopeMode;
uniform vec3 roadArea;
varying vec2 worldXZ;
varying float height;
varying float relief;
varying float grade;
varying float valid;
varying float light;
varying float side;
varying float wall;
vec3 ramp(float h) {
  vec3 c = mix(vec3(.090,.276,.580),vec3(.045,.690,.815),smoothstep(-3.,40.,h));
  c = mix(c,vec3(.14,.839,.638),smoothstep(35.,78.,h));
  c = mix(c,vec3(.80,.901,.391),smoothstep(72.,130.,h));
  c = mix(c,vec3(1.,.665,.226),smoothstep(128.,185.,h));
  c = mix(c,vec3(1.,.315,.214),smoothstep(175.,245.,h));
  return mix(c,vec3(1.,.824,.700),smoothstep(240.,325.,h));
}
vec3 gradeRamp(float g) {
  if(g < 0.) return vec3(.36,.44,.48);
  vec3 c=mix(vec3(.08,.46,.52),vec3(.16,.78,.61),smoothstep(0.,3.,g));
  c=mix(c,vec3(.92,.86,.39),smoothstep(3.,6.,g));
  c=mix(c,vec3(1.,.53,.22),smoothstep(6.,9.,g));
  c=mix(c,vec3(.92,.24,.25),smoothstep(9.,12.,g));
  return mix(c,vec3(.50,.17,.36),smoothstep(12.,16.,g));
}
void main() {
  if(valid < .999 || (raised && relief<.35)) discard;
  vec3 color = slopeMode ? (raised ? vec3(.49,.56,.60) : gradeRamp(grade)) : ramp(height);
  float shade = clamp(.64+.62*light,.32,1.23);
  float interval = slopeMode ? 0.5 : 20.;
  float band = abs(fract(height / interval + 0.5)-0.5)*interval;
  float width = max(.01,fwidth(height));
  float line = (1.-smoothstep(.0,width*.82,band))*(1.-smoothstep(3.,8.,width));
  if (slopeMode && !raised) color=mix(color,vec3(.18,.26,.30),.19);
  color *= shade * (1.-(slopeMode ? (raised ? 0. : .24) : .14)*line);
  if (satellite && !slopeMode) {
    vec2 pixel=imageCentre+mat2(imageBasis.x,-imageBasis.y,imageBasis.y,imageBasis.x)*worldXZ;
    vec4 tex=texture2D(imagery,pixel/imageSize);
    // Face normals use the original survey height, independent of exaggeration.
    vec3 pos=vec3(worldXZ.x,height,worldXZ.y);
    vec3 normal=normalize(cross(dFdx(pos),dFdy(pos)));
    float roof=smoothstep(.28,.82,abs(normal.y));
    float sun=dot(normal,normalize(vec3(-.58,.76,-.32)));
    vec3 stone=mix(vec3(.72,.65,.54),vec3(.40,.44,.46),roof);
    vec3 soil=vec3(.61,.61,.52);
    // Broad vegetation tint only. Close-up shading comes from the height grid.
    float green=tex.a*smoothstep(.014,.08,tex.g-max(tex.r,tex.b));
    vec3 natural=mix(raised?stone:soil,raised?vec3(.34,.46,.23):vec3(.49,.56,.33),green);
    sun=mix(sun,light,.48);
    float amount=tex.a*photoMix*(raised?roof:1.);
    vec3 rgb=clamp((tex.rgb-.30)*1.10+.31,0.,1.);
    color=mix(natural*(.72+.38*sun),rgb*(.86+.18*light),amount);
  }
  if (side>0.) {
    color = mix(color*.45,vec3(.02,.065,.100),sqrt(side));
  }
  if (!raised && roadArea.z>0. && wall==0.) {
    vec2 uv = (worldXZ - roadArea.xy) / roadArea.z;
    if (min(uv.x,uv.y)>0. && max(uv.x,uv.y)<1.) {
      vec4 street=texture2D(roads,uv);
      color=mix(color,street.rgb,street.a*(slopeMode ? (street.r>.7 ? .32 : .8) : (satellite ? .52 : .93)));
    }
  }
  gl_FragColor = vec4(color,1.);
}`;

export function surface({ patch, samples }: Raster) {
  const { x, z, size } = bounds(patch);
  const { left, right, top, bottom, u, v, span } = rasterWindow(patch);
  const texture = new DataTexture(samples, right - left, bottom - top, RedFormat, FloatType);
  texture.needsUpdate = true;
  const ground = { value: texture };
  const material = new ShaderMaterial({
    uniforms: {
      raised: { value: patch.layer === 'dsm' },
      ground,
      satellite,
      imagery: photo,
      photoMix,
      imageCentre: { value: new Vector2(...centre) },
      imageBasis: { value: new Vector2(...basis) },
      imageSize: { value: new Vector2(atlas.width, atlas.height) },
      slopeMode: slopes,
      roads: streetMap,
      roadArea: streetArea,
      heights: { value: texture },
      scaleY: exaggeration,
      focusHeight: pivot,
      area: { value: new Vector4(x, z, size, span) },
      origin: { value: new Vector2(u, v) },
    },
    vertexShader,
    fragmentShader,
  });
  const mesh = new Mesh(full, material);
  mesh.frustumCulled = false; // the scheduler culls in world space before drawing
  mesh.visible = false;
  let low = Infinity,
    high = -Infinity;
  for (const h of samples) {
    if (h < -9000) continue;
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  return {
    mesh,
    texture,
    ground,
    samples,
    low,
    high,
    setDetail(fine: boolean) {
      mesh.geometry = fine ? full : preview;
    },
    dispose() {
      mesh.removeFromParent();
      material.dispose();
      texture.dispose();
    },
  };
}
