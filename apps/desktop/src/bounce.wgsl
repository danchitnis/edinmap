// Current-frame screen-space effects. No temporal history to invalidate on
// a tile change, lens change, time jump or camera cut.
@group(0) @binding(0) var<uniform> data: array<vec4<f32>,40>;
@group(0) @binding(1) var image:texture_2d<f32>;
@group(0) @binding(2) var depth:texture_depth_2d;
@group(0) @binding(3) var highlights:texture_2d<f32>;
@group(0) @binding(4) var bilinear:sampler;
// Extract before reducing resolution. A hot fleck contributes only its
// share of the pixel area. Keep the unbounded source in the scene texture.
@fragment fn extract(@builtin(position) coord:vec4f)->@location(0) vec4f{
 let p=vec2i(coord.xy)*4;
 let last=vec2i(textureDimensions(image))-1;
 let hdr=data[38].z>=2.;
 let knee=select(vec2f(.77,.99),vec2f(.9,1.9),hdr);
 var sum=vec3f(0.);
 for(var i=0;i<16;i++){
   let src=textureLoad(image,min(p+vec2i(i%4,i/4),last),0);
   let luma=dot(src.rgb,vec3f(.2126,.7152,.0722));
   // Alpha stores inverse reflectivity. Suppress specular streaks on metal.
   let weight=smoothstep(knee.x,knee.y,luma)*smoothstep(.8,1.,src.a);
   let peak=max(src.r,max(src.g,src.b));
   sum+=src.rgb*(weight/max(1.,peak));
 }
 return vec4f(sum/16.,1.);
}

