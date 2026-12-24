import { lighting, lightShader } from '../light.ts';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
} from 'three';
import { visibility, fogShader, viewMaterial, phoneDepth } from './visibility.ts';
import { exaggeration, pivot, walking } from '../terrain.ts';
import { mosaicShader, mosaicUniforms } from '../vhr.ts';
import {
  foliageStyle,
  roofStyle,
  flatRoofStyle,
  deckStyle,
  masonryStyle,
  pavingStyle,
  underpassStyle,
  timberStyle,
  ballastStyle,
  settStyle,
  cragStyle,
  weatheredStoneStyle,
  type Buffers,
} from '../../../../shared/geometry.ts';
import { planShader, surfaceUniforms } from './surfaces.ts';

// Share the same wall layout for nearby meshes and packed skyline buildings.
// One pixel spans more wall at a grazing angle. Fade before the windows
// become too small to resolve, including when zooming back out.
const facadeShader = `
 float rand(vec2 p){return fract(sin(dot(p,vec2(31.7,56.41)))*1313.29);}
 vec3 shadeFacade(vec3 colour,vec2 uvWall,float style,vec3 pos,vec3 n){
   vec2 dx=dFdx(uvWall),dy=dFdy(uvWall);
   vec2 footprint=sqrt(dx*dx+dy*dy);
   float fade=smoothstep(.25,.9,max(footprint.x,footprint.y));
   if(fade>=1.)return colour;
   vec3 c=colour;
   bool mappedDoors=style>=20.;
   float facadeKind=mappedDoors?style-20.:style;
   bool shop=abs(facadeKind-8.)<.3||facadeKind>9.5;
   bool arch=abs(facadeKind-9.)<.3;
   bool modern=abs(facadeKind-4.)<.3||shop;
   float w=modern?2.1:(facadeKind>2.5?3.45:2.9);
   float h=facadeKind>5.5?3.95:3.25;
   vec2 grid=uvWall/vec2(w,h);
   vec2 local=fract(grid);
   vec2 pane=abs(local-.5);
   vec2 cell=floor(grid);
   float variance=rand(cell+floor(colour.r*100.));
   vec2 stone=uvWall*vec2(1.13,2.6);
   stone.x+=mod(floor(stone.y),2.)*.5;
   c+=.047*(rand(floor(stone))-.5);
   c*=.94+.06*smoothstep(0.,.065,min(fract(stone.x),fract(stone.y)));
   bool door=!mappedDoors && cell.y==0. && mod(cell.x,5.)==1.;
   if(door)pane.y=local.y*.34;
   float width=modern?.412:arch?.308:.19;
   if(arch && local.y>.58)pane.y+=pow(pane.x,2.)*1.8;
   if((facadeKind<4.6||facadeKind>5.5)&&uvWall.y>-.03){
     if(pane.x<width+.052&&pane.y<.291)c*=1.14;
     if(pane.x<width+.018&&pane.y<.26){
       c=vec3(.19,.19,.18);
       if(pane.x<width&&pane.y<.243){
         c=mix(vec3(.13,.18,.21),vec3(.48,.59,.63),variance*.65+local.y*.32);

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
           if((shop||min(pane.x,pane.y)>.009)&&(!shop||(uvWall.y>=.8&&local.y<=.82))){
             windowLight(hash2(cell+round(colour.rb*255.)));
           }
           if(local.y>.69&&!shop)c*=.78;
         }
       }
     }
   }
   if(shop && uvWall.y<.8)c=vec3(.23,.225,.215);
   if(shop && local.y>.82)c=vec3(.18,.23,.245);
   if(uvWall.y>0.&&local.y>.93)c*=.84;
   c*=.73+.27*smoothstep(-1.,4.,uvWall.y);
   return mix(c,colour,fade);
 }`;

