// Trace once against the survey. Store radiance per unit lamp output and
// angular moments of occlusion. All clock-dependent terms remain live.
#include <metal_stdlib>
#include <metal_raytracing>
using namespace metal;
using namespace raytracing;
struct Grid {
    float2 origin;
    uint2 size;
    uint bins;
    uint y0;
    float pitch;
};
kernel void transport(primitive_acceleration_structure city [[buffer(0)]],
    device const float4 *heads [[buffer(1)]],
    device const uint *offset [[buffer(2)]],
    device uchar4 *out [[buffer(3)]],
    constant Grid &grid [[buffer(4)]],
    uint2 p [[thread_position_in_grid]]) {
    p.y += grid.y0;
    if(any(p>=grid.size))return;
    uint id=p.y*grid.size.x+p.x;
    float2 xy=(float2(p)+0.5)*grid.pitch;
    float2 xz=xy+grid.origin;
    intersector<triangle_data> tracer;
    ray r;
    r.origin=float3(xz.x,800,xz.y);
    r.direction=float3(0,-1,0);
    r.min_distance=.01;
    r.max_distance=900;
    auto hit=tracer.intersect(r,city);
    out[id]=uchar4(0,0,128,128);
    if(hit.type==intersection_type::none)return;
    r.origin+=r.direction*(hit.distance-.18);
    tracer.accept_any_intersection(true);
    float energy=0;
    int2 bin=int2(xy/32.f)+1;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
        uint key=(bin.y+j)*grid.bins+bin.x+i;
        for(uint h=offset[key];h<offset[key+1];h++){
            float3 v=heads[h].xyz-r.origin;
            float d2=dot(v,v);
            if(v.y<.15||d2>484)continue;
            float d=sqrt(d2);
            r.direction=v/d;
            r.max_distance=d-.08;
            if(tracer.intersect(r,city).type!=intersection_type::none)continue;
            float falloff=1-smoothstep(10.f,22.f,d);
            energy+=falloff*(.28+.72*r.direction.y)*32.f/(6+d2);
        }
    }
    // Cosine-weighted sky integral, plus the first horizontal moment
    // of the directions to nearby reflectors. Keep the pattern world fixed.
    tracer.accept_any_intersection(false);
    float3 moment=0;
    constexpr int rays=32;
    r.max_distance=95;
    for(int i=0;i<rays;i++){
        float a=i*2.39996323f;
        float q=(i+.5f)/rays;
        r.direction=float3(cos(a)*sqrt(q),sqrt(1-q),sin(a)*sqrt(q));
        auto wall=tracer.intersect(r,city);
        if(wall.type==intersection_type::triangle){
            float w=1-smoothstep(5.f,95.f,wall.distance);
            moment+=float3(1,r.direction.xz)*w;
        }
    }
    moment/=float(rays);
    out[id]=uchar4(round(saturate(float4(energy*.67,moment.x,.5+moment.yz))*255));
}
