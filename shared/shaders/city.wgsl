fn leafNoise(p:vec3<f32>)->f32{
 let cell=floor(p);
 return noise(cell.xz+cell.y*vec2(7.23,2.65));
}
fn canopy(p:vec3<f32>)->bool{
 if scene.quality.x<.5{return false;}
 return leafNoise(p*3.5)+.58*leafNoise(p*12.)+.28*leafNoise(p*1.4)<.55+.055*scene.quality.x;
}

struct Output {
 @builtin(position) clip:vec4<f32>,
 @location(0) world:vec3<f32>,
 @location(1) color:vec3<f32>,
 @location(2) uv:vec2<f32>,
 @location(3) @interpolate(flat) kind:i32,
 @location(4) relative:vec3<f32>,
 @location(5) @interpolate(flat) baySeed:f32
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
// Only exposed masonry carries a replaceable course pattern. Each
// renderer can substitute a material without projecting it over joinery.
var<private> masonry:f32;
// Bay-local coordinates for the optional baked joinery layers. Zero means
// retain the original treatment, negative values denote a panelled door.
var<private> joinery:vec3<f32>;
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
 let style=v.kind%100;
 let design=v.kind/100%10;
 let doorPaint=v.kind/1000;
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
 let shop=style>=51 && ij.y==0.;
 let door=style<20 && ij.y==0. && i32(ij.x)%5==1;
 let sash=ashlar || family==12 || family==19;
 var wall=v.color;
 if family==16 {
  // Folded cladding with a clerestory and vertically ribbed doors.
  let rib=fract(v.uv.x*4.);
  wall*=1.+fine*(.13*smoothstep(.65,.78,rib)-.12*smoothstep(.85,.95,rib));
  if ij.y==0. && i32(ij.x)%4==1 && f.y<.9 {
    wall=select(vec3(.24,.29,.31),vec3(.62,.19,.17),design==9)+.045*step(.55,fract(v.uv.y*7.))*fine;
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
   masonry=courses(v.uv*scale,pixel*scale,select(.17,.08,ashlar),select(.135,.08,ashlar));
   wall*=masonry;
   if brick{wall=mix(wall,vec3(.77,.66,.55),.26*fine*step(.88,fract(v.uv.y*12.5)));}
 }
 if ashlar && ij.y==0. {
   wall*=1.-.22*step(.88,fract(v.uv.y*2.85))*fine;
 }
 if v.uv.y<.04{return wall*.73;}
 let frame=select(select(vec3(.84,.81,.73),vec3(.22,.30,.32),modern||brick),vec3(.96,.95,.9),render);
 let broad=design==6 || design==7;
 let baseWidth=select(select(select(.205,.19,ashlar),.246,family==15||family==18),.358,modern);
 let width=select(select(baseWidth,.295,broad),.177,design==8);
 let cap=select(select(.265,.329,modern),.192,broad);
 let surround=select(select(vec3(.79,.73,.62),vec3(.62,.41,.32),family==12),frame,render||modern);
 let glass=mix(vec3(.093,.14,.18),vec3(.31,.41,.46),s*.5+f.y*.36);

 if shop{
  masonry=0.;
  let fascia=select(vec3(.12,.26,.23),vec3(.36,.15,.12),v.color.r>.7);
  if f.y<.13 || f.y>.74 || q.x>.464 {return fascia;}
  if q.x<.014||abs(f.y-.61)<.014 {return fascia;}
  pane=1.;
  return glass*.8;
 }
 if door{
   let arch=ashlar&&length(vec2((f.y-.59)*.94,q.x))<.204;
   if (q.x<.23 && f.y<.74)||arch{
    masonry=0.;
    if arch&&f.y>.67 {pane=1.;return glass;}
    if q.x>.173||f.y>.67 {return surround;}
    joinery=vec3((f.x-.5)/.346+.5,f.y/.67,-1.-s);
    var paint=select(vec3(.13,.24,.22),vec3(.29,.1,.097),s>.56);
    switch doorPaint {
      case 1,8: { paint=vec3(.86,.85,.79); }
      case 2: { paint=vec3(.105,.115,.127); }
      case 3: { paint=vec3(.56,.115,.10); }
      case 4: { paint=vec3(.075,.21,.42); }
      case 5: { paint=vec3(.105,.30,.19); }
      case 6: { paint=vec3(.4,.42,.44); }
      case 7: { paint=vec3(.33,.19,.11); }
      default: {}
    }
    let panel=abs(fract(vec2(f.x*6.,f.y*4.5))-.5);
    return paint*(.74+.26*step(max(panel.x,panel.y),.39));
   }
 }else{
   if q.x<width+.048&&q.y<cap+.036 {masonry=0.;wall=surround*select(1.,.76,f.y>.74);}
   if q.x<width&&q.y<cap {
    if !modern || design>0 {joinery=vec3((f-.5)/(2.*vec2(width,cap))+.5,1.+s);}
    let rim=q.x>width-.022||q.y>cap-.02;
    var bar=q.x<.009 || (q.y<.011 && !modern);
    if design>0 {
      // Keep the visible divisions when Blender detail fades out.
      bar=(design==2 && (abs(q.x-width/3.)<.006 || q.y<.01 || abs(q.y-cap*.5)<.006))
        || (design==3 && q.x<.01) || (design==5 && q.y<.012)
        || (design==6 && (abs(f.y-.5-cap*.42)<.011 || (q.x<.008 && f.y>.5+cap*.42)));
    }
    let divider=design==0 && sash && fine>.25 && (abs(q.x-width*.37)<.006 || abs(q.y-.123)<.005);
    let transom=design==0 && !sash && abs(f.y-.64)<.012;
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
 let code=v.kind%100;
 let relief=code>65;
 let style=select(code,code-65,relief);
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
 masonry=courses(v.uv*scale,footprint*scale,.15,.16);
 var wall=v.color*masonry;
 if modern {masonry=0.;}
 var q=abs(local-.5);
 if door {q.y=local.y*.34;}
 if arch && local.y>.58 {q.y+=q.x*q.x*1.8;}
 if kind!=5 && v.uv.y > -.03 && (!relief || cell.y==0.) {
   if q.x<width+.052 && q.y<.291 {
     masonry=0.;
     wall*=select(.82,1.15,local.y<.5 || local.x<.5);
     if q.y>.26 && local.y<.5 {wall*=1.12;}
   }
   if q.x<width+.018 && q.y<.26 {wall=vec3(.15,.16,.16);}
   if q.x<width && q.y<.243 {

     var glass=mix(vec3(.115,.166,.198),vec3(.52,.65,.72),seed*.45+local.y*.44);

     if shop {glass=mix(vec3(.08,.136,.15),vec3(.35,.47,.55),local.y);}

     if local.y>.68 {glass*=.76;}
     if door {
       if local.y<=.6 && !modern && !arch {joinery=vec3((local.x-.5)/(2.*width)+.5,local.y/.6,-1.-seed);}
       glass=mix(vec3(.09,.21,.19),vec3(.32,.14,.11),seed);
       if local.y>.6 {pane=1.;glass=vec3(.23,.31,.35);}
       else if abs(q.x-.092)<.068 && abs(fract(local.y*3.4)-.5)<.38 {glass*=.67;}
     }else{
       if !modern && !arch {joinery=vec3((local-.5)/vec2(2.*width,.486)+.5,1.+seed);}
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

fn lampVisibility(mask:vec4<f32>,sector:i32,r:f32)->f32{
 let bin=sector&15;
 let bits=u32(mask[bin/4]);
 let stop=f32((bits>>u32(6*(bin%4)))&63u)*.25;
 return 1.-smoothstep(stop+.2,stop+.82,r);
}

// The mip chain contains no directional lighting. Blend the slopes and
// roughness out along with the colour before switching to distant geometry.
var<private> relief:vec3<f32>;
var<private> finish:vec2<f32>;
// A surveyed footway top (streetModel kind 2) can cover older road
// paint, e.g. the seats at John's Place. Keep footway tar, setts and
// cycle markings. Never transfer carriageway asphalt onto that surface.
fn streetPaint(base:vec3f,paint:vec4f)->vec4f {
 if all(abs(base-vec3f(182,173,158)/255.)<vec3f(.001)) &&
    distance(paint.rgb,vec3f(80,85,90)/255.)<.096 {
   return vec4f(base,paint.a);
 }
 return paint;
}
fn surfaceTile(layer:i32,uv:vec2<f32>,span:vec2<f32>,u:vec3<f32>,v:vec3<f32>,amount:f32)->f32{
 let lod=log2(max(1.,f32(textureDimensions(materials).x)*max(span.x,span.y)));
 let sample=textureSampleLevel(materials,materialSampler,uv,layer,lod);
 relief=amount*.72*((sample.g-.5)*u+(sample.b-.5)*v);
 finish=vec2(sample.a,amount);
 return sample.r*2.;
}
// Two projections of the same seamless Cycles noise field break up the
// horizon without a sky mesh. Fade near the sun and below the skyline.
fn cloudSky(dir:vec3<f32>,sky:vec3<f32>)->vec3<f32>{
 if dir.y<=.015 || day()<=.01 {return sky;}
 let uv=dir.xz/(dir.y+.15);
 let a=textureSampleLevel(materials,materialSampler,uv*.146,10,0.);
 let b=textureSampleLevel(materials,materialSampler,uv.yx*.31,10,0.);
 let density=.69*a.r+.24*b.r+.07*a.g;
 let cover=smoothstep(.455,.645,density)*smoothstep(.015,.23,dir.y);
 let sun=dot(dir,scene.solar.xyz);
 let rim=1.-smoothstep(.51,.72,density);
 let white=mix(vec3(.69,.74,.82),vec3(.99,.972,.94),rim*.68+.28*b.g);
 return mix(sky,white,clamp(scene.quality.w-1.,0.,1.)*day()*cover*(1.-smoothstep(.968,.999,sun))*.88);
}

// The frame is premultiplied over a separate room plane. The shift is
// bounded by the spare border around the render, including at grazing angles.
fn opening(base:vec3<f32>,view:vec3<f32>,n:vec3<f32>,pixel:vec2<f32>,blend:f32,reading:i32)->vec3<f32>{
 let design=reading%10;
 let uv=joinery.xy;
 let lod=log2(max(1.,max(pixel.x,pixel.y)*(.4921875*f32(textureDimensions(materials).x))));
 let seed=abs(joinery.z)-1.;
 if joinery.z<0. {
   // Retain the underlying paint. Only the Alnwickhill study supports this
   // panel relief. Mapped and observed entrances have their own geometry.
   if reading/10!=8 {return base;}
   let paint=textureSampleLevel(materials,materialSampler,vec2(.25+.5*uv.x,uv.y),9,lod).rgb;
   return mix(base,base*clamp(paint.g*1.36,.38,1.25),blend);
 }
 // The original frame and mullions remain authoritative without a match.
 // Sample the room only through panes, leaving the painted joinery untouched.
 if (design==0 || design>=7) && pane==0. {return base;}
 var frame=vec4f(0.);
 if design>=2 && design<=6 {
   let layer=select(22+design,8,design==6);
   frame=textureSampleLevel(materials,materialSampler,vec2(.175+.65*uv.x,uv.y),layer,lod);
 }
 let glass=1.-frame.a;
 let tangent=cross(vec3(0.,1.,0.),n);
 let offset=vec2(dot(view,tangent),view.y)/max(.48,dot(view,n));
 var at=clamp((uv-.5)*vec2(.63,.81)+.5-offset*.085,vec2(.028),vec2(.972));
 if seed>.5 {at.x=1.-at.x;}
 let interior=textureSampleLevel(materials,materialSampler,at,4+i32(fract(seed*7.)*4.),lod).rgb;
 let amount=clamp(.65+fract(seed*27.)*.48,0.,1.);
 let edge=min(uv,1.-uv);
 let recess=.48+.52*smoothstep(.015,.16,min(edge.x,edge.y));
 let shade=sqrt(recess)*(1.-.4*smoothstep(.78,.97,uv.y));
 let roomColour=interior*vec3(.49,.54,.58)*amount;
 let old=room;
 let oldPane=pane;
 window(seed);
 room=mix(old,room*glass*(.08+2.4*interior.r*interior.r)*shade,blend);
 pane=mix(oldPane,glass*(.29+.37*uv.y)*shade,blend);
 return mix(base,(frame.rgb*1.12+glass*roomColour)*shade,blend);
}

fn dressedWall(v:Output,normal:vec3f,view:vec3f,footprint:vec2f,amount:f32,fade:f32)->vec3f {
    let up=vec3f(0.,1.,0.);
    let detailed=amount>0.;
    var wall=facade(v,normal,view,footprint);
    if detailed && masonry>0. {
      let family=v.kind%20;
      let brick=family==14;
      let size=select(select(vec2(1.5,2.85),vec2(.98,2.04),family==11),vec2(1.13,2.6),family<11);
      let scale=select(size/vec2(6.,10.),vec2(4.3,12.5)/vec2(12.,24.),brick);
      let tile=surfaceTile(select(0,2,brick),v.uv*scale,footprint*scale,cross(up,normal),up,amount*(1.-fade));
      wall*=mix(1.,tile/masonry,amount);
    }
    // Rendered housing, sheet-clad sheds and modern panels have no masonry
    // grid. Leave glazing, painted doors and shopfronts in their own pass.
    if detailed && v.kind%100<=59 && pane==0. && joinery.z==0. && masonry==0. {
      let family=v.kind%20;
      if family>=13 && family<=17 && family!=14 && !(v.kind%100>=51 && v.uv.y<3.2) {
        let metal=family>=16;
        let scale=select(vec2(.29),vec2(.32,.22),metal);
        let tile=surfaceTile(select(17,18,metal),v.uv*scale,footprint*scale,cross(up,normal),up,amount);
        wall*=mix(1.,tile,amount*select(.81,.59,metal));
      }
    }
    if detailed && pane==0. && joinery.z==0. {
      // Rain staining at the foot of the wall follows its height datum.
      let foundation=1.-smoothstep(.03,.83,v.uv.y);
      wall*=1.-.19*amount*foundation;
    }
    if detailed && joinery.z!=0. {
      wall=opening(wall,view,normal,footprint,amount,v.kind/100);
    }
    return wall;
}
fn streetFinish(v:Output,normal:vec3f,view:vec3f,pixel:vec3f,amount:f32,colour:vec3f)->vec3f {
  let up=vec3f(0.,1.,0.);
  var base=colour;
  let rgb=pack4x8unorm(vec4(v.color.bgr,0.));
  let vertical=abs(normal.y)<.65;
  let face=select(v.world.z,v.world.x,abs(normal.z)>abs(normal.x));
  let across=select(vec3(0.,0.,1.),vec3(1.,0.,0.),abs(normal.z)>abs(normal.x));
  let coord=select(v.world.xz,vec2(face,v.world.y),vertical);
  let span=vec2(length(pixel.xz),length(pixel));
  let bark=rgb==0x604738u || rgb==0x584232u || rgb==0x644b37u;
  let wood=rgb==0x8f6648u || rgb==0x875e43u || rgb==0x996041u || rgb==0x704131u || rgb==0xb47b50u;
  let iron=rgb==0x34434au || rgb==0x323738u || rgb==0x28383au || rgb==0x374c44u || rgb==0x374744u || rgb==0x942e2du || rgb==0x717d83u || rgb==0xb5bec0u || v.kind<= -17;
  if wood || bark {
    let uv=select(coord*vec2(.73,2.2),coord.yx*vec2(.35,1.36),bark);
    let grain=surfaceTile(14,uv,span*1.6,select(across,up,bark),select(up,across,bark),amount);
    base*=mix(vec3(1.),select(vec3(1.13,.98,.85),vec3(.82,.89,.93),bark)*grain,amount);
    if wood && vertical && v.uv.x>.001 {
      let edge=fract(v.uv.y*8.);
      if rgb==0x875e43u {base*=mix(1.,.31+.69*smoothstep(0.,.08,min(edge,1.-edge)),amount);}
      let bolt=length(vec2(abs(v.uv.x-.85)-.64,(edge-.5)*.125));
      if bolt<.014 {base=mix(base,vec3(.3,.24,.14)+.49*smoothstep(.006,.012,bolt),amount);}
    }
  }else if iron {
    let chips=textureSampleLevel(materials,materialSampler,coord*1.48,10,log2(max(1.,length(pixel)*410.)));
    let rust=smoothstep(.69,.85,chips.r+.34*(chips.b-.5));
    base=mix(base,base*(.79+.49*(chips.b-.5))+vec3(.28,.105,.027)*rust,amount);
    finish=vec2(.31+.38*rust,amount);
    pane=.19*amount;
  }else if rgb==0x9eaeb0u && vertical {
    // Safety stripes and glazing bars on the back panel of the bus shelter.
    let uv=v.uv;
    let rail=abs(fract(uv.x/.84)-.5);
    let stripe=abs(abs(uv.y-1.16)-.06);
    let frame=rail>.484 || uv.y<.065 || uv.y>1.89;
    let frost=stripe<.018 || (abs(uv.y-.9)<.024 && fract(uv.x*9.)<.54);
    let reflected=reflect(-view,normal);
    let sky=cloudSky(reflected,horizon(reflected));
    let glass=mix(vec3(.11,.19,.19),sky*vec3(.61,.78,.77),smoothstep(-.22,.26,reflected.y)*day());
    base=mix(base,select(select(glass,vec3(.81,.86,.83),frost),vec3(.095,.14,.15),frame),amount);
    pane=select(.62,.11,frame||frost)*amount;
  }else if rgb==0xad3731u || rgb==0xc4862fu || rgb==0x25715fu {
    // Unlit lenses, with no assumption about signal state.
    let grid=fract(coord*92.)-.5;
    base*=1.+amount*(.39-.8*smoothstep(.26,.48,length(grid)))*(1.-smoothstep(.003,.011,span.y));
    pane=.12*amount;
  }else if rgb==0x938c7fu || rgb==0xa99f90u {
    base*=mix(1.,surfaceTile(11,coord*.45,span*.45,across,up,amount),amount);
  }
  return base;
}
fn weathered(v:Output,normal:vec3f,pixel:vec3f,colour:vec3f)->vec3f {
   var base=colour;
   let uv=select(vec2(v.world.x+v.world.z,v.world.y),v.world.xz,abs(normal.y)>.5);
   let grime=textureSampleLevel(materials,materialSampler,uv*vec2(.069,.058),10,log2(max(1.,length(pixel)*26.)));
   let wear=(grime.r-.5)*.33+(grime.a-.5)*.29+(grime.g-.5)*.12;
   base*=1.+finish.y*select(1.,.45,abs(normal.y)>.5)*(vec3(wear)+vec3(.075,.01,-.08)*(grime.b-.5));
   return base;
}

fn sprayPoint(point:vec3f,uv:vec2f,a:vec4f,b:vec4f,broad:bool)->vec3f {
   // Lower, spreading deciduous crowns. Keep the planted heights and
   // world-square sprays. The two parks have different avenue profiles.
   let gardens=all(abs(a.xz-vec2(2660.,-1235.))<vec2(360.,175.));
   let meadows=all(abs(a.xz-vec2(3260.,60.))<vec2(660.,360.));
   let mature=meadows && b.y>14.;
   // Away from the measured avenues retain the narrower spread of
   // constrained street trees. Taller park trees carry broader shoulders.
   let park=broad && (meadows || gardens);
   let avenue=broad && !park;
   let shoulder=select(0.,clamp(.5*(b.x+b.z)/max(.1,b.y),.284,.397),avenue);
   let halfHeight=select(.36,.41,broad)*b.y;
   let radius=clamp((b.x+b.z+halfHeight)/3.,select(shoulder*b.y,.347*b.y,park),1.42*halfHeight);
   let spread=clamp(vec3(b.x,halfHeight,b.z),vec3(.72*radius),vec3(1.63*radius));
   let radial=normalize(vec3(point.x,0.,point.z));
   let side=vec3(-radial.z,0.,radial.x);
   let rise=normalize(vec3(0.,1.,0.)-radial*(abs(uv.y)-4.));
   let lateral=select(max(spread.xz,vec2(shoulder*b.y)),max(spread.xz,vec2(b.y*select(.435,.49,mature))),park);
   let base=select(.67,select(.568,.558,park),broad);
   let centre=point*vec3(lateral.x,spread.y,lateral.y)+vec3(0.,base*b.y,0.);
   let q=centre+radius*(side*uv.x+rise*sign(uv.y)*abs(uv.x));
   return a.xyz+vec3(q.x*a.w-q.z*b.w,q.y,q.z*a.w+q.x*b.w);
}

// Two dipped beams and tail spill in the same metre space as the street lights.
// The viewer supplies the centre of the axles, forward vector and brake intensity.
fn vehicleLight(world: vec3f, n: vec3f) -> vec3f {
 let lamp=scene.vehicle;
 let motorcycle=lamp.w==2.;
 let power=min(lamp.w,1.)*scene.solar.w;
 if power<=0. {return vec3f(0.);}
 let delta=world-lamp.xyz;
 if dot(delta,delta)>3600. {return vec3f(0.);}
 let forward=scene.travel.xyz;
 let right=normalize(vec3f(-forward.z,0.,forward.x));
 let up=cross(right,forward);
 let z=dot(delta,forward);
 let y=dot(delta,up);
 let x=dot(delta,right);
 if motorcycle && z<-.8 {
    let tail=length(vec3f(x,y-.94,z+1.02));
    return vec3f(.74,.013,.008)*power*(.25+scene.travel.w*1.7)*(1.-smoothstep(.4,2.4,tail));
 }
 if z < -1.4 {
    let tail=length(vec3f(abs(x)-.58,y-.72,z+2.1));
    return vec3f(.74,.013,.008)*power*(.28+scene.travel.w*1.9)*smoothstep(1.4,2.8,-z)*(1.-smoothstep(.3,3.6,tail));
 }
 let d=z-select(2.06,.84,motorcycle);
 if d<=0. {return vec3f(0.);}
 let cutoff=1.-smoothstep(-.02,.012,(y-.60)/(d+.12));
 let vertical=smoothstep(-.42,-.14,(y-.60)/(d+.12))*cutoff;
 let width=.32+.29*d;
 let lobes=vec2f(x-.6-.049*d,x+.6+.093*d)/width;
 let cones=select(dot(exp(-lobes*lobes*1.85),vec2f(1.)),exp(-1.6*x*x/(width*width)),motorcycle);
 let facing=.52+.48*abs(dot(n,forward));
 let attenuation=3.8/(1.+d*d*.006)*(1.-smoothstep(35.,56.,d));
 return vec3f(.94,.978,1.)*(power*vertical*cones*attenuation*facing);
}

// Street furniture uses -21 for the underside of a lantern and -22..-24
// for the three lenses. Timings are illustrative, independent of map time.
// Opposing approaches share a phase, with clearance before cross traffic.
fn signalOn(kind:i32, a:f32, seconds:f32)->bool {
 let t=(seconds+select(0.,20.,abs(sin(a))>abs(cos(a))))%40.;
 if kind == -22 {return t<2. || t>=19.;}
 if kind == -23 {return t<2. || (t>=16. && t<19.);}
 return t>=2. && t<16.;
}
// Airfield lights are depth-tested against the terrain. Keep a small
// angular footprint after dark, reverting to physical size in daylight.
fn airfieldLens(v:Output)->vec3f {
 let r2=dot(v.uv,v.uv);
 let core=exp(-6.*r2);
 let glow=(.24+1.45*core)*(1.-smoothstep(.56,1.,r2));
 return mix(v.color*.57,v.color*glow+vec3f(.26*core*core),scene.solar.w);
}
fn signalPoint(p:vec3f, kind:i32, uv:vec2f, seconds:f32)->vec3f {
 if kind == -25 {
   let centre=p-vec3f(uv*.09,0.);
   let delta=scene.eye.xyz-centre;
   let d=max(length(delta),.001);
   let forward=delta/d;
   var right=vec3f(1.,0.,0.);
   if length(forward.xz)>.001 {right=normalize(vec3f(forward.z,0.,-forward.x));}
   let up=cross(forward,right);
   let radius=mix(.09,clamp(d*.0042,.15,3.),scene.solar.w);
   return centre+(right*uv.x+up*uv.y)*radius;
 }
 if kind> -22 || kind< -24 || !signalOn(kind,uv.x,seconds) {return p;}
 let side=vec3f(cos(uv.x),0.,sin(uv.x));
 let face=vec3f(-side.z,0.,side.x);
 let eye=scene.eye.xyz-p;
 let d=length(eye);
 if dot(eye,face)<.2*d {return p;}
 // Grow the lit disc at distance, in the plane of the lens. Clear the
 // sun hood while retaining the normal depth test against other objects.
 let extra=clamp(.0058*d-.132,0.,1.05);
 let a=(uv.y-1.)*.5235988;
 let rim=side*cos(a)+vec3f(0.,sin(a),0.);
 return p+face*min(.22,extra*2.)+rim*select(0.,extra,uv.y>0.);
}
fn fixtureColour(v:Output,seconds:f32)->vec3f {
 if v.kind == -21 {
   return mix(vec3f(.41,.39,.34),vec3f(1.,.97,.84),scene.solar.w*min(1.,scene.quality.z));
 }
 let face=vec3f(-sin(v.uv.x),0.,cos(v.uv.x));
 let front=smoothstep(.16,.5,dot(face,normalize(-v.relative)));
 let on=signalOn(v.kind,v.uv.x,seconds);
 var lens=vec3f(1.,.055,.025);
 if v.kind == -23 {lens=vec3f(1.,.73,.025);}
 if v.kind == -24 {lens=vec3f(.02,1.,.56);}
 // Each fan interpolates from zero at its centre to one at the rim.
 let core=1.-smoothstep(.0,.64,v.uv.y);
 let led=lens+core*vec3f(.39,.25,.15);
 return mix(.12*v.color,led,front*f32(on)*(1.-.48*smoothstep(.71,1.,v.uv.y)));
}
fn streetPool(r:f32,down:f32)->vec3f {
 let power=108.*(.08+.92*smoothstep(-.04,.47,down))/(2.+r*r);
 return vec3f(1.,.79,.55)*power*(1.-smoothstep(10.5,15.,r));
}
