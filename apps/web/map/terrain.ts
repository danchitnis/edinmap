import { streetCover, streetBounds } from './city/streetCover.ts';
import { lighting, lightShader } from './light.ts';
import { city } from '#city/index.ts';
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Mesh,
  RedFormat,
  TextureLoader,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type CanvasTexture,
} from 'three';
import { hydro, hydroShader } from './water.ts';
import { gradePatch, type Grades } from '#city/grades.ts';
import { visibility, fogShader, viewMaterial, phoneDepth } from './city/visibility.ts';
import { tunnelMask } from '#city/oldTown.ts';
import { openingView } from '#city/view.ts';
import { atlas, basis, centre } from './imagery.ts';
import { planShader, surfaceUniforms } from './city/surfaces.ts';
import { mosaicShader, mosaicUniforms } from './vhr.ts';
import { bounds, rasterWindow, type Raster } from '#city/grid.ts';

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
export const natural = { value: false };
export const satellite = { value: false };
export const photoMix = { value: 1 };
export const slopes = { value: true };
export const walking = { value: false };
function byteMap(w: number, h: number) {
  const value = new DataTexture(new Uint8Array(w * h), w, h, RedFormat);
  value.needsUpdate = true;
  return { value };
}
export const cityMask = byteMap(city.grid.cols, city.grid.rows);
const overview = { value: null as Texture | null };
const overviewReady = { value: false };
export function loadOverview(refresh: () => void) {
  if (overview.value) return;
  overview.value = new TextureLoader().load('/city-overview.webp', (texture) => {
    texture.flipY = false;
    texture.anisotropy = 4;
    overviewReady.value = true;
    refresh();
  });
}
export const landCover = byteMap(1875, 1875);
export const landOrigin = { value: new Vector2() };
export const pivot = { value: 0 };

const vertexShader = `
${hydroShader}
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
  bool outer = xz.x<${city.grid.west + 0.1} || xz.x>${city.east - 0.1} || xz.y<${city.grid.north + 0.1} || xz.y>${city.south - 0.1};
  wall = -position.y;
  side = outer ? wall : 0.0;
  // Separate the two datums. Buildings and vegetation retain their measured height.
  float y = focusHeight + (terrain - focusHeight)*scaleY + relief;
  if(!raised && waterClass(xz)>.56) y=focusHeight*(1.-scaleY);
  float base = outer ? min(y-20.,-400.0) : y - (spacing*3.0+20.0)*scaleY;
  y = mix(y,base,wall);
  gl_Position = projectionMatrix * viewMatrix * vec4(xz.x,y,xz.y,1.0);
}`;