const material = viewMaterial({
  uniforms: {
    ...lighting,
    ...mosaicUniforms,
    ...surfaceUniforms,
    scaleY: exaggeration,
    focus: pivot,
    walking,
    visibility,
  },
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
 varying float surveyHeight;
 void main(){
   surveyHeight=position.y;
   pos=position;
   // Extend buried wall vertices with the terrain exaggeration on steep
   // slopes. The eaves and roof keep their true height above the anchor.
   float base=position.y<params.x-19.9?position.y:params.x;
   pos.y+=(base-focus)*(scaleY-1.);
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
 #define LANDMARKS vec3(p.x,surveyHeight,p.z)
 varying float surveyHeight;
 ${lightShader}
 ${fogShader}
 varying vec3 colour;
 varying vec2 uvWall;
 flat varying float style;
 varying vec3 pos;
 ${facadeShader}
 float cragHash(vec2 p){
   vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
   q+=dot(q,q.yzx+33.33);
   return fract((q.x+q.y)*q.z);
 }
 float cragNoise(vec2 p){
   vec2 a=floor(p),f=fract(p);
   return mix(mix(cragHash(a),cragHash(a+vec2(1,0)),f.x),
              mix(cragHash(a+vec2(0,1)),cragHash(a+1.),f.x),f.y);
 }
 void main(){
 vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));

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
 if(style==${masonryStyle}. || style==${weatheredStoneStyle}. || style==${pavingStyle}.){
   bool wall=style!=${pavingStyle}.;
   vec2 pattern=wall?vec2(abs(n.x)>abs(n.z)?pos.z:pos.x,pos.y)*vec2(1.09,2.55):pos.xz*vec2(1.3,1.85);
   if(style==${weatheredStoneStyle}.){
     float mineral=cragNoise(pattern*vec2(.38,.09));
     float fleck=cragNoise(pattern*vec2(1.,.56));
     c*=.975+.32*(mineral-.5)+.27*(fleck-.5);
   }
   pattern.x+=mod(floor(pattern.y),2.)*.5;
   vec2 aa=max(fwidth(pattern),.002);
   vec2 gap=.5-abs(fract(pattern)-.5);
   float joint=1.-min(smoothstep(.0,.04+aa.x,gap.x),smoothstep(.0,.04+aa.y,gap.y));
   c*=1.+(.09*(rand(floor(pattern))-.5)-joint*.28)*(1.-smoothstep(.08,.45,max(aa.x,aa.y)));
 }
 if(style==${cragStyle}.){
   // Skew the joints across the escarpment. Keep the same coordinates
   // across adjacent facets and filter the fine grain at map scale.
   vec2 p=uvWall+uvWall.yx*vec2(.28,-.19);
   float pixel=length(fwidth(p));
   float seam=cragNoise(p*vec2(.27,.17)+cragNoise(p*.63)*.64);
   float cleft=1.-smoothstep(.035,.13+.07*pixel,abs(seam-.39));
   float grain=cragNoise(p*1.45)-.5;
   float lichen=smoothstep(.61,.81,cragNoise(p*.19+grain*.32));
   c=mix(c,vec3(.53,.51,.30),lichen*.5);
   c*=1.+(.57*(seam-.43)-.26*cleft)*(1.-smoothstep(1.5,4.,pixel))
     +.51*grain*(1.-smoothstep(.48,1.6,pixel));
 }
 if(style==${settStyle}.){
   vec2 block=uvWall*vec2(6.4,3.6);
   float aa=max(fwidth(block.x),fwidth(block.y));
   block.y+=.5*mod(floor(block.x),2.)+.18*rand(vec2(floor(block.x),0.));
   vec2 edge=abs(fract(block)-.5);
   float joint=smoothstep(.405,.51+aa,length(max(edge-.31,0.))+.31);
   c*=1.+(.44*(rand(floor(block))-.5)-joint*.58)*(1.-smoothstep(.25,1.,aa));
   c*=1.+.08*(rand(floor(pos.xz*60.))-.5)*(1.-smoothstep(2.,16.,dist));
 }
 if(style==${underpassStyle}.){
   float along=abs(uvWall.x);
   float across=abs(uvWall.y);
   float grain=rand(floor(pos.xz*53.))-.5;
   c*=.86+.13*grain+.09*(rand(floor(pos.xz*7.))-.5);
   float aa=clamp(fwidth(across),.001,.07);
   float stripe=1.-smoothstep(.009,.012+aa,abs(abs(across-.922)-.025));
   c=mix(c,vec3(.83,.71,.31),stripe*.87);
   if(mod(uvWall.x,6.)<2.)c=mix(c,vec3(.87,.86,.8),1.-smoothstep(.012,.015+aa,across));
   c*=.61+.39*smoothstep(6.,14.,along);
 }
 if(style==${ballastStyle}.){
    vec2 aa=max(fwidth(uvWall),vec2(.001));
    float x=abs(uvWall.y);
    float tie=abs(fract(uvWall.x/.62)-.5)*.62;
    float sleeper=(1.-smoothstep(.11,.11+aa.x,tie))*(1.-smoothstep(1.24,1.24+aa.y,x));
    float rail=1.-smoothstep(.045,.045+aa.y,abs(x-.754));
    float near=1.-smoothstep(.08,.44,aa.x);
    c+=.21*near*(rand(floor(uvWall*22.))-.5);
    c=mix(c,vec3(.23,.2,.18),sleeper*near);
    c=mix(c,vec3(.74,.73,.69),rail*(1.-smoothstep(.15,.65,aa.y)));
 }
 if(style==${timberStyle}.){
   float grain=rand(floor(uvWall*vec2(7.,43.)))-.5;
   c*=.9+.22*grain-.28*(1.-smoothstep(.0,.055,fract(uvWall.x*6.)));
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
   float cluster=leafNoise(pos*2.4);
   float leaves=leafNoise(pos*9.);
   vec2 radial=pos.xz-uvWall;
   if(dynamicLight&&quality.x>0.&&length(radial)>.01){
     vec3 crown=normalize(vec3(radial.x,length(radial)*(n.y*.76+.12),radial.y));
     float blend=1.-smoothstep(35.,150.,dist);
     n=normalize(mix(n,crown,.55*blend)+.42*blend*(vec3(leaves,cluster,leafNoise(pos*6.))-.5));
   }
   c*=1.+(.27*(cluster-.5)+.32*(leaves-.5))*(1.-smoothstep(25.,150.,dist));
 }
 if(style>.5)c=shadeFacade(colour,uvWall,style,pos,n);
 if(style==-1.&&dynamicLight&&canopy(pos))discard;
 if(style==-11.)windowLight(hash2(floor(pos.xz*.38)+floor(pos.y/3.2)));
 c=illuminate(pos,n,c,style,style==-1.?1.:0.);
 if(walking)c=walkFog(c,dist);
 ${phoneDepth}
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

function skylineMaterial(walls: boolean) {
  return viewMaterial({
    uniforms: { ...lighting, visibility },
    defines: walls ? { WALLS: 1 } : {},
    side: DoubleSide,
    vertexShader: `
    attribute float packedColour;
    #ifdef WALLS
      attribute vec3 wall;
      varying vec2 uvWall;
      flat varying float style;
    #endif
    varying vec3 pos, colour;
    void main(){
      #ifdef WALLS
        style=wall.x;
        uvWall=wall.yz*.1;
      #endif
      pos=(modelMatrix*vec4(position,1.)).xyz;
      colour=mod(floor(packedColour/vec3(1024.,32.,1.)),32.)/31.;
      gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
    }`,
    fragmentShader: `
    #define LANDMARKS p
    ${lightShader}
 ${fogShader}
    #ifdef WALLS
      ${facadeShader}
      varying vec2 uvWall;
      flat varying float style;
    #endif
    varying vec3 pos, colour;
    void main(){
      vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));

      float dist=length(cameraPosition-pos);
      vec3 c=colour;
      #if defined(WALLS) && defined(PHONE_VIEW)
        c=shadeFacade(colour,uvWall,style,pos,n);
      #endif
      ${phoneDepth}
      gl_FragColor=vec4(walkFog(illuminate(pos,n,c,0.,0.),dist),1.);
    }`,
  });
}
const plainMaterial = skylineMaterial(false);
const wallMaterial = skylineMaterial(true);

export function skylineMesh(vertices: Int16Array, x: number, z: number, walls: boolean) {
  const g = new BufferGeometry();
  const data = new InterleavedBuffer(vertices, walls ? 7 : 4);
  g.setAttribute('position', new InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute('packedColour', new InterleavedBufferAttribute(data, 1, 3));
  if (walls) g.setAttribute('wall', new InterleavedBufferAttribute(data, 3, 4));
  const obj = new Mesh(g, walls ? wallMaterial : plainMaterial);
  obj.position.set(x, 0, z);
  obj.scale.setScalar(0.1);
  return obj;
}
