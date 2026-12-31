// Model coordinates in metres, +Y up and -Z forward. Joint IDs from tools/cyclist.
struct Ride {
    projection: mat4x4f, orientation: mat4x4f,
    position: vec4f, motion: vec4f, sun: vec4f,
}
@group(0) @binding(0) var<uniform> ride: Ride;
struct Out {
    @builtin(position) clip: vec4f,
    @location(0) paint: vec4f,
    @location(1) normal: vec3f,
}
fn rotate(v:vec2f, angle:f32) -> vec2f {
    return v*cos(angle)+vec2f(-v.y,v.x)*sin(angle);
}
@vertex fn vertex(@builtin(instance_index) instance:u32,@builtin(vertex_index) i:u32,
    @location(0) point:vec3f,@location(1) normal:vec3f,@location(2) paint:vec4f)->Out {
    let m=ride.motion; // crank, wheel, lean and steering angles
    let model=ride.orientation;
    if instance==1u {
        let corners=array<vec2f,6>(vec2(-1.,-1.),vec2(-1.,1.),vec2(1.,1.),
                                       vec2(-1.,-1.),vec2(1.,1.),vec2(1.,-1.));
        let uv=corners[i];
        let world=ride.position.xyz+(model*vec4f(uv.x*.45,.035,uv.y*1.22,0.)).xyz;
        return Out(ride.projection*vec4f(world,1.),vec4f(uv,0.,-1.),vec3f(0.));
    }
    var p=point*.001;
    var n=normal/127.;
    let part=paint.w;
    var angle=0.;
    var pivot=vec2f(0.);
    var targetPos=vec2f(0.);
    if part==1. || part==2. {
        pivot=vec2f(.341,select(.425,-.585,part==2.));
        targetPos=pivot;
        angle=-m.y;
    } else if part==3. {
        pivot=vec2f(.285,0.);
        targetPos=pivot;
        angle=-m.x;
    } else if part>=4. {
        // Analytic two-link IK. The forward knee is the intersection of
        // two 44 cm circles about the hip and the pedal-relative ankle.
        let side=select(1.,-1.,part>=7.);
        let hip=vec2f(1.03,.18);
        // The shoe rocks around its cleat. Solve the ankle from that
        // fixed contact first so the sole cannot slide off the pedal.
        let foot=.075+.115*side*cos(m.x-.65);
        let pedal=vec2f(.285,0.)+rotate(vec2f(.17*side,0.),-m.x);
        let ankle=pedal+rotate(vec2f(.075,.09),foot);
        let d=ankle-hip;
        let knee=hip+d*.5+normalize(vec2f(-d.y,d.x))*sqrt(max(0.,.1936-dot(d,d)*.25));
        let limb=(u32(part)-4u)%3u;
        if limb==2u {
            pivot=vec2f(.15,0.);
            targetPos=ankle;
            angle=foot;
        } else {
            let upper=hip-knee;
            let lower=knee-ankle;
            let a=atan2(upper.y,upper.x);
            let b=atan2(lower.y,lower.x);
            angle=mix(b,a,smoothstep(.52,.66,p.y));
            targetPos=knee+rotate(vec2f(p.y-.59,0.),select(b,a,p.y>.59));
            pivot=vec2f(p.y,0.);
        }
    }
    p=vec3f(p.x,targetPos+rotate(p.yz-pivot,angle));
    n=vec3f(n.x,rotate(n.yz,angle));
    if part==0. && p.y>1.02 {
        // Transfer a little weight over the working leg. Keep the
        // hand contact, hips and saddle fixed and the gaze nearly level.
        let weight=smoothstep(1.02,1.31,p.y);
        let roll=sin(m.x)*.028*weight;
        let bob=.0035*(cos(2.*m.x)-1.)*weight;
        p=vec3f(rotate(p.xy-vec2f(0.,1.02),roll)+vec2f(0.,1.02+bob),p.z);
        n=vec3f(rotate(n.xy,roll),n.z);
    }
    if part==2. {
        let xz=rotate(p.xz-vec2f(0.,-.585),m.w);
        let nn=rotate(n.xz,m.w);
        p=vec3f(xz.x,p.y,xz.y-.585);
        n=vec3f(nn.x,n.y,nn.y);
    }
    p=vec3f(rotate(p.xy,-m.z),p.z);
    n=vec3f(rotate(n.xy,-m.z),n.z);
    let world=ride.position.xyz+(model*vec4f(p,0.)).xyz;
    return Out(ride.projection*vec4f(world,1.),vec4f(paint.rgb/255.,part),(model*vec4f(n,0.)).xyz);
}
fn vehicleColour(in:Out)->vec4f {
    if in.paint.w<0. {
        let uv=in.paint.xy;
        return vec4f(.025,.03,.045,.48*pow(1.-saturate(dot(uv,uv)),2.));
    }
    let n=normalize(in.normal);
    let day=smoothstep(-.08,.18,ride.sun.y);
    let diffuse=.46+.19*n.y+.53*max(0.,dot(n,ride.sun.xyz));
    let rim=pow(1.-abs(n.z),4.)*.055;
    return vec4f((in.paint.rgb*diffuse+rim)*(.52+.48*day),1.);
}

@fragment fn fragment(in:Out)->@location(0) vec4f {return vehicleColour(in);}
