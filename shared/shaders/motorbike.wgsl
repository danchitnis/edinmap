// Joint IDs and dimensions match tools/motorbike/model.py.
struct Ride {
    projection: mat4x4f, orientation: mat4x4f,
    position: vec4f, motion: vec4f, sun: vec4f, instruments: vec4f, suspension: vec4f,
}
@group(0) @binding(0) var<uniform> bike: Ride;
@group(0) @binding(1) var streets: texture_cube<f32>;
@group(0) @binding(2) var filtering: sampler;
@group(0) @binding(3) var rearStreet: texture_2d<f32>;

struct Out {
    @builtin(position) clip: vec4f,
    @location(0) paint: vec4f,
    @location(1) normal: vec3f,
    @location(2) relative: vec3f,
    @location(3) local: vec3f,
    @location(4) finish: vec2f, // material and baked visibility
}
fn rotate(v:vec2f, angle:f32) -> vec2f {
    return v*cos(angle)+vec2f(-v.y,v.x)*sin(angle);
}
@vertex fn vertex(@builtin(instance_index) instance:u32,@builtin(vertex_index) i:u32,
    @location(0) point:vec3f,@location(1) normal:vec3f,@location(2) paint:vec4f)->Out {
    let m=bike.motion;
    let model=bike.orientation;
    if instance==1u {
        let corners=array<vec2f,6>(vec2(-1.,-1.),vec2(-1.,1.),vec2(1.,1.),
                                       vec2(-1.,-1.),vec2(1.,1.),vec2(1.,-1.));
        let uv=corners[i];
        let world=bike.position.xyz+(model*vec4f(uv.x*.51,.02,uv.y*1.19,0.)).xyz;
        return Out(bike.projection*vec4f(world,1.),vec4f(uv,0.,-1.),vec3f(0.),world,vec3f(0.),vec2f(0.));
    }
    let local=point*.001;
    var p=local;
    var n=normal/127.;
    // Each vertex packs the joint, finish and count of occluded rays.
    let code=u32(paint.w);
    let part=f32(code&15u);
    let finish=vec2f(f32((code>>4u)&15u),1.-.66*f32(code>>8u)/24.);
    if part==7. && m.w>.5 {
        return Out(vec4f(0.,0.,-1.,1.),paint,n,p,p,finish);
    }
    if part==1. || part==2. {
        let hub=vec2f(.315,select(.715,-.715,part==2.));
        p=vec3f(p.x,hub+rotate(p.yz-hub,-m.y));
        n=vec3f(n.x,rotate(n.yz,-m.y));
    }else{
        let dive=bike.suspension.y*smoothstep(.32,.84,p.y);
        p=vec3f(p.x,rotate(p.yz,dive));
        n=vec3f(n.x,rotate(n.yz,dive));
    }
    if part==2. || part==3. {
        let pivot=vec2f(0.,-.715+.39*(p.y-.315));
        let xz=pivot+rotate(p.xz-pivot,m.x);
        let nn=rotate(n.xz,m.x);
        p=vec3f(xz.x,p.y,xz.y);
        n=vec3f(nn.x,n.y,nn.y);
    }
    let roll=-bike.suspension.z;
    if part==7. {
        // Transfer weight inside the turn. Keep the feet on the pegs and
        // counter-rotate the helmet so the rider looks through the bend.
        let shoulder=smoothstep(.65,1.18,p.y);
        p.x+=bike.suspension.x*shoulder;
        let head=smoothstep(1.10,1.25,p.y)*smoothstep(-.06,.12,-p.z);
        let pivot=vec2f(bike.suspension.x,1.19);
        let correction=(-bike.suspension.w-roll)*head;
        p=vec3f(pivot+rotate(p.xy-pivot,correction),p.z);
        n=vec3f(rotate(n.xy,correction),n.z);
    }
    p=vec3f(rotate(p.xy,roll),p.z);
    n=vec3f(rotate(n.xy,roll),n.z);
    let world=bike.position.xyz+(model*vec4f(p,0.)).xyz;
    return Out(bike.projection*vec4f(world,1.),vec4f(paint.rgb/255.,part),(model*vec4f(n,0.)).xyz,world,local,finish);
}

