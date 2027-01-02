// Orthophotos and masks are north-up, in survey coordinates.
@group(0) @binding(6) var water:texture_2d<f32>;
@group(0) @binding(7) var resident:texture_2d<f32>;
@group(0) @binding(8) var cover:texture_2d<f32>;
@group(0) @binding(9) var overview:texture_2d<f32>;
@group(0) @binding(10) var cutout:texture_2d<f32>;
@group(0) @binding(11) var network:texture_2d<f32>;
@group(0) @binding(12) var aerial:texture_2d<f32>;
@group(0) @binding(13) var detail:texture_2d<f32>;

struct Patch { area:vec4f, raster:vec4f }
@group(1) @binding(0) var<uniform> tile:Patch;
@group(1) @binding(1) var top:texture_2d<f32>;
@group(1) @binding(2) var base:texture_2d<f32>;

fn inside(uv:vec2f)->bool{return all(uv>=vec2f(0))&&all(uv<vec2f(1));}
fn nearest(tex:texture_2d<f32>,uv:vec2f)->vec4f{
 let size=vec2i(textureDimensions(tex));
 return textureLoad(tex,clamp(vec2i(uv*vec2f(size)),vec2i(0),size-1),0);
}
fn wetness(p:vec2f)->f32{
 return textureSampleLevel(water,smoothSampler,(p-vec2f(scene.bounds.x,scene.land.z))/(vec2f(textureDimensions(water))*4.),0.).r;
}
fn height(tex:texture_2d<f32>,p:vec2i)->f32{
 return textureLoad(tex,clamp(p,vec2i(0),vec2i(textureDimensions(tex))-1),0).r;
}
fn interpolate(tex:texture_2d<f32>,xy:vec2f,fallback:f32)->f32{
 let i=vec2i(floor(xy));
 let raw=vec4f(height(tex,i),height(tex,i+vec2i(1,0)),height(tex,i+vec2i(0,1)),height(tex,i+1));
 let h=select(raw,vec4f(fallback),raw<vec4f(-9000.));
 let t=fract(xy);
 return mix(mix(h.x,h.y,t.x),mix(h.z,h.w,t.x),t.y);
}
// Centred survey differences span 10 m at native resolution. Clamp the
// sampling interval itself along survey boundaries.
fn gradient(p:vec2i,r:i32,spacing:f32)->vec2f{
 let a=max(p-r,vec2i(0));
 let b=min(p+r,vec2i(textureDimensions(top))-1);
 let ends=vec4f(height(top,vec2i(a.x,p.y)),height(top,vec2i(p.x,a.y)),height(top,vec2i(b.x,p.y)),height(top,vec2i(p.x,b.y)));
 if any(ends<vec4f(-9000.)){return vec2f(-9999.);}
 return (ends.zw-ends.xy)/(max(vec2f(1),vec2f(b-a))*spacing);
}
fn scaled(y:f32)->f32{return scene.map.y+(y-scene.map.y)*scene.map.x;}
struct Ground {
 @builtin(position) clip:vec4f,
 @location(0) world:vec3f,
 @location(1) sample:vec4f,
 @location(2) edge:vec3f,
}
@vertex fn survey(@location(0) uv:vec3f)->Ground{
 let p=tile.area.xy+uv.xz*tile.area.z;
 let step=tile.area.z/tile.area.w;
 let xy=tile.raster.xy+uv.xz*tile.area.w;
 let cell=vec2i(floor(xy));
 let h=height(top,cell);
 let ground=height(base,cell);
 let level=interpolate(top,xy-.5,max(-10.,h));
 var bare=level;
 if tile.raster.z>0.{bare=interpolate(base,xy-.5,max(-10.,ground));}
 let relief=max(0.,level-bare);
 var y=scaled(bare)+relief;
 if tile.raster.z==0. && wetness(p)>.56{y=scaled(0.);}
 let outside=any(p<scene.bounds.xy+.1)||any(p>scene.bounds.zw-.1);
 if uv.y<0.{y=select(y-(20.+step*3.)*scene.map.x,min(-400.,y-20.),outside);}
 var slope=vec2f(0);
 if scene.map.w==0.{slope=gradient(cell,1,step);}
 let normal=normalize(vec3f(-slope.x,.30,-slope.y));
 let shade=dot(normal,normalize(vec3f(-.72,.65,-.47)));
 var grade=0.;
 if scene.map.w==0. && scene.layer.x>0. && tile.raster.z==0.{
  let g=gradient(cell,max(1,i32(round(5./step))),step);
  grade=select(length(g)*100.,-1.,g.x< -9000.);
 }
 let world=vec3f(p.x,y,p.y);
 return Ground(scene.projection*vec4f(world-scene.eye.xyz,1.),world,
 vec4f(level,relief,grade,shade),vec3f(f32(min(h,ground)> -9000.),-uv.y,select(0.,-uv.y,outside)));
}

