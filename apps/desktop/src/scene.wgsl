struct Scene {
  projection: mat4x4<f32>,
  eye: vec4<f32>,
  sun: vec4<f32>,
  portals: array<vec4<f32>,16>,
  paint: vec4<f32>,
  sun_matrix: mat4x4<f32>,
  map: vec4<f32>,
  area: vec4<f32>,
  effects: vec4<f32>,
  solar: vec4<f32>, lunar: vec4<f32>, night: vec4<f32>, quality: vec4<f32>,
  inverse_view:mat4x4<f32>, screen:vec4<f32>, spare:vec4<f32>,
  lights: array<vec4<f32>,192>,
  district:mat4x4<f32>, city:mat4x4<f32>, region:mat4x4<f32>, grid:vec4<f32>, vehicle:vec4f, travel:vec4f, signals:vec4f
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var network:texture_2d<f32>;
@group(1) @binding(0) var streets: texture_2d<f32>;
@group(1) @binding(1) var streetSampler: sampler;
@group(2) @binding(0) var plan: texture_2d<f32>;
@group(2) @binding(1) var materials: texture_2d_array<f32>;
@group(2) @binding(2) var materialSampler: sampler;
@group(0) @binding(2) var transport:texture_2d<f32>;
@group(0) @binding(3) var filtering:sampler;
@group(0) @binding(4) var shade_sampler:sampler_comparison;
@group(0) @binding(5) var shadow:texture_depth_2d;
@group(0) @binding(6) var shadow1:texture_depth_2d;
@group(0) @binding(7) var shadow2:texture_depth_2d;
@group(0) @binding(8) var shadow3:texture_depth_2d;
@group(0) @binding(9) var<storage,read> flood:array<vec4<f32>>;
@group(0) @binding(10) var floodDepth:texture_2d_array<u32>;
@group(0) @binding(11) var bridgeLight:texture_2d_array<f32>;
// Identical placement in both passes, including non-uniformly scaled crowns.
fn placed(p:vec3<f32>,a:vec4<f32>,b:vec4<f32>)->vec3<f32>{
 let q=p*b.xyz;
 return a.xyz+vec3(q.x*a.w-q.z*b.w,q.y,q.z*a.w+q.x*b.w);
}

// The terrain under a reconstructed surface must be absent from the
// sun pass too, or an invisible hillside casts bands across the road.
fn coveredGround(uv:vec2<f32>)->bool {
 let size=vec2<i32>(textureDimensions(streets));
 let pixelIndex=clamp(vec2<i32>(uv*vec2<f32>(size)),vec2<i32>(0),size-1);
 return abs(textureLoad(streets,pixelIndex,0).a-128./255.)<.001;
}
struct Caster{
 @builtin(position) clip:vec4<f32>,
 @location(0) world:vec3<f32>, @location(1) @interpolate(flat) kind:i32,
 @location(2) uv:vec2<f32>
}
@vertex fn sun_vertex(@location(0) point:vec3<f32>,@location(1) packed:u32,@location(2) uv:vec2<f32>,@location(3) a:vec4<f32>,@location(4) b:vec4<f32>)->Caster{
 let pos=placed(point,a,b);
 return Caster(scene.sun_matrix*vec4(pos,1.),pos,bitcast<i32>(packed)>>24u,uv);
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
@fragment fn sun_fragment(v:Caster){
 let side=cross(dpdy(v.world),dpdx(v.world));
 if v.kind == -25 {discard;}
 if v.kind == -14 && ironGap(v.uv){discard;}
 if v.kind == -1 && canopy(v.world){discard;}
 if v.kind == 100 && abs(side.y)>=.45*length(side) && coveredGround(v.uv){discard;}
}
@vertex fn sun_horizon(@location(0) p:vec3<f32>)->@builtin(position) vec4<f32>{
 return scene.sun_matrix*vec4(p,1.);
}
fn cascade(depth:texture_depth_2d,q:vec4<f32>,blur:f32)->f32{
 let uv=q.xy*vec2(.5,-.5)+.5;
 let z=q.z-0.0000018;
 let centre=textureSampleCompareLevel(depth,shade_sampler,uv,z);
 if blur==0.{return 1.-centre;}
 let d0=vec2(.87,.34)*blur/vec2<f32>(textureDimensions(depth));
 let d1=vec2(-d0.y,d0.x);
 return 1.-(2.*centre+textureSampleCompareLevel(depth,shade_sampler,uv+d0,z)
         +textureSampleCompareLevel(depth,shade_sampler,uv-d0,z)
         +textureSampleCompareLevel(depth,shade_sampler,uv+d1,z)
         +textureSampleCompareLevel(depth,shade_sampler,uv-d1,z))/6.;
}
fn coverage(q:vec4<f32>)->f32{
 if q.w<.5||q.z<=0.||q.z>=1.{return 0.;}
 return 1.-smoothstep(.73,.975,max(abs(q.x),abs(q.y)));
}
fn shade(pos:vec3<f32>,n:vec3<f32>)->f32{
 if scene.paint.w==0. || dot(n,scene.sun.xyz)<=0. {return 0.;}
 var amount=0.;
 var weight=1.;
 let q=scene.sun_matrix*vec4(pos+n*.052,1.);
 let a=coverage(q)*(1.-smoothstep(1050.,2200.,scene.spare.w));
 if a>0.{
   let soft=select(.72,1.27,scene.effects.z>2.);
   amount=a*cascade(shadow,q,soft);
   weight-=a;
 }
 if weight>0.001{
   let v=scene.district*vec4(pos+n*.24,1.);
   let b=coverage(v)*(1.-smoothstep(6200.,10500.,scene.spare.w));
   if b>0.{
     amount+=weight*b*cascade(shadow1,v,select(0.,.63,scene.effects.z>=2.));
     weight*=1.-b;
   }
 }
 if weight>0.001{
   let v=scene.city*vec4(pos+n*.52,1.);
   let s=coverage(v);
   if s>0.{
     amount+=weight*s*cascade(shadow2,v,select(0.,.54,scene.effects.z>2.));
     weight*=1.-s;
   }
 }
 if weight>0.001{
   let v=scene.region*vec4(pos+n*1.75,1.);
   if v.w>.5&&v.z>0.&&v.z<1.&&max(abs(v.x),abs(v.y))<1.{
      amount+=weight*cascade(shadow3,v,0.);
   }
 }
 return amount;
}
fn project(pos:vec3<f32>)->vec4<f32>{
 let scaled=pos+vec3(0.,(pos.y-scene.map.z)*(scene.map.y-1.),0.);
 return scene.projection*vec4(scaled-scene.eye.xyz,1.);
}
// The stable opaque partition contains unscaled EDM1 building vertices.
// It never needs an instance transform or the cutout and street branches.
@vertex fn building_vertex(@location(0) point:vec3<f32>, @location(1) packed:u32, @location(2) uv:vec2<f32>)->Output{
 return building(point,packed,uv);
}
fn building(point:vec3<f32>,packed:u32,uv:vec2<f32>)->Output{
 var v:Output;
 let pos=signalPoint(point,bitcast<i32>(packed)>>24u,uv,scene.signals.x);
 v.clip=project(pos);
 v.world=pos;
 v.relative=pos-scene.eye.xyz;
 v.color=unpack4x8unorm(packed).bgr;
 v.uv=uv;
 v.kind=bitcast<i32>(packed)>>24u;
 if v.kind<= -22 && v.kind>= -24 {v.uv.y=min(uv.y,1.);}
 // Both triangles in an EDM1 box face start at its lower left corner.
 // Keep one schedule across the entire pane, including scaled kit instances.
 if v.kind == -11 && scene.quality.w>1. && hasCity && scene.map.x<2. {
   v.baySeed=1.+noise(floor(pos.xz*2.)+floor(pos.y)*vec2(1.,3.));
   v.uv=step(vec2(.001),uv);
 }
 return v;
}
@vertex fn vertex(@location(0) pos:vec3<f32>,@location(1) packed:u32,@location(2) uv:vec2<f32>)->Output{
 var v=building(pos,packed,uv);
 if v.kind==102 {
   v.clip=vec4(pos.xy,1.e-9,1.);
   v.uv.y=pos.y*0.586+scene.projection[1].w;
 }
 return v;
}
@vertex fn model_vertex(@location(0) point:vec3<f32>, @location(1) packed:u32, @location(2) uv:vec2<f32>,@location(3) a:vec4<f32>,@location(4) b:vec4<f32>)->Output{
 var pos=placed(point,a,b);
 // KIT1 trunks scale with crown width. Restore a minimum diameter relative
 // to tree height for narrow crowns in the close representation.
 if hasCity && packed==0x644b37u && scene.quality.w>1. && scene.map.x<2. {
   let weight=clamp(scene.quality.w-1.,0.,1.)*(1.-smoothstep(55.,105.,distance(a.xz,scene.eye.xz)));
   let width=max(b.x,b.z);
   let extra=clamp(.66*b.y/max(.1,width)-1.,0.,2.)*weight;
   pos+=vec3(pos.x-a.x,0.,pos.z-a.z)*extra;
 }
 // KIT1 spray corners are encoded by model_crown. A non-uniform
 // transform only moves the centres. Expand each square in metres.
 if hasCity && (packed>>24u)==240u {
   // All six corners share this bound. Skip entire sprays beyond the
   // longest foliage range, including when flying above the canopy.
   if distance(a.xyz,scene.eye.xyz)>165.+1.6*length(b.xyz) {
     var hidden:Output;
     hidden.clip=vec4(0.,0.,-1.,1.);
     return hidden;
   }
   pos=sprayPoint(point,uv,a,b,(packed&0xffffffu)!=0x37563du);
   return building(pos,packed,step(vec2(0.),uv));
 }
 var v=building(pos,packed,uv);
 if v.kind == -1 && b.y>1. {
   // Local radial vector survives rotation and non-uniform crown scale.
   v.uv=(pos.xz-a.xz)/max(.1,.5*(b.x+b.z));
 }
 return v;
}
// Reflection probes and SDR profiles keep their original display encoding.
fn sceneLight(c:vec3f)->vec3f {
 if scene.screen.z>=2. {return authoredLight(c);}
 return c;
}
fn surfaceLight(c:vec3f)->vec3f {
 if scene.screen.z>=2. {return max(c,vec3f(0.));}
 return display(c);
}
fn airlight(c:vec3<f32>,dir:vec3<f32>,d:f32,height:f32)->vec3<f32>{
 // Integral of a decaying density along the sightline. Above the lower
 // atmosphere a downward view should not turn into a flat opaque blanket.
 let a=max(0.,scene.eye.y-25.);
 let b=max(0.,height-25.);
 let delta=abs(a-b)/1200.;
 let air=exp(-min(a,b)/1200.)*(1.-exp(-max(.001,delta)))/max(.001,delta);
 let forward=max(0.,dot(dir,scene.solar.xyz));
 let sunward=forward*forward*forward*forward;
 let mist=twilight()*(.41+1.35*sunward);
 let optical=d*air*(.000044+mist*.00009)*scene.spare.x;
 let veil=(1.-exp(-optical))*(.68+.25*day());
 let fog=mix(horizon(dir),vec3(1.,.78,.58),mist*.21);
 let lit=mix(c,sceneLight(fog),veil);
 // The last strip of surveyed coastline and water must share the same
 // extinction or islands appear to float above the sea. Keep map extents exact.
 if scene.map.x>0. || scene.grid.z==0. || d<=850. {return lit;}
 let uv=scene.eye.xz+dir.xz*d-scene.grid.xy;
 let edge=min(uv,scene.grid.zw-uv);
 let rim=min(min(edge.x,edge.y),scene.eye.w-length(dir.xz)*d);
 let fringe=(1.-smoothstep(0.,min(1450.,scene.eye.w*.16),rim))*smoothstep(850.,3000.,d);
 return mix(lit,sceneLight(horizon(dir)),fringe*min(1.,scene.spare.x));
}
@vertex fn distant(@location(0) pos:vec3<f32>,@location(1) packed:u32)->Output{
 var v:Output;
 v.clip=project(pos);
 v.world=pos;
 v.relative=pos-scene.eye.xyz;
 v.color=unpack4x8unorm(packed).bgr;
 v.kind=i32(packed>>24u);
 v.uv=vec2(0.);
 return v;
}
// Heat maps use the unexaggerated ground normal and true elevation.
fn mapGround(pos:vec3<f32>,n:vec3<f32>,base:vec3<f32>,far:bool)->vec3<f32>{
 let width=max(.01,fwidth(pos.y));
 let uv=(pos.xz-scene.area.xy)/scene.area.zw;
 let mask=u32(textureLoad(network,vec2<i32>(uv*vec2<f32>(textureDimensions(network))),0).r*255.+.5);
 let road=f32(mask&15u)/15.*scene.map.w;
 let railway=f32(mask>>4u)/15.*scene.map.w;
 if scene.map.x<2. {
   let show=select(0.,1.,far);
   let c=mix(base,vec3(.34,.36,.38),road*show);
   return mix(c,vec3(.25,.21,.18),railway*show);
 }
 let h=pos.y;
 let g=select(25.5*base.b,100.*length(n.xz)/max(.001,abs(n.y)),far);
 var c=vec3(0.);
 var interval=20.;
 if scene.map.x==3. || scene.map.x==5. {
    c=mix(vec3(.08,.46,.52),vec3(.16,.78,.61),smoothstep(0.,3.,g));
    c=mix(c,vec3(.92,.86,.39),smoothstep(3.,6.,g));
    c=mix(c,vec3(1.,.53,.22),smoothstep(6.,9.,g));
    c=mix(c,vec3(.92,.24,.25),smoothstep(9.,12.,g));
    c=mix(c,vec3(.50,.17,.36),smoothstep(12.,16.,g));
    c=mix(c,vec3(.18,.26,.30),.19);
    interval=.5;
 }else{
    c=mix(vec3(.090,.276,.580),vec3(.045,.690,.815),smoothstep(-3.,40.,h));
    c=mix(c,vec3(.14,.839,.638),smoothstep(35.,78.,h));
    c=mix(c,vec3(.80,.901,.391),smoothstep(72.,130.,h));
    c=mix(c,vec3(1.,.665,.226),smoothstep(128.,185.,h));
    c=mix(c,vec3(1.,.315,.214),smoothstep(175.,245.,h));
    c=mix(c,vec3(1.,.824,.700),smoothstep(240.,325.,h));
 }
 let band=abs(fract(h/interval+.5)-.5)*interval;
 let contour=(1.-smoothstep(0.,width*.82,band))*(1.-smoothstep(.4,1.,width/interval));
 return mix(c*(1.-.22*contour)*(.73+.34*max(0.,dot(n,vec3(-.48,.76,.44)))),vec3(.15,.23,.29),.58*max(road,railway));
}
fn field(pos:vec3<f32>,n:vec3<f32>,d:f32)->vec4<f32>{
 if scene.grid.z==0. {return vec4(0.);}
 // Look just outside a facade to avoid projecting its roof onto the wall.
 let uv=(pos.xz+1.7*n.xz-scene.grid.xy)/scene.grid.zw;
 if any(uv<=vec2(0.))||any(uv>=vec2(1.)){return vec4(0.);}
 let pixel=d*scene.effects.w;
 let mip=clamp(log2(max(.25,pixel*.32)),0.,6.);
 let v=textureSampleLevel(transport,filtering,uv,mip);
 return vec4(v.r,v.g,v.ba-vec2(128./255.));
}
fn skyFill(n:vec3<f32>,f:vec4<f32>)->vec3<f32>{
 let amount=min(1.,scene.effects.y);
 // Change the incoming sky irradiance and approximate the first diffuse
 // bounce from the visible side of a canyon as the sun rotates.
 let bounce=max(0.,-dot(f.zw,scene.sun.xz));
 return ambient(n)*(1.-.78*f.y*amount)
       +beam()*vec3(.21,.173,.138)*bounce*amount;
}
fn pools(f:vec4<f32>,n:vec3<f32>,d:f32)->vec3<f32>{
 let lamps=scene.solar.w*min(1.,scene.quality.z);
 let far=smoothstep(70.,185.,d);
 let incident=f.x*(.24+.76*max(0.,n.y));
 let glow=lamps*scene.spare.y*.006*f.y*far;
 let spill=scene.night.x*f.y*(.009+.016*far)+glow;
 return vec3(1.,.546,.22)*(incident*lamps*far*(.174+.113*smoothstep(230.,2400.,d))+spill);
}
fn distantRooms(v:Output,n:vec3<f32>,d:f32)->vec3<f32>{
 if scene.night.x<.001||abs(n.y)>.28||v.kind==100||v.kind==101 {return vec3(0.);}
 let p=v.world;
 let face=select(p.z,p.x,abs(n.z)>abs(n.x));
 let uv=vec2(face/3.05,p.y/3.17);
 let q=abs(fract(uv)-.5);
 let id=noise(floor(uv));
 let activeRoom=smoothstep(id-.03,id+.03,scene.night.x);
 let pixel=d*scene.effects.w;
 let width=clamp(.13*pixel,.025,.48);
 let frame=1.-smoothstep(-width,width,max(q.x-.185,q.y-.265));
 let coarse=smoothstep(.47,2.9,pixel);
 let scatter=mix(.63,1.26,crag_noise(p.xz*.061));
 let energy=mix(activeRoom*frame,.15*scene.night.x*scatter,coarse);
 return vec3(1.,.54,.197)*energy*(.68-.46*coarse);
}
// A reflection probe covers both faces of the red cantilevers. Intersect
// the reflected view with the bridge axis in metres. Sample the probe even
// if the bridge has gone out of frame, without using previous-frame colour.
fn bridgeReflection(p:vec3<f32>,r:vec3<f32>,grazing:f32)->vec3<f32>{
 let level=scene.effects.x;
 if level<.5||scene.quality.z<.5||scene.solar.w<=0.||textureDimensions(bridgeLight).x==1u
    ||p.x> -7500.||p.x< -10600.||p.z> -5000.||r.y<=.001{return vec3(0.);}
 let axis=normalize(vec2(-566.5,-2295.));
 let across=vec2(-axis.y,axis.x);
 let local=p.xz-vec2(-8699.5,-5750.5);
 let lateral=dot(local,across);
 let denom=dot(r.xz,across);
 if abs(denom)<.12{return vec3(0.);}
 let t= -lateral/denom;
 if t<0.||t>1600.{return vec3(0.);}
 let h=p.y+t*r.y;
 let station=dot(local+t*r.xz,axis);
 if h>155.||station<498.||station>2166.{return vec3(0.);}
 let uv=vec2((station-500.)/1664.,h/128.);
 let wave=.62*(crag_noise(p.xz*vec2(.7,1.4))-.5)+.38*(noise(floor(p.xz*2.))-.5);
 let jitter=vec2(.0017,.11)*wave*min(1.,t/200.);
 let side=select(0,1,lateral>0.);
 let count=select(1,select(5,9,level>=3.),level>=2.);
 var energy=vec3(0.);
 for(var k=0;k<count;k++){
   let y=(f32(k)+.5)/f32(count)-.5;
   let at=uv+jitter+vec2(.0008,.23)*y*min(1.,t/320.);
   energy+=textureSampleLevel(bridgeLight,filtering,at,side,0.).rgb;
 }
 let fade=smoothstep(.12,.44,abs(denom))*(1.-smoothstep(880.,1600.,t));
 return energy*vec3(1.,.905,.78)*(scene.solar.w*fade*(.13+.71*grazing)/f32(count));
}
fn seaLight(pos:vec3<f32>,n:vec3<f32>,dir:vec3<f32>,d:f32)->vec3<f32>{
 var surface=n;
 var wave=0.;
 if hasCity && scene.quality.w>1. && scene.map.x<2. && d<2200. {
    // Near and horizon meshes share the same Forth surface in survey metres.
    let lod=log2(max(1.,d*.055));
    let swell=textureSampleLevel(materials,materialSampler,pos.xz*.024,22,lod);
    let chop=textureSampleLevel(materials,materialSampler,pos.zx*.119,22,lod+1.75);
    let weight=clamp(scene.quality.w-1.,0.,1.)*(1.-smoothstep(780.,2200.,d));
    let slope=(swell.gb-.5)*.29+(chop.bg-.5)*.17;
    surface=normalize(n+weight*vec3(slope.x,0.,slope.y));
    wave=weight*((swell.r-.5)*.42+(chop.r-.5)*.29)*day();
 }
 let reflected=reflect(dir,surface);
 let grazing=pow(1.-clamp(-dir.y,0.,1.),3.);
 let sky=horizon(reflected);
 let base=mix(vec3(.034,.072,.123),vec3(.20,.36,.47),day());
 let sun=pow(max(dot(reflected,scene.sun.xyz),0.),140.)*beam()*.54;
 let ripple=.017*day()*cos(.31*pos.x+.51*pos.z)*sin(.44*pos.z+sin(.33*pos.x))*(1.-smoothstep(170.,510.,d));
 let c=mix(base,sky,.21+.57*grazing)+sun+ripple+wave+bridgeReflection(pos,reflected,grazing);
 return airlight(sceneLight(c),dir,d,pos.y);
}
// Keep large-scale weathering continuous across tile and horizon transitions.
// Use explicit mip levels here, since not all cells contain painted roads.
fn landVariation(p:vec2<f32>,d:f32)->f32{
 let grain=textureSampleLevel(materials,materialSampler,p*.0067,10,log2(max(1.,d*.006)));
 return (.31*(grain.x-.5)+.17*(grain.y-.5))*(1.-smoothstep(900.,3400.,d));
}
@fragment fn distant_fragment(v:Output)->@location(0) vec4<f32>{
 let n=surfaceNormal(v.relative);
 if scene.map.x>=2. && scene.map.x<4. && v.kind==0 {discard;}
 if scene.map.x>=2. {
    if v.kind==100{return vec4(mapGround(v.world,n,v.color*lighting(n),true),1.);}
    return vec4(v.color*lighting(n),1.);
 }
 let d=distance(scene.eye.xyz,v.world);
 let dir=normalize(v.world-scene.eye.xyz);
 let f=field(v.world,n,d);
 var base=v.color;
 if v.kind == -14 {base*=1.25-.55*fract(v.uv.x+.5);}
 if v.kind==100 {
   base=mapGround(v.world,n,base,true);
   if hasCity && scene.quality.w>1. && d<3400. {
     base*=1.+clamp(scene.quality.w-1.,0.,1.)*landVariation(v.world.xz,d);
   }
 }
 let direct=beam()*max(dot(n,scene.sun.xyz),0.)*(1.-shade(v.world,n));
 var c=base*base*(skyFill(n,f)+direct)+pools(f,n,d);
 if v.kind==101{return vec4(seaLight(v.world,n,dir,d),1.);}
 if v.kind!=100 {
    let accent=architecture(v.world,n,-dir,base*base,.87,false,true);
    c+=accent.rgb+accent.w*distantRooms(v,n,d);
 }
 return vec4(airlight(surfaceLight(c*scene.screen.w),dir,d,v.world.y),1.);
}
// Metal traces the first intersection of each projector ray at packaging.
// Filter depth comparisons, never average depths across a silhouette.
fn floodVisibility(layer:i32, uv:vec2<f32>, depth:f32, tangent:f32, nl:f32)->f32{
 let side=f32(textureDimensions(floodDepth).x);
 if side<=1.||scene.quality.z<1.{return 1.;}
 let centre=uv*side-.5;
 let texel=6.*tangent*depth/side;
 let limit=depth-.021-texel*min(3.,.62/max(.15,nl));
 let radius=select(0,1,scene.quality.z>=2.);
 var vis=0.;
 var total=0.;
 for(var y= -radius;y<=radius;y++){
  for(var x= -radius;x<=radius;x++){
   if scene.quality.z<3.&&x*y!=0{continue;}
   let at=round(centre)+vec2(f32(x),f32(y));
   let d=at-centre;
   let w=1./(1.+2.*dot(d,d));
   let blocker=f32(textureLoad(floodDepth,vec2<i32>(at),layer,0).x)*.005;
   vis+=w*smoothstep(limit-max(.02,texel),limit,blocker);
   total+=w;
  }
 }
 return vis/total;
}
fn architecture(p:vec3<f32>,n:vec3<f32>,v:vec3<f32>,albedo:vec3<f32>,rough:f32,metal:bool,proxy:bool)->vec4<f32>{
 if scene.solar.w<=0.||p.y<8.||p.y>215.{return vec4(0.,0.,0.,1.);}
 var rooms=1.;
 var result=vec3(0.);
 for(var j=0;j<i32(flood[0].x);j++){
   let site=1+4*j;
   let lo=flood[site];
   let hi=flood[site+1];
   let gap=min(p-lo.xyz,hi.xyz-p);
   if any(gap<=vec3(0.)){continue;}
   let event=flood[site+3];
   let rgb=select(flood[site+2].rgb,event.rgb,event.w>0.&&scene.spare.z==event.w);
   let edge=smoothstep(0.,1.5,min(gap.x,min(gap.y,gap.z)));
   // Keep residential window emission subdued on civic façades, even if
   // the lamp slider is off. Overlapping groups use the darkest limit.
   rooms=min(rooms,mix(1.,flood[site+2].w,edge));
   if scene.quality.z<.5{continue;}
   for(var i=i32(lo.w);i<i32(hi.w);i++){
     let index=i32(flood[0].y)+3*i;
     let source=flood[index];
     let axis=flood[index+1];
     let delta=p-source.xyz;
     let z=dot(delta,axis.xyz);
     if z<=.04||z>axis.w*1.65{continue;}
     let r2=dot(delta,delta);
     // Half intensity at half the nominal full beam angle. Roll off the
     // tails and the range rather than cutting a hard circle in the stone.
     let q2=max(0.,r2-z*z)/(z*z*source.w*source.w);
     if q2>=9.{continue;}
     let l= -delta*inverseSqrt(r2);
     let nl=dot(n,l);
     if nl<=0.{continue;}
     let frame=flood[index+2];
     let ratio=sqrt(r2)/axis.w;
     let falloff=exp2(-q2)*(1.-smoothstep(6.25,9.,q2))*(1.-smoothstep(1.22,1.65,ratio));
     let gain=frame.w*falloff*1.18/(.18+ratio*ratio);
     let uv=vec2(dot(delta,frame.xyz),dot(delta,cross(frame.xyz,axis.xyz)))/ (6.*z*source.w)+.5;
     let visible=floodVisibility(i,uv,z,source.w,nl);
     // A simplified skyline face need not coincide with the detailed wall.
     let direct=mix(visible,1.,select(0.,.62,proxy));
     result+=rgb*(edge*gain*direct)*brdf(n,v,l,albedo,rough,metal,0.);
   }
 }
 return vec4(result*scene.solar.w,rooms);
}
fn illuminate(v:Output,n:vec3<f32>,view:vec3<f32>,base:vec3<f32>,leaf:f32,d:f32)->vec4<f32>{
 if scene.map.x>=2.{return vec4(base*lighting(n),1.);}
 let metal=(v.kind==0&&gilded(v.world,v.color))||v.kind == -18;
 let polished=v.kind%20==11||v.kind == -5;
 var rough=select(.87,.54,polished);
 if v.kind == -13||v.kind == -12{rough=.98;}
 if v.kind == -2||v.kind == -4{rough=.64;}
 if metal{rough=.285;}
 rough=mix(rough,finish.x,finish.y);
 rough=mix(rough,.16,pane);
 let albedo=base*base;
 let f=field(v.world,n,d);
 var indirect=skyFill(n,f);
 if scene.effects.y>0.&&v.kind>0&&v.kind<=65&&abs(n.y)<.35{
   indirect*=1.-.18*(1.-smoothstep(-.12,.68,v.uv.y))*(1.-smoothstep(18.,90.,d));
 }
 var c=albedo*(indirect+vehicleLight(v.world,n));
 let sun=scene.sun.xyz;
 let occlusion=shade(v.world,n);
 c+=brdf(n,view,sun,albedo,rough,metal,leaf)*beam()*(1.-occlusion);
 let fresnel=pow(1.-clamp(dot(n,view),0.,1.),5.);
 var reflectivity=0.;
 if scene.effects.x>0.&&(pane>0.||metal){
   let reflected=reflect(-view,n);
   var sky=horizon(reflected);
   if joinery.z>0. && scene.quality.w>1. && hasCity {
     sky=cloudSky(reflected,sky);
   }
   reflectivity=select(pane*(.2+.64*fresnel),.48,metal);
   c=mix(c,sky*sky*select(vec3(1.),albedo,metal),reflectivity);
 }
 if d<scene.night.w&&scene.night.z>0. {
   for(var i=0;i<i32(scene.night.z);i++){
     let light=scene.lights[i*2];
     let delta=light.xyz-v.world;
     let r2=dot(delta,delta);
     if r2>225.{continue;}
     let r=sqrt(r2);
     let l=delta/max(.01,r);
     let sector=atan2(-delta.z,-delta.x)*2.546479;
     let bin=i32(floor(sector));
     let mask=scene.lights[i*2+1];
     let radial=length(delta.xz);
     var visibility=lampVisibility(mask,bin,radial);
     // Filter the edge between angular mask samples. Blend visibility,
     // never blocker distances, to preserve the shadow of a close wall.
     if scene.quality.z>=2. {
        let offset=fract(sector)-.5;
        let neighbour=bin+select(-1,1,offset>0.);
        let w=.5*smoothstep(.28,.5,abs(offset));
        visibility=mix(visibility,lampVisibility(mask,neighbour,radial),w);
     }
     let power=scene.solar.w*light.w*visibility*(1.-smoothstep(70.,185.,d));
     let pool=streetPool(r,l.y);
     let glow=2.8*(1.-smoothstep(.13,.43,r));
     c+=power*(vec3(1.,.87,.63)*glow+pool*brdf(n,view,l,albedo,rough,metal,leaf));
   }
 }
 var rooms=1.;
 if v.kind!=100 && v.kind!= -1 && v.kind!= -16 {
    let accent=architecture(v.world,n,view,albedo,rough,metal,false);
    c+=accent.rgb;
    rooms=accent.w;
 }
 c+=vec3(1.16,.58,.19)*room*rooms*(1.-.72*fresnel);
 c+=pools(f,n,d);
 if v.kind>=0&&v.kind<65 {
    let fade=select(smoothstep(scene.sun.w*.59,scene.sun.w,d),smoothstep(.19,.87,d*scene.effects.w),scene.map.x==1.);
    c+=rooms*fade*distantRooms(v,n,d);
 }
 let alpha=select(1.,1.-reflectivity,scene.screen.z>.5);
 return vec4(airlight(surfaceLight(c*scene.screen.w),-view,d,v.world.y),alpha);
}
// Negative alpha requests a cutout. Keep derivatives before that decision.
// The solid entry point never discards, so hidden fragments can be rejected
// before evaluating the wall and roof materials.
@fragment fn fragment(v:Output)->@location(0) vec4<f32>{
 let c=shadeSurface(v,false);
 if v.kind == -25 && dot(v.uv,v.uv)>1. {discard;}
 if v.kind == -14 && ironGap(v.uv){discard;}
 if c.a<0.{discard;}
 return c;
}
@fragment fn solid_fragment(v:Output)->@location(0) vec4<f32>{
 return shadeSurface(v,true);
}
fn shadeSurface(v:Output,solid:bool)->vec4<f32>{
 let d=distance(v.world,scene.eye.xyz);
 let view=normalize(scene.eye.xyz-v.world);
 var normal=surfaceNormal(v.relative);
 let pixel=fwidth(v.world);
 let footprint=fwidth(v.uv);
 // A metre of wall can cover many pixels in an overhead map even when
 // the camera is hundreds of metres away. Measure the wall in both axes
 // so that edge-on walls and subpixel windows fade out without shimmer.
 let wallPixel=length(vec2(dpdx(v.uv.x),dpdy(v.uv.x)));
 let floorPixel=length(vec2(dpdx(v.uv.y),dpdy(v.uv.y)));
 if v.kind == -25 {return vec4f(sceneLight(airfieldLens(v)),1.);}
 if v.kind<= -21 && v.kind>= -24 {
   var light=sceneLight(fixtureColour(v,scene.signals.x));
   // A lit diffuser emits above paper white. Its support stays reflective.
   if v.kind == -21 && scene.screen.z>=2. {
     light*=1.+1.5*scene.solar.w*min(1.,scene.quality.z);
   }
   return vec4f(light,1.);
 }
 let buildingMap=scene.map.x==1.;
 let limit=mix(72.,120.,clamp(scene.quality.w-2.,0.,1.));
 let detailed=hasCity && scene.quality.w>1. && d<limit && scene.map.x<2.;
 let amount=clamp(scene.quality.w-1.,0.,1.)*(1.-smoothstep(.48*limit,limit,d));
 let foliageRange=limit+45.;
 let foliageBlend=clamp(min(scene.quality.w,scene.quality.x)-1.,0.,1.)*(1.-smoothstep(.62*foliageRange,foliageRange,d));
 let up=vec3(0.,1.,0.);
 var base=v.color;
 if v.kind == -14 {base*=1.25-.55*fract(v.uv.x+.5);}
 var leaf=0.;
 let ground=!solid && v.kind==100;
 if scene.map.x>=2. && ground {return vec4(mapGround(v.world,normal,base,false),1.);}
 // A plan-view street mask only replaces the floor of a cutting.
 // Keep the steep banks visible and free of road or river paint.
 let bank=ground && abs(normal.y)<.45;
 if ground && !bank && coveredGround(v.uv){return vec4(-1.);}
 if !solid && v.kind==101 {
   return vec4(seaLight(v.world,normal,-view,d),1.);
 }
 // Legacy arch meshes use an untagged deck. Only drape paint on the
 // upper carriageway, keeping the intersecting lower street separate.
 var deck=!solid && v.kind == -3;
 if !solid && v.kind==0 && normal.y>.98 && (d<70. || (buildingMap && d<900.)) {
   for(var i=0;i<16;i+=2){
     let a=scene.portals[i];
     let b=scene.portals[i+1];
     let p=v.world.xz-a.xy;
     let across=dot(p,vec2(-a.w,a.z));
     if b.x>0. && abs(dot(p,a.zw))<b.x && abs(across)<b.y+.46 && abs(v.world.y-b.z-across*b.w)<.04 {deck=true;}
   }
 }
 if ground || deck {
   if ground {let terrain=textureSampleLevel(streets,streetSampler,v.uv,0.);base=terrain.rgb;leaf=terrain.a;}
   var paintCoverage=0.;
   let offset=v.world.xz-scene.paint.xy;
   let extent=max(abs(offset.x),abs(offset.y));
   let paintRange=select(70.,1050.,buildingMap);
   if bank && base.b>base.r+.12 {base=vec3(.63,.59,.54);leaf=0.;}
   if !bank && scene.paint.z>0. && extent<scene.paint.z*.5 && d<paintRange {
     let factor=1./scene.paint.z;
     let uv=.5+offset*factor;
     var paint=textureSampleLevel(plan,streetSampler,uv,0.);
     if buildingMap && max(pixel.x,pixel.z)*factor*4096.>1.45 {
       let b=pixel.xz*(.21*factor);
       paint=.25*(textureSampleLevel(plan,streetSampler,uv+b,0.)+
                  textureSampleLevel(plan,streetSampler,uv-b,0.)+
                  textureSampleLevel(plan,streetSampler,uv+vec2(b.x,-b.y),0.)+
                  textureSampleLevel(plan,streetSampler,uv+vec2(-b.x,b.y),0.));
     }
     if deck {paint=streetPaint(base,paint);}
     let weight=(1.-smoothstep(select(.47,.43,buildingMap),.5,extent/scene.paint.z))*(1.-smoothstep(select(.68,.77,buildingMap)*paintRange,paintRange,d));
     paintCoverage=weight*paint.a;
     leaf=mix(leaf,1.-smoothstep(.02,.072,distance(paint.rgb,vec3(.451,.553,.282))),weight*paint.a);
     base=mix(base,base*(1.-paint.a)+paint.rgb,weight);
     let sett=1.-smoothstep(.013,.045,distance(paint.rgb,vec3(.533,.471,.416)));
     let paving=1.-smoothstep(.013,.045,distance(paint.rgb,vec3(.714,.678,.620)));
     if detailed {
       // Resolve the painted material before altering its colour. White,
       // yellow and cycle-lane markings keep their original coverage.
       let road=distance(base,vec3(.314,.333,.353))<.096;
       let path=distance(base,vec3(.467,.478,.475))<.043;
       let stone=sett>.4;
       let slab=paving>.4 || distance(base,vec3(.714,.678,.620))<.039;
       let turf=leaf>.65;
       if road || path || slab || stone || turf || deck {
         paintCoverage=1.;
         let layer=select(select(select(11,12,stone),13,slab),15,turf);
         let scale=select(select(vec2(.333),vec2(.44),stone),vec2(.26),slab);
         // Distort the aggregate field gently at street scale to avoid
         // repeated lines at grazing angles. Leave cut stone registered.
         let patina=textureSampleLevel(materials,materialSampler,v.world.xz*.078,10,log2(max(1.,length(pixel.xz)*25.)));
         let uvTile=v.world.xz*scale+select(.14*patina.ra,vec2(0.),slab||stone);
         var tile=surfaceTile(layer,uvTile,pixel.xz*scale,vec3(1.,0.,0.),vec3(0.,0.,1.),amount);
         let damp=smoothstep(.65,.79,patina.r+.14*(patina.g-.5));
         var tint=vec3(1.);
         if turf {
           tile=mix(1.,tile,.46);
           relief*=.64;
           tint=vec3(.83,.91,.9)+vec3(.35,.2,-.09)*(patina.r-.46);
         }else if slab || stone {
           tint=select(vec3(.92,.93,.96),vec3(.91,.96,1.05),stone);
           // Vary the mineral colour independently of the baked joint relief.
           tint+=vec3(.19,.052,-.12)*(patina.g-.5);
           pane=.12*damp*amount;
         }else if road || path {
           tint=vec3(.97,.97,.98)*(1.+.14*(patina.r-.5)+.11*(patina.g-.5));
           tile=mix(1.,tile,.82-.38*smoothstep(5.,24.,d));
           relief*=.74;
           pane=.12*damp*amount;
         }
         if !turf {tint*=1.-.13*damp;}
         if amount<1. && (stone || slab) {
           let unit=select(vec2(1.3,1.85),vec2(6.4,3.6),stone);
           let joints=courses(v.world.xz*unit,pixel.xz*unit,select(.12,.37,stone),select(.26,.45,stone));
           base*=mix(1.,joints,(1.-amount)*weight);
         }
         base*=mix(vec3(1.),tint*tile,amount);
       }
     }else{
       base*=mix(1.,courses(v.world.xz*vec2(6.4,3.6),pixel.xz*vec2(6.4,3.6),.37,.45),weight*sett);
       let slabs=vec2(1.3,1.85);
       let pattern=courses(v.world.xz*slabs,pixel.xz*slabs,.12,.26);
       base*=mix(1.,pattern,weight*paving);
     }
   }
   if hasCity && scene.quality.w>1. && scene.map.x<2. && d<3400. {
     let exposed=clamp(1.-paintCoverage,0.,1.);
     let detailWeight=clamp(scene.quality.w-1.,0.,1.);
     base*=1.+detailWeight*exposed*landVariation(v.world.xz,d);
     // Unpainted ground includes fields, gravel yards and the shore.
     // The original land mask and colour keep districts distinct.
     if exposed>.015 && d<2.5*limit {
       let grass=leaf>.6 || (base.g>base.r*1.045 && base.g>base.b*1.17);
       let rock=abs(normal.y)<.73;
       let layer=select(select(19,20,grass),21,rock);
       let strength=exposed*detailWeight*(1.-smoothstep(.58*limit,2.5*limit,d));
       let scale=select(.204,.125,rock);
       let uv=select(v.world.xz,vec2(v.world.x+v.world.z,v.world.y),rock);
       let span=select(pixel.xz,vec2(pixel.x+pixel.z,pixel.y),rock);
       let tile=surfaceTile(layer,scale*uv,scale*span,vec3(1.,0.,0.),select(vec3(0.,0.,1.),up,rock),strength);
       let wash=textureSampleLevel(materials,materialSampler,v.world.xz*.036,10,log2(max(1.,length(pixel)*15.)));
       let tint=select(vec3(.91,.9,.88)+vec3(.23,.18,.1)*(wash.r-.5),
          vec3(.8,.88,.81)+vec3(.5,.32,-.12)*(wash.g-.5),grass);
       base*=mix(vec3(1.),tint*mix(1.,tile,.83),strength);
     }
   }
 }
 if ground {
  for(var i=0;i<16;i+=2){
   let a=scene.portals[i];
   let b=scene.portals[i+1];
   let p=v.world.xz-a.xy;
   if abs(dot(p,a.zw))<b.x && abs(dot(p,vec2(-a.w,a.z)))<b.y {return vec4(-1.);}
  }
  base*=1.+(.08*(noise(floor(v.world.xz*8.))-.5)+.09*(noise(floor(v.world.xz*51.))-.5))*(1.-smoothstep(4.,48.,d));
 }else if v.kind == -15 {
  // Civic and shop glazing reflects without adding household occupancy.
  pane=1.;
 }else if v.kind == -11 {
  window(noise(floor(v.world.xz*.38)+floor(v.world.y/3.2)));
  if detailed && abs(normal.y)<.25 {
    joinery=vec3(v.uv,v.baySeed);
    base=opening(base,view,normal,footprint,amount,0);
  }
  if scene.effects.y>0. {
    // Jamb and lintel shade in the recessed pane.
    base*=.76+.24*smoothstep(0.,.095,min(abs(v.uv.x),abs(v.uv.y)));
  }
 }else if !solid && v.kind == -16 {
  // Suppress edge-on sheets and compensate for the larger footprint on
  // oblique leaves. Keep the samples fixed to the branches during motion.
  let facing=abs(dot(view,normal));
  if foliageBlend<=0. || facing<.42 {return vec4(-1.);}
  let lod=log2(max(1.,384.*max(footprint.x,footprint.y)*sqrt(facing)));
  let spray=textureSampleLevel(materials,materialSampler,v.uv,16,lod);
  if spray.a<.38 || foliageBlend*smoothstep(.42,.66,facing)<noise(floor(v.world.xz*6.+v.world.y*4.)) {return vec4(-1.);}
  let foliage=spray.rgb/max(spray.a,.01);
  base=foliage*mix(vec3(.83,.91,.84),v.color*vec3(1.86,1.68,2.5),.48);
  normal=normalize(up*.82+normal*.42+vec3(foliage.r-.4,0.,foliage.g-.38)*.78);
  leaf=1.;
 }else if !solid && v.kind == -1 {
  // Hedges have no crown coordinates or replacement spray instances.
  let hedge=v.uv.x==0. && v.uv.y< -3.9;
  if !hedge && hasCity && scene.map.x<2. && (foliageBlend>=1. || leafNoise(v.world*5.)<foliageBlend) {return vec4(-1.);}
  if canopy(v.world){return vec4(-1.);}
  leaf=1.;
  let grain=leafNoise(v.world*9.);
  let cluster=leafNoise(v.world*2.4);
  if hedge {
    let fleck=leafNoise(v.world*13.);
    base*=.55+.48*cluster+.54*fleck;
    normal=normalize(normal+vec3f(cluster-.5,fleck-.24,.5-cluster)*.6);
  }
  if scene.quality.x>0.&&d<150. {
    let crown=vec3(v.uv.x,normal.y*.76+.12,v.uv.y);
    let variation=vec3(grain-.5,cluster-.5,leafNoise(v.world*6.)-.5);
    let blend=1.-smoothstep(35.,150.,d);
    if length(v.uv)>.01&&length(v.uv)<1.5{
       normal=normalize(mix(normal,normalize(crown),.55*blend)+variation*.42*blend);
    }
    base*=1.+(.35*(grain-.5)+.31*(cluster-.5))*blend;
  }
  base*=.85+.21*normal.y;
 }else if v.kind==65 {
  // Upper openings are solid geometry. Keep the ground floor independent
  // of estimated bays and retain the mapped passage and door meshes.
  let block=vec2(v.uv.x*1.6+floor(v.world.y*3.6)*.5,v.world.y*3.6);
  let stoneFade=1.-smoothstep(.06,.32,max(footprint.x,footprint.y));
  let joint=max(abs(fract(block.x)-.5),abs(fract(block.y)-.5));
  var pattern=.96+.13*noise(floor(block))-.13*smoothstep(.46,.5,joint);
  if detailed {
    let scale=vec2(1.6,3.6)/vec2(6.,10.);
    let tile=surfaceTile(0,vec2(v.uv.x,v.world.y)*scale,vec2(footprint.x,pixel.y)*scale,cross(up,normal),up,amount*stoneFade);
    pattern=mix(pattern,tile,amount);
  }
  base*=mix(1.,pattern,stoneFade);
  if v.uv.y>0. && v.uv.y<.45 { base*=.77; }
 }else if v.kind>0 && v.kind<=95 && (buildingMap || d<scene.sun.w) {
  let travelFade=max(smoothstep(.6*scene.sun.w,scene.sun.w,d),smoothstep(.38,1.5,max(footprint.x,footprint.y)));
  let mapFade=max(smoothstep(.19,.87,d*scene.effects.w),smoothstep(.32,1.05,max(wallPixel,floorPixel)));
  let fade=select(travelFade,mapFade,buildingMap);
  if fade<1. {
    let wall=dressedWall(v,normal,view,footprint,select(0.,amount,detailed),fade);
    base=mix(wall,base,fade);
    // Fade the material along with the colour at the façade cutoff.
    pane*=1.-fade;
    room*=1.-fade;
  }
 }else if !solid && v.kind==0 && abs(normal.y)<.25 && d<scene.sun.w {
  // Break up broad masonry faces without adding detail to glass or trim.
  // Global height keeps the courses aligned on neighbouring wall segments.
  let face=select(v.world.z,v.world.x,abs(normal.z)>abs(normal.x));
  let course=v.world.y*3.4;
  let block=vec2(face*1.45+noise(vec2(floor(course),1.)),course);
  let joints=abs(fract(block)-.5);
  let stone=.91+.18*noise(floor(block));
  let mortar=smoothstep(.43,.50,max(joints.x,joints.y));
  let broad=smoothstep(1.,4.,max(v.uv.x,v.uv.y));
  let fade=1.-smoothstep(15.,clamp(scene.sun.w,20.,100.),d);
  var pattern=stone-.12*mortar;
  if detailed && broad>0. && !gilded(v.world,v.color) {
    let scale=vec2(1.45,3.4)/vec2(6.,10.);
    let axis=select(vec3(0.,0.,1.),vec3(1.,0.,0.),abs(normal.z)>abs(normal.x));
    let tile=surfaceTile(0,vec2(face,v.world.y)*scale,vec2(dot(pixel,axis),pixel.y)*scale,axis,up,amount*broad*fade);
    pattern=mix(pattern,tile,amount);
  }
  base*=mix(1.,pattern,broad*fade);
 }else if v.kind == -2 || v.kind == -4 {
  let size=select(vec2(.32,.21),vec2(1.07,4.6),v.kind == -4);
  let axis=normal.xz/max(length(normal.xz),.001);
  let slope=vec2(dot(axis,v.world.zx*vec2(1.,-1.)),dot(axis,v.world.xz));
  let roof=select(v.world.xz,slope,length(normal.xz)>.04);
  var pattern=courses(roof/size,pixel.xz/size,.19,.24);
  if detailed {
    let scale=1./(size*vec2(12.,16.));
    let u=select(vec3(1.,0.,0.),vec3(-axis.y,0.,axis.x),length(normal.xz)>.04);
    let down=select(vec3(0.,0.,1.),cross(normal,u),length(normal.xz)>.04);
    let tiles=select(scale,vec2(.178,.21),v.kind == -4);
    let tile=surfaceTile(select(1,18,v.kind == -4),roof*tiles,pixel.xz*tiles,u,down,amount);
    pattern=mix(pattern,tile,amount);
  }
  base*=pattern;
 }else if v.kind == -5 || v.kind == -13 {
  let along=abs(normal.z)>abs(normal.x);
  let scale=vec2(1.09,2.55);
  let pattern=select(v.world.zy,v.world.xy,along)*scale;
  if v.kind == -13 {
   let mineral=crag_noise(pattern*vec2(.38,.09));
   let fleck=crag_noise(pattern*vec2(1.,.56));
   base*=.975+.32*(mineral-.5)+.27*(fleck-.5);
  }
  let span=select(pixel.zy,pixel.xy,along)*scale;
  var wall=courses(pattern,span,.12,.28);
  if detailed {
    let axis=select(vec3(0.,0.,1.),vec3(1.,0.,0.),along);
    let cell=vec2(6.,10.);
    let tile=surfaceTile(0,pattern/cell,span/cell,axis,up,amount);
    wall=mix(wall,tile,amount);
  }
  base*=wall;
 }else if v.kind == -6 {
  let scale=vec2(1.3,1.85);
  var paving=courses(v.world.xz*scale,pixel.xz*scale,.12,.27);
  if detailed {
    paving=mix(paving,surfaceTile(13,v.world.xz*.26,pixel.xz*.26,vec3(1.,0.,0.),vec3(0.,0.,1.),amount),amount);
  }
  base*=paving;
 }else if v.kind == -12 {
  // Same world-space fractures and distance filter as the web material.
  if detailed {
    let across=normalize(vec3(normal.z+.0001,0.,-normal.x));
    base*=mix(1.,surfaceTile(21,v.uv*.13,footprint*.13,across,up,amount),amount*.72);
  }
  let p=v.uv+v.uv.yx*vec2(.28,-.19);
  let span=length(footprint);
  let seam=crag_noise(p*vec2(.27,.17)+crag_noise(p*.63)*.64);
  let cleft=1.-smoothstep(.035,.13+.07*span,abs(seam-.39));
  let grain=crag_noise(p*1.45)-.5;
  let lichen=smoothstep(.61,.81,crag_noise(p*.19+grain*.32));
  base=mix(base,vec3(.53,.51,.30),lichen*.5);
  base*=1.+(.57*(seam-.43)-.26*cleft)*(1.-smoothstep(1.5,4.,span))
    +.51*grain*(1.-smoothstep(.48,1.6,span));
 }else if v.kind == -10 {
  let scale=vec2(3.6,6.4);
  var sett=courses(v.uv.yx*scale,footprint.yx*scale,.44,.48);
  if detailed {
    sett=mix(sett,surfaceTile(12,v.uv*.44,footprint*.44,vec3(1.,0.,0.),vec3(0.,0.,1.),amount),amount);
  }
  base*=sett;
 }else if v.kind == -8 {
  if detailed {
    base*=mix(1.,surfaceTile(14,v.uv*.58,footprint*.58,vec3(1.,0.,0.),up,amount),amount);
  }
  base*=.9+.22*(noise(floor(v.uv*vec2(7.,43.)))-.5)-.28*(1.-smoothstep(0.,.055,fract(v.uv.x*6.)));
 }else if v.kind == -9 {
  let x=abs(v.uv.y);
  let tie=abs(fract(v.uv.x/.62)-.5)*.62;
  if detailed && (tie>=.11 || x>=1.24) && abs(x-.754)>.045 {
    base*=mix(1.,surfaceTile(23,v.uv*.47,footprint*.47,vec3(1.,0.,0.),vec3(0.,0.,1.),amount),amount);
  }
  let fade=1.-smoothstep(.08,.44,footprint.x);
  base+=.21*fade*(noise(floor(v.uv*22.))-.5);
  if tie<.11 && x<1.24 {base=mix(base,vec3(.23,.2,.18),fade);}
  if abs(x-.754)<.045 {base=mix(base,vec3(.74,.73,.69),1.-smoothstep(.15,.65,footprint.y));}
 }else if v.kind == -7 {
  let across=abs(v.uv.y);
  if abs(abs(across-.922)-.025)<.012 {base=vec3(.83,.71,.31);}
  if fract(v.uv.x/6.)<.333 && across<.016 {base=vec3(.87,.86,.8);}
  base*=.61+.39*smoothstep(6.,14.,abs(v.uv.x));
 }else if deck {
  base*=1.+.115*(noise(floor(v.world.xz*26.))-.5)*(1.-smoothstep(4.,22.,d));
 }
 if !solid && detailed && (v.kind==0 || v.kind == -17 || v.kind == -18) && !deck {
  base=streetFinish(v,normal,view,pixel,amount,base);
 }
 // A longer weathering scale keeps adjacent bays from repeating the same
 // colour and extends vertical deposits down the stone below projecting trim.
 if detailed && finish.y>0. && !(ground || deck) {
   base=weathered(v,normal,pixel,base);
 }
 let micro=(noise(floor(v.world.xz*37.+v.world.y*43.))-.5)*(1.-smoothstep(4.,31.,d));
 if pane==0. {base*=1.+micro*scene.quality.w*select(.042,.093,leaf>.5);}
 if finish.y>0. {normal=normalize(normal+relief);}
 return illuminate(v,normal,view,base,leaf,d);
}

// Cover the solid angle of subpixel sources even after their fixture meshes
// leave the full-detail radius. The normal opaque depth buffer hides occluded
// lamps. RGB-only blending preserves glass reflectivity in the alpha channel.
struct Flare {
 @builtin(position) pos:vec4<f32>,
 @location(0) uv:vec2<f32>,
 @location(1) colour:vec3<f32>,
}
@vertex fn lamp_vertex(@builtin(vertex_index) i:u32,@location(0) p:vec3<f32>)->Flare{
 let corners=array<vec2<f32>,6>(vec2(-1.,-1.),vec2(1.,-1.),vec2(-1.,1.),vec2(-1.,1.),vec2(1.,-1.),vec2(1.,1.));
 let corner=corners[i];
 let delta=p-scene.eye.xyz;
 let d=length(delta);
 let h=normalize(delta);
 let offset=clamp(d*.00038,.32,.82);
 let projected=project(p-h*offset);
 let focus=length(vec3(scene.projection[0].y,scene.projection[1].y,scene.projection[2].y));
 let pixels=.5*scene.screen.y*focus/max(.25,projected.w);
 let diameter=clamp(.73*pixels,2.6,11.)*clamp(scene.screen.y/850.,.84,1.7);
 let limit=1.-smoothstep(scene.eye.w*.84,scene.eye.w,length(delta.xz));
 let variation=.7+.56*noise(floor(p.xz));
 let intensity=scene.solar.w*limit*variation*mix(.84,.192,smoothstep(1300.,17500.,d));
 let tint=mix(vec3(1.,.563,.214),vec3(.925,.924,1.),smoothstep(.39,.95,noise(floor(p.xz/96.))));
 let clip=projected+vec4(corner*diameter*2./scene.screen.xy*projected.w,0.,0.);
 return Flare(clip,corner,tint*intensity*smoothstep(3.,25.,d));
}
fn lampCore(uv:vec2<f32>)->f32{
 let r=dot(uv,uv);
 return 1.14*exp(-r*18.)+.24*exp(-r*4.3);
}
@fragment fn lamp_fragment(v:Flare)->@location(0) vec4<f32>{
 var glow=lampCore(v.uv);
 if scene.quality.z>=3. {
   // Integrate over the pixel to reduce shimmer as distant lamps move.
   let d=fwidth(v.uv)*.25;
   let t=vec2(d.x,-d.y);
   glow=.25*(lampCore(v.uv+d)+lampCore(v.uv-d)+lampCore(v.uv+t)+lampCore(v.uv-t));
 }
 return vec4(v.colour*glow,0.);
}

@fragment fn sky_fragment(v:Output)->@location(0) vec4<f32>{
   let dir=normalize((scene.inverse_view*vec4(v.world.xy,1.,1.)).xyz);
   let sky=skyColor(dir);
   if scene.quality.w>1. && hasCity && scene.map.x<2. {
     return vec4(sceneLight(cloudSky(dir,sky)),1.);
   }
   return vec4(sceneLight(sky),1.);
 }
