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
  district:mat4x4<f32>, city:mat4x4<f32>, region:mat4x4<f32>, grid:vec4<f32>
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var network:texture_2d<f32>;
@group(1) @binding(0) var streets: texture_2d<f32>;
@group(1) @binding(1) var streetSampler: sampler;
@group(2) @binding(0) var plan: texture_2d<f32>;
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

fn leafNoise(p:vec3<f32>)->f32{
 let cell=floor(p);
 return noise(cell.xz+cell.y*vec2(7.23,2.65));
}
fn canopy(p:vec3<f32>)->bool{
 if scene.quality.x<.5{return false;}
 return leafNoise(p*3.5)+.58*leafNoise(p*12.)+.28*leafNoise(p*1.4)<.55+.055*scene.quality.x;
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
@fragment fn sun_fragment(v:Caster){
 if v.kind == -1 && canopy(v.world){discard;}
 if v.kind == 100 && coveredGround(v.uv){discard;}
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
struct Output {
 @builtin(position) clip:vec4<f32>,
 @location(0) world:vec3<f32>,
 @location(1) color:vec3<f32>,
 @location(2) uv:vec2<f32>,
 @location(3) @interpolate(flat) kind:i32,
 @location(4) relative:vec3<f32>
}
fn project(pos:vec3<f32>)->vec4<f32>{
 let scaled=pos+vec3(0.,(pos.y-scene.map.z)*(scene.map.y-1.),0.);
 return scene.projection*vec4(scaled-scene.eye.xyz,1.);
}
@vertex fn vertex(@location(0) point:vec3<f32>, @location(1) packed:u32, @location(2) uv:vec2<f32>,@location(3) a:vec4<f32>,@location(4) b:vec4<f32>)->Output{
 let pos=placed(point,a,b);
 var v:Output;
 v.clip=project(pos);
 v.world=pos;
 v.relative=pos-scene.eye.xyz;
 v.color=unpack4x8unorm(packed).bgr;
 v.uv=uv;
 v.kind=bitcast<i32>(packed)>>24u;
 if v.kind == -1 && b.y>1. {
   // Local radial vector survives rotation and non-uniform crown scale.
   v.uv=(pos.xz-a.xz)/max(.1,.5*(b.x+b.z));
 }
 if v.kind==102 {
   v.clip=vec4(pos.xy,1.e-9,1.);
   v.uv.y=pos.y*0.586+scene.projection[1].w;
 }
 return v;
}
fn noise(p:vec2<f32>)->f32{
 let v=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
 let q=v+dot(v,v.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
fn crag_noise(p:vec2<f32>)->f32{
 let a=floor(p);
 let f=fract(p);
 return mix(mix(noise(a),noise(a+vec2(1.,0.)),f.x),
            mix(noise(a+vec2(0.,1.)),noise(a+1.),f.x),f.y);
}
// Close and distant meshes use the same sun and sky light. Visibility
// controls culling only, so crossing a cell boundary never changes haze.
fn day()->f32{return smoothstep(-.13,.1,scene.solar.y);}
fn moonStrength()->f32{
 return smoothstep(0.,.22,scene.lunar.y)*scene.lunar.w*scene.lunar.w*(1.-day());
}
// Solar elevation and colour temperature are independent. The long path
// through air warms the beam only very close to the astronomical horizon.
fn warmth()->f32{
 return 1.-smoothstep(.002,.096,abs(scene.solar.y));
}
fn twilight()->f32{
 let h=scene.solar.y;
 return (1.-smoothstep(.0,.103,h))*smoothstep(-.18,-.022,h);
}
fn horizon(dir:vec3<f32>)->vec3<f32>{
 let h=clamp(dir.y,0.,1.);
 if scene.map.x>=2.{return mix(vec3(.64,.814,.925),vec3(.22,.51,.79),smoothstep(-.04,.88,h));}
 let s=scene.solar.xyz;
 let forward=max(0.,dot(s,dir));
 let glow=pow(forward,9.);
 let dusk=twilight();
 let low=mix(vec3(.055,.075,.134),vec3(.817,.88,.956),day());
 let high=mix(vec3(.009,.015,.041),vec3(.156,.413,.719),day());
 let air=exp(-h*5.6);
 var c=mix(low,high,pow(h,.51));
 // Fill the opposite sky with cooler scattered light as the Sun sets.
 let rose=vec3(.61,.44,.52)+vec3(.47,.18,-.17)*forward;
 c=mix(c,rose,dusk*air*(.39+.48*forward));
 return c + vec3(1.,.61,.255)*(.36*dusk*glow*air) + vec3(.065,.077,.113)*moonStrength();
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
 let lit=mix(c,fog,veil);
 // The last strip of surveyed coastline and water must share the same
 // extinction or islands appear to float above the sea. Keep map extents exact.
 if scene.map.x>0. || scene.grid.z==0. || d<=850. {return lit;}
 let uv=scene.eye.xz+dir.xz*d-scene.grid.xy;
 let edge=min(uv,scene.grid.zw-uv);
 let rim=min(min(edge.x,edge.y),scene.eye.w-length(dir.xz)*d);
 let fringe=(1.-smoothstep(0.,min(1450.,scene.eye.w*.16),rim))*smoothstep(850.,3000.,d);
 return mix(lit,horizon(dir),fringe*min(1.,scene.spare.x));
}
fn skyColor(dir:vec3<f32>)->vec3<f32>{
 var c=horizon(dir);
 if scene.map.x>=2.{return c;}
 let s=scene.solar.xyz;
 let m=scene.lunar.xyz;
 let r=distance(dir,s);
 let warm=mix(vec3(1.,.985,.942),vec3(1.,.51,.22),warmth());
 c+=warm*smoothstep(-.01,.01,s.y)*(.65*(1.-smoothstep(.004,.006,r))+.32*exp(-r*14.)+.16*exp(-r*3.));
 let night=(1.-smoothstep(-.22,-.055,s.y))*smoothstep(.01,.3,dir.y);
 if night>0.&&scene.quality.y>0. {
   let pole=normalize(vec3(.010,.828,-.56));
   let x=normalize(cross(pole,vec3(0.,1.,0.)));
   let y=cross(pole,x);
   let angle=scene.night.y;
   let a=vec3(dot(dir,x),dot(dir,y),dot(dir,pole));
   let sphere=vec3(a.x*cos(angle)-a.y*sin(angle),a.x*sin(angle)+a.y*cos(angle),a.z);
   let p=sphere.xy/(1.+sphere.z)*184.;
   let id=noise(floor(p));
   let star=1.-smoothstep(.012,.19,length(fract(p)-.5));
   c+=vec3(.78,.88,1.)*star*night*smoothstep(.986-.024*scene.quality.y,.999,id)*(.83-.43*moonStrength());
 }
 let q=(dir-m)/.00465;
 let ring=dot(q,q);
 if ring<1. && m.y>0.{
   let normal=q-m*sqrt(max(0.,1.-ring));
   let tangent=s-dot(m,s)*m;
   let phase=1.-2.*scene.lunar.w;
   let sunward=tangent/max(.0001,length(tangent))*sqrt(max(0.,1.-phase*phase))+phase*m;
   let lit=smoothstep(-.03,.04,dot(normal,sunward));
   c=mix(c,vec3(.96,.949,.862)*lit+.029,(1.-smoothstep(.88,1.,ring))*(1.-.72*day()));
 }
 return c+vec3(.14,.17,.23)*moonStrength()*exp(-distance(dir,m)*33.);
}
fn beam()->vec3<f32>{
 let h=scene.solar.y;
 if h<=0.{return vec3(.061,.091,.16)*moonStrength();}
 return mix(vec3(1.04,.997,.937),vec3(1.31,.511,.196),warmth())*smoothstep(-.001,.042,h)*(.86+.14*smoothstep(.02,.31,h));
}
fn ambient(n:vec3<f32>)->vec3<f32>{
 let night=vec3(.003,.006,.016)+moonStrength()*vec3(.008,.017,.042);
 let sky=mix(night,vec3(.298,.365,.47),day());
 return sky*(.77+.23*n.y)+scene.effects.y*day()*vec3(.028,.02,.013)*(1.-n.y);
}
fn display(linear:vec3<f32>)->vec3<f32>{
 let c=max(linear,vec3(0.));
 return sqrt(c*(1.+.31*c)/(1.+.47*c));
}
fn lighting(n:vec3<f32>)->vec3<f32>{
 if scene.map.x>=2.{return vec3(.645,.682,.732)+.115*n.y+vec3(.46,.404,.323)*max(dot(n,vec3(-.48,.76,.44)),0.); }
 return sqrt(ambient(n)+beam()*max(0.,dot(n,scene.sun.xyz)));
}
// Differentiate in camera space. Millimetre differences across a pane
// lose precision if the GPU first interpolates kilometre-scale map positions.
fn surfaceNormal(relative:vec3<f32>)->vec3<f32>{
 let side=cross(dpdy(relative),dpdx(relative));
 return normalize(select(-side,side,dot(side,-relative)>0.));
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
 let reflected=reflect(dir,n);
 let grazing=pow(1.-clamp(-dir.y,0.,1.),3.);
 let sky=horizon(reflected);
 let base=mix(vec3(.034,.072,.123),vec3(.20,.36,.47),day());
 let sun=pow(max(dot(reflected,scene.sun.xyz),0.),140.)*beam()*.54;
 let ripple=.017*day()*cos(.31*pos.x+.51*pos.z)*sin(.44*pos.z+sin(.33*pos.x))*(1.-smoothstep(170.,510.,d));
 let c=mix(base,sky,.21+.57*grazing)+sun+ripple+bridgeReflection(pos,reflected,grazing);
 return airlight(c,dir,d,pos.y);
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
 if v.kind==100 {base=mapGround(v.world,n,base,true);}
 let direct=beam()*max(dot(n,scene.sun.xyz),0.)*(1.-shade(v.world,n));
 var c=base*base*(skyFill(n,f)+direct)+pools(f,n,d);
 if v.kind==101{return vec4(seaLight(v.world,n,dir,d),1.);}
 if v.kind!=100 {
    let accent=architecture(v.world,n,-dir,base*base,.87,false,true);
    c+=accent.rgb+accent.w*distantRooms(v,n,d);
 }
 return vec4(airlight(display(c*scene.screen.w),dir,d,v.world.y),1.);
}
// Offset alternating courses. Suppress subpixel joints at grazing angles.
fn courses(coord:vec2<f32>,pixel:vec2<f32>,variation:f32,depth:f32)->f32{
 let xy=coord+vec2(fract(floor(coord.y)*.5),0.);
 let edge=.5-abs(fract(xy)-.5);
 let joint=1.-smoothstep(vec2(0.),vec2(.04)+pixel,edge);
 let fade=1.-smoothstep(.15,.87,max(pixel.x,pixel.y));
 return 1.+fade*((noise(floor(xy))-.5)*variation-max(joint.x,joint.y)*depth);
}
var<private> pane:f32;
var<private> room:f32;
// Window IDs must be constant over a whole bay. Reconstructed face normals
// vary per pixel at city coordinates and must never seed the schedule.
fn window(seed:f32){
 pane=1.;
 room=smoothstep(seed-.024,seed+.024,scene.night.x)*scene.solar.w*(.48+.67*fract(seed*43.));
}
fn highlight(n:vec3<f32>,v:vec3<f32>,l:vec3<f32>,rough:f32)->f32{
 let nl=max(dot(n,l),0.);
 let nv=max(dot(n,v),.001);
 let halfVec=(v+l)/max(length(v+l),.0001);
 let nh=max(dot(n,halfVec),0.);
 let a2=rough*rough*rough*rough;
 let k=(rough+1.)*(rough+1.)*.125;
 let f=.04+.96*pow(1.-clamp(dot(v,halfVec),0.,1.),5.);
 let denom=nh*nh*(a2-1.)+1.;
 let d=a2/(3.14159*denom*denom);
 return min(.23,d*f*nl/(4.*mix(nl,1.,k)*mix(nv,1.,k)));
}
// District façades share a 3 by 3.2 unit grid with the instanced trim.
// The compiler fits each wall to an integer number of bays and storeys.
fn district(v:Output,normal:vec3<f32>,view:vec3<f32>,pixel:vec2<f32>)->vec3<f32>{
 let family=v.kind%20;
 let grid=v.uv/vec2(3.,3.2);
 let ij=floor(grid);
 let f=fract(grid);
 let q=abs(f-.5);
 let fine=1.-smoothstep(.016,.084,max(pixel.x,pixel.y));
 let s=noise(ij+round(v.color.rb*255.));
 let ashlar=family==11;
 let brick=family==14;
 let render=family==13 || family==15;
 let modern=family==17;
 let shop=v.kind>=51 && ij.y==0.;
 let door=v.kind<20 && ij.y==0. && i32(ij.x)%5==1;
 let sash=ashlar || family==12 || family==19;
 var wall=v.color;
 if family==16 {
  // Folded cladding with a clerestory and vertically ribbed doors.
  let rib=fract(v.uv.x*4.);
  wall*=1.+fine*(.13*smoothstep(.65,.78,rib)-.12*smoothstep(.85,.95,rib));
  if ij.y==0. && i32(ij.x)%4==1 && f.y<.9 {
    wall=vec3(.24,.29,.31)+.045*step(.55,fract(v.uv.y*7.))*fine;
  }
  if ij.y==1. && f.y>.35 && f.y<.62 && q.x<.46 {pane=1.;wall=vec3(.17,.27,.32);}
  return wall;
 }
 if modern {
   wall*=select(1.,.79,f.y<.078 || q.x>.48);
   if f.y<.035 {wall*=.62;}
 }else if render {
   wall*=1.+fine*.075*(noise(floor(v.uv*65.))-.5);
 }else{
   let scale=select(select(vec2(1.5,2.85),vec2(.98,2.04),ashlar),vec2(4.3,12.5),brick);
   wall*=courses(v.uv*scale,pixel*scale,select(.17,.08,ashlar),select(.135,.08,ashlar));
   if brick{wall=mix(wall,vec3(.77,.66,.55),.26*fine*step(.88,fract(v.uv.y*12.5)));}
 }
 if ashlar && ij.y==0. {
   wall*=1.-.22*step(.88,fract(v.uv.y*2.85))*fine;
 }
 if v.uv.y<.04{return wall*.73;}
 let frame=select(select(vec3(.84,.81,.73),vec3(.22,.30,.32),modern||brick),vec3(.96,.95,.9),render);
 let width=select(select(select(.205,.19,ashlar),.246,family==15||family==18),.358,modern);
 let cap=select(.265,.329,modern);
 let surround=select(select(vec3(.79,.73,.62),vec3(.62,.41,.32),family==12),frame,render||modern);
 let glass=mix(vec3(.093,.14,.18),vec3(.31,.41,.46),s*.5+f.y*.36);

 if shop{
  let fascia=select(vec3(.12,.26,.23),vec3(.36,.15,.12),v.color.r>.7);
  if f.y<.13 || f.y>.74 || q.x>.464 {return fascia;}
  if q.x<.014||abs(f.y-.61)<.014 {return fascia;}
  pane=1.;
  return glass*.8;
 }
 if door{
   let arch=ashlar&&length(vec2((f.y-.59)*.94,q.x))<.204;
   if (q.x<.23 && f.y<.74)||arch{
    if arch&&f.y>.67 {pane=1.;return glass;}
    if q.x>.173||f.y>.67 {return surround;}
    let paint=select(vec3(.13,.24,.22),vec3(.29,.1,.097),s>.56);
    let panel=abs(fract(vec2(f.x*6.,f.y*4.5))-.5);
    return paint*(.74+.26*step(max(panel.x,panel.y),.39));
   }
 }else{
   if q.x<width+.048&&q.y<cap+.036 {wall=surround*select(1.,.76,f.y>.74);}
   if q.x<width&&q.y<cap {
    let rim=q.x>width-.022||q.y>cap-.02;
    let bar=q.x<.009 || (q.y<.011 && !modern);
    let divider=sash && fine>.25 && (abs(q.x-width*.37)<.006 || abs(q.y-.123)<.005);
    let transom=!sash && abs(f.y-.64)<.012;
    if !(rim||bar||divider||transom){window(s);}
    return select(glass,frame,rim||bar||divider||transom);
   }
 }
 if f.y>.965 && !modern && !render{wall*=.88;}
 return wall;
}
fn facade(v:Output,normal:vec3<f32>,view:vec3<f32>,footprint:vec2<f32>)->vec3<f32>{
 // Match the shared style codes. Buildings with real entrance geometry
 // never get an additional generic door in the wall shader.
 // Legacy relief adds 65 to a simple wall style. Its actual upper
 // windows already have a mesh, including the frames and sills.
 let relief=v.kind>65;
 let style=select(v.kind,v.kind-65,relief);
 let kind=style%20;
 if kind>=11{return district(v,normal,view,footprint);}
 let shop=kind==8 || kind>=10;
 let modern=kind==4 || shop;
 let arch=kind==9;
 let size=vec2(select(select(2.9,3.45,kind>2),2.1,modern),select(3.25,3.95,kind>5));
 let grid=v.uv/size;
 let cell=floor(grid);
 let local=fract(grid);
 let seed=noise(cell+round(v.color.rb*255.));
 let door=style<20 && cell.y==0. && i32(cell.x)%5==1;
 let width=select(select(.19,.308,arch),.412,modern);
 let scale=vec2(1.13,2.6);
 var wall=v.color*courses(v.uv*scale,footprint*scale,.15,.16);
 var q=abs(local-.5);
 if door {q.y=local.y*.34;}
 if arch && local.y>.58 {q.y+=q.x*q.x*1.8;}
 if kind!=5 && v.uv.y > -.03 && (!relief || cell.y==0.) {
   if q.x<width+.052 && q.y<.291 {
     wall*=select(.82,1.15,local.y<.5 || local.x<.5);
     if q.y>.26 && local.y<.5 {wall*=1.12;}
   }
   if q.x<width+.018 && q.y<.26 {wall=vec3(.15,.16,.16);}
   if q.x<width && q.y<.243 {

     var glass=mix(vec3(.115,.166,.198),vec3(.52,.65,.72),seed*.45+local.y*.44);

     if shop {glass=mix(vec3(.08,.136,.15),vec3(.35,.47,.55),local.y);}

     if local.y>.68 {glass*=.76;}
     if door {
       glass=mix(vec3(.09,.21,.19),vec3(.32,.14,.11),seed);
       if local.y>.6 {pane=1.;glass=vec3(.23,.31,.35);}
       else if abs(q.x-.092)<.068 && abs(fract(local.y*3.4)-.5)<.38 {glass*=.67;}
     }else{
       let frame=select(vec3(.83,.8,.72),vec3(.15,.2,.21),shop);
       if q.x<.009 || q.y<.011 {glass=frame;}else if !shop || (v.uv.y>=.8&&local.y<=.82){window(seed);}
       // Fine sash bars disappear before they alias.
       if !modern && max(footprint.x,footprint.y)<.045 &&
          (abs(q.x-width*.5)<.004 || abs(q.y-.122)<.004) {glass=mix(glass,frame,.7);}
     }
     wall=glass;
   }
 }
 if shop && v.uv.y<.8 {wall=vec3(.23,.225,.215);}
 if shop && local.y>.82 {wall=vec3(.18,.23,.245);}
 if v.uv.y>0. && local.y>.93 {wall*=.84;}
 return wall*(.73+.27*smoothstep(-1.,4.,v.uv.y));
}
// Scope metal to existing gilded survey details, using position AND the
// original palette. None of the underlying vertex colours are rewritten.
fn gilded(p:vec3<f32>,t:vec3<f32>)->bool{
 let rgb=pack4x8unorm(vec4(t.bgr,0.));
 if rgb==0xe8b752u{return distance(p.xz,vec2(2470.8,-1156.6))<12.;}
 if rgb==0xb19148u{return distance(p.xz,vec2(3225.,-1642.))<32.||distance(p.xz,vec2(2092.,-1325.))<60.;}
 if rgb==0xe3b95bu{return distance(p.xz,vec2(4388.9,-1415.))<65.||distance(p.xz,vec2(3272.,-1110.))<40.;}
 return false;
}
fn brdf(n:vec3<f32>,v:vec3<f32>,l:vec3<f32>,albedo:vec3<f32>,rough:f32,metal:bool,leaf:f32)->vec3<f32>{
 let cosine=dot(n,l);
 let scatter=leaf*(.27*max(0.,-cosine)+.14*pow(max(0.,dot(v,-l)),3.));
 let diffuse=albedo*(max(cosine,0.)+scatter)*select(1.,.16,metal);
 if scene.effects.x<.5||cosine<=0.{return diffuse;}
 let spec=highlight(n,v,l,rough);
 return diffuse+select(vec3(spec),albedo*spec*9.,metal);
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
fn lampVisibility(mask:vec4<f32>,sector:i32,r:f32)->f32{
 let bin=sector&15;
 let bits=u32(mask[bin/4]);
 let stop=f32((bits>>u32(6*(bin%4)))&63u)*.25;
 return 1.-smoothstep(stop+.2,stop+.82,r);
}
fn illuminate(v:Output,n:vec3<f32>,view:vec3<f32>,base:vec3<f32>,leaf:f32,d:f32)->vec4<f32>{
 if scene.map.x>=2.{return vec4(base*lighting(n),1.);}
 let metal=v.kind==0&&gilded(v.world,v.color);
 let polished=v.kind%20==11||v.kind == -5;
 var rough=select(.87,.54,polished);
 if v.kind == -13||v.kind == -12{rough=.98;}
 if v.kind == -2||v.kind == -4{rough=.64;}
 if metal{rough=.285;}
 rough=mix(rough,.16,pane);
 let albedo=base*base;
 let f=field(v.world,n,d);
 var indirect=skyFill(n,f);
 if scene.effects.y>0.&&v.kind>0&&v.kind<=65&&abs(n.y)<.35{
   indirect*=1.-.18*(1.-smoothstep(-.12,.68,v.uv.y))*(1.-smoothstep(18.,90.,d));
 }
 var c=albedo*indirect;
 let sun=scene.sun.xyz;
 let occlusion=shade(v.world,n);
 c+=brdf(n,view,sun,albedo,rough,metal,leaf)*beam()*(1.-occlusion);
 let fresnel=pow(1.-clamp(dot(n,view),0.,1.),5.);
 var reflectivity=0.;
 if scene.effects.x>0.&&(pane>0.||metal){
   let sky=horizon(reflect(-view,n));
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
     let power=scene.solar.w*light.w*visibility*(1.-smoothstep(70.,185.,d))*(1.-smoothstep(8.,15.,r));
     let pool=46.*(.27+.73*max(0.,l.y))/(2.+r2);
     let glow=2.8*(1.-smoothstep(.13,.43,r));
     c+=vec3(1.,.643,.329)*power*(glow+pool*brdf(n,view,l,albedo,rough,metal,leaf));
   }
 }
 var rooms=1.;
 if v.kind!=100 && v.kind!= -1 {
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
 return vec4(airlight(display(c*scene.screen.w),-view,d,v.world.y),alpha);
}
@fragment fn fragment(v:Output)->@location(0) vec4<f32>{
 if v.kind==102 {
   return vec4(skyColor(normalize((scene.inverse_view*vec4(v.world.xy,1.,1.)).xyz)),1.);
 }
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
 let buildingMap=scene.map.x==1.;
 var base=v.color;
 var leaf=0.;
 let ground=v.kind==100;
 if scene.map.x>=2. && ground {return vec4(mapGround(v.world,normal,base,false),1.);}
 if ground && coveredGround(v.uv){discard;}
 if v.kind==101 {
   return vec4(seaLight(v.world,normal,-view,d),1.);
 }
 // Legacy arch meshes use an untagged deck. Only drape paint on the
 // upper carriageway, keeping the intersecting lower street separate.
 var deck=v.kind == -3;
 if v.kind==0 && normal.y>.98 && (d<70. || (buildingMap && d<900.)) {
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
   let offset=v.world.xz-scene.paint.xy;
   let extent=max(abs(offset.x),abs(offset.y));
   let paintRange=select(70.,1050.,buildingMap);
   if scene.paint.z>0. && extent<scene.paint.z*.5 && d<paintRange {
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
     let weight=(1.-smoothstep(select(.47,.43,buildingMap),.5,extent/scene.paint.z))*(1.-smoothstep(select(.68,.77,buildingMap)*paintRange,paintRange,d));
     leaf=mix(leaf,1.-smoothstep(.02,.072,distance(paint.rgb,vec3(.451,.553,.282))),weight*paint.a);
     base=mix(base,base*(1.-paint.a)+paint.rgb,weight);
     let sett=1.-smoothstep(.013,.045,distance(paint.rgb,vec3(.533,.471,.416)));
     let paving=1.-smoothstep(.013,.045,distance(paint.rgb,vec3(.714,.678,.620)));
     base*=mix(1.,courses(v.world.xz*vec2(6.4,3.6),pixel.xz*vec2(6.4,3.6),.37,.45),weight*sett);
     base*=mix(1.,courses(v.world.xz*vec2(1.3,1.85),pixel.xz*vec2(1.3,1.85),.12,.26),weight*paving);
   }
 }
 if ground {
  for(var i=0;i<16;i+=2){
   let a=scene.portals[i];
   let b=scene.portals[i+1];
   let p=v.world.xz-a.xy;
   if abs(dot(p,a.zw))<b.x && abs(dot(p,vec2(-a.w,a.z)))<b.y {discard;}
  }
  base*=1.+(.08*(noise(floor(v.world.xz*8.))-.5)+.09*(noise(floor(v.world.xz*51.))-.5))*(1.-smoothstep(4.,48.,d));
 }else if v.kind == -15 {
  // Civic and shop glazing reflects without adding household occupancy.
  pane=1.;
 }else if v.kind == -11 {
  window(noise(floor(v.world.xz*.38)+floor(v.world.y/3.2)));
  if scene.effects.y>0. {
    // Jamb and lintel shade in the recessed pane.
    base*=.76+.24*smoothstep(0.,.095,min(abs(v.uv.x),abs(v.uv.y)));
  }
 }else if v.kind == -1 {
  if canopy(v.world){discard;}
  leaf=1.;
  let grain=leafNoise(v.world*9.);
  let cluster=leafNoise(v.world*2.4);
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
  base*=mix(1.,.96+.13*noise(floor(block))-.13*smoothstep(.46,.5,joint),stoneFade);
  if v.uv.y>0. && v.uv.y<.45 { base*=.77; }
 }else if v.kind>0 && v.kind<=95 && (buildingMap || d<scene.sun.w) {
  let travelFade=max(smoothstep(.6*scene.sun.w,scene.sun.w,d),smoothstep(.38,1.5,max(footprint.x,footprint.y)));
  let mapFade=max(smoothstep(.19,.87,d*scene.effects.w),smoothstep(.32,1.05,max(wallPixel,floorPixel)));
  let fade=select(travelFade,mapFade,buildingMap);
  if fade<1. {
    base=mix(facade(v,normal,view,footprint),base,fade);
    // Fade the material along with the colour at the façade cutoff.
    pane*=1.-fade;
    room*=1.-fade;
  }
 }else if v.kind==0 && abs(normal.y)<.25 && d<scene.sun.w {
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
  base*=mix(1.,stone-.12*mortar,broad*fade);
 }else if v.kind == -2 || v.kind == -4 {
  let size=select(vec2(.32,.21),vec2(1.07,4.6),v.kind == -4);
  let axis=normal.xz/max(length(normal.xz),.001);
  let slope=vec2(dot(axis,v.world.zx*vec2(1.,-1.)),dot(axis,v.world.xz));
  let roof=select(v.world.xz,slope,length(normal.xz)>.04);
  base*=courses(roof/size,pixel.xz/size,.19,.24);
 }else if v.kind == -5 || v.kind == -13 {
  let along=abs(normal.z)>abs(normal.x);
  let scale=vec2(1.09,2.55);
  let pattern=select(v.world.zy,v.world.xy,along)*scale;
  if v.kind == -13 {
   let mineral=crag_noise(pattern*vec2(.38,.09));
   let fleck=crag_noise(pattern*vec2(1.,.56));
   base*=.975+.32*(mineral-.5)+.27*(fleck-.5);
  }
  base*=courses(pattern,select(pixel.zy,pixel.xy,along)*scale,.12,.28);
 }else if v.kind == -6 {
  let scale=vec2(1.3,1.85);
  base*=courses(v.world.xz*scale,pixel.xz*scale,.12,.27);
 }else if v.kind == -12 {
  // Same world-space fractures and distance filter as the web material.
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
  base*=courses(v.uv.yx*scale,footprint.yx*scale,.44,.48);
 }else if v.kind == -8 {
  base*=.9+.22*(noise(floor(v.uv*vec2(7.,43.)))-.5)-.28*(1.-smoothstep(0.,.055,fract(v.uv.x*6.)));
 }else if v.kind == -9 {
  let x=abs(v.uv.y);
  let tie=abs(fract(v.uv.x/.62)-.5)*.62;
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
 let micro=(noise(floor(v.world.xz*37.+v.world.y*43.))-.5)*(1.-smoothstep(4.,31.,d));
 if pane==0. {base*=1.+micro*scene.quality.w*select(.042,.093,leaf>.5);}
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
