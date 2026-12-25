struct Opening { centerAxis:vec4f, extentCell:vec4f }
// Host layout in scene.ts. Web data is in local metres with positive Z south.
// Matrices start at float offsets 0, 16, 32. All following fields use
// vec4 alignment on both sides. Positions use local metres, UVs north-up.
// map: exaggeration, pivot, walk flag, dynamic lighting flag.
// quality: foliage, sky, lamps, materials. effects: reflection, indirect,
// shadow level, local event date. night: homes, sidereal angle, lamp count,
// distance cutoff. Each lamp uses two vectors (position/weight and mask).
// layer: slope, satellite, aerial blend, exposure.
// viewport: drawing-buffer dimensions and city cell span.
struct Scene {
 projection:mat4x4f, ray:mat4x4f, shadow:mat4x4f,
 eye:vec4f, solar:vec4f, lunar:vec4f, sun:vec4f, map:vec4f,
 quality:vec4f, effects:vec4f, night:vec4f, road:vec4f, near:vec4f,
 lamps:array<vec4f,64>,
 bounds:vec4f, land:vec4f, cutout:vec4f, streets:vec4f,
 mosaic:vec4f, satellite:vec4f, transform:array<vec4f,3>,
 layer:vec4f, viewport:vec4f, padding:vec4f, openings:array<Opening,OPENINGS>
}
@group(0) @binding(0) var<uniform> scene:Scene;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var compare:sampler_comparison;
@group(0) @binding(3) var roads:texture_2d<f32>;
@group(0) @binding(4) var closeRoads:texture_2d<f32>;
@group(0) @binding(5) var smoothSampler:sampler;

