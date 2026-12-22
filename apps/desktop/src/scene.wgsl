struct Scene {
  projection: mat4x4<f32>,
  eye: vec4<f32>,
  sun: vec4<f32>,
  portals: array<vec4<f32>,16>,
  paint: vec4<f32>,
  sun_matrix: mat4x4<f32>,
  map: vec4<f32>,
  area: vec4<f32>
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var network:texture_2d<f32>;
@group(1) @binding(0) var streets: texture_2d<f32>;
@group(1) @binding(1) var streetSampler: sampler;
@group(2) @binding(0) var plan: texture_2d<f32>;
@group(2) @binding(1) var shadow: texture_depth_2d;
@group(2) @binding(2) var shade_sampler: sampler_comparison;
@vertex fn sun_vertex(@location(0) pos:vec3<f32>)->@builtin(position) vec4<f32>{
 return scene.sun_matrix*vec4(pos,1.);
}
fn shade(pos:vec3<f32>,normal:vec3<f32>)->f32{
 if scene.paint.w==0. || dot(normal,scene.sun.xyz)<=0. {return 0.;}
 let q=scene.sun_matrix*vec4(pos+normal*.09,1.);
 let falloff=1.-smoothstep(.68,.97,max(abs(q.x),abs(q.y)));
 if falloff==0. || q.z<0. || q.z>1. {return 0.;}
 let uv=q.xy*vec2(.5,-.5)+.5;
 let lit=textureSampleCompareLevel(shadow,shade_sampler,uv,q.z-.00004);
 return (1.-lit)*falloff;
}
struct Output {
 @builtin(position) clip:vec4<f32>,
 @location(0) world:vec3<f32>,
 @location(1) color:vec3<f32>,
 @location(2) uv:vec2<f32>,
 @location(3) @interpolate(flat) kind:i32
}
fn project(pos:vec3<f32>)->vec4<f32>{
 let scaled=pos+vec3(0.,(pos.y-scene.map.z)*(scene.map.y-1.),0.);
 return scene.projection*vec4(scaled-scene.eye.xyz,1.);
}
@vertex fn vertex(@location(0) pos:vec3<f32>, @location(1) packed:u32, @location(2) uv:vec2<f32>)->Output{
 var v:Output;
 v.clip=project(pos);
 v.world=pos;
 v.color=unpack4x8unorm(packed).bgr;
 v.uv=uv;
 v.kind=bitcast<i32>(packed)>>24u;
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
// Close and distant meshes use the same sun and sky light. Visibility
// controls culling only, so crossing a cell boundary never changes haze.
fn lighting(n:vec3<f32>)->vec3<f32>{
 let diffuse=max(dot(n,scene.sun.xyz),0.);
 return vec3(.645,.682,.732)+.115*n.y+vec3(.46,.404,.323)*diffuse;
}
fn surfaceNormal(pos:vec3<f32>)->vec3<f32>{
 let side=cross(dpdy(pos),dpdx(pos));
 return normalize(select(-side,side,dot(side,scene.eye.xyz-pos)>0.));
}
@vertex fn distant(@location(0) pos:vec3<f32>,@location(1) packed:u32)->Output{
 var v:Output;
 v.clip=project(pos);
 v.world=pos;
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
 if scene.map.x==3. {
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
 return mix(c*(1.-.22*contour)*(.73+.34*max(0.,dot(n,scene.sun.xyz))),vec3(.15,.23,.29),.58*max(road,railway));
}
@fragment fn distant_fragment(v:Output)->@location(0) vec4<f32>{
 let n=surfaceNormal(v.world);
 if scene.map.x>=2. && v.kind==0 {discard;}
 if scene.map.x>0. && v.kind==100 {return vec4(mapGround(v.world,n,v.color*lighting(n),true),1.);}
 return vec4(select(v.color*lighting(n),v.color,v.kind==101),1.);
}

// Offset alternating courses. Suppress subpixel joints at grazing angles.
fn courses(coord:vec2<f32>,pixel:vec2<f32>,variation:f32,depth:f32)->f32{
 let xy=coord+vec2(fract(floor(coord.y)*.5),0.);
 let edge=.5-abs(fract(xy)-.5);
 let joint=1.-smoothstep(vec2(0.),vec2(.04)+pixel,edge);
 let fade=1.-smoothstep(.15,.87,max(pixel.x,pixel.y));
 return 1.+fade*((noise(floor(xy))-.5)*variation-max(joint.x,joint.y)*depth);
}
fn facade(v:Output,normal:vec3<f32>,view:vec3<f32>,footprint:vec2<f32>)->vec3<f32>{
 // Match the shared style codes. Buildings with real entrance geometry
 // never get an additional generic door in the wall shader.
 let kind=v.kind%20;
 let shop=kind==8 || kind>=10;
 let modern=kind==4 || shop;
 let arch=kind==9;
 let size=vec2(select(select(2.9,3.45,kind>2),2.1,modern),select(3.25,3.95,kind>5));
 let grid=v.uv/size;
 let cell=floor(grid);
 let local=fract(grid);
 let seed=noise(cell+floor(v.color.r*100.));
 let door=v.kind<20 && cell.y==0. && i32(cell.x)%5==1;
 let width=select(select(.19,.308,arch),.412,modern);
 let scale=vec2(1.13,2.6);
 var wall=v.color*courses(v.uv*scale,footprint*scale,.15,.16);
 var q=abs(local-.5);
 if door {q.y=local.y*.34;}
 if arch && local.y>.58 {q.y+=q.x*q.x*1.8;}
 if kind!=5 && v.uv.y > -.03 {
   if q.x<width+.052 && q.y<.291 {
     wall*=select(.82,1.15,local.y<.5 || local.x<.5);
     if q.y>.26 && local.y<.5 {wall*=1.12;}
   }
   if q.x<width+.018 && q.y<.26 {wall=vec3(.15,.16,.16);}
   if q.x<width && q.y<.243 {
     let angle=1.-abs(dot(view,normal));
     var glass=mix(vec3(.115,.166,.198),vec3(.52,.65,.72),seed*.45+local.y*.44);
     if seed>.94 {glass=vec3(.92,.75,.48);}
     if shop {glass=mix(vec3(.08,.136,.15),vec3(.35,.47,.55),local.y);}
     glass=mix(glass,vec3(.66,.78,.85),.54*angle*angle);
     if local.y>.68 {glass*=.76;}
     if door {
       glass=mix(vec3(.09,.21,.19),vec3(.32,.14,.11),seed);
       if local.y>.6 {glass=vec3(.23,.31,.35);}
       else if abs(q.x-.092)<.068 && abs(fract(local.y*3.4)-.5)<.38 {glass*=.67;}
     }else{
       let frame=select(vec3(.83,.8,.72),vec3(.15,.2,.21),shop);
       if q.x<.009 || q.y<.011 {glass=frame;}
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
@fragment fn fragment(v:Output)->@location(0) vec4<f32>{
 if v.kind==102 {
   return vec4(mix(vec3(.64,.814,.925),vec3(.22,.51,.79),smoothstep(-.04,.88,v.uv.y)),1.);
 }
 let d=distance(v.world,scene.eye.xyz);
 let view=normalize(scene.eye.xyz-v.world);
 let normal=surfaceNormal(v.world);
 let pixel=fwidth(v.world);
 let footprint=fwidth(v.uv);
 // A metre of wall can cover many pixels in an overhead map even when
 // the camera is hundreds of metres away. Measure the wall in both axes
 // so that edge-on walls and subpixel windows fade out without shimmer.
 let wallPixel=length(vec2(dpdx(v.uv.x),dpdy(v.uv.x)));
 let floorPixel=length(vec2(dpdx(v.uv.y),dpdy(v.uv.y)));
 let buildingMap=scene.map.x==1.;
 var base=v.color;
 let ground=v.kind==100;
 if scene.map.x>=2. && ground {return vec4(mapGround(v.world,normal,base,false),1.);}
 if v.kind==101 {
   let p=v.world.xz;
   let wave=.027*cos(.31*p.x+.51*p.y)*sin(.44*p.y+sin(.33*p.x));
   return vec4(vec3(.19,.42,.53)+wave*(1.-smoothstep(180.,600.,d)),1.);
 }
 // Legacy arch meshes use an untagged deck. Only drape paint on the
 // upper carriageway, keeping the intersecting lower street separate.
 var deck=v.kind == -3;
 if v.kind==0 && normal.y>.98 && d<46. {
   for(var i=0;i<16;i+=2){
     let a=scene.portals[i];
     let b=scene.portals[i+1];
     let p=v.world.xz-a.xy;
     let across=dot(p,vec2(-a.w,a.z));
     if b.x>0. && abs(dot(p,a.zw))<b.x && abs(across)<b.y+.46 && abs(v.world.y-b.z-across*b.w)<.04 {deck=true;}
   }
 }
 if ground || deck {
   if ground {base=textureSampleLevel(streets,streetSampler,v.uv,0.).rgb;}
   let offset=v.world.xz-scene.paint.xy;
   let extent=max(abs(offset.x),abs(offset.y));
   let paintRange=select(46.,145.,buildingMap);
   if scene.paint.z>0. && extent<scene.paint.z*.5 && d<paintRange {
     let paint=textureSampleLevel(plan,streetSampler,.5+offset/scene.paint.z,0.);
     let weight=(1.-smoothstep(.36,.5,extent/scene.paint.z))*(1.-smoothstep(paintRange*.54,paintRange,d));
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
 }else if v.kind==65 {
  // Upper openings are solid geometry. Keep the ground floor independent
  // of estimated bays and retain the mapped passage and door meshes.
  let block=vec2(v.uv.x*1.6+floor(v.world.y*3.6)*.5,v.world.y*3.6);
  base*=.91+.16*noise(floor(block));
  if v.uv.y>0. && v.uv.y<.45 { base*=.77; }
 }else if v.kind>0 && v.kind<64 && (buildingMap || d<scene.sun.w) {
  let travelFade=max(smoothstep(.6*scene.sun.w,scene.sun.w,d),smoothstep(.38,1.5,max(footprint.x,footprint.y)));
  let mapFade=smoothstep(.32,1.05,max(wallPixel,floorPixel));
  let fade=select(travelFade,mapFade,buildingMap);
  if fade<1. {base=mix(facade(v,normal,view,footprint),base,fade);}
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
 }else if v.kind == -5 {
  let along=abs(normal.z)>abs(normal.x);
  let scale=vec2(1.09,2.55);
  base*=courses(select(v.world.zy,v.world.xy,along)*scale,select(pixel.zy,pixel.xy,along)*scale,.12,.28);
 }else if v.kind == -6 {
  let scale=vec2(1.3,1.85);
  base*=courses(v.world.xz*scale,pixel.xz*scale,.12,.27);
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
 let occlusion=shade(v.world,normal);
 let direct=vec3(.46,.404,.323)*max(dot(normal,scene.sun.xyz),0.);
 return vec4(base*(lighting(normal)-occlusion*direct),1.);
}
