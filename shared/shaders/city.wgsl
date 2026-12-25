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
 @location(4) relative:vec3<f32>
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

fn lampVisibility(mask:vec4<f32>,sector:i32,r:f32)->f32{
 let bin=sector&15;
 let bits=u32(mask[bin/4]);
 let stop=f32((bits>>u32(6*(bin%4)))&63u)*.25;
 return 1.-smoothstep(stop+.2,stop+.82,r);
}
