import { DataTexture, FloatType, RGBAFormat, Vector4 } from 'three';
import sites from '#city/floodlights.json' with { type: 'json' };

// Keep the static cones independent of street lamp selection and tile loading.
// Only building fragments inside an installation read its beam records.
const groups: Vector4[] = [];
const rows: number[] = [];
for (const { bounds, beams, colour, event, rooms } of sites) {
  const [x, y, z, u, v, w] = bounds;
  groups.push(new Vector4(x, y, z, rows.length / 8));
  for (const beam of beams) {
    const [a, b, c, h, k, j, angle, gain] = beam;
    rows.push(a!, b!, c!, Math.tan((angle! * Math.PI) / 360), h! - a!, k! - b!, j! - c!, gain!);
  }
  groups.push(new Vector4(u, v, w, rows.length / 8));
  groups.push(new Vector4().fromArray(colour).setW(rooms ?? 1));
  groups.push(
    event
      ? new Vector4().fromArray(event.colour).setW(event.date - 20000000)
      : new Vector4(0, 0, 0, 0),
  );
}
const beams = new DataTexture(new Float32Array(rows), 2, rows.length / 8, RGBAFormat, FloatType);
beams.needsUpdate = true;
export const floodUniforms = { floodGroups: { value: groups }, floodBeams: { value: beams } };

export const floodShader = `
uniform vec4 floodGroups[${groups.length}];
uniform highp sampler2D floodBeams;
vec3 architecturalLight(vec3 p, vec3 n, inout float room) {
  if(solar.w<=0.||p.y<8.||p.y>215.)return vec3(0.);
  float rooms=1.;
  vec3 result=vec3(0.);
  for(int j=0;j<${groups.length};j+=4){
    vec4 lo=floodGroups[j],hi=floodGroups[j+1];
    vec3 gap=min(p-lo.xyz,hi.xyz-p);
    if(any(lessThanEqual(gap,vec3(0.))))continue;
    vec4 eventColour=floodGroups[j+3];
    vec3 rgb=eventColour.w>0.&&eventColour.w==effects.w?eventColour.rgb:floodGroups[j+2].rgb;
    float edge=smoothstep(0.,1.5,min(gap.x,min(gap.y,gap.z)));
    rooms=min(rooms,mix(1.,floodGroups[j+2].w,edge));
    if(quality.z<.5)continue;
    for(int i=int(lo.w);i<int(hi.w);i++){
      vec4 source=texelFetch(floodBeams,ivec2(0,i),0);
      vec4 aim=texelFetch(floodBeams,ivec2(1,i),0);
      vec3 delta=p-source.xyz;
      float ref2=dot(aim.xyz,aim.xyz);
      float along=dot(delta,aim.xyz);
      if(along<=0.)continue;
      float r2=max(.001,dot(delta,delta)),z2=along*along/ref2;
      float q2=max(0.,r2-z2)/max(.00001,z2*source.w*source.w);
      if(q2>=9.)continue;
      float ratio2=r2/ref2;
      // A shorter throw suppresses spill through walls on the analytic path.
      float cone=exp2(-q2)*(1.-smoothstep(6.25,9.,q2))*(1.-smoothstep(1.1,1.56,ratio2));
      result+=rgb*(edge*aim.w*cone*max(0.,dot(n,-delta)*inversesqrt(r2))*1.18/(.18+ratio2));
    }
  }
  room*=rooms;
  return solar.w*result;
}`;
