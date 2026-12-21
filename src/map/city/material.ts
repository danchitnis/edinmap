import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  ShaderMaterial,
} from 'three';
import { exaggeration, pivot, walking } from '../terrain.ts';
import { mosaicShader, mosaicUniforms } from '../vhr.ts';
import { foliageStyle, roofStyle, flatRoofStyle, deckStyle, type Buffers } from './geometry.ts';
import { planShader, surfaceUniforms } from './surfaces.ts';

const material = new ShaderMaterial({
  uniforms: { ...mosaicUniforms, ...surfaceUniforms, scaleY: exaggeration, focus: pivot, walking },
  side: DoubleSide,
  vertexShader: `
 ${mosaicShader}
 uniform float scaleY,focus;
 attribute vec3 params;
 attribute vec2 facade;
 varying vec3 colour;
 varying vec2 uvWall;
 flat varying float style;
 varying vec3 pos;
 void main(){
   pos=position;
   pos.y+=(params.x-focus)*(scaleY-1.);
   colour=mod(floor(params.y/vec3(65536.,256.,1.)),256.)/255.;
   style=ceil(params.z);
   uvWall=facade;
   if(style==${roofStyle}. || style==${flatRoofStyle}.){
     // The 2 m image chooses a palette for the whole roof, never a texture.
     // A single blown-out pixel cannot turn the roof white. Keep a lighter
     // finish for flat roofs when neighbouring samples also indicate one.
     vec4 sampleRoof=detailAt(facade);
     float lum=dot(sampleRoof.rgb,vec3(.299,.587,.114));
     float confidence=sampleRoof.a*(1.-greenery(sampleRoof.rgb))*smoothstep(.08,.24,lum)
                 *(1.-smoothstep(.72,.94,lum));
     vec3 tint=clamp(sampleRoof.rgb-lum,-.105,.105);
     colour=clamp(colour+confidence*(tint*.62+clamp(lum-.36,-.10,.16)*.76),.13,.79);
     if(style==${flatRoofStyle}. && lum>.54){
       vec2 d=vec2(2.,0.);
       vec3 around=(detailAt(facade+d).rgb+detailAt(facade-d).rgb+
                    detailAt(facade+d.yx).rgb+detailAt(facade-d.yx).rgb)*.25;
       float bright=smoothstep(.54,.82,min(lum,dot(around,vec3(.299,.587,.114))));
       colour=mix(colour,vec3(.724,.729,.705),sampleRoof.a*bright);
     }
     float angle=(style-params.z)*12.5663706;
     uvWall=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*(pos.xz-facade);
   }
   if(style==${foliageStyle}. && mosaicArea.w>0.){
     // Compare the canopy core to each radial edge. Only a green core
     // with a resolvable change at the edge can adjust the LiDAR silhouette.
     vec2 radial=pos.xz-facade;
     float r=length(radial);
     if(r>2.){
       vec2 dir=radial/r;
       vec4 core=detailAt(facade);
       vec4 rim=detailAt(pos.xz);
       vec4 beyond=detailAt(pos.xz+dir*2.);
       float trust=greenery(core.rgb)*min(core.a,min(rim.a,beyond.a));
       float edge=greenery(rim.rgb);
       float change=edge*greenery(beyond.rgb)*.6 - (1.-edge);
       pos.xz+=dir*min(r*.18,1.)*trust*change*smoothstep(2.,4.,r);
     }
   }
   gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
 }`,
  fragmentShader: `
 ${mosaicShader}
 ${planShader}
 uniform bool walking;
 varying vec3 colour;
 varying vec2 uvWall;
 flat varying float style;
 varying vec3 pos;
 float rand(vec2 p){return fract(sin(dot(p,vec2(31.7,56.41)))*1313.29);}
 void main(){
 vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
 float light=.69+.4*max(0.,dot(n,normalize(vec3(-.68,.73,.52))))+.11*n.y;
 float dist=length(cameraPosition-pos);
 vec3 c=colour;
 if(style==${roofStyle}. || style==${flatRoofStyle}.){
   bool flatTop=style==${flatRoofStyle}.;
   vec2 grid=flatTop?uvWall/vec2(1.07,4.6):uvWall.yx/vec2(.32,.21);
   vec2 aa=max(fwidth(grid),.002);
   float visible=1.-smoothstep(.48,1.6,max(aa.x,aa.y));
   grid.x+=mod(floor(grid.y),2.)*.5;
   vec2 cell=fract(grid);
   vec2 gap=min(cell,1.-cell);
   vec2 edge=clamp((.035-gap)/aa+.5,0.,1.)*min(vec2(1.),.07/aa);
   float variation=rand(floor(grid))-.5;
   float seam=max(edge.x,edge.y);
   float lip=smoothstep(.7,.99,cell.y);
   c*=1.+visible*(variation*(flatTop?.11:.24)-seam*(flatTop?.22:.39)+lip*.12);
   if(!flatTop){
     float row=1.-smoothstep(.015,.10+aa.y*.26,gap.y);
     c*=1.-.21*row*(1.-smoothstep(.45,1.15,aa.y));
   }
 }
 if(style==${deckStyle}.){
   vec4 road=streetPlan(pos.xz);
   c=mix(c,road.rgb,road.a);
   c*=1.+.115*(rand(floor(pos.xz*26.))-.5)*(1.-smoothstep(4.,22.,dist));
 }
 if(style==${foliageStyle}.){
   vec4 tex=detailAt(pos.xz);
   c=mix(c,tex.rgb,tex.a*greenery(tex.rgb)*.6);
 }
 if(style==${foliageStyle}. && dist<150.){
   // Broken highlights across the crown, fixed in world space during rotation.
   vec2 foliage=vec2(pos.x+pos.z*.6,pos.y-pos.z*.53);
   float cluster=rand(floor(foliage*2.8));
   float leaves=rand(floor(foliage*11.));
   c*=1.+(.27*(cluster-.5)+.32*(leaves-.5))*(1.-smoothstep(25.,150.,dist));
 }
 if(style>.5 && dist<550.){
   bool shop=abs(style-8.)<.3||style>9.5;
   bool arch=abs(style-9.)<.3;
   bool modern=abs(style-4.)<.3||shop;
   float w=modern?2.1:(style>2.5?3.45:2.9);
   float h=style>5.5?3.95:3.25;
   vec2 grid=uvWall/vec2(w,h);
   vec2 local=fract(grid);
   vec2 pane=abs(local-.5);
   vec2 cell=floor(grid);
   float variance=rand(cell+floor(colour.r*100.));
   vec2 stone=uvWall*vec2(1.13,2.6);
   stone.x+=mod(floor(stone.y),2.)*.5;
   c+=.047*(rand(floor(stone))-.5);
   c*=.94+.06*smoothstep(0.,.065,min(fract(stone.x),fract(stone.y)));
   bool door=cell.y==0. && mod(cell.x,5.)==1.;
   if(door)pane.y=local.y*.34;
   float width=modern?.412:arch?.308:.19;
   if(arch && local.y>.58)pane.y+=pow(pane.x,2.)*1.8;
   if((style<4.6||style>5.5)&&uvWall.y>-.03){
     if(pane.x<width+.052&&pane.y<.291)c*=1.14;
     if(pane.x<width+.018&&pane.y<.26){
       c=vec3(.19,.19,.18);
       if(pane.x<width&&pane.y<.243){
         c=mix(vec3(.13,.18,.21),vec3(.48,.59,.63),variance*.65+local.y*.32);
         if(variance>.93)c=vec3(.92,.75,.48);
         if(pane.x<.009||pane.y<.009)c=vec3(.84,.81,.73);
         if(shop){
           c=mix(vec3(.09,.155,.17),vec3(.32,.45,.54),local.y);
           if(local.y>.65)c*=.72;
         }
         if(door){
           c=mix(vec3(.16,.21,.19),vec3(.27,.14,.11),variance);
           if(pane.x<.14&&local.y>.08&&local.y<.58)c*=.75;
           if(local.y>.60)c=vec3(.27,.33,.35);
         } else {
           float reflection=pow(1.-abs(dot(n,normalize(cameraPosition-pos))),2.);
           c=mix(c,vec3(.64,.76,.83),.5*reflection);
           if(local.y>.69&&!shop)c*=.78;
         }
       }
     }
   }
   if(shop && uvWall.y<.8)c=vec3(.23,.225,.215);
   if(shop && local.y>.82)c=vec3(.18,.23,.245);
   if(uvWall.y>0.&&local.y>.93)c*=.84;
   c*=.73+.27*smoothstep(-1.,4.,uvWall.y);
   c=mix(c,colour,smoothstep(130.,350.,dist));
 }
 c*=light;
 if(walking)c=mix(c,vec3(.75,.81,.84),smoothstep(75.,490.,dist));
 gl_FragColor=vec4(c,1.);
 }`,
});
export function mesh({ positions, attributes }: Buffers) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  const data = new InterleavedBuffer(attributes, 5);
  g.setAttribute('params', new InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute('facade', new InterleavedBufferAttribute(data, 2, 3));
  const obj = new Mesh(g, material);
  obj.frustumCulled = false;
  return obj;
}