fn palette(value:f32,slope:bool)->vec3f{
 var colors=array<vec3f,7>(vec3f(.09,.28,.58),vec3f(.05,.69,.82),vec3f(.14,.84,.64),vec3f(.8,.9,.39),vec3f(1.,.67,.23),vec3f(1.,.32,.21),vec3f(1.,.82,.7));
 var stops=array<f32,7>(-3.,40.,78.,130.,185.,245.,325.);
 if slope{
  if value<0.{return vec3f(.36,.44,.48);}
  colors=array<vec3f,7>(vec3f(.08,.46,.52),vec3f(.16,.78,.61),vec3f(.92,.86,.39),vec3f(1.,.53,.22),vec3f(.92,.24,.25),vec3f(.5,.17,.36),vec3f(.5,.17,.36));
  stops=array<f32,7>(0.,3.,6.,9.,12.,16.,100.);
 }
 var c=colors[0];
 for(var i=1;i<7;i++){c=mix(c,colors[i],smoothstep(stops[i-1],stops[i],value));}
 return c;
}
fn orthophoto(p:vec2f)->vec4f{
 let t=scene.transform;
 let m=t[0].xy+p.x*(t[0].zw+t[1].zw*p.x+t[2].xy*p.y)+p.y*(t[1].xy+t[2].zw*p.y);
 let uv=(m-scene.mosaic.xy)/scene.mosaic.z+.5;
 let c=textureSampleLevel(detail,smoothSampler,uv,0.).rgb;
 let edge=min(uv,1.-uv);
 return vec4f(c,scene.mosaic.w*smoothstep(0.,.075,min(edge.x,edge.y))*smoothstep(.015,.075,max(c.x,max(c.y,c.z))));
}
fn lake(p:vec2f,d:f32)->vec3f{
 let wave=sin(dot(p,vec2f(.3,.47))+sin(.18*p.x))*sin(dot(p,vec2f(.1,-.62)));
 return mix(vec3f(.11,.34,.43),vec3f(.28,.51,.61),smoothstep(0.,4500.,d))+.048*wave*(1.-smoothstep(40.,600.,d));
}
fn litGround(world:vec3f,n:vec3f,c:vec3f)->vec4f{
 let r=world-scene.eye.xyz;
 if scene.map.w==0.{return vec4f(c,1.);}
 return lightSurface(Output(vec4f(0),world,c,vec2f(0),-20,r,0.),n,normalize(-r),c,false);
}
@fragment fn groundPixel(g:Ground)->@location(0) vec4f{
 let p=g.world.xz;
 let n=surfaceNormal(g.world-scene.eye.xyz);
 let width=max(.01,fwidth(g.sample.x));
 let footprint=fwidth(p);
 let pixel=fwidth(g.world);
 let raised=tile.raster.z>0.;
 let wet=wetness(p);
 let uv=(p-scene.bounds.xy)/(scene.bounds.zw-scene.bounds.xy);
 let loaded=nearest(resident,uv).r>.5;
 if g.edge.x<.999 || wet>.56 || (raised&&(g.sample.y<.35||loaded||wet>.27)){discard;}
 let dynamic=scene.map.w>0.;
 if !raised && loaded{
  for(var i=0u;i<OPENINGS;i++){
   let o=scene.openings[i];
   let v=p-o.centerAxis.xy;
   let axis=o.centerAxis.zw;
   let localXY=vec2f(dot(axis,v),dot(vec2f(-axis.y,axis.x),v));
   if all(abs(localXY)<o.extentCell.xy)&&textureLoad(resident,vec2i(o.extentCell.zw),0).r>.5{discard;}
  }
 }
 // The street stencil and the water raster are plan views. Draping
 // either over a near-vertical bank cuts holes or paints waterfalls.
 let bank=dynamic && !raised && abs(n.y)<.45;
 if dynamic && !raised && !bank && scene.cutout.z>0.{
  let coord=(p-scene.cutout.xy)/scene.cutout.z;
  if inside(coord)&&nearest(cutout,coord).a>.96{discard;}
 }
 let slope=scene.layer.x>0.;
 let satellite=scene.layer.y>0.;
 let h=g.sample.x;
 let sun=g.sample.w;
 var c:vec3f;
 if !dynamic && !satellite{
  c=palette(select(h,g.sample.z,slope),slope);
 if slope{c=select(mix(c,vec3f(.18,.26,.3),.19),vec3f(.49,.56,.6),raised);}
 let step=select(20.,.5,slope);
 let line=abs(h-step*round(h/step));
 c*=clamp(.64+.62*sun,.32,1.23)*(1.-select(.14,.24,slope)*(1.-smoothstep(0.,width,line))*(1.-smoothstep(3.,8.,width)));
 }else if !dynamic{
  let t=scene.satellite;
  let center=t.xy+vec2f(dot(t.zw,p),dot(vec2f(-t.w,t.z),p));
  let img=textureSampleLevel(aerial,smoothSampler,center/vec2f(textureDimensions(aerial)),0.);
  let fine=orthophoto(p);
  let roof=select(1.,smoothstep(.28,.82,abs(n.y)),raised);
  c=select(vec3f(.6,.6,.52),vec3f(.67,.62,.53),raised)*(.72+.38*sun);
  c=mix(c,img.rgb*(.86+.18*sun),roof*img.a*scene.layer.z);
  c=mix(c,fine.rgb*(.94+.12*sun),fine.a*roof);
 }else{
  let localUV=(p-scene.land.xy)/vec2f(textureDimensions(cover));
  let distant=textureSampleLevel(overview,smoothSampler,uv,0.).rgb;
  let code=u32(round(nearest(cover,localUV).r*255.))%8u;
  let colors=array<vec3f,8>(vec3f(.63,.59,.54),vec3f(.45,.56,.3),vec3f(.22,.4,.5),vec3f(.33,.35,.37),vec3f(.72,.67,.58),vec3f(.33,.35,.37),vec3f(.48,.54,.36),vec3f(.48,.54,.36));
  c=select(vec3f(.48,.54,.36),vec3f(.35,.39,.44),raised);
  if scene.land.w>0.{c=distant;}
  if !raised && (loaded||scene.map.z>0.){
   let edge=abs(localUV-.5);
   let turf=inside(localUV)&&code==1u;
   var soil=select(c,colors[code],inside(localUV));
   if turf{let grass=orthophoto(p);soil+=.08*(noise(floor(p*8.))-.5)+.15*grass.a*(grass.rgb-.4);}
   let weight=select(1.-smoothstep(.46,.5,max(edge.x,edge.y)),1.,scene.map.z>0.);
   let dist=distance(g.world,scene.eye.xyz);
   if bank && (code==2u || wet>.27){soil=colors[0];}
   if baked() && dist<2.5*reach() && (code!=2u || bank) {
    let rock=abs(n.y)<.73;
    let grass=turf || (soil.g>soil.r*1.045 && soil.g>soil.b*1.17);
    let layer=select(select(19,20,grass),21,rock);
    let amount=1.-smoothstep(.58*reach(),2.5*reach(),dist);
    let scale=select(.204,.125,rock);
    let coords=select(p,vec2f(p.x+p.y,g.world.y),rock);
    let span=select(footprint,vec2f(pixel.x+pixel.z,pixel.y),rock);
    let sample=surfaceTile(layer,coords*scale,span*scale,vec3f(1,0,0),select(vec3f(0,0,1),vec3f(0,1,0),rock),amount);
    let stain=textureSampleLevel(materials,materialSampler,p*.036,10,log2(max(1.,length(pixel)*15.)));
    let tint=select(vec3f(.91,.9,.88)+vec3f(.23,.18,.1)*(stain.r-.5),vec3f(.8,.88,.81)+vec3f(.5,.32,-.12)*(stain.g-.5),grass);
    soil*=mix(vec3f(1.),tint*mix(1.,sample,.83),amount);
   }
   if bank {c=soil;}else{c=mix(c,paving(g.world,soil,footprint),weight);}
  }
 }
 if satellite && !dynamic && !raised && scene.road.z>0. && g.edge.y==0. {
  let near=1.-smoothstep(90.,330.,distance(p,scene.eye.xz));
  c=mix(c,paving(g.world,c,footprint),near);
 }
 if !raised && scene.streets.z>0. && g.edge.y==0.{
  let coord=(p-scene.streets.xy)/scene.streets.z;
  if inside(coord){
   let ink=textureSampleLevel(network,smoothSampler,coord,0.);
   c=mix(c,ink.rgb,ink.a*select(select(.93,.52,satellite),select(.8,.32,ink.r>.7),slope));
  }
 }
 if wet>.27 && !bank && g.edge.y==0.{
  c=lake(p,distance(scene.eye.xz,p));
  // The coarse water mask also covers roads above culverts.
  if dynamic && loaded && !raised {c=paving(g.world,c,footprint);}
 }
 if g.edge.z>0.{c=mix(c*.45,vec3f(.02,.065,.1),sqrt(g.edge.z));}
 return litGround(g.world,n,c);
}