fn clip(p:vec4f)->vec4f {
 return vec4f(p.xy, .5*(p.z+p.w),p.w);
}
fn output(p:vec3f,c:vec3f,uv:vec2f,kind:i32)->Output {
 let r=p-scene.eye.xyz;
 return Output(scene.projection*vec4f(r,1),p,c,uv,kind,r);
}
@vertex fn local(@location(0) p:vec3f,@location(1) info:vec3f,@location(2) uv:vec2f)->Output {
 let anchor=select(info.x,p.y,p.y<info.x-19.9);
 let point=p+vec3f(0,(anchor-scene.map.y)*(scene.map.x-1.),0);
 return output(point,unpack4x8unorm(u32(info.y)).bgr,uv,i32(ceil(info.z)));
}
@vertex fn skyline(@location(0) p:vec4i,@builtin(instance_index) cell:u32)->Output {
 return packedCity(p,cell);
}
fn packedCity(p:vec4i,cell:u32)->Output{
 let cols=u32((scene.bounds.z-scene.bounds.x)/scene.viewport.z);
 let xz=scene.bounds.xy+vec2f(f32(cell%cols),f32(cell/cols))*scene.viewport.z;
 let offset=vec3f(xz.x,0.,xz.y);
 let rgb=vec3i(p.w>>10u,p.w>>5u,p.w)&vec3i(31);
 return output(offset+vec3f(p.xyz)*.1,vec3f(rgb)/31.,vec2f(0),0);
}
@vertex fn wall(@location(0) p:vec4i,@location(1) style:vec4i,@builtin(instance_index) cell:u32)->Output {
 var v=packedCity(p,cell);
 v.kind=style.x;
 v.uv=vec2f(style.yz)*.1;
 return v;
}
struct Shadow { @builtin(position) pos:vec4f, @location(0) world:vec3f, @location(1) @interpolate(flat) kind:i32 }
// The right half of the High atlas covers 1.4 km in light space.
fn districtClip(p:vec4f)->vec4f {
 return p*vec4f(.25,.25,.5,1.);
}
@vertex fn caster(@location(0) p:vec3f,@location(1) info:vec3f,@builtin(instance_index) cascade:u32)->Shadow {
 let q=scene.shadow*vec4f(p,1.);
 return Shadow(clip(select(q,districtClip(q),cascade==1u)),p,i32(ceil(info.z)));
}
@fragment fn cut(v:Shadow) {
 if v.kind == -1 && canopy(v.world) {discard;}
}
fn daylightVisibility(p:vec3f,n:vec3f)->f32 {
 if scene.sun.w==0. {return 1.;}
 let light=scene.shadow*vec4f(p+n*.08,1.);
 let uv=light.xyz*vec3f(.5,-.5,.5)+.5;
 let rim=max(abs(uv.x-.5),abs(uv.y-.5));
 let dual=scene.effects.z==4.;
 var outside=1.;
 if dual && rim>.38 {
   // One hardware-filtered comparison at distance. Fade before the edge
   // so a filter footprint can never cross into the neighbouring cascade.
   let far=districtClip(light).xyz*vec3f(.5,-.5,.5)+.5;
   let edge=max(abs(far.x-.5),abs(far.y-.5));
   if edge<.49 && far.z>0. && far.z<1. {
     let shade=textureSampleCompareLevel(depth,compare,vec2f(.5+.5*far.x,far.y),far.z-.0003);
     outside=mix(shade,1.,smoothstep(.38,.49,edge));
   }
 }
 if rim>=.49 || uv.z<=0. || uv.z>=1. {return outside;}
 let step=1./vec2f(textureDimensions(depth));
 let center=vec2f(select(uv.x,uv.x*.5,dual),uv.y);
 let width=i32(scene.effects.z>=2.);
 var result=0.;
 for(var i= -width;i<=width;i++){
  for(var j= -width;j<=width;j++){
   result+=textureSampleCompareLevel(depth,compare,center+vec2f(f32(i),f32(j))*step,uv.z-.0002);
  }
 }
 return mix(result/f32((2*width+1)*(2*width+1)),outside,smoothstep(.38,.49,rim));
}
fn paving(p:vec2f,base:vec3f,footprint:vec2f)->vec3f {
 let uv=(p-scene.road.xy)/max(1.,scene.road.z);
 let nearUV=(p-scene.near.xy)/max(1.,scene.near.z);
 if scene.road.z==0. || any(uv<vec2f(0)) || any(uv>vec2f(1)) {return base;}
 var c=textureSampleLevel(roads,smoothSampler,uv,0.);
 if scene.near.z>0. && all(nearUV>=vec2f(0)) && all(nearUV<=vec2f(1)) {
   c=mix(c,textureSampleLevel(closeRoads,smoothSampler,nearUV,0.),1.-smoothstep(.18,.25,length(scene.eye.xz-p)/scene.near.z));
 }
 // Resolve the stone courses in the two street-plan paving swatches.
 var color=c.rgb;
 if scene.quality.w>0. && distance(p,scene.eye.xz)<45. {
  if distance(color,vec3f(182,173,158)/255.)<.028 {
   color*=courses(p*vec2f(1.5,2.),footprint*vec2f(1.5,2.),.14,.26);
  }else if distance(color,vec3f(136,120,106)/255.)<.028 {
   color*=courses(p*vec2f(4.,7.),footprint*vec2f(4.,7.),.24,.3);
  }
 }
 return mix(base,color,c.a);
}
@fragment fn shadeCity(v:Output)->@location(0) vec4f {
 let n=surfaceNormal(v.relative);
 let view=normalize(-v.relative);
 let pixel=fwidth(v.uv);
 let grain=fwidth(v.world.xz);
 let heightPixel=fwidth(v.world.y);
 var c=v.color;
 let leaf=v.kind == -1;
 if leaf && canopy(v.world){discard;}
 if v.kind>0 {c=mix(facade(v,n,view,pixel),c,smoothstep(.25,.9,max(pixel.x,pixel.y)));}
 if v.kind == -3 {c=paving(v.world.xz,c,grain);}
 if v.kind == -11 {window(noise(floor(v.world.xz)));}
 if v.kind == -2 || v.kind == -4 {c*=courses(v.world.xz*vec2f(3,4),grain*vec2f(3,4),.18,.19);}
 if v.kind == -5 || v.kind == -13 {
  let wallUV=vec2f(select(v.world.x,v.world.z,abs(n.x)>abs(n.z)),v.world.y)*vec2f(1.6,3.);
  c*=courses(wallUV,vec2f(max(grain.x,grain.y),heightPixel)*vec2f(1.6,3.),.17,.21);
 }
 if v.kind == -6 || v.kind == -10 {
  let scale=select(vec2f(1.5,2.),vec2f(4.,7.),v.kind == -10);
  c*=courses(v.world.xz*scale,grain*scale,.2,.26);
 }
 if v.kind == -7 {c*=.68;}
 if v.kind == -8 {c*=courses(v.world.xz*vec2f(1,5),grain*vec2f(1,5),.2,.25);}
 if v.kind == -9 {c*=.75+.46*noise(floor(v.world.xz*17.));}
 if v.kind == -12 {c*=.82+.22*leafNoise(v.world*.72)+.13*leafNoise(v.world*3.);}
 if leaf {c*=.88+.24*leafNoise(v.world*2.);}
 return lightSurface(v,n,view,c,leaf);
}
// Packed skyline vertices always carry kind 0. Keep this entry free of
// canopy discard and local material branches, even for small distant triangles.
@fragment fn shadeSkyline(v:Output)->@location(0) vec4f {
 return lightSurface(v,surfaceNormal(v.relative),normalize(-v.relative),v.color,false);
}
// Packed walls need no canopy discard. At normal zoom, skip procedural
// façade work for fully filtered daytime windows. Keep emissive rooms at night.
@fragment fn shadeWall(v:Output)->@location(0) vec4f {
 let n=surfaceNormal(v.relative);
 let view=normalize(-v.relative);
 let pixel=fwidth(v.uv);
 let fade=smoothstep(.25,.9,max(pixel.x,pixel.y));
 var c=v.color;
 if fade<1. || scene.solar.w>0.{c=mix(facade(v,n,view,pixel),c,fade);}
 return lightSurface(v,n,view,c,false);
}
fn lightSurface(v:Output,n:vec3f,view:vec3f,base:vec3f,leaf:bool)->vec4f {
 let d=length(v.relative);
 var c=base;
 let metal=v.kind==0 && gilded(v.world,c);
 let rough=select(select(.79,.27,metal),.16,pane>0.);
 c*=1.+(noise(floor(v.world.xz*33.))-.5)*scene.quality.w*.042*(1.-smoothstep(4.,31.,d));
 let albedo=c*c;
 let sun=brdf(n,view,scene.sun.xyz,albedo,rough,metal,f32(leaf));
 var lit=albedo*ambient(n)+sun*beam()*daylightVisibility(v.world,n);
 if scene.effects.x>0. && (pane>0. || metal) {
   let reflected=reflect(-view,n);
   var sky=horizon(reflected);
   if scene.effects.x>=3. {sky=skyColor(reflected);}
   let weight=.17+.53*pow(1.-saturate(dot(view,n)),5.);
   lit=mix(lit,sky*sky,weight);
 }
 if scene.night.z>0. && d<scene.night.w {
  let cell=vec2u(vec2i(floor(v.world.xz/16.)))&vec2u(31u);
  var mask=lampBins[cell.y*32u+cell.x];
  while mask!=0u {
   let i=i32(countTrailingZeros(mask));
   mask=mask&(mask-1u);
   let lamp=scene.lamps[i*2];
   let delta=lamp.xyz-v.world;
   let r=length(delta);
   if r<15. {
    let dir=delta/max(.01,r);
    let sector=i32(floor(atan2(-delta.z,-delta.x)*2.546479));
    let visible=lampVisibility(scene.lamps[i*2+1],sector,length(delta.xz));
    let power=visible*lamp.w*scene.solar.w*(1.-smoothstep(8.,15.,r))*46./(2.+r*r);
    lit+=vec3f(1.,.64,.33)*power*brdf(n,view,dir,albedo,rough,metal,f32(leaf));
   }
  }
 }
 let fog=mix(vec3f(.073,.105,.18),vec3f(.75,.81,.84),day());
 if scene.map.w==0. {return vec4f(c*lighting(n),1.);}
 if scene.solar.w>0. && v.kind != -20 {lit+=albedo*wash(v.world,n);}
 let color=display((lit+room*vec3f(1.16,.58,.19))*scene.layer.w);
 if scene.map.z==0. {return vec4f(color,1.);}
 return vec4f(mix(color,fog,smoothstep(.15,1.,d/scene.eye.w)),1.);
}
struct Sky { @builtin(position) pos:vec4f, @location(0) ray:vec3f }
@vertex fn sky(@builtin(vertex_index) i:u32)->Sky {
 let xy=vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.;
 let pos=vec4f(xy,1.,1.);
 return Sky(vec4f(xy,0.,1.),(scene.ray*pos).xyz);
}
@fragment fn skyPixel(v:Sky)->@location(0) vec4f {return vec4f(skyColor(normalize(v.ray)),1.);}