const fragmentShader = `
${mosaicShader}
${planShader}
${hydroShader}
uniform bool satellite;
uniform bool cityMode;
uniform bool walking;
${lightShader}
${fogShader}
uniform sampler2D cityMask;
uniform sampler2D overview;
uniform bool overviewReady;
uniform sampler2D streetCover;
uniform vec3 streetBounds;
uniform sampler2D landCover;
uniform vec2 landOrigin;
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
// The survey supplies lighting, independently of the detailed street plan.
vec4 groundColour(vec2 uv, float grass, bool detailed) {
  float sampleValue=floor(texture2D(landCover,uv).r*255.+.5);
  float cover=mod(sampleValue,8.);
  vec3 colour=mix(vec3(.627,.592,.535),vec3(.47,.57,.29),grass);
  if(!detailed){
    if(cover==1.)colour=vec3(.45,.56,.30);
    if(cover==2.)colour=vec3(.22,.4,.5);
    if(cover==3.||cover==5.)colour=vec3(.33,.35,.37);
    if(cover==4.)colour=vec3(.72,.666,.576);
  }
  return vec4(colour,floor(sampleValue/8.));
}
float gritNoise(vec2 cell) {
  // Integer mixing avoids periodic bands on flat roads and jitter while moving.
  uvec2 p=uvec2(ivec2(floor(cell)));
  uint h=p.x*1597334677u ^ p.y*3812015801u;
  h=(h^(h>>16u))*2246822519u;
  return float(h^(h>>13u))/4294967296.-.5;
}
float mottling(vec2 p) {
  vec2 f=smoothstep(vec2(0.),vec2(1.),fract(p));
  vec2 d=vec2(1.,0.);
  return mix(mix(gritNoise(p),gritNoise(p+d),f.x),
             mix(gritNoise(p+d.yx),gritNoise(p+1.),f.x),f.y);
}
void main() {
  float turfWeight=0.;
  float water=waterClass(worldXZ);
  if(water>.56 || (raised && water>.27))discard;
  if(!raised && (walking||cityMode) && streetBounds.z>0.){
    vec2 tex=(worldXZ-streetBounds.xy)/streetBounds.z;
    if(all(greaterThanEqual(tex,vec2(0.))) && all(lessThan(tex,vec2(1.))) && texture2D(streetCover,tex).a>.96) discard;
  }
  vec2 cityUV=(worldXZ-vec2(${city.grid.west}.,${city.grid.north}.))/vec2(${city.grid.span * city.grid.cols}.,${city.grid.span * city.grid.rows}.);
  bool local=texture2D(cityMask,cityUV).r>.5;
  if(raised && local)discard;
  if(!raised && worldXZ.x>3130. && worldXZ.x<3510. && worldXZ.y> -1570. && worldXZ.y< -850.){
    ${tunnelMask}
  }
  if(valid < .999 || (raised && relief<.35)) discard;
  vec3 color = slopeMode ? (raised ? vec3(.49,.56,.60) : gradeRamp(grade)) : ramp(height);
  float shade = clamp(.64+.62*light,.32,1.23);
  float interval = slopeMode ? 0.5 : 20.;
  float band = abs(fract(height / interval + 0.5)-0.5)*interval;
  float width = max(.01,fwidth(height));
  float line = (1.-smoothstep(.0,width*.82,band))*(1.-smoothstep(3.,8.,width));
  if (slopeMode && !raised) color=mix(color,vec3(.18,.26,.30),.19);
  color *= shade * (1.-(slopeMode ? (raised ? 0. : .24) : .14)*line);
  if (satellite && !slopeMode && !walking) {
    vec2 pixel=imageCentre+mat2(imageBasis.x,-imageBasis.y,imageBasis.y,imageBasis.x)*worldXZ;
    vec4 tex=texture2D(imagery,pixel/imageSize);
    // Face normals use the original survey height, independent of exaggeration.
    vec3 pos=vec3(worldXZ.x,height,worldXZ.y);
    vec3 normal=normalize(cross(dFdx(pos),dFdy(pos)));
    float roof=smoothstep(.28,.82,abs(normal.y));
    float sun=dot(normal,normalize(vec3(-.58,.76,-.32)));
    vec3 stone=mix(vec3(.72,.65,.54),vec3(.40,.44,.46),roof);
    vec3 soil=vec3(.61,.61,.52);
    vec4 fine=detailAt(worldXZ);
    float green=mix(tex.a*greenery(tex.rgb),greenery(fine.rgb),fine.a);
    vec3 natural=mix(raised?stone:soil,raised?vec3(.34,.46,.23):vec3(.49,.56,.33),green);
    sun=mix(sun,light,.48);
    float amount=tex.a*photoMix*(raised?roof:1.);
    vec3 rgb=clamp((tex.rgb-.30)*1.10+.31,0.,1.);
    color=mix(natural*(.72+.38*sun),rgb*(.86+.18*light),amount);
    // Keep the detailed map visible through the last aerial zoom step. Never
    // project rooftops down the vertical sides of a raised LiDAR surface.
    color=mix(color,fine.rgb*(.94+.12*light),fine.a*(raised?roof:1.));
  }
  // Keep survey relief, but colour both datums from the same map outside
  // the detailed meshes. Fade the local cover before its three-cell edge.
  float overviewMix=0.;
  if (cityMode && !walking) {
    color=raised?vec3(.35,.39,.44):vec3(.48,.54,.36);
    if(overviewReady && side==0.){
      vec2 edge=abs((worldXZ-landOrigin)/1875.-.5);
      overviewMix=local?smoothstep(.46,.5,max(edge.x,edge.y)):1.;
      vec3 distant=texture2D(overview,cityUV).rgb;
      color=distant*(dynamicLight?1.:.84+.23*light);
      turfWeight=smoothstep(.035,.085,distant.g-distant.r);
    }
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
  // At telephoto magnification the skirts between terrain tiles can cover
  // several pixels. Carry the ground material over those interior seams.
  if(!raised && overviewMix<1. && (((walking || cityMode) && side==0.) || (satellite && planArea.z>0. && wall==0.))){
    vec2 edge=abs((worldXZ-planArea.xy)/max(planArea.z,1.)-.5);
    float inside=1.-smoothstep(.405,.5,max(edge.x,edge.y));
    float dist=length(cameraPosition.xz-worldXZ);
    float blend=(walking || cityMode)?1.:inside*(1.-smoothstep(285.,620.,dist));
    bool detailed=inside>.0 && planArea.z>0.;
    vec4 fine=(cityMode && !walking)?vec4(0.):detailAt(worldXZ);
    // Satellite colour supplies a ground class and a small tonal shift only.
    // Avoid reproducing bright roofs or sky reflections across the pavement.
    float grass=smoothstep(.45,.7,greenery(fine.rgb))*fine.a;
    vec2 samplePos=worldXZ-landOrigin-.5;
    vec2 f=fract(samplePos);
    vec2 uv=(floor(samplePos)+.5)/1875.;
    vec2 du=vec2(1./1875.,0.);
    vec4 surface=mix(mix(groundColour(uv,grass,detailed),groundColour(uv+du,grass,detailed),f.x),
        mix(groundColour(uv+du.yx,grass,detailed),groundColour(uv+du+du.yx,grass,detailed),f.x),f.y);
    // The local cover atlas only spans three cells. Do not stretch its
    // edge texels into stripes across the countryside on a long view.
    if(walking || (cityMode && !overviewReady)){
      float edgeDistance=max(abs(uv.x-.5),abs(uv.y-.5));
      surface=mix(surface,vec4(.48,.54,.36,0.),smoothstep(.46,.5,edgeDistance));
    }
    vec4 mapped=streetPlan(worldXZ);
    vec3 material=mix(surface.rgb,mapped.rgb,mapped.a);
    float footprint=max(length(dFdx(worldXZ)),length(dFdy(worldXZ)));
    float luma=dot(fine.rgb,vec3(.299,.587,.114));
    float vegetation=smoothstep(.035,.085,material.g-material.r);
    float wet=smoothstep(.05,.1,material.b-material.g);
    float warm=material.r-material.g;
    float stone=smoothstep(.038,.058,warm)*(1.-smoothstep(.07,.09,warm));
    float slab=smoothstep(.014,.03,warm)*(1.-smoothstep(.041,.055,warm));
    float asphalt=1.-smoothstep(.36,.49,material.r);
    // Staggered paving flags and smaller granite setts. Filter the joints
    // by projected footprint to avoid flicker at grazing angles.
    vec2 p=mat2(.968,.251,-.251,.968)*worldXZ;
    vec2 grid=p*mix(vec2(1.4,2.15),vec2(4.6,7.2),stone);
    grid.x+=mod(floor(grid.y),2.)*.5;
    vec2 cell=fract(grid);
    float seam=min(min(cell.x,1.-cell.x),min(cell.y,1.-cell.y));
    float joint=mix(.022,.058,stone);
    float aa=clamp(footprint*mix(1.2,3.,stone),.006,.32);
    float mortar=1.-smoothstep(joint-aa,joint+aa,seam);
    float wear=gritNoise(grid);
    float tile=mix(slab,1.,stone)*(1.-smoothstep(.15,.56,footprint*(1.+stone*2.)));
    material*=1.+tile*((.09+.18*stone)*wear-.32*mortar+.04*smoothstep(.76,.96,cell.y));
    float grain=mottling(worldXZ*53.);
    float fleck=mottling(worldXZ*9.);
    float stain=mottling(worldXZ*.63);
    float turf=mottling(p*vec2(22.,6.));
    float grit=.23*grain*(1.-smoothstep(.016,.045,footprint))
        +(.078+.21*vegetation)*fleck*(1.-smoothstep(.06,.22,footprint))
        +(.045+.12*vegetation+.065*asphalt)*stain;
    float blade=.29*turf*(1.-smoothstep(.03,.15,footprint));
    material+=vegetation*(vec3(.5,.62,.16)*(.24*stain+blade)+vec3(.08,.06,-.04)*fleck);
    material+=fine.a*clamp(luma-.4,-.18,.18)*(.16+.18*vegetation);
    if(!dynamicLight)material*=1.-vec3(.064,.06,.05)*surface.a;
    turfWeight=mix(vegetation,turfWeight,overviewMix);
    vec3 ground=material*((dynamicLight?1.:.84+.23*light)+grit*(1.-wet));

    color=mix(color,ground,blend*(1.-overviewMix));
  }
  if(water>.27 && wall==0.)color=waterColour(worldXZ,length(cameraPosition.xz-worldXZ));
  if(dynamicLight){
    vec3 p=vec3(worldXZ.x,height,worldXZ.y);
    vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
    color=illuminate(p,normal,color,100.,turfWeight);
  }
  if(walking)color=walkFog(color,length(cameraPosition.xz-worldXZ));
  ${phoneDepth}
  gl_FragColor = vec4(color,1.);
}`;

