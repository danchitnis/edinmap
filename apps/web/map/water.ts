import { lighting, lightShader } from './light.ts';
import { city } from '#city/index.ts';
import { DataTexture, LinearFilter, Mesh, PlaneGeometry, RedFormat, type Scene } from 'three';
import { fogShader, visibility, viewMaterial, phoneDepth } from './city/visibility.ts';

export async function networkFile(name: 'water' | 'tracks') {
  const response = await fetch(city.webPath + name + '.dat');
  if (!response.ok || !response.body) throw Error(name + ' unavailable');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
}

const width = (city.east - city.grid.west) / 4,
  height = (city.south - city.top) / 4;
export const hydro = { value: new DataTexture(new Uint8Array(1), 1, 1, RedFormat) };
hydro.value.needsUpdate = true;
export const hydroShader = `
uniform sampler2D hydro;
float waterClass(vec2 p){
  return texture2D(hydro,(p+vec2(${-city.grid.west}.,${-city.top}.))/vec2(${width * 4}.,${height * 4}.)).r;
}
vec3 waterColour(vec2 p, float dist){
  vec2 wave=mat2(.8,.6,-.6,.8)*p;
  float light=sin(wave.y*.52+sin(wave.x*.18))*cos(wave.x*.14+wave.y*.7);
  float sheen=sin(wave.y*3.+cos(wave.x*.8))*cos(wave.y*2.5+wave.x*.35);
  vec3 blue=mix(vec3(.105,.335,.425),vec3(.285,.514,.605),smoothstep(0.,4500.,dist));
  float swell=sin(wave.y*.093+sin(wave.x*.031))*cos(wave.x*.054+wave.y*.14);
  blue+=.018*swell*(1.-smoothstep(750.,2200.,dist));
  return blue+.04*light*(1.-smoothstep(80.,600.,dist))+.055*sheen*(1.-smoothstep(15.,120.,dist));
}`;

export function waterSample(x: number, z: number) {
  const col = Math.floor((x - city.grid.west) / 4),
    row = Math.floor((z - city.top) / 4);
  if (col < 0 || col >= width || row < 0 || row >= height) return 0;
  return hydro.value.image.data?.[row * width + col] ?? 0;
}

export function offshore(x: number, z: number) {
  return waterSample(x, z) >= 208;
}
export async function addWater(
  scene: Scene,
  refresh: () => void,
  exaggeration: { value: number },
  pivot: { value: number },
  walking: { value: boolean },
) {
  const data = new Uint8Array(await (await networkFile('water')).arrayBuffer());
  if (data.length !== width * height) throw Error('Invalid water mask');
  hydro.value.dispose();
  hydro.value = new DataTexture(data, width, height, RedFormat);
  hydro.value.minFilter = hydro.value.magFilter = LinearFilter;
  hydro.value.needsUpdate = true;

  // A continuous sea datum even over survey voids. Only the northern
  // landings lie outside the terrain, so only that strip needs subdivisions.
  const material = viewMaterial({
    uniforms: { ...lighting, hydro, scaleY: exaggeration, focus: pivot, walking, visibility },
    vertexShader: `
    ${hydroShader}
    uniform float scaleY,focus;
    varying vec2 p;
    varying float bank;
    void main(){
      p=position.xz;
      float m=texelFetch(hydro,clamp(ivec2((p+vec2(${-city.grid.west}.,${-city.top}.))/4.),ivec2(0),textureSize(hydro,0)-1),0).r*255.;
      bank=p.y < ${city.grid.north}. && m<64. ? m : 0.;
      gl_Position=projectionMatrix*viewMatrix*vec4(p.x,focus+(bank-focus)*scaleY,p.y,1.);
    }`,
    fragmentShader: `
    ${hydroShader}
    ${lightShader}
    ${fogShader}
    varying vec2 p;
    varying float bank;
    uniform bool walking;
    void main(){
      float wet=waterClass(p);
      bool sea=wet>.56;
      if(!sea && p.y>=${city.grid.north}.)discard;
      float d=length(p-cameraPosition.xz);
      vec3 c=sea?waterColour(p,d):mix(vec3(.47,.52,.36),vec3(.33,.44,.27),bank/52.);
      if(sea){
        float coast=1.-smoothstep(.80,1.,wet);
        c+=vec3(.062,.105,.078)*coast;
        vec2 q=p*.01;
        c+=.016*sin(q.x*.6+sin(q.y*.51))*cos(q.y*.8+q.x*.18);
      }else{
        vec3 normal=normalize(cross(dFdx(vec3(p.x,bank,p.y)),dFdy(vec3(p.x,bank,p.y))));
        c*=.62+.46*max(0.,dot(normal,normalize(vec3(-.65,.7,-.35))));
      }
      if(dynamicLight){
        vec3 pos=vec3(p.x,bank,p.y);
        c=illuminate(pos,vec3(0.,1.,0.),c,101.,0.);
        if(sea)c=mix(c,skyTone(reflect(normalize(pos-cameraPosition),vec3(0.,1.,0.))),.32);
      }
      if(walking)c=walkFog(c,d);
      ${phoneDepth}
      gl_FragColor=vec4(c,1.);
    }`,
  });
  function patch(w: number, h: number, x: number, z: number, n = 1, m = 1) {
    const geometry = new PlaneGeometry(w, h, n, m).rotateX(-Math.PI / 2).translate(x, 0, z);
    const obj = new Mesh(geometry, material);
    obj.frustumCulled = false;
    scene.add(obj);
  }
  for (const [w, h, x, z, n, m] of city.waterPatches) patch(w, h, x, z, n, m);
  refresh();
}
