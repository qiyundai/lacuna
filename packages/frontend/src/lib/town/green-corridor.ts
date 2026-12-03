import { corridorShadow } from './corridor-light.js';
import * as T from 'three';
import { channelCenter, portalStation, hiddenStation, tunnelRadius } from './river-passage.js';
import { riverGround, shoreline, riverWidth, valleyOrigin } from './valley-river.js';
import { corridorForest, corridorGrass, distantCrowns, treeMeshes, woodlandAt } from './corridor-vegetation.js';
import { woodlandFloor } from './woodland-floor.js';
import type { Gouache } from './gouache.js';
import { boughStart, boughEnd, farCrownStart, farCrownEnd, woodlandEnd } from './tree-dither.js';
import { crownNeighbors, type WoodlandTree } from './woodland-boughs.js';
import { snowSurface } from './valley-snow.js';
import { meadowPigment } from './meadow-pigment.js';
import { coastalBreeze } from './coastal-breeze.js';
import { corridorFlocks } from './corridor-flocks.js';
import { createLowCloud } from './low-cloud.js';
import type { ValleyLighting } from './bay-world.js';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';

const noise=new ImprovedNoise();
const axis=76;
const farEnd=-19900;
const wallHalfWidth=257;
export function overlookHeight(x:number,z:number){
  const river=riverGround(x,z);
  if(z<248||z>820)return river;
  const lateral=(x-112)/208,along=(z-526-(x-70)*.16)/151;
  const hill=161*Math.exp(-.67*lateral*lateral-Math.pow(Math.abs(along),3.4));
  const ridge=Math.max(river,-4.2+hill+(2.6*noise.noise(x*.039,z*.028,7)+3.2*Math.sin(x*.041+z*.012))*Math.min(1,hill/40));
  const station=valleyOrigin.z-z;
  if(station<portalStation-5)return ridge;
  const bank=Math.abs(x-valleyOrigin.x-channelCenter(station));
  const bankSlope=T.MathUtils.smoothstep(bank,tunnelRadius+.6,tunnelRadius+8);
  const roof=T.MathUtils.smoothstep(portalStation-station,0,5);
  return T.MathUtils.lerp(river,ridge,Math.max(bankSlope,roof));
}

function corridorFloor(near:number,far:number,extent:number,cityEnd:number,detailCenters:readonly number[]=[]){
  const p:number[]=[],uv:number[]=[],cover:number[]=[],idx:number[]=[];
  const xs:number[]=[];
  for(let x=axis-305;x<axis+306;x+=detailCenters.some(center=>Math.abs(x-center)<35)?1.05:x>12&&x<148?1.25:5)xs.push(x);
  const sliceSet=new Set(depthSlices(extent));
  for(let z=near-250;z<near;z+=3)sliceSet.add(z);
  for(let z=near;z<=far;z+=1.3)sliceSet.add(z);
  for(let z=far;z<=far+250;z+=3)sliceSet.add(z);
  for(let z=255;z<776;z+=4)sliceSet.add(z);
  const zs=[...sliceSet].sort((a,b)=>b-a),cols=xs.length;
  for(const [j,z] of zs.entries())for(const [i,x] of xs.entries()){
    const y=overlookHeight(x,z);
    const toe=Math.exp(-Math.abs(wallHalfWidth-Math.abs(x-axis))/18);
    cover.push(woodlandAt(x,z,y,cityEnd));
    p.push(x,y+toe*(9+4*Math.sin(z*.012)),z);uv.push(x*.11,z*.11);
    if(i+1<cols&&j+1<zs.length){const k=j*cols+i;idx.push(k,k+1,k+cols,k+1,k+cols+1,k+cols);}
  }
  const g=new T.BufferGeometry();g.setIndex(idx);g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('woodland',new T.Float32BufferAttribute(cover,1));g.computeVertexNormals();
  const vertices=g.getAttribute('position');
  function bracket(axis:number[],value:number,ascending:boolean){
    let lo=0,hi=axis.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>>1;
      if(ascending?axis[mid]!<=value:axis[mid]!>=value)lo=mid;else hi=mid;
    }
    return lo;
  }
  function height(x:number,z:number){
    if(z>zs[0]!||z<zs[zs.length-1]!)return -20;
    const i=bracket(xs,x,true),j=bracket(zs,z,false),k=j*cols+i;
    const u=(x-xs[i]!)/(xs[i+1]!-xs[i]!),v=(z-zs[j]!)/(zs[j+1]!-zs[j]!);
    const b=vertices.getY(k+1),c=vertices.getY(k+cols);
    return u+v<=1 ? (1-u-v)*vertices.getY(k)+u*b+v*c : (u+v-1)*vertices.getY(k+cols+1)+(1-v)*b+(1-u)*c;
  }
  const outcrop=new T.Float32BufferAttribute(new Float32Array(vertices.count),1);
  g.setAttribute('outcrop',outcrop);
  const original=new Float32Array(vertices.count);
  for(let k=0;k<vertices.count;k++)original[k]=vertices.getY(k);
  function* prepareGrading(grade:(x:number,z:number,y:number)=>number,exposure:(x:number,z:number,height:number)=>number){
    const heights:number[]=[],stonework:number[]=[];
    for(let j=0;j<zs.length;j++){
      const z=zs[j]!;
      if(z<near||z>far)continue;
      yield;
      for(let i=0;i<cols;i++){
        const x=xs[i]!,k=j*cols+i;
        const y=Math.fround(grade(valleyOrigin.z-z,x-valleyOrigin.x,original[k]!));
        const stone=Math.fround(exposure(valleyOrigin.z-z,x-valleyOrigin.x,original[k]!));
        if(stone!==outcrop.getX(k))stonework.push(k,stone);
        if(y!==vertices.getY(k))heights.push(k,y);
      }
    }
    return ()=>{
      for(let i=0;i<stonework.length;i+=2)outcrop.setX(stonework[i]!,stonework[i+1]!);
      for(let i=0;i<heights.length;i+=2)vertices.setY(heights[i]!,heights[i+1]!);
      if(stonework.length)outcrop.needsUpdate=true;
      if(heights.length){vertices.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();}
    };
  }
  return {geometry:g,height,prepareGrading};
}