struct BloomVertex {
 @builtin(position) position:vec4f,
 @location(0) uv:vec2f,
}
@vertex fn bloomScreen(@builtin(vertex_index) i:u32)->BloomVertex {
 let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return BloomVertex(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
}

// Four bilinear reads cover a separable tent. At half resolution the
// 0.75-texel offsets give the binomial weights [1,3,3,1]/8 on each axis.
fn tent(uv:vec2f,radius:f32)->vec3f {
 let d=radius/vec2f(textureDimensions(highlights));
 let e=vec2f(d.x,-d.y);
 return .25*(textureSampleLevel(highlights,bilinear,uv-d,0.).rgb+
             textureSampleLevel(highlights,bilinear,uv+d,0.).rgb+
             textureSampleLevel(highlights,bilinear,uv-e,0.).rgb+
             textureSampleLevel(highlights,bilinear,uv+e,0.).rgb);
}
@fragment fn reduceBloom(v:BloomVertex)->@location(0) vec4f {
 return vec4f(tent(v.uv,.75),1.);
}
@fragment fn expandBloom(v:BloomVertex)->@location(0) vec4f {
 // Blend back into the previous level without a second pyramid.
 return vec4f(tent(v.uv,.5),.68);
}
fn glow(uv:vec2f)->vec3f{
 return tent(uv,.5)*(.32*data[39].y);
}
@vertex fn screen(@builtin(vertex_index) i:u32)->@builtin(position) vec4<f32>{
 return vec4(vec2<f32>(f32((i<<1u)&2u),f32(i&2u))*2.-1.,0.,1.);
}
fn unproject(p:vec2<i32>)->vec3<f32>{
 let ndc=((vec2<f32>(p)+.5)/data[38].xy-.5)*vec2(2.,-2.);
 let v=mat4x4(data[34],data[35],data[36],data[37])*vec4(ndc,textureLoad(depth,p,0),1.);
 return v.xyz/v.w;
}
fn finish(c:vec3f)->vec4f {
 let output=data[38].z;
 if output<2. {return vec4(c,1.);}
 let encoded=sqrt(toneMap(c,max(1.,output-2.)));
 // egui will apply its own sRGB encoding to the floating-point preview.
 if output>2. {return vec4(srgbLinear(encoded),1.);}
 return vec4(encoded,1.);
}
@fragment fn resolve(@builtin(position) coord:vec4<f32>)->@location(0) vec4<f32>{
 let p=vec2<i32>(coord.xy);
 let base=textureLoad(image,p,0);
 var c=base.rgb;
 if data[39].y>0. {c+=glow(coord.xy/data[38].xy)*max(vec3f(0.),1.-.65*c);}
 let pos=unproject(p);
 let dist=length(pos);
 if dist>175.||dist<.01||any(p+1>=vec2<i32>(data[38].xy)){return finish(c);}
 let right=unproject(p+vec2(1,0))-pos;
 let down=unproject(p+vec2(0,1))-pos;
 let n=normalize(cross(down,right));
 let fade=(1.-smoothstep(90.,175.,dist))*(1.-smoothstep(.15,.6,max(length(right),length(down))));
 // Short rays recover contacts below one shadow texel. Reject depth
 // discontinuities and fade to the geometric cascades at screen edges.
 if data[29].z>=3. && fade>0. && dot(n,data[5].xyz)>.08 && data[30].y>0.{
   let project=mat4x4(data[0],data[1],data[2],data[3]);
   let start=pos+n*(.015+.44*length(right));
   for(var k=1;k<=8;k++){
     let at=start+data[5].xyz*(.029*f32(k*k));
     let clip=project*vec4(at,1.);
     let uv=clip.xy/clip.w*vec2(.5,-.5)+.5;
     if clip.w<.1||any(uv<=vec2(0.))||any(uv>=vec2(1.)){break;}
     let gap=length(at)-length(unproject(vec2<i32>(uv*data[38].xy)));
     if gap>.024+length(right)&&gap<.19{
       c*=1.-.16*fade*(1.-f32(k)/9.);
       break;
     }
   }
 }
 if data[29].y>=2.&&fade>0.{
   var sum=vec3(0.);
   var occlusion=0.;
   let count=select(4,8,data[29].y>=3.);
   for(var i=0;i<count;i++){
     let a=f32(i)*2.39996;
     let offset=vec2(cos(a),sin(a))*clamp(1./max(.001,length(right)),3.,28.)*(.3+.1*f32(i));
     let at=p+vec2<i32>(round(offset));
     if any(at<vec2(0))||any(at>=vec2<i32>(data[38].xy)){continue;}
     let delta=unproject(at)-pos;
     let weight=max(0.,dot(n,delta)-.032)/(.2+dot(delta,delta));
     let sample=textureLoad(image,at,0).rgb;
     sum+=select(sample*sample,sample,data[38].z>=2.)*weight;
     occlusion+=weight;
   }
   c+=fade*(.32*sum-.23*occlusion*c)/f32(count);
 }
 if base.a<.999&&data[29].x>1.&&fade>0.{
   let r=reflect(normalize(pos),n);
   let count=select(12,26,data[29].x>=3.);
   // Preserve the analytic reflection where the screen cannot supply a
   // reliable sample. Only accept a crossing from in front of a surface.
   let strength=smoothstep(1.,2.,data[29].x)*fade*(1.-base.a);
   var previous=0.;
   var t=.28;
   for(var i=0;i<count;i++){
      let sample=pos+r*t;
      let q=mat4x4(data[0],data[1],data[2],data[3])*vec4(sample,1.);
      let uv=q.xy/q.w*vec2(.5,-.5)+.5;
      if q.w<=0.||any(uv<vec2(0.))||any(uv>=vec2(1.)){break;}
      let at=vec2<i32>(uv*data[38].xy);
      let gap=length(sample)-length(unproject(at));
      let thickness=.25+.16*t;
      if previous<0.&&gap>0.&&gap<thickness&&t>.5{
         let edge=max(abs(uv.x-.5),abs(uv.y-.5));
         let trust=(1.-smoothstep(.36,.5,edge))*(1.-smoothstep(.45,1.,gap/thickness));
         let hit=textureSampleLevel(image,bilinear,uv,0.).rgb;
         c=mix(c,hit,strength*trust);
         break;
      }
      previous=gap;
      t=t*select(1.37,1.16,count>12)+.17;
   }
 }
 return finish(c);
}
