struct Opening { centerAxis:vec4f, extentCell:vec4f }
// Host layout in scene.ts. Web data is in local metres with positive Z south.
// Matrices start at float offsets 0, 16, 32. All following fields use
// vec4 alignment on both sides. Positions use local metres, UVs north-up.
// map: exaggeration, pivot, walk flag, dynamic lighting flag.
// quality: foliage, sky, lamps, materials. effects: reflection, indirect,
// shadow level, local event date. night: homes, sidereal angle, lamp count,
// distance cutoff. Each lamp uses two vectors (position/weight and mask).
// layer: slope, satellite, aerial blend, exposure.
// viewport: drawing-buffer dimensions city cell span and signal clock.
// outputRange.x: 0 legacy, 1 tone-mapped SDR, above 1 extended sRGB.
struct Scene {
 projection:mat4x4f, ray:mat4x4f, shadow:mat4x4f,
 eye:vec4f, solar:vec4f, lunar:vec4f, sun:vec4f, map:vec4f,
 quality:vec4f, effects:vec4f, night:vec4f, road:vec4f, near:vec4f,
 lamps:array<vec4f,64>,
 bounds:vec4f, land:vec4f, cutout:vec4f, streets:vec4f,
 mosaic:vec4f, satellite:vec4f, transform:array<vec4f,3>,
 layer:vec4f, viewport:vec4f, outputRange:vec4f, openings:array<Opening,OPENINGS>, vehicle:vec4f, travel:vec4f
}
@group(0) @binding(0) var<uniform> scene:Scene;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var compare:sampler_comparison;
@group(0) @binding(3) var roads:texture_2d<f32>;
@group(0) @binding(4) var closeRoads:texture_2d<f32>;
@group(0) @binding(5) var smoothSampler:sampler;

@group(0) @binding(18) var materials:texture_2d_array<f32>;
@group(0) @binding(19) var materialSampler:sampler;

fn baked()->bool {return scene.map.w>0. && scene.quality.w>=2. && textureDimensions(materials).x>1u;}
fn reach()->f32 {return select(72.,120.,scene.quality.w>=3.);}
fn strength(d:f32)->f32 {return select(0.,1.-smoothstep(.48*reach(),reach(),d),baked());}

