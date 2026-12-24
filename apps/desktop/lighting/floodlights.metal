#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal;
using namespace raytracing;

// Project a six-half-width square from each optical centre. Stop at the
// nearest surveyed surface, including overhangs and the underside of arches.
kernel void visibility(primitive_acceleration_structure mesh [[buffer(0)]],
    device const float4 *beams [[buffer(1)]], device ushort *out [[buffer(2)]],
    uint3 p [[thread_position_in_grid]], uint3 size [[threads_per_grid]]) {
    float4 lamp=beams[p.z*3], axis=beams[p.z*3+1];
    float3 right=beams[p.z*3+2].xyz;
    float2 uv=((float2(p.xy)+.5)/float(size.x)-.5)*6.f*lamp.w;
    ray r;
    r.origin=lamp.xyz;
    r.direction=normalize(axis.xyz+uv.x*right+uv.y*cross(right,axis.xyz));
    r.min_distance=.04;
    r.max_distance=axis.w*1.65;
    intersector<triangle_data> trace;
    auto hit=trace.intersect(r,mesh);
    // Store axial rather than radial distance in 5 mm units for PCF.
    float depth=hit.type==intersection_type::none?327.675:hit.distance*dot(axis.xyz,r.direction);
    out[(p.z*size.y+p.y)*size.x+p.x]=ushort(clamp(round(depth*200.f),0.f,65535.f));
}

// Two orthographic radiance views of the rail bridge for off-screen water
// reflections. Trace from either bank into the actual girders, then back
// towards the projector. Positions and chainage match forth.ts.
struct Vertex { packed_float3 xyz; uint rgb; float2 uv; };
kernel void bridge(primitive_acceleration_structure mesh [[buffer(0)]],
    device const float4 *beams [[buffer(1)]], device uchar4 *out [[buffer(2)]],
    device const Vertex *vertices [[buffer(3)]], constant uint &count [[buffer(4)]],
    uint3 p [[thread_position_in_grid]], uint3 size [[threads_per_grid]]) {
    float2 axis=normalize(float2(-566.5,-2295.));
    float2 across=float2(-axis.y,axis.x)*(p.z==0?-1.f:1.f);
    float2 uv=(float2(p.xy)+.5)/float2(size.xy);
    float2 origin=float2(-8699.5,-5750.5)+(500.f+1664.f*uv.x)*axis+32.f*across;
    ray r;
    r.origin=float3(origin.x,128.f*uv.y,origin.y);
    r.direction=-float3(across.x,0,across.y);
    r.min_distance=.001;
    r.max_distance=64.f;
    intersector<triangle_data> trace;
    auto hit=trace.intersect(r,mesh);
    uint id=(p.z*size.y+p.y)*size.x+p.x;
    out[id]=0;
    if(hit.type==intersection_type::none)return;
    uint j=hit.primitive_id*3;
    float3 a=vertices[j].xyz,b=vertices[j+1].xyz,c=vertices[j+2].xyz;
    float3 n=normalize(cross(b-a,c-a));
    if(dot(n,r.direction)>0)n=-n;
    r.origin+=r.direction*hit.distance+.012f*n;
    trace.accept_any_intersection(true);
    float gain=0;
    for(uint i=0;i<count;i++){
        float4 light=beams[i*3], aim=beams[i*3+1];
        float3 delta=r.origin-light.xyz;
        float z=dot(delta,aim.xyz);
        float d=length(delta);
        if(z<=.04f||d>=aim.w*1.65f)continue;
        float q=max(0.f,d*d-z*z)/(z*z*light.w*light.w);
        if(q>=9.f)continue;
        r.direction=-delta/d;
        r.max_distance=d-.025f;
        float nl=dot(n,r.direction);
        if(nl<=0||trace.intersect(r,mesh).type!=intersection_type::none)continue;
        float ratio=d/aim.w;
        gain+=nl*beams[i*3+2].w*exp2(-q)*(1.f-smoothstep(6.25f,9.f,q))
             *(1.f-smoothstep(1.22f,1.65f,ratio))*1.18f/(.18f+ratio*ratio);
    }
    uint rgb=vertices[j].rgb;
    float3 base=float3((rgb>>16)&255,(rgb>>8)&255,rgb&255)/255.f;
    out[id]=uchar4(uchar3(clamp(base*sqrt(gain)*127.5f,0.f,255.f)),255);
}