struct Installation {lo:vec4f, hi:vec4f, tint:vec4f, special:vec4f}
struct Projector {aperture:vec4f, aim:vec4f}
@group(0) @binding(14) var<storage,read> sites:array<Installation>;
@group(0) @binding(15) var<storage,read> beams:array<Projector>;

@group(0) @binding(16) var<storage,read> lampBins:array<u32>;
@group(0) @binding(17) var<storage,read> siteBins:array<u32>;
fn wash(p:vec3f,n:vec3f)->vec3f {
 var sum=vec3f(0);
 let cell=vec2u(vec2i(floor(p.xz/128.)))&vec2u(255u);
 var mask=siteBins[cell.y*256u+cell.x];
 while mask!=0u{
  let i=countTrailingZeros(mask);
  mask=mask&(mask-1u);
  let site=sites[i];
  if any(p<site.lo.xyz)||any(p>site.hi.xyz){continue;}
  room*=site.tint.w;
  if scene.quality.z==0. {continue;}
  let tint=select(site.tint.rgb,site.special.rgb,site.special.w==scene.effects.w && site.special.w>0.);
  for(var j=u32(site.lo.w);j<u32(site.hi.w);j++){
   let b=beams[j];
   let range=length(b.aim.xyz);
   let offset=p-b.aperture.xyz;
   let along=dot(offset,b.aim.xyz)/range;
   if along<=0. || along>range*1.25 {continue;}
   let radial=length(offset-b.aim.xyz*(along/range))/(along*b.aperture.w);
   let weight=saturate(dot(n,-normalize(offset)))*exp2(-radial*radial);
   sum+=tint*b.aim.w*weight*(1.-smoothstep(1.,1.25,along/range));
  }
 }
 return sum*scene.solar.w;
}

struct Sprite { @builtin(position) pos:vec4f, @location(0) uv:vec2f }
@vertex fn bulb(@builtin(vertex_index) i:u32,@builtin(instance_index) j:u32)->Sprite{
 let q=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1))[i];
 let p=scene.projection*vec4f(scene.lamps[j*2u].xyz-scene.eye.xyz,1.);
 let diameter=clamp(880.*length(scene.projection[1].xy)/max(.1,p.w),3.,120.);
 return Sprite(vec4f(p.xy+q*p.w*diameter/scene.viewport.xy,p.zw),q);
}
@fragment fn glow(s:Sprite)->@location(0) vec4f{
 let t=dot(s.uv,s.uv);
 return vec4f(1.,.82,.52,scene.solar.w*(.8*exp(-50.*t)+.2*exp(-4.*t)));
}