fn digit(uv:vec2f,value:u32)->bool{
    if any(uv<vec2f(0.)) || any(uv>=vec2f(1.)){return false;}
    let masks=array<u32,10>(63,6,91,79,102,109,125,7,127,111);
    let bits=masks[value%10u];
    let mid=abs(uv.y-.5);
    if uv.y<.11 {return (bits&1u)!=0u;}
    if uv.y>.89 {return (bits&8u)!=0u;}
    if mid<.055 {return (bits&64u)!=0u;}
    if uv.x<.18 {return (bits&select(32u,16u,uv.y>.5))!=0u;}
    return uv.x>.82 && (bits&select(2u,4u,uv.y>.5))!=0u;
}

// The display remains in the 3D instrument panel, including when leaning.
fn instruments(p:vec3f)->vec3f{
    let uv=vec2f((p.x+.115)/.23,(1.063-p.y)/.10);
    let x=uv.x;
    let y=uv.y;
    let rpm=bike.instruments.x;
    let white=vec3f(.94,.97,1.);
    let cyan=vec3f(.32,.88,1.);
    let base=vec3f(.017,.045,.078)+.025*(1.-y);
    let amber=vec3f(1.,.63,.18);
    if x>.035 && x<.965 && y<.275 {
        let progress=(x-.035)/.93;
        let mark=fract(progress*16.);
        if y<.09 && mark<.12 {return select(white,amber,progress>.81);}
        if y>.099 && fract(progress*48.)<.86 {
            let colour=select(cyan,vec3f(1.,.18,.06),progress>.81);
            return select(colour*.23,colour,progress<rpm/16000.);
        }
    }
    if abs(y-.307)<.009 || (abs(x-.66)<.004 && y>.31) {return vec3f(.18,.25,.31);}
    let mph=u32(round(abs(bike.position.w)*2.23694));
    let q=(uv-vec2f(.058,.391))/vec2f(.12,.413);
    if (mph>=100u && digit(q,mph/100u)) || (mph>=10u && digit(q-vec2f(1.25,0.),mph/10u)) || digit(q-vec2f(2.5,0.),mph){
        return white;
    }
    // MPH lettering in a 3x5 matrix.
    let label=(uv-vec2f(.50,.68))/vec2f(.011,.025);
    if all(label>=vec2f(0.)) && all(label<vec2f(12.,5.)){
        let col=u32(label.x);
        let masks=array<u32,3>(0x5b7du,0x12efu,0x5bedu);
        if col%4u<3u && (masks[col/4u]&(1u<<(u32(label.y)*3u+col%4u)))!=0u {return white;}
    }
    let gear=(uv-vec2f(.738,.401))/vec2f(.175,.49);
    if digit(gear,u32(max(0.,bike.instruments.y))) {return amber;}
    if x>.675 && y>.345 && y<.947 && x<.976{return vec3f(.068,.111,.151);}
    if y>.885 && y<.926 && x<.62 && x>.05{
        return select(vec3f(.12,.2,.28),cyan,x<.14+.45*saturate(rpm/16000.));
    }
    return base;
}

fn street(d:vec3f)->vec3f{
    return textureSampleLevel(streets,filtering,d*vec3f(1.,1.,-1.),0.).rgb;
}
// Compact rough specular lobe. Take the taps in direction space to work
// across all six faces, including the edge of the sky.
fn environment(d:vec3f,roughness:f32)->vec3f{
    let up=select(vec3f(0.,1.,0.),vec3f(0.,0.,1.),abs(d.y)>.92);
    let a=normalize(cross(up,d))*roughness;
    let b=cross(a,d);
    return .36*street(d)+.16*(street(d+a)+street(d-a)+street(d+b)+street(d-b));
}

fn mirror(p:vec3f)->vec3f{
    // Project the aperture into rider-eye space before sampling. Using the
    // tapered housing's UVs would skew verticals and tilt the horizon.
    let side=sign(p.x);
    let origin=vec3f(0.,1.29,-.055);
    let center=vec3f(side*.394,1.085,-.535);
    let angle=.265;
    let mid=rotate((center-origin).yz,angle);
    let fragment=rotate((p-origin).yz,angle);
    let uv0=vec2f(center.x,mid.x)/(-mid.y);
    let offset=vec2f(p.x,fragment.x)/(-fragment.y)-uv0;
    let direction=rotate(offset,-bike.suspension.z)*1.87;
    let ray=vec3f(vec2f(side*.245,-.014)+direction,1.);
    let uv=vec2f(.5)-ray.xy*vec2f(1.,3.)/1.76;
    if bike.motion.w>.5 && all(abs(uv-.5)<vec2f(.499)){
        return textureSampleLevel(rearStreet,filtering,uv,0.).rgb;
    }
    return street((bike.orientation*vec4f(ray,0.)).xyz);
}