@vertex fn coast(@location(0) v:vec3f)->Output{
 let pixel=(v.xz-vec2f(scene.bounds.x,scene.land.z))*.25;
 let bank=nearest(water,pixel/vec2f(textureDimensions(water))).r*255.;
 let y=select(0.,bank,v.z<scene.bounds.y&&bank<64.);
 return output(vec3f(v.x,scaled(y),v.z),vec3f(0),vec2f(0),-20);
}
@fragment fn seaPixel(v:Output)->@location(0) vec4f{
 let p=v.world.xz;
 var n=surfaceNormal(v.relative);
 let sea=wetness(p)>.56;
 if !sea && p.y>=scene.bounds.y{discard;}
 let d=length(v.relative);
 var c=select(vec3f(.4,.5,.3),lake(p,d),sea);
 if sea && baked() && d<2200. {
  let lod=log2(max(1.,d*.055));
  let swell=textureSampleLevel(materials,materialSampler,p*.024,22,lod);
  let chop=textureSampleLevel(materials,materialSampler,p.yx*.119,22,lod+1.75);
  let amount=1.-smoothstep(780.,2200.,d);
  let slope=(swell.gb-.5)*.29+(chop.bg-.5)*.17;
  n=normalize(n+amount*vec3f(slope.x,0.,slope.y));
  c+=amount*((swell.r-.5)*.42+(chop.r-.5)*.29)*day();
 }
 if scene.map.w==0. {return vec4f(c,1.);}
 var rgb=surfaceColour(v,n,normalize(-v.relative),c,false);
 if sea {
    let reflection=skyColor(reflect(normalize(v.relative),n));
    if scene.outputRange.x>0.{
      rgb=mix(rgb,authoredLight(reflection),.32);
    }else{rgb=mix(rgb,reflection,.32);}
 }
 return presentLight(rgb);
}