export function surface({ patch, samples }: Raster) {
  const { x, z, size } = bounds(patch);
  const { left, right, top, bottom, u, v, span } = rasterWindow(patch);
  const texture = new DataTexture(samples, right - left, bottom - top, RedFormat, FloatType);
  texture.needsUpdate = true;
  const ground = { value: texture };
  const heights = { value: texture };
  let corrected: DataTexture | undefined;
  let revision = 0;
  let display = samples;
  const material = viewMaterial({
    uniforms: {
      ...lighting,
      ...mosaicUniforms,
      ...surfaceUniforms,
      raised: { value: patch.layer === 'dsm' },
      ground,
      walking,
      visibility,
      cityMask,
      overview,
      overviewReady,
      streetCover,
      streetBounds,
      hydro,
      landCover,
      landOrigin,
      satellite,
      cityMode: natural,
      imagery: photo,
      photoMix,
      imageCentre: { value: new Vector2(...centre) },
      imageBasis: { value: new Vector2(...basis) },
      imageSize: { value: new Vector2(atlas.width, atlas.height) },
      slopeMode: slopes,
      roads: streetMap,
      roadArea: streetArea,
      heights,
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
    get display() {
      return display;
    },
    setGrades(grades: { cells: Grades; revision: number }) {
      if (revision === grades.revision || patch.layer !== 'dtm') return;
      revision = grades.revision;
      corrected?.dispose();
      display = gradePatch({ patch, samples }, grades.cells);
      corrected =
        display === samples
          ? undefined
          : new DataTexture(display, right - left, bottom - top, RedFormat, FloatType);
      if (corrected) corrected.needsUpdate = true;
      heights.value = corrected ?? texture;
    },
    setDetail(fine: boolean) {
      mesh.geometry = fine ? full : preview;
    },
    dispose() {
      mesh.removeFromParent();
      material.dispose();
      corrected?.dispose();
      texture.dispose();
    },
  };
}
