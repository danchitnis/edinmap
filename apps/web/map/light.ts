import { floodShader, floodUniforms } from './floodlights.ts';
import { fogTint } from './city/visibility.ts';
import {
  BufferAttribute,
  BufferGeometry,
  DepthTexture,
  DoubleSide,
  Matrix4,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';
import { skyAt } from '../../../shared/daylight.ts';

const target = new WebGLRenderTarget(1024, 1024, {
  depthTexture: new DepthTexture(1024, 1024),
  minFilter: NearestFilter,
  magFilter: NearestFilter,
});
const heads = Array.from({ length: 64 }, () => new Vector4());
const uniforms = {
  ...floodUniforms,
  solar: { value: new Vector4() },
  lunar: { value: new Vector4() },
  night: { value: new Vector4() },
  quality: { value: new Vector4() },
  effects: { value: new Vector4() },
  lamps: { value: heads },
  shadeMatrix: { value: new Matrix4() },
  sunDepth: { value: target.depthTexture },
  shadowsEnabled: { value: false },
  exposure: { value: 1 },
  dynamicLight: { value: false },
};
export const lighting = uniforms;

const canopy = `
uniform vec4 quality;
float hash2(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float leafNoise(vec3 p){
 vec3 cell=floor(p);
 return hash2(cell.xz+cell.y*vec2(7.23,2.65));
}
bool canopy(vec3 p){
 return quality.x>.5&&leafNoise(p*3.5)+.58*leafNoise(p*12.)+.28*leafNoise(p*1.4)<.55+.055*quality.x;
}`;
const atmosphere = `
${canopy}
uniform bool dynamicLight;uniform float exposure;
uniform vec4 solar,lunar,night,effects;
float daylight(){return smoothstep(-.13,.1,solar.y);}
float moonStrength(){return smoothstep(0.,.22,lunar.y)*lunar.w*lunar.w*(1.-daylight());}
vec3 skyTone(vec3 dir){
 float h=max(0.,dir.y);
 float glow=pow(max(0.,dot(solar.xyz,dir)),7.);
 float dusk=(1.-smoothstep(.01,.26,abs(solar.y)))*smoothstep(-.22,-.044,solar.y);
 vec3 low=mix(vec3(.073,.105,.18),vec3(.8,.891,.97),daylight());
 vec3 high=mix(vec3(.011,.021,.062),vec3(.146,.425,.76),daylight());
 vec3 c=mix(low,high,pow(clamp(h,0.,1.),.52));
 c=mix(c,vec3(.99,.39,.175)+vec3(.15,.29,.19)*glow,dusk*(.48+.5*glow)*exp(-h*4.));
 return c+glow*dusk*vec3(.18,.09,.035)+.084*moonStrength();
}`;

export const lightShader = `
${atmosphere}
#ifdef LANDMARKS
${floodShader}
#endif
uniform vec4 lamps[64];
uniform sampler2D sunDepth;
uniform mat4 shadeMatrix;
uniform bool shadowsEnabled;
float room=0.,pane=0.;
void windowLight(float seed){
  pane=1.;
  room=smoothstep(seed-.024,seed+.024,night.x)*solar.w*(.48+.67*fract(seed*43.));
}
float shadeAt(vec3 pos,vec3 n){
 if(!shadowsEnabled)return 1.;
 vec3 q=(shadeMatrix*vec4(pos+.09*n,1.)).xyz*.5+.5;
 if(any(lessThanEqual(q,vec3(0.)))||any(greaterThanEqual(q,vec3(1.))))return 1.;
 float light=0.;
 vec2 stepUV=1./vec2(textureSize(sunDepth,0));
 int radius=effects.z<2.?0:1;
 for(int i=-radius;i<=radius;i++)for(int j=-radius;j<=radius;j++){
   light+=step(q.z-.00019,texture2D(sunDepth,q.xy+vec2(i,j)*stepUV).r);
 }
 return mix(light/(radius==0?1.:9.),1.,smoothstep(.38,.49,max(abs(q.x-.5),abs(q.y-.5))));
}
bool gilded(vec3 p,vec3 c){
 vec3 rgb=floor(c*255.+.5);
 if(all(equal(rgb,vec3(232,183,82))))return distance(p.xz,vec2(2470.8,-1156.6))<12.;
 if(all(equal(rgb,vec3(177,145,72))))return distance(p.xz,vec2(3225.,-1642.))<32.||distance(p.xz,vec2(2092.,-1325.))<60.;
 if(all(equal(rgb,vec3(227,185,91))))return distance(p.xz,vec2(4388.9,-1415.))<65.||distance(p.xz,vec2(3272.,-1110.))<40.;
 return false;
}
vec3 brdf(vec3 n,vec3 v,vec3 l,vec3 base,float rough,bool metal,float leaf){
 float nl=dot(n,l);
 float scatter=leaf*(.27*max(0.,-nl)+.14*pow(max(0.,dot(v,-l)),3.));
 vec3 diffuse=base*(max(0.,nl)+scatter)*(metal?.16:1.);
 if(effects.x<.5||nl<=0.)return diffuse;
 vec3 halfVector=normalize(v+l);
 float nh=max(0.,dot(n,halfVector)),nv=max(.001,dot(n,v));
 float a2=rough*rough*rough*rough,k=(rough+1.)*(rough+1.)*.125;
 float fresnel=.04+.96*pow(1.-clamp(dot(v,halfVector),0.,1.),5.);
 float denom=nh*nh*(a2-1.)+1.;
 float spec=min(.23,a2*fresnel*nl/(12.56637*denom*denom*mix(nl,1.,k)*mix(nv,1.,k)));
 return diffuse+(metal?base*spec*9.:vec3(spec));
}
vec3 illuminate(vec3 p,vec3 n,vec3 base,float style,float leaf){
 if(!dynamicLight)return base*(.69+.4*max(0.,dot(n,normalize(vec3(-.68,.73,.52))))+.11*n.y);
 vec3 v=normalize(cameraPosition-p);
 float d=distance(cameraPosition,p);
 if(dot(n,v)<0.)n=-n;
 bool metal=style==0.&&gilded(p,base);
 float rough=style==-5.?.54:style==-13.||style==-12.?.98:style==-2.||style==-4.?.64:.87;
 if(metal)rough=.285;
 if(pane>0.)rough=.16;
 float micro=(hash2(floor(p.xz*37.+p.y*43.))-.5)*(1.-smoothstep(4.,31.,d));
 if(pane==0.)base*=1.+micro*quality.w*(leaf>.5?.093:.042);
 vec3 albedo=base*base;
 vec3 sky=mix(vec3(.009,.014,.029)+moonStrength()*vec3(.025,.036,.058),vec3(.369,.452,.585),daylight());
 vec3 c=albedo*(sky*(.77+.23*n.y)+effects.y*daylight()*vec3(.028,.02,.013)*(1.-n.y));
 vec3 l=solar.y>0.?solar.xyz:lunar.xyz;
 vec3 beam=solar.y>0.?mix(vec3(1.45,.46,.105),vec3(.93,.853,.72),smoothstep(0.,.34,solar.y))*smoothstep(0.,.062,solar.y):vec3(.061,.091,.16)*moonStrength();
 c+=brdf(n,v,l,albedo,rough,metal,leaf)*beam*shadeAt(p,n);
 float fresnel=pow(1.-clamp(dot(n,v),0.,1.),5.);
 if(effects.x>0.&&(pane>0.||metal)){
   vec3 reflection=skyTone(reflect(-v,n));
   c=mix(c,reflection*reflection*(metal?albedo:vec3(1.)),(metal?.48:pane*(.2+.64*fresnel))*(.7+.1*effects.x));
 }
 if(d<night.w&&night.z>0.){
  for(int i=0;i<int(night.z);i++){
   vec4 source=lamps[i*2];
   vec3 delta=source.xyz-p;
   float r2=dot(delta,delta);
   if(r2>225.)continue;
   float r=sqrt(r2);
   vec3 direction=delta/max(.01,r);
   int bin=int(floor((atan(-delta.z,-delta.x)+6.2831853)*2.546479))%16;
   uint mask=uint(lamps[i*2+1][bin/4]);
   float stopAt=float((mask>>uint(6*(bin%4)))&63u)*.25;
   float power=solar.w*source.w*(1.-smoothstep(stopAt+.2,stopAt+.82,length(delta.xz)))*(1.-smoothstep(8.,15.,r));
   c+=vec3(1.,.643,.329)*power*(46.*(.27+.73*max(0.,direction.y))/(2.+r2))*brdf(n,v,direction,albedo,rough,metal,leaf);
  }
 }
 #ifdef LANDMARKS
 if(style!=-1.)c+=albedo*architecturalLight(LANDMARKS,n,room);
 #endif
 c+=vec3(1.16,.58,.19)*room*(1.-.72*fresnel);
 c=max(vec3(0.),c*exposure);
 return sqrt(c*(1.+.31*c)/(1.+.47*c));
}`;

function skyMesh() {
  const mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      depthWrite: false,
      uniforms,
      vertexShader: `varying vec3 ray;
  void main(){
   ray=transpose(mat3(viewMatrix))*vec3((position.x+projectionMatrix[2].x)/projectionMatrix[0].x,(position.y+projectionMatrix[2].y)/projectionMatrix[1].y,-1.);
   gl_Position=vec4(position.xy,1.,1.);
  }`,
      fragmentShader: `${atmosphere}
  varying vec3 ray;
  void main(){
    vec3 dir=normalize(ray),s=solar.xyz,m=lunar.xyz;
    float r=distance(dir,s);
    vec3 warm=mix(vec3(1.,.49,.17),vec3(1.,.98,.86),smoothstep(0.,.23,s.y));
    vec3 c=skyTone(dir)+warm*smoothstep(-.01,.01,s.y)*(.65*(1.-smoothstep(.004,.006,r))+.32*exp(-r*14.)+.16*exp(-r*3.));
    float darkness=(1.-smoothstep(-.22,-.055,s.y))*smoothstep(.01,.3,dir.y);
    if(darkness>0.&&quality.y>0.){
     vec3 pole=normalize(vec3(.010,.828,-.56));
     vec3 x=normalize(cross(pole,vec3(0.,1.,0.))),y=cross(pole,x);
     vec2 a=vec2(dot(dir,x),dot(dir,y));
     float u=cos(night.y),v=sin(night.y);
     vec2 p=mat2(u,v,-v,u)*a/(1.+dot(dir,pole))*184.;
     c+=vec3(.78,.88,1.)*(1.-smoothstep(.012,.19,length(fract(p)-.5)))*darkness*smoothstep(.986-.024*quality.y,.999,hash2(floor(p)))*(.83-.43*moonStrength());
    }
    vec3 q=(dir-m)/.00465;
    float ring=dot(q,q);
    if(ring<1.&&m.y>0.){
     vec3 n=q-m*sqrt(1.-ring);
     float phase=1.-2.*lunar.w;
     vec3 sunward=normalize(s-dot(m,s)*m)*sqrt(max(0.,1.-phase*phase))+phase*m;
     float lit=smoothstep(-.03,.04,dot(n,sunward));
     c=mix(c,vec3(.96,.949,.862)*lit+.029,(1.-smoothstep(.88,1.,ring))*(1.-.72*daylight()));
    }
    gl_FragColor=vec4(c+vec3(.14,.17,.23)*moonStrength()*exp(-distance(dir,m)*33.),1.);
  }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 999;
  return mesh;
}

type Head = { position: Vector3; mask: Vector4 };
async function lampIndex() {
  const response = await fetch('/lamps.bin');
  if (!response.ok || !response.body) throw Error('Lamp export unavailable');
  const bytes = new DataView(
    await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
  const index = new Map<number, Head[]>();
  if (bytes.byteLength % 24) throw Error('Invalid lamp export');
  for (let i = 0; i < bytes.byteLength; i += 24) {
    const position = new Vector3(
      bytes.getFloat32(i, true),
      bytes.getFloat32(i + 4, true),
      bytes.getFloat32(i + 8, true),
    );
    const word = (j: number) => bytes.getUint16(j, true) + 65536 * bytes.getUint8(j + 2);
    const mask = new Vector4(word(i + 12), word(i + 15), word(i + 18), word(i + 21));
    const key = Math.floor(position.x / 128) * 1024 + Math.floor(position.z / 128);
    if (!index.has(key)) index.set(key, []);
    index.get(key)!.push({ position, mask });
  }
  return index;
}

export function cityLight(scene: Scene, renderer: WebGLRenderer, refresh: () => void) {
  const sky = skyMesh();
  const depth = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { quality: uniforms.quality },
    vertexShader: `attribute vec3 params;flat varying float style;varying vec3 world;
   void main(){style=ceil(params.z);world=position;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
    fragmentShader: `${canopy}
    flat varying float style;varying vec3 world;
    void main(){if(style==-1.&&canopy(world))discard;gl_FragColor=vec4(1.);}`,
  });
  const shadowScene = new Scene();
  shadowScene.overrideMaterial = depth;
  const lightCamera = new OrthographicCamera(-175, 175, 175, -175, 1, 1200);
  const previousOrigin = new Vector3(Infinity),
    previousDir = new Vector3();
  let previousKey = '';
  const points = new BufferGeometry();
  const coords = new BufferAttribute(new Float32Array(32 * 3), 3);
  points.setAttribute('position', coords);
  const sprites = new Points(
    points,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { solar: uniforms.solar },
      vertexShader: `void main(){
    vec4 p=viewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*p;
    gl_PointSize=clamp(880.*projectionMatrix[1].y/max(.1,-p.z),3.,120.);
  }`,
      fragmentShader: `uniform vec4 solar;void main(){
   float t=distance(gl_PointCoord,vec2(.5));
   gl_FragColor=vec4(1.,.82,.52,solar.w*(1.-smoothstep(.02,.49,t))*(.15+.85*(1.-smoothstep(.04,.13,t))));
  }`,
    }),
  );
  sprites.frustumCulled = false;
  scene.add(sky, sprites);
  let index: Map<number, Head[]> | undefined;
  void lampIndex()
    .then((value) => {
      index = value;
      refresh();
    })
    .catch(() => {
      console.warn('Lamp export unavailable');
    });
  let previous = performance.now();
  function update(
    camera: PerspectiveCamera,
    origin: Vector3,
    utc: number,
    active: boolean,
    levels: number[],
    freeze: boolean,
  ) {
    const state = skyAt(utc);
    const { sun, moon, phase, lamps, homes, theta } = state;
    const day = active ? Math.min(1, Math.max(0, (sun.y + 0.13) / 0.23)) : 1;
    fogTint.value = [0.073 + 0.677 * day, 0.105 + 0.705 * day, 0.18 + 0.66 * day];
    uniforms.dynamicLight.value = sky.visible = active;
    uniforms.solar.value.set(sun.x, sun.y, sun.z, lamps);
    uniforms.lunar.value.set(moon.x, moon.y, moon.z, phase);
    uniforms.quality.value.set(levels[5]!, levels[6]!, levels[7]!, levels[2]!);
    uniforms.effects.value.set(levels[3]!, levels[8]!, levels[4]!, state.eventDate);
    const close: { light: Head; d: number }[] = [];
    if (active && index && lamps && levels[7]) {
      const forward = camera.getWorldDirection(new Vector3());
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const key = (Math.floor(origin.x / 128) + i) * 1024 + Math.floor(origin.z / 128) + j;
          for (const light of index.get(key) ?? []) {
            const delta = light.position.clone().sub(origin),
              d = delta.length();
            if (d < 240 && (origin !== camera.position || delta.dot(forward) > -18))
              close.push({ light, d });
          }
        }
    }
    close.sort((a, b) => a.d - b.d);
    const count = Math.min(close.length, [0, 8, 20, 32][levels[7]!]!);
    const limit = close[count]?.d ?? 240;
    for (let i = 0; i < count; i++) {
      const {
        light: { position: p, mask },
        d,
      } = close[i]!;
      heads[2 * i]!.set(p.x, p.y, p.z, Math.min(1, (limit - d) / 15));
      heads[2 * i + 1]!.copy(mask);
      coords.setXYZ(i, p.x, p.y, p.z);
    }
    coords.needsUpdate = true;
    points.setDrawRange(0, count);
    sprites.visible = count > 0;
    const now = performance.now();
    const gain = 1 + lamps * (0.28 - 0.57 * Math.max(0, 1 - (close[0]?.d ?? 24) / 24));
    if (!freeze)
      uniforms.exposure.value +=
        (gain - uniforms.exposure.value) * (1 - Math.exp(-0.0025 * (now - previous)));
    previous = now;
    uniforms.night.value.set(homes, theta, count, limit + 16 + camera.position.distanceTo(origin));
    const direction = sun.y > 0 ? sun : moon;
    uniforms.shadowsEnabled.value =
      active && levels[4]! > 0 && direction.y > 0 && (sun.y > 0 || phase > 0.08);
    if (!uniforms.shadowsEnabled.value) return false;
    const casters: Mesh[] = [];
    scene.traverseVisible((obj) => {
      if (!(obj instanceof Mesh)) return;
      const mesh = obj as Mesh;
      if (Object.hasOwn(mesh.geometry.attributes, 'params')) casters.push(mesh);
    });
    const key = casters.map((m) => m.geometry.id).join('/') + '-' + levels[4] + '-' + levels[5];
    if (
      previousKey === key &&
      previousDir.distanceToSquared(direction) < 0.00000025 &&
      previousOrigin.distanceTo(origin) < 28
    )
      return false;
    previousDir.copy(direction);
    previousOrigin.copy(origin);
    previousKey = key;
    const size = [0, 512, 1024, 2048][levels[4]!]!;
    target.setSize(size, size);
    lightCamera.position.copy(origin).addScaledVector(direction, 600);
    lightCamera.lookAt(origin);
    lightCamera.updateMatrixWorld();
    uniforms.shadeMatrix.value.multiplyMatrices(
      lightCamera.projectionMatrix,
      lightCamera.matrixWorldInverse,
    );
    shadowScene.clear();
    for (const obj of casters) shadowScene.add(new Mesh(obj.geometry, depth));
    return true;
  }
  function shadows() {
    renderer.setRenderTarget(target);
    renderer.render(shadowScene, lightCamera);
    renderer.setRenderTarget(null);
  }
  return { update, shadows };
}