fn vehicleColour(in:Out)->vec4f{
    let part=round(in.paint.w);
    let material=round(in.finish.x);
    let ao=in.finish.y;
    let p=in.local;
    let pixel=length(fwidth(p));
    if part<0. {
        let uv=in.paint.xy;
        let contact=vec2f(uv.x*3.6,(abs(uv.y)-.596)*4.);
        let a=.59*pow(1.-saturate(dot(uv,uv)),1.3)+.48*exp(-dot(contact,contact));
        if a<.01 {discard;}
        return vec4f(.009,.014,.023,min(.85,a));
    }
    if part==4. {
        let ribs=.76+.24*pow(abs(cos(p.x*630.)),2.);
        return vec4f(vec3f(1.,.042,.012)*ribs+bike.motion.z*vec3f(.26,.31,.13),1.);
    }
    if part==5. {return vec4f(.86,.98,1.,1.);}
    if part==6. {return vec4f(instruments(p),1.);}
    if part==10. {
        let lit=bike.instruments.x>4900.+(p.x+.084)*62000.;
        let led=select(vec3f(.24,1.,.56),vec3f(1.,.18,.055),p.x>.026);
        return vec4f(led*select(.16,1.,lit),1.);
    }
    let view=normalize(-in.relative);
    let n0=normalize(in.normal);
    let n=select(-n0,n0,dot(view,n0)>0.);
    let sun=normalize(bike.sun.xyz);
    let day=smoothstep(-.09,.17,sun.y);
    let light=.26+day*(.35+.16*n.y+.54*max(0.,dot(n,sun)));
    let edge=1.-saturate(dot(view,n));
    let grazing=pow(edge,4.);
    let ray=reflect(-view,n);
    let spot=max(0.,dot(ray,sun));
    let glint=pow(spot,215.)*day;
    if part==9. {
        return vec4f(mirror(p)*vec3f(.92,.966,1.)+.012,1.);
    }
    if part==8. {
        let tint=street(ray)*vec3f(.66,.77,.89)+glint;
        return vec4f(tint,.095+.44*grazing);
    }
    var base=in.paint.rgb;
    var colour=base*light;
    if material==1. || material==5. {
        let env=environment(ray,.012);
        let clearcoat=.105+.61*grazing;
        let pearl=pow(spot,22.)*.24*day;
        colour=base*(light+pearl)*(.81+.43*env)+env*clearcoat+glint*.96;
        if material==5. {
            // Smoked visor with a blue dielectric coating.
            colour=env*mix(vec3f(.38,.54,.73),vec3f(.87,.61,.31),edge)+glint+.018;
        }
    }else if material==2. {
        let env=environment(ray,.062);
        let spec=pow(spot,38.)*day;
        colour=base*(.24*light+1.14*env+.46*spec)+.32*glint+.09*grazing;
    }else if material==3. {
        let weave=vec2f(p.x+p.z,p.y-p.z)*1150.;
        let grain=sin(weave.x+weave.y)*sin(weave.x-weave.y);
        let detail=1.-smoothstep(.0009,.0035,pixel);
        colour=base*light*(1.+.24*grain*detail)+environment(ray,.049)*(.122+.34*grazing)+.32*glint;
    }else if material==4. || material==6. {
        // Suppress the leather grain below its pixel footprint.
        let leather=material==4.;
        let grain=sin(1263.*(p.x+p.z))*sin(1061.*(p.y-p.z));
        let detail=1.-smoothstep(.001,.004,pixel);
        let sheen=day*(.047*pow(spot,15.)+.057*grazing);
        colour=base*light*(1.+detail*.093*grain)+sheen*select(.37,1.,leather);
    }else{
        colour+=.043*grazing+.073*day*pow(spot,14.);
    }
    return vec4f(colour*ao,1.);
}

@fragment fn fragment(in:Out)->@location(0) vec4f {return vehicleColour(in);}