fn clip(p:vec4f)->vec4f {
 return vec4f(p.xy, .5*(p.z+p.w),p.w);
}
fn output(p:vec3f,c:vec3f,uv:vec2f,kind:i32)->Output {
 let r=p-scene.eye.xyz;
 return Output(scene.projection*vec4f(r,1),p,c,uv,kind,r,0.);
}
@vertex fn landmarkVertex(@location(0) p:vec3f,@location(1) packed:u32)->Output{
 return output(p,unpack4x8unorm(packed).bgr,vec2f(0),bitcast<i32>(packed)>>24u);
}
@vertex fn profileVertex(@location(0) p:vec3f,@location(1) packed:u32,@location(2) uv:vec2f,@location(3) a:vec4f,@location(4) b:vec4f)->Output{
 // Tree instances store lean in the rotation fields. Keep the root in
 // the surveyed position and expand the boughs around the offset crown.
 if abs(uv.y)>1. || uv.x==2. {
   let broad=b.y>0.;
   let angle=noise(a.xz)*6.283185;
   let scale=vec4f(b.x,abs(b.y),b.z,sin(angle));
   let lean=vec3f(a.w,0.,b.w);
   if uv.x==2. {
    let spread=max(.26*scale.y,.5*(scale.x+scale.z));
    let q=vec3f(p.x*spread,p.y*scale.y,p.z*spread);
    let branch=a.xyz+lean*smoothstep(.14,.48,p.y)+q;
    return output(branch,vec3f(88,66,50)/255.,vec2f(0.),0);
   }
   let point=sprayPoint(p,uv,vec4f(a.xyz+lean,cos(angle)),scale,broad);
   let color=select(vec3f(.22,.34,.24),mix(vec3f(.31,.46,.25),vec3f(.53,.61,.29),noise(a.xz)),broad);
   return output(point,color,step(vec2f(0),uv),-16);
 }
 let q=p*vec3f(b.x,abs(b.y),b.z);
 let point=a.xyz+vec3f(q.x*a.w-q.z*b.w,q.y,q.z*a.w+q.x*b.w);
 return output(point,unpack4x8unorm(packed).bgr,uv,0);
}
@vertex fn local(@location(0) p:vec3f,@location(1) info:vec3f,@location(2) uv:vec2f)->Output {
 let anchor=select(info.x,p.y,p.y<info.x-19.9);
 let point=p+vec3f(0,(anchor-scene.map.y)*(scene.map.x-1.),0);
 let kind=i32(ceil(info.z));
 var v=output(signalPoint(point,kind,uv,scene.viewport.w),unpack4x8unorm(u32(info.y)).bgr,uv,kind);
 if kind<= -22 && kind>= -24 {v.uv.y=min(uv.y,1.);}
 return v;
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
// UV.x counts pickets, UV.y is the fraction of the fence's height.
fn ironGap(uv:vec2f)->bool {
 let bar=abs(fract(uv.x+.5)-.5);
 if uv.y>1.25 {
   let h=uv.y-2.;
   let post=abs(fract(uv.x/13.+.5)-.5)<.025;
   let rail=min(abs(h-.18),abs(h-.78))<.039;
   return !post && !rail && (bar>.28 || h>.94-max(0.,bar-.13)*.23 || h<.015);
 }
 let rail=min(abs(uv.y-.14),abs(uv.y-.87));
 let finial=uv.y>.9 && bar<.17*(1.-abs(uv.y-.95)*20.);
 return uv.y<.02 || (bar>.084 && rail>.022 && !finial);
}
struct Shadow { @location(2) uv:vec2f, @builtin(position) pos:vec4f, @location(0) world:vec3f, @location(1) @interpolate(flat) kind:i32 }
// The right half of the High atlas covers 1.4 km in light space.
fn districtClip(p:vec4f)->vec4f {
 return p*vec4f(.25,.25,.5,1.);
}
@vertex fn caster(@location(0) p:vec3f,@location(1) info:vec3f,@location(2) uv:vec2f,@builtin(instance_index) cascade:u32)->Shadow {
 let q=scene.shadow*vec4f(p,1.);
 return Shadow(uv,clip(select(q,districtClip(q),cascade==1u)),p,i32(ceil(info.z)));
}
@fragment fn cut(v:Shadow) {
 if v.kind == -25 {discard;}
 if v.kind == -14 && ironGap(v.uv){discard;}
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
fn paving(world:vec3f,base:vec3f,footprint:vec2f)->vec3f {
 let p=world.xz;
 let uv=(p-scene.road.xy)/max(1.,scene.road.z);
 let nearUV=(p-scene.near.xy)/max(1.,scene.near.z);
 if scene.road.z==0. || any(uv<vec2f(0)) || any(uv>vec2f(1)) {return base;}
 var c=textureSampleLevel(roads,smoothSampler,uv,0.);
 if scene.near.z>0. && all(nearUV>=vec2f(0)) && all(nearUV<=vec2f(1)) {
   c=mix(c,textureSampleLevel(closeRoads,smoothSampler,nearUV,0.),1.-smoothstep(.18,.25,length(scene.eye.xz-p)/scene.near.z));
 }
 c=streetPaint(base,c);
 // Resolve the stone courses in the two street-plan paving swatches.
 var color=c.rgb;
 let d=distance(world,scene.eye.xyz);
 let amount=strength(d);
 if amount>0. && c.a>.1 {
  let stone=distance(color,vec3f(136,120,106)/255.)<.035;
  let slab=distance(color,vec3f(182,173,158)/255.)<.035;
  let grass=distance(color,vec3f(115,141,72)/255.)<.05;
  let tar=distance(color,vec3f(80,85,90)/255.)<.096 || distance(color,vec3f(119,122,121)/255.)<.043;
  let earth=distance(color,vec3f(160,135,100)/255.)<.05;
  if stone || slab || grass || tar || earth {
   let layer=select(select(select(select(11,12,stone),13,slab),15,grass),19,earth);
   let scale=select(select(.333,.44,stone),.26,slab);
   let patina=textureSampleLevel(materials,materialSampler,p*.078,10,log2(max(1.,length(footprint)*25.)));
   let coords=p*scale+select(.14*patina.ra,vec2f(0.),slab||stone);
   let grain=surfaceTile(layer,coords,footprint*scale,vec3f(1,0,0),vec3f(0,0,1),amount*c.a);
   let damp=smoothstep(.65,.79,patina.r+.14*(patina.g-.5));
   let tint=select(vec3f(.97,.97,.98),vec3f(.92,.93,.96),stone||slab)+vec3f(.19,.052,-.12)*(patina.g-.5);
   color*=mix(vec3f(1.),tint*mix(1.,grain,select(1.,.72,tar||grass))*(1.-.13*damp),amount);
   if !grass {pane=.12*damp*amount;}
  }
 }else if scene.quality.w>0. && distance(p,scene.eye.xz)<45. {
  if distance(color,vec3f(182,173,158)/255.)<.028 {
   color*=courses(p*vec2f(1.5,2.),footprint*vec2f(1.5,2.),.14,.26);
  }else if distance(color,vec3f(136,120,106)/255.)<.028 {
   color*=courses(p*vec2f(4.,7.),footprint*vec2f(4.,7.),.24,.3);
  }
 }
 return mix(base,color,c.a);
}
@fragment fn shadeCity(v:Output)->@location(0) vec4f {
 var n=surfaceNormal(v.relative);
 let view=normalize(-v.relative);
 let pixel=fwidth(v.uv);
 let grain=fwidth(v.world.xz);
 let span=fwidth(v.world);
 if v.kind == -25 {
   if dot(v.uv,v.uv)>1. {discard;}
   return vec4f(airfieldLens(v),1.);
 }
 if v.kind<= -21 && v.kind>= -24 {return vec4f(fixtureColour(v,scene.viewport.w),1.);}
 let heightPixel=span.y;
 let d=length(v.relative);
 let amount=strength(d);
 let up=vec3f(0,1,0);
 let leaf=v.kind == -1;
 let range=reach()+45.;
 let foliage=select(0.,1.-smoothstep(.62*range,range,d),baked() && scene.quality.x>=2.);
 var c=v.color;
 if v.kind == -14 {
  if ironGap(v.uv){discard;}
  c*=1.25-.55*fract(v.uv.x+.5);
 }
 if v.kind == -16 {
  let facing=abs(dot(view,n));
  if foliage<=0. || facing<.42 {discard;}
  let lod=log2(max(1.,.75*f32(textureDimensions(materials).x)*max(pixel.x,pixel.y)*sqrt(facing)));
  let spray=textureSampleLevel(materials,materialSampler,v.uv,16,lod);
  if spray.a<.38 || foliage*smoothstep(.42,.66,facing)<noise(floor(v.uv*125.)+floor(v.world.y)) {discard;}
  let rgb=spray.rgb/max(spray.a,.01);
  c=rgb*mix(vec3f(.83,.91,.84),v.color*vec3f(1.86,1.68,2.5),.48);
  n=normalize(up*.82+n*.42+vec3f(rgb.r-.4,0.,rgb.g-.38)*.78);
  return lightSurface(v,n,view,c,true);
 }
 // Hedges have no crown coordinates or replacement spray instances.
 // Keep their outer leaves when nearby tree crowns switch to sprites.
 let hedge=leaf && v.uv.x==0. && v.uv.y< -3.9;
 if leaf && (canopy(v.world) || (!hedge && (foliage>=1. || leafNoise(v.world*5.)<foliage))){discard;}
 if hedge {
   let cluster=leafNoise(v.world*2.4);
   let fleck=leafNoise(v.world*13.);
   c*=.55+.48*cluster+.54*fleck;
   n=normalize(n+vec3f(cluster-.5,fleck-.24,.5-cluster)*.6);
 }
 if v.kind>0 {
  let fade=smoothstep(.25,.9,max(pixel.x,pixel.y));
  if fade<1. || scene.solar.w>0. {c=mix(dressedWall(v,n,view,pixel,amount,fade),c,fade);}
 }
 if v.kind == -3 {c=paving(v.world,c,grain);}
 if v.kind == -11 {window(noise(floor(v.world.xz)));}
 if v.kind == -15 {pane=1.;}
 if v.kind == -2 || v.kind == -4 {
  var roof=courses(v.world.xz*vec2f(3,4),grain*vec2f(3,4),.18,.19);
  if amount>0. {
    let axis=n.xz/max(length(n.xz),.001);
    let u=select(vec3f(1,0,0),vec3f(-axis.y,0.,axis.x),length(n.xz)>.04);
    let down=cross(n,u);
    let scale=select(vec2f(.26,.298),vec2f(.178,.21),v.kind == -4);
    let coord=vec2f(dot(u,v.world),dot(down,v.world));
    roof=mix(roof,surfaceTile(select(1,18,v.kind == -4),coord*scale,grain*scale,u,down,amount),amount);
  }
  c*=roof;
 }
 if v.kind == -5 || v.kind == -13 {
  let wallUV=vec2f(select(v.world.x,v.world.z,abs(n.x)>abs(n.z)),v.world.y)*vec2f(1.6,3.);
  let size=vec2f(max(grain.x,grain.y),heightPixel)*vec2f(1.6,3.);
  var stone=courses(wallUV,size,.17,.21);
  if amount>0. {stone=mix(stone,surfaceTile(0,wallUV/vec2f(6,10),size/vec2f(6,10),cross(up,n),up,amount),amount);}
  c*=stone;
 }
 if v.kind == -6 || v.kind == -10 {
  let scale=select(vec2f(1.5,2.),vec2f(4.,7.),v.kind == -10);
  var joints=courses(v.world.xz*scale,grain*scale,.2,.26);
  if amount>0. {
   let factor=select(.26,.44,v.kind == -10);
   joints=mix(joints,surfaceTile(select(13,12,v.kind == -10),v.world.xz*factor,grain*factor,vec3f(1,0,0),vec3f(0,0,1),amount),amount);
  }
  c*=joints;
 }
 if v.kind == -7 {c*=.68;}
 if v.kind == -8 {c*=courses(v.world.xz*vec2f(1,5),grain*vec2f(1,5),.2,.25);}
 if v.kind == -9 {c*=.75+.46*noise(floor(v.world.xz*17.));}
 if v.kind == -12 {c*=.82+.22*leafNoise(v.world*.72)+.13*leafNoise(v.world*3.);}
 if amount>0. {
  if v.kind == -8 || v.kind == -9 || v.kind == -12 {
   let layer=select(select(14,23,v.kind == -9),21,v.kind == -12);
   let scale=select(.5,.13,v.kind == -12);
   c*=mix(1.,surfaceTile(layer,v.uv*scale,pixel*scale,vec3f(1,0,0),up,amount),amount*.8);
  }
  if v.kind==0 || v.kind == -17 || v.kind == -18 {c=streetFinish(v,n,view,span,amount,c);}
  if finish.y>0. && v.kind != -3 {c=weathered(v,n,span,c);}
 }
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
fn presentLight(c:vec3f)->vec4f {
 if scene.outputRange.x>0. {return vec4f(sqrt(toneMap(c,scene.outputRange.x)),1.);}
 return vec4f(c,1.);
}
fn lightSurface(v:Output,normal:vec3f,view:vec3f,base:vec3f,leaf:bool)->vec4f {
 return presentLight(surfaceColour(v,normal,view,base,leaf));
}
fn surfaceColour(v:Output,normal:vec3f,view:vec3f,base:vec3f,leaf:bool)->vec3f {
 var n=normal;
 if finish.y>0. {n=normalize(n+relief);}
 let d=length(v.relative);
 var c=base;
 let metal=(v.kind==0 && gilded(v.world,c)) || v.kind == -18;
 let rough=mix(mix(select(.79,.27,metal),finish.x,finish.y),.16,select(f32(pane>0.),pane,baked()));
 c*=1.+(noise(floor(v.world.xz*33.))-.5)*scene.quality.w*.042*(1.-smoothstep(4.,31.,d));
 let albedo=c*c;
 let sun=brdf(n,view,scene.sun.xyz,albedo,rough,metal,f32(leaf));
 var lit=albedo*ambient(n)+sun*beam()*daylightVisibility(v.world,n);
 if scene.effects.x>0. && (pane>0. || metal) {
   let reflected=reflect(-view,n);
   var sky=horizon(reflected);
   if scene.effects.x>=3. {sky=skyColor(reflected);if baked(){sky=cloudSky(reflected,sky);}}
   let weight=(.17+.53*pow(1.-saturate(dot(view,n)),5.))*select(1.,pane,baked() && !metal);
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
    let power=visible*lamp.w*scene.solar.w*streetPool(r,dir.y);
    lit+=power*brdf(n,view,dir,albedo,rough,metal,f32(leaf));
   }
  }
 }
 let fog=mix(vec3f(.073,.105,.18),vec3f(.75,.81,.84),day());
 if scene.map.w==0. {return c*lighting(n);}
 if scene.solar.w>0. && v.kind != -20 {lit+=albedo*wash(v.world,n);}
 lit+=albedo*vehicleLight(v.world,n);
 let light=(lit+room*vec3f(1.16,.58,.19))*scene.layer.w;
 if scene.outputRange.x>0. {
    let haze=scene.map.z*smoothstep(.15,1.,d/scene.eye.w);
    return mix(light,authoredLight(fog),haze);
 }
 let color=display(light);
 if scene.map.z==0. {return color;}
 return mix(color,fog,smoothstep(.15,1.,d/scene.eye.w));
}
struct Sky { @builtin(position) pos:vec4f, @location(0) ray:vec3f }
@vertex fn sky(@builtin(vertex_index) i:u32)->Sky {
 let xy=vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.;
 let pos=vec4f(xy,1.,1.);
 return Sky(vec4f(xy,0.,1.),(scene.ray*pos).xyz);
}
@fragment fn skyPixel(v:Sky)->@location(0) vec4f {
 let dir=normalize(v.ray);
 var rgb=skyColor(dir);
 if baked() && scene.quality.y>=2. {rgb=cloudSky(dir,rgb);}
 if scene.outputRange.x>0. {rgb=authoredLight(rgb);}
 return presentLight(rgb);}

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
 let delta=scene.lamps[j*2u].xyz-scene.eye.xyz;
 let p=scene.projection*vec4f(delta-normalize(delta)*.22,1.);
 let focus=length(vec3f(scene.projection[0].y,scene.projection[1].y,scene.projection[2].y));
 let diameter=clamp(.86*scene.viewport.y*focus/max(.1,p.w),8.,130.)*scene.lamps[j*2u].w;
 return Sprite(vec4f(p.xy+q*p.w*diameter/scene.viewport.xy,p.zw),q);
}
@fragment fn glow(s:Sprite)->@location(0) vec4f{
 let t=dot(s.uv,s.uv);
 let strength=select(1.,sqrt(min(2.5,scene.outputRange.x)),scene.outputRange.x>1.);
 return vec4f(vec3f(1.,.91,.72)*strength,scene.solar.w*(.92*exp(-35.*t)+.18*exp(-4.*t)));
}