function wallMaterial(moss:T.Texture,normals:T.Texture,woods:T.Texture,driftTime:{value:number},lighting:ValleyLighting){
  const material=new T.ShaderMaterial({uniforms:{driftTime,snowCover:lighting.snowCover,sunDirection:{value:lighting.direction},skyColor:{value:lighting.sky},moss:{value:moss},relief:{value:normals},woods:{value:woods}},vertexShader:`
    varying vec3 p;varying vec3 surfaceNormal;
    void main(){p=(modelMatrix*vec4(position,1.)).xyz;surfaceNormal=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D moss,relief,woods;uniform vec3 sunDirection,skyColor;varying vec3 p,surfaceNormal;${corridorShadow}${snowSurface}
      void main(){
        vec3 n=normalize(surfaceNormal);
        vec3 w=pow(abs(n),vec3(8.));w/=dot(w,vec3(1.));
        vec2 uv=p.zy*w.x+p.xy*w.z+p.xz*w.y;
        vec2 drift=.17*vec2(sin(uv.y*.014+sin(uv.x*.021)),cos(uv.x*.019+uv.y*.013));
        vec3 broad=texture2D(moss,uv*vec2(.005,.0028)+drift).rgb;
        vec3 leaves=texture2D(moss,uv*.058+drift*.8+broad.r*.19).rgb;
        float mat=dot(leaves,vec3(.23,.66,.11));
        vec2 slope=texture2D(relief,uv*.058+drift*.8+broad.r*.19).xy*2.-1.;
        float folds=texture2D(moss,uv*vec2(.018,.0021)+drift*.61).g;
        float canopy=smoothstep(.17,.64,broad.g*.49+folds*.30+mat*.46);
        vec2 coverUv=uv*.0153+drift*.39;
        vec3 crown=texture2D(woods,coverUv).rgb;
        float canopyLight=pow(crown.g,1.7);
        vec3 dark=vec3(.004,.018,.014),fern=vec3(.078,.126,.058);
        vec3 color=mix(dark,fern,canopy)*(.30+1.26*canopyLight);
        float seam=smoothstep(.43,.68,folds)*smoothstep(.29,.55,broad.r);
        color=mix(color,vec3(.113,.110,.060)*(.26+mat),seam*.62);
        vec3 tangent=normalize(vec3(n.z,0.,-n.x)+vec3(.0001,0.,0.));
        vec3 bent=normalize(n+tangent*slope.x*.68+vec3(0.,1.,0.)*slope.y*.59);
        if(snowCover>.001 && n.y>.13){
          float grain=snowNoise(p.xz*.18+p.y*.037);
          color=mix(color,snowColor(grain)*.35,settledSnow(p,n.y,1.,grain));
        }
        float sun=max(dot(bent,sunDirection),0.);
        float lightwell=canopySunlight(p);
        float vertical=.48+.52*smoothstep(35.,560.,p.y);
        color*=vec3(.30,.39,.44)+(sun*.81+.19)*lightwell*vertical*vec3(2.9,2.72,2.14);
        float depth=length(cameraPosition-p);
        float air=1.-exp(-depth*.000087);
        color=mix(color,vec3(.135,.220,.241),air*.91);
        gl_FragColor=vec4(color*min(vec3(1.),skyColor/vec3(.50,.59,.77)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});return material;
}

function depthSlices(extent=-farEnd){
  const half=[0];
  let d=0;
  while(d<extent){d=Math.min(extent,d+Math.max(13,d*.030));half.push(d);}
  return half.slice(1).reverse().concat(half.map(v=>-v));
}

function wallEdge(side:number,z:number,y:number){
  return axis+side*(wallHalfWidth+8.7*noise.noise(z*.0031,y*.0014,side+9)+3.8*noise.noise(z*.014,y*.009,side+5));
}

function wallGeometry(side:number){
  const zs=depthSlices(),p:number[]=[],idx:number[]=[];
  function strips(rows:number,sample:(z:number,k:number)=>[number,number,number]){
    const offset=p.length/3;
    for(let j=0;j<zs.length;j++)for(let k=0;k<=rows;k++){
      p.push(...sample(zs[j]!,k));
      if(j+1===zs.length||k===rows)continue;
      const a=offset+j*(rows+1)+k,b=a+rows+1;
      if(side===1)idx.push(a,a+1,b,a+1,b+1,b);else idx.push(a,b,a+1,a+1,b,b+1);
    }
  }
  const rim=(z:number)=>2260+84*Math.sin(z*.00043)+41*noise.noise(z*.0012,side,8);
  strips(86,(z,k)=>{const y=-20+(rim(z)+20)*k/86;return [wallEdge(side,z,y),y,z];});
  strips(27,(z,k)=>{
    const top=rim(z),d=(Math.pow(1.215,k)-1)*43,x=wallEdge(side,z,top)+side*d;
    const rolls=T.MathUtils.smoothstep(d,0,170)*(42*noise.noise(x*.0017,z*.002,16)+20*Math.sin(z*.0012+x*.003));
    return [x,top+rolls,z];
  });
  const g=new T.BufferGeometry();g.setIndex(idx);g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.computeVertexNormals();return g;
}

export function loadCorridorTextures(){
  const loader=new T.TextureLoader();
  const load=(name:string,anisotropy=4)=>loader.loadAsync('/city/materials/'+name+'.webp').then(t=>{
    t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=anisotropy;return t;
  }).catch(()=>null);
  return Promise.all([
    load('wall-moss'),load('wall-moss-normal'),load('woodland-canopy'),load('moss-leaf-sprays'),load('meadow-fibres',8),load('valley-stone'),load('valley-stone-normal')
  ] as const);
}

export function createGreenCorridor(heath:T.Texture,trees:T.Group[],lighting:ValleyLighting,
  textures:Awaited<ReturnType<typeof loadCorridorTextures>>,paint?:Gouache,afterglow=false){
  const {snowCover}=lighting;
  const root=new T.Group(),owned:T.BufferGeometry[]=[];
  const [moss,normal,canopy,sprays,grassFibres,stone,stoneNormal]=textures;
  const eye=new T.Vector3();
  const driftTime={value:0};
  const walls=wallMaterial(moss??heath,normal??heath,canopy??heath,driftTime,lighting);
  const floor=new T.MeshLambertMaterial({map:heath,fog:false});
  if(grassFibres)floor.defines={...floor.defines,USE_GRASS_FIBRES:1};
  floor.onBeforeCompile=shader=>{
    shader.uniforms.grassFibres={value:grassFibres};
    shader.uniforms.stoneMap={value:stone??heath};shader.uniforms.stoneNormal={value:stoneNormal??normal??heath};
    Object.assign(shader.uniforms,{skyColor:{value:lighting.sky},snowCover,driftTime,breezeTime:driftTime,forestEye:{value:eye},floorShade:{value:understory.texture},shadeLayout:{value:understory.layout}});
    shader.vertexShader='attribute float outcrop,woodland;varying float bedrock;uniform vec3 forestEye;varying vec3 floorPlace;varying float treeCover,floorDistance,floorUp;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      bedrock=outcrop;floorPlace=position;floorUp=normal.y;
      floorDistance=distance(forestEye,position);
      treeCover=woodland;`);
    shader.fragmentShader=corridorShadow+coastalBreeze+meadowPigment+snowSurface+'uniform vec3 skyColor;uniform sampler2D grassFibres,floorShade,stoneMap,stoneNormal;varying float bedrock;uniform vec4 shadeLayout;varying vec3 floorPlace;varying float treeCover,floorDistance,floorUp;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      float snowShade=0.;
      #ifdef USE_MAP
        vec3 floorDx=dFdx(floorPlace),floorDy=dFdy(floorPlace);
        float station=${valleyOrigin.z}.-floorPlace.z;
        if(station<${portalStation+20}. && station>${hiddenStation-12}. && floorPlace.y<5.7){
          float middle=${valleyOrigin.x+20}.+19.*sin(station*.012+.65)+8.*sin(station*.029)-2.4*cos(station*.056)+2.5*sin(station*.017)+2.*cos(station*.031);
          float crossSection=(floorPlace.x-middle)/${tunnelRadius+.55};
          if(crossSection*crossSection+pow(max(0.,floorPlace.y-1.5)/4.1,2.)<1.)discard;
        }
        vec2 land=floorPlace.xz;
        float gust=meadowWave(land,breezeTime);
        float fibre=texture2D(map,vMapUv*.93+vec2(gust*.047,0.)).g;
        float seedHeads=texture2D(map,land*vec2(.39,.11)+.04*sin(land.yx*.27)).g;
        float grass=smoothstep(.3,2.,floorPlace.y);
        float resolved=1.-smoothstep(1.,12.,max(fwidth(land.x),fwidth(land.y)));
        vec2 shadeUv=vec2((land.x-shadeLayout.x)/shadeLayout.y,land.y/shadeLayout.z);
        float window=1.-smoothstep(.46,.49,abs(land.y-shadeLayout.w)/shadeLayout.z);
        float shelter=mix(treeCover,texture2D(floorShade,shadeUv).r,window);
        vec3 turf=meadowPigment(land,max(shelter,treeCover),floorPlace.y);
        diffuseColor.rgb=turf*(.76+.93*fibre)*mix(.96,1.09,gust*grass*resolved);
        #ifdef USE_GRASS_FIBRES
          vec2 patchBend=vec2(sin(land.y*.19+1.2*sin(land.x*.089)),cos(land.x*.27+land.y*.16));
          vec2 grassUv=land*.093+.07*patchBend+breezeDirection*gust*.018;
          float blade=texture2D(grassFibres,grassUv).r;
          float tuft=texture2D(grassFibres,land.yx*.047+.024*patchBend).r;
          float hollow=texture2D(grassFibres,grassUv+vec2(.005,.011)).r;
          float run=.5+.5*sin(dot(land,vec2(.48,.13))+.85*patchBend.y+1.3*gust);
          float tips=blade*(.56+.50*gust+.36*tuft);
          vec3 nap=turf*(.64+.45*tuft+.21*run-.32*hollow);
          nap+=vec3(.132,.186,.064)*tips+vec3(.032,.047,.018)*gust;
          diffuseColor.rgb=mix(diffuseColor.rgb,nap*(.85+.32*fibre),.94*(1.-.78*shelter)*smoothstep(1.2,3.6,floorPlace.y));
        #endif
        diffuseColor.rgb*=.96+.20*seedHeads*resolved;
        diffuseColor.rgb*=1.-.53*shelter;
        float grain=texture2D(map,land*.57).r;
        float deposits=.53*sin(land.y*.19+sin(land.x*.35))+.24*cos(land.x*.79+land.y*.47);
        float moisture=1.-smoothstep(-.05,.88,floorPlace.y+deposits*.19);
        vec3 shingle=mix(vec3(.25,.206,.148),vec3(.064,.072,.062),moisture);
        shingle*=.73+.89*grain+.14*deposits;
        float meadowEdge=smoothstep(.48,1.95,floorPlace.y+deposits*.68+(fibre-.5)*.64);
        diffuseColor.rgb=mix(shingle,diffuseColor.rgb,meadowEdge);
        if(bedrock>.001){
          vec3 face=cross(floorDx,floorDy);
          float area=dot(face,face);
          vec3 n=area>1.e-12?face*inversesqrt(max(area,1.e-12)):vec3(0.,1.,0.);
          vec3 w=n*n;w*=w;w/=max(.001,w.x+w.y+w.z);
          vec3 q=floorPlace*.145,dx=floorDx*.145,dy=floorDy*.145;
          vec3 rock=textureGrad(stoneMap,q.zy,dx.zy,dy.zy).rgb*w.x+textureGrad(stoneMap,q.xz,dx.xz,dy.xz).rgb*w.y+textureGrad(stoneMap,q.xy,dx.xy,dy.xy).rgb*w.z;
          vec3 relief=textureGrad(stoneNormal,q.zy,dx.zy,dy.zy).rgb*w.x+textureGrad(stoneNormal,q.xz,dx.xz,dy.xz).rgb*w.y+textureGrad(stoneNormal,q.xy,dx.xy,dy.xy).rgb*w.z;
          float grit=dot(rock,vec3(.24,.6,.16));
          float exposed=smoothstep(.12,.77,bedrock*(1.28-.66*abs(n.y))+(grit-.45)*.42+.12*deposits);
          float bedding=floorPlace.y*.81+land.x*.14-land.y*.055+.46*sin(land.y*.19)+grit*.62;
          float cleft=1.-smoothstep(.06,.23,abs(fract(bedding)-.5));
          float ledge=smoothstep(.57,.9,abs(n.y))*(.68+.32*grit);
          vec3 strata=mix(vec3(.094,.10,.091),vec3(.49,.47,.422),smoothstep(.19,.70,grit));
          strata*= (.83+.45*relief.g)*(1.-.32*cleft);exposed*=1.-.64*ledge;
          diffuseColor.rgb=mix(diffuseColor.rgb,strata,exposed);
        }
        if(snowCover>.001){
          float snowGrainValue=snowNoise(land*.14)+.13*grain;
          float exposure=(1.-.19*shelter)*smoothstep(.14,1.15,floorPlace.y);
          float coat=settledSnow(floorPlace,floorUp,exposure,snowGrainValue);
          diffuseColor.rgb=mix(diffuseColor.rgb,snowColor(clamp(snowGrainValue,0.,1.)),coat);
          snowShade=coat;
        }
      #endif`)
      .replace('#include <opaque_fragment>','outgoingLight=mix(outgoingLight*mix(mix(vec3(.17,.27,.25),vec3(.30,.38,.44),snowShade),mix(vec3(1.02,.95,.69),vec3(.95,.98,1.),snowShade),canopySunlight(floorPlace)),vec3(.135,.220,.241)*min(vec3(1.),skyColor/vec3(.50,.59,.77)),(1.-exp(-floorDistance*.000087))*.97);\n#include <opaque_fragment>');
  };
  function add(g:T.BufferGeometry,material:T.Material){owned.push(g);const mesh=new T.Mesh(g,material);root.add(mesh);return mesh;}
  const west=add(wallGeometry(-1),walls),east=add(wallGeometry(1),walls);
  const bounds={west:axis-wallHalfWidth,east:axis+wallHalfWidth};
  let detailNear=valleyOrigin.z-72,detailFar=valleyOrigin.z+72,extent=-farEnd;
  let cityLength=144,surface:ReturnType<typeof corridorFloor>|undefined;
  const paving=new T.Mesh(undefined,floor);paving.receiveShadow=true;root.add(paving);
  let terrainDetail='';
  function followRiver(start:number,end:number,cityEnd:number,detailCenters:readonly number[]=[]){
    const near=valleyOrigin.z-end-16,far=valleyOrigin.z-start+16,length=Math.max(-farEnd,cityEnd+2200);
    const detail=detailCenters.join('/');
    if(surface&&detailNear===near&&detailFar===far&&extent===length&&cityLength===cityEnd&&terrainDetail===detail)return;
    terrainDetail=detail;
    detailNear=near;detailFar=far;extent=length;cityLength=cityEnd;
    west.scale.z=east.scale.z=length/-farEnd;
    const old=paving.geometry;
    surface=corridorFloor(near,far,length,cityLength,detailCenters);paving.geometry=surface.geometry;
    grass.clear();forest.clear();distant.clear();understory.clear();old.dispose();
  }
  const ground=(x:number,z:number)=>surface?.height(x,z)??overlookHeight(x,z);
  let clearing:((station:number,across:number)=>boolean)|undefined;
  const coverAt=(x:number,z:number,y:number)=>clearing?.(valleyOrigin.z-z,x-valleyOrigin.x)?0:woodlandAt(x,z,y,cityLength);
  const understory=woodlandFloor(ground,coverAt,bounds.west,bounds.east);
  const grass=corridorGrass(ground,(x,z)=>{
    const depth=valleyOrigin.x+shoreline(valleyOrigin.z-z)-x;
    const station=valleyOrigin.z-z;
    if(station<portalStation+8&&station>hiddenStation-12&&Math.abs(x-valleyOrigin.x-channelCenter(station))<tunnelRadius+2&&ground(x,z)<7.2)return true;
    return z>=detailNear-12&&z<=detailFar+12&&depth>=-riverWidth(valleyOrigin.z-z)-43&&depth<=86;
  },bounds.west,bounds.east,driftTime,eye,coverAt,snowCover);
  root.add(grass.group);
  const forest=corridorForest(trees,ground,coverAt,bounds.west,bounds.east);
  root.add(forest.group);
  const distant=distantCrowns(ground,coverAt,bounds.west,bounds.east,lighting,driftTime,eye,sprays,paint);
  root.add(distant.group);
  function plant(stand:WoodlandTree[],rotation:number){
    const group=new T.Group(),cells=new Map<string,WoodlandTree[]>(),neighbors=crownNeighbors(stand);
    for(const tree of stand){
      const key=Math.floor(tree.x/32)+','+Math.floor(tree.z/32);
      const cell=cells.get(key);
      if(cell)cell.push(tree);else cells.set(key,[tree]);
    }
    for(const cell of cells.values()){
      const near=treeMeshes(cell,trees);
      const middle=distant.boughs.tile(cell,neighbors,0,rotation)!.mesh;
      const far=distant.boughs.tile(cell,neighbors,1,rotation)!.mesh;
      const bounds=middle.geometry.boundingSphere!;
      const center=new T.Vector3(),cameraPosition=new T.Vector3();
      const lod=new T.LOD();
      lod.add(near,middle,far);
      lod.update=camera=>{
        center.copy(bounds.center).applyMatrix4(lod.matrixWorld);
        cameraPosition.setFromMatrixPosition(camera.matrixWorld).sub(center);
        const range=cameraPosition.length(),horizontal=Math.hypot(cameraPosition.x,cameraPosition.z);
        const radius=bounds.radius*lod.matrixWorld.getMaxScaleOnAxis();
        near.visible=range-radius<boughEnd;
        middle.visible=range+radius>boughStart && horizontal-radius<farCrownEnd;
        far.visible=horizontal+radius>farCrownStart && horizontal-radius<woodlandEnd;
      };
      group.add(lod);
    }
    understory.addGarden(group,stand);return group;
  }
  const gulls=corridorFlocks(ground,driftTime,bounds);root.add(gulls.group);
  const mist=createLowCloud(lighting,ground,(side,z,y)=>wallEdge(side,z/west.scale.z,y),afterglow);
  function clearMonumentSites(cleared:(station:number,across:number)=>boolean){
    clearing=cleared;forest.clear();distant.clear();understory.clear();grass.clear();
  }
  return {root,mist,bounds,ground,coverAt,clearMonumentSites,flocks:gulls.positions,plant,followRiver,
    prepareGrading(grade:(x:number,z:number,y:number)=>number,exposure:(x:number,z:number,height:number)=>number){
      return surface?.prepareGrading(grade,exposure);
    },get far(){return extent+2300;},tick(t:number,camera:T.Vector3,windTime=t){
    driftTime.value=windTime;eye.copy(camera);
    const shadePending=understory.view(eye.z,performance.now()+2);
    const grassPending=grass.view(eye,performance.now()+1);
    const forestPending=forest.view(eye,performance.now()+2);
    const crownsPending=distant.view(eye,performance.now()+2);
    gulls.tick(t,camera.z);mist.tick(t,camera.z);
    return shadePending||grassPending||forestPending||crownsPending;
  },dispose(){
    understory.dispose();grass.dispose();forest.clear();distant.dispose();gulls.dispose();mist.dispose();
    paving.geometry.dispose();for(const g of owned)g.dispose();for(const tex of textures)tex?.dispose();walls.dispose();floor.dispose();
  }};
}
