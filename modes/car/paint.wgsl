// One local mesh. X seats the driver on the right, Y is up, -Z is forward.
struct Car {
    projection: mat4x4f, orientation: mat4x4f,
    position: vec4f, movement: vec4f, light: vec4f, instruments: vec4f,
    suspension: vec4f, wheels: vec4f,
}
@group(0) @binding(0) var<uniform> car: Car;
@group(0) @binding(1) var streets: texture_cube<f32>;
@group(0) @binding(2) var filtering: sampler;
@group(0) @binding(3) var rearStreet: texture_2d<f32>;
struct Output {
    @builtin(position) clip: vec4f,
    @location(0) paint: vec4f,
    @location(1) local: vec3f,
    @location(2) normal: vec3f,
    @location(3) offset: vec3f,
}
fn rotate(v: vec2f, a: f32) -> vec2f {
    return v*cos(a)+vec2f(-v.y,v.x)*sin(a);
}
// Column pitched back 0.32 radians about the local X axis in model.py.
fn column(v: vec3f, angle: f32) -> vec3f {
    let untilted = vec3f(v.x,rotate(v.yz,.32));
    let turned = vec3f(rotate(untilted.xy,angle),untilted.z);
    return vec3f(turned.x,rotate(turned.yz,-.32));
}
fn sprung(v:vec3f)->vec3f {
    let rolled = vec3f(rotate(v.xy,car.suspension.z),v.z);
    return vec3f(rolled.x,rotate(rolled.yz,car.suspension.y));
}
@vertex fn vertex(@builtin(instance_index) instance:u32, @builtin(vertex_index) i:u32,
                  @location(0) point:vec3f, @location(1) normal:vec3f,
                  @location(2) paint:vec4f) -> Output {
    if instance==1u {
        let corners=array<vec2f,6>(vec2(-1.,-1.),vec2(-1.,1.),vec2(1.,1.),
                                       vec2(-1.,-1.),vec2(1.,1.),vec2(1.,-1.));
        let uv=corners[i];
        let local=vec4f(rotate(vec2f(uv.x*1.12,0.022),car.suspension.w),uv.y*2.18,0.);
        let world=car.position.xyz+(car.orientation*local).xyz;
        return Output(car.projection*vec4f(world,1.),vec4f(-1.),vec3f(uv,0.),vec3f(0.),local.xyz);
    }
    var p=point*0.001;
    var n=normal/127.;
    let part=paint.w;
    let motion=car.movement;
    let wheel = part==1. || part==2. || part==23.;
    if wheel {
        let centre=vec3f(sign(p.x)*0.803,0.326,select(1.174,-1.174,part!=1.));
        p-=centre;
        let rotation=select(-motion.y,0.,part==23.);
        let spin=rotate(p.yz,rotation);
        let tilt=rotate(n.yz,rotation);
        let a=select(0.,motion.x*0.53,part!=1.);
        let steer=rotate(vec2f(p.x,spin.y),a);
        let axis=rotate(vec2f(n.x,tilt.y),a);
        p=centre+vec3f(steer.x,spin.x,steer.y);
        n=vec3f(axis.x,tilt.x,axis.y);
    } else if part==11. || part==12. {
        let gauge=vec2f(select(.305,.475,part==12.),.756);
        let amount=select(abs(car.position.w)*2.23694/160.,car.instruments.x/8000.,part==12.);
        p=vec3f(gauge+rotate(p.xy-gauge,2.3-4.6*saturate(amount)),p.z);
    } else if part==3. || (part>=19. && part<=22.) {
        let pivot=vec3f(.39,.740,.007);
        p=pivot+column(p-pivot,-motion.x*1.8);
        n=column(n,-motion.x*1.8);
    }
    // Keep the authored coordinates for instruments, trim and mirrors.
    var offset = p;
    if wheel {
        let axle = select(car.wheels.xy,car.wheels.zw,part==1.);
        offset.y += select(axle.x,axle.y,p.x>0.);
    } else {
        offset = sprung(p) + vec3f(0.,car.suspension.x,0.);
        n = sprung(n);
    }
    let world=car.position.xyz+(car.orientation*vec4f(offset,0.)).xyz;
    return Output(car.projection*vec4f(world,1.),vec4f(paint.rgb/255.,part),p,n,offset);
}
// Right-handed capture cameras use the opposite Z convention to cube lookup.
fn street(ray:vec3f)->vec3f {
    return textureSampleLevel(streets,filtering,ray*vec3f(1.,1.,-1.),0.).rgb;
}
// The rear camera faces local +Z. Its right axis points towards local -X.
// Map a reflected ray into the full 3:1 image rather than a small cube face.
fn mirror(dir:vec3f,basis:mat3x3f)->vec3f {
    let uv=vec2f(.5)-dir.xy*vec2f(1.,3.)/(1.76*dir.z);
    if car.movement.w>.5 && dir.z>0. && all(abs(uv-.5)<vec2f(.5)) {
        return textureSampleLevel(rearStreet,filtering,uv,0.).rgb;
    }
    return street(basis*dir);
}
// Five rows of three pixels on the instrument display, indexed R, 1 ... 6.
fn gearPixel(p:vec2f) -> bool {
    let glyphs=array<u32,7>(0x6badu,0x2c97u,0x73e7u,0x73cfu,0x5bc9u,0x79cfu,0x79efu);
    let index=u32(max(0.,car.instruments.y));
    let cell=vec2u(floor(p*vec2f(3.,5.)));
    let bit=14u-(cell.y*3u+cell.x);
    return ((glyphs[index]>>bit)&1u)!=0u;
}
// Seven-segment speed readout and a segmented tach strip on the centre stack.
fn speedDigit(uv:vec2f,value:u32)->bool {
    let digits=array<u32,10>(63,6,91,79,102,109,125,7,127,111);
    let d=abs((uv-.5)*vec2f(1.21,1.));
    let horizontal=d.x<.38 && min(d.y,abs(d.y-.45))<.052;
    let vertical=abs(d.x-.408)<.089 && abs(d.y-.224)<.174;
    let bar=select(select(0u,3u,uv.y>.5),6u,d.y<.12);
    let side=select(select(5u,4u,uv.y>.5),select(1u,2u,uv.y>.5),uv.x>.5);
    return (horizontal||vertical) && ((digits[value%10u]>>select(bar,side,vertical))&1u)!=0u;
}
fn screen(p:vec2f)->vec3f {
    let uv=vec2f(p.x+.071,.804-p.y)/vec2f(.034,.045);
    if all(uv>=vec2f(0.)) && uv.x<3. && uv.y<1. {
        let mph=u32(round(abs(car.position.w)*2.23694));
        let value=mph/array<u32,3>(100,10,1)[u32(uv.x)];
        if (value>0u || uv.x>=2.) && speedDigit(fract(uv),value) {
            return vec3f(.93,.98,1.);
        }
    }
    let fraction=(p.x+.121)/.24;
    if abs(p.y-.728)<.006 && fraction>=0. && fraction<1. && fract(fraction*40.)<.84 {
        let litBar=select(vec3f(1.,.47,.12),vec3f(1.,.08,.07),fraction>.84);
        return select(vec3f(.17,.21,.25),litBar,fraction<car.instruments.x/8000.);
    }
    if abs(p.y-.807)<.001 {return vec3f(.32,.38,.43);}
    return vec3f(.025,.049,.081)+.08*smoothstep(.738,.85,p.y);
}
fn vehicleColour(in:Output)->vec4f {
    let part=round(in.paint.w);
    let p=in.local;
    if part<0. {
        let r=abs(p.xy);
        let opacity=.68*(1.-smoothstep(.38,1.,length(max(r-.38,vec2f(0.)))+.38));
        if opacity<.01 {discard;}
        return vec4f(.009,.012,.021,opacity);
    }
    if car.movement.w>.5 && abs(p.z+.157)<.0015 {
        let uv=vec2f(p.x-.381,.798-p.y)/vec2f(.018,.030);
        if all(uv>=vec2f(0.)) && all(uv<vec2f(1.)) && gearPixel(uv) {
            return vec4f(1.,.64,.18,1.);
        }
    }
    let basis=mat3x3f(car.orientation[0].xyz,car.orientation[1].xyz,car.orientation[2].xyz);
    let view=normalize(-car.position.xyz-basis*in.offset);
    let N=normalize(basis*in.normal);
    let sun=normalize(car.light.xyz);
    let day=smoothstep(-.11,.15,sun.y);
    let grazing=pow(1.-saturate(abs(dot(view,N))),4.);
    let ray=reflect(-view,N);
    let glint=pow(max(0.,dot(ray,sun)),185.)*day;
    let c=in.paint.rgb;
    if part==13. {
        // Reflect the eye ray about the mounted mirror. A slight horizontal
        // spread widens the view of the rear lane through the short aperture.
        let rear=transpose(basis)*ray;
        let direction=normalize(vec3f(rear.x*1.8,rear.y*1.8+.056,rear.z));
        return vec4f(mirror(direction,basis)*vec3f(.95,.99,1.)+.014,1.);
    }
    if part==7. {
        // Convex mirror spans about 50 degrees behind its respective flank.
        let uv=(p.xy-vec2f(sign(p.x)*1.007,1.012))/vec2f(.1165,.0545);
        let direction=normalize(vec3f(.26*sign(p.x)+uv.x*.48,uv.y*.23-.034,1.));
        return vec4f(mirror(direction,basis)*vec3f(.91,.97,1.)+.025,1.);
    }
    if part==4. || part==9. {
        let reflected=street(ray);
        if part==9. && car.movement.w>.5 {return vec4f(.05,.064,.082,1.);}
        if part==4. && car.movement.w>.5 {
            // Transmitted street colour is already in the framebuffer. Trace
            // the reflected cabin ray against the dash top and its piping.
            let r=transpose(basis)*ray;
            let dash=p+r*((.896-p.y)/min(-.001,r.y));
            let hit=abs(in.normal.x)<.65 && r.y<0. && abs(dash.x)<.8 && dash.z>-.89 && dash.z<-.26;
            let ridge=1.-smoothstep(.002,.009,abs(dash.z+.365));
            let interior=vec3f(.10,.13,.18)+vec3f(.74,.37,.15)*ridge;
            let tint=select(reflected,interior,hit);
            return vec4f(tint,.07+.21*grazing+select(0.,.075,hit));
        }
        let glass=vec3f(.012,.022,.039)+reflected*vec3f(.69,.78,.83)*(.66+.34*grazing);
        return vec4f(glass+glint,1.);
    }
    if part==5. {
        return vec4f(c*vec3f(1.,.64,.76)+vec3f(.22,.28,.14)*car.movement.z,1.);
    }
    if part==8. || (part>=10. && part<=12.) {return vec4f(c*1.14,1.);}
    let outward=select(-N,N,dot(N,view)>0.);
    if (part>=14. && part<=22.) || part==3. {
        // Baked occlusion in the hide and metal base colours. Broad light
        // from the windscreen and narrow side windows moves with the eye.
        let n=transpose(basis)*outward;
        let r=transpose(basis)*ray;
        let skylight=smoothstep(-.45,.86,n.y);
        let stripe=exp(-pow(abs(r.y-.36)*5.,2.));
        let edge=pow(abs(r.x),6.)*smoothstep(-.15,.25,r.y);
        let ambient=mix(vec3f(.18,.19,.24),vec3f(.95,.98,1.),day);
        let warmth=vec3f(.16,.049,.012)*(1.-day)*exp(-abs(p.y-.82)*10.);
        let exposure=ambient*(.38+.64*skylight+.16*abs(n.x))+warmth;
        if part==18. {
            if abs(p.z+.108)<.001 {return vec4f(screen(p.xy),1.);}
            return vec4f(c*.84+vec3f(.03*stripe),1.);
        }
        if part==15. || part==20. {
            let highlight=.18+.27*skylight+.29*smoothstep(.05,.39,r.y)+.66*stripe+.56*edge;
            return vec4f(c*(ambient*highlight+warmth)+(.09+.28*day)*grazing,1.);
        }
        if part==21. && c.r>.7 {return vec4f(c,1.);}
        let grain=fract(52.982*fract(dot(floor(p*930.),vec3f(.06711,.00584,.0363))));
        var base=c*exposure*(.908+grain*.184);
        if part==16. {
            if p.y>.87 {
                let hole=length(fract(p.xz*198.)-.5);
                return vec4f(exposure*(.04+.12*smoothstep(.23,.38,hole)),1.);
            }
            let twill=cos((p.x-p.z+p.y)*990.)*cos((p.x-p.z-p.y)*990.);
            base*=.74+.20*twill;
        }
        if part==17. || (part==3. && c.g>.51) {
            let stitch=fract((p.x+p.y*.42-p.z)*162.);
            return vec4f(base*select(.30,1.05,stitch<.72),1.);
        }
        if part==22. {
            let cell=p.xy*182.;
            let uv=fract(cell+vec2f(.5*floor(cell.y),0.))-.5;
            base*=.34+.66*smoothstep(.09,.27,length(uv));
        }
        let sheen=.088*stripe+.11*edge+.14*grazing;
        return vec4f(base+ambient*sheen,1.);
    }
    let diffuse=max(0.,dot(outward,sun));
    var colour=c*(.26+day*(.41+.39*diffuse+.16*outward.y));
    if part==6. {
        // Tinted base coat, broad metallic lobe and a sharp dielectric clear coat.
        let env=street(ray);
        let satin=pow(max(0.,dot(ray,sun)),14.)*day;
        colour=c*(.26+day*(.34+.36*diffuse+.15*outward.y+.26*satin));
        colour*=.69+env*.78;
        colour+=env*(.13+.43*grazing)+glint*.85;
        if car.movement.w>.5 && p.y>1.2 {colour=vec3f(.055,.061,.073);}
    } else if c.r>.3 && abs(c.b-c.r)<.19 {
        colour=mix(colour,street(ray),.35)+glint*.63;
    } else {
        colour+=vec3f(.12*glint+.035*grazing*day);
    }
    if p.z>1.95 {
        let lens=length(vec2f(max(abs(p.x)-.75,0.),p.y-.761));
        let halo=exp(-lens*22.)*(1.-day+car.movement.z);
        colour+=vec3f(.36,.012,.005)*halo;
        if abs(p.x)<.267 && abs(p.y-.5)<.063 {colour+=c*(1.-day)*.43;}
    }
    return vec4f(colour,1.);
}

@fragment fn fragment(in:Output)->@location(0) vec4f {return vehicleColour(in);}
