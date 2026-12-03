import * as T from 'three';
import { stirGroundPlants } from './coastal-breeze.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { hashPage } from './city-growth.js';
import type { Bank } from './painted-coast.js';
import type { Workshop } from './harbor-workshop.js';
import { pavedRun, type WaterfrontLot } from './harbor-streets.js';
import { landHeight, laneDepth, bankPosition } from './valley-river.js';
import { districtKey, sharedPlace, type Neighborhoods, type SharedPlace } from './river-neighborhoods.js';

const yardProps={
  stall:'/town/village/stall-red.glb', canopy:'/town/village/stall-green.glb', cart:'/town/village/cart.glb',
  timber:'/town/land/log_stack.glb', rows:'/town/land/crops_wheatStageB.glb', fence:'/town/land/fence_simple.glb'
};
type YardPiece=keyof typeof yardProps|'studio'|'shed'|'pergola'|'lantern';
const yards:Record<SharedPlace,readonly [YardPiece,YardPiece,YardPiece]>={
  courtyard:['lantern','studio','fence'],allotment:['rows','pergola','rows'],
  marketCourt:['stall','canopy','cart'],goodsYard:['timber','shed','cart'],waitingGarden:['lantern','pergola','canopy']
};

const widths:Record<YardPiece,number>={
  studio:3.2,pergola:3.15,shed:4.1,cart:1.65,stall:2.4,canopy:2.4,timber:2.2,rows:1.6,fence:2,lantern:.36
};
const courtLocations=[[.30,.56],[.75,.52],[.51,.73],[.51,.30],[.19,.40],[.83,.37]] as const;

export function courtTemplates(shop:Workshop,props:Map<keyof typeof yardProps,T.Group>){
  const templates=new Map<YardPiece,{model:T.Group; width:number; depth:number}>();
  for(const kind of Object.keys(widths) as YardPiece[]){
    const source=kind==='pergola'||kind==='studio'||kind==='shed'?shop.outbuilding(kind):kind==='lantern'?new T.Group():props.get(kind)?.clone();
    if(!source)continue;
    if(kind==='lantern')shop.lantern(source,0,0,0,1.65);
    const bounds=new T.Box3().setFromObject(source),size=bounds.getSize(new T.Vector3()),mid=bounds.getCenter(new T.Vector3());
    const scale=widths[kind]/Math.max(size.x,size.z);
    const model=new T.Group();
    model.add(source);
    source.position.sub(new T.Vector3(mid.x,bounds.min.y,mid.z));
    model.scale.setScalar(scale);
    templates.set(kind,{model,width:size.x*scale+.15,depth:size.z*scale+.15});
  }
  return templates;
}

export async function loadGardenPlants(wind={value:0}){
  const loader=new GLTFLoader();
  const pigments=new Map<string,T.MeshStandardMaterial>();
  const geometries=new Set<T.BufferGeometry>();
  const plants=await Promise.all(['flower_yellowA','crops_leafsStageB'].map(async name=>{
    const model=await loader.loadAsync('/town/land/'+name+'.glb').catch(()=>undefined);
    const plant=new T.Group();
    if(!model)return plant;
    model.scene.updateMatrixWorld(true);
    const original=new Set<T.Material>();
    model.scene.traverse(part=>{
      if(!(part instanceof T.Mesh))return;
      const source=part.material as T.MeshStandardMaterial;
      original.add(source);
      const key=name+source.name;
      let pigment=pigments.get(key);
      if(!pigment){
        pigment=new T.MeshStandardMaterial({color:source.name==='colorYellow'?'#f3ce85':'#719052',roughness:.95,side:T.DoubleSide});
        stirGroundPlants(pigment,wind,name.startsWith('flower')?.24:.13);
        pigments.set(key,pigment);
      }
      const mesh=new T.Mesh(part.geometry,pigment);
      mesh.applyMatrix4(part.matrixWorld);plant.add(mesh);geometries.add(part.geometry);
    });
    for(const material of original)material.dispose();
    return plant;
  }));
  const props=new Map<keyof typeof yardProps,T.Group>(),skins=new Set<T.Material>(),maps=new Set<T.Texture>();
  await Promise.all((Object.entries(yardProps) as [keyof typeof yardProps,string][]).map(async ([key,path])=>{
    const gltf=await loader.loadAsync(path).catch(()=>undefined);
    if(!gltf)return;
    const prop=gltf.scene;
    prop.traverse(node=>{
      if(!(node instanceof T.Mesh))return;
      geometries.add(node.geometry);
      for(const m of Array.isArray(node.material)?node.material:[node.material]){
        skins.add(m);
        if(m instanceof T.MeshStandardMaterial){
          m.metalness=0;m.roughness=.95;
          if(key==='rows'&&!m.userData.growing){m.color.set('#bdab66');stirGroundPlants(m,wind,.15);m.userData.growing=true;}
          if(key==='timber')m.color.set(m.name==='woodInner'?'#c19e76':'#795b46');
        }
        if(m.map)maps.add(m.map);
      }
    });
    props.set(key,prop);
  }));
  return {plants,props,dispose(){
    for(const g of geometries)g.dispose();
    for(const m of [...pigments.values(),...skins])m.dispose();
    for(const map of maps)map.dispose();
  }};
}

type Strip={position:number[];uv:number[];index:number[]};

function strip(target:Strip,rows:T.Vector3[][]){
  const base=target.position.length/3,count=rows[0]!.length;
  for(const [i,row] of rows.entries())for(const [j,p] of row.entries()){
    target.position.push(p.x,p.y,p.z);target.uv.push(p.x*.48,p.z*.48+p.y*.14);
    if(i&&j){
      const k=base+i*count+j;
      target.index.push(k-count-1,k-count,k-1,k-count,k,k-1);
    }
  }
}

export function gardenClearance(){
  const occupied=new Map<number,Set<number>>();
  function mark(x:number,z:number,radius:number){
    for(let i=Math.floor(x-radius);i<=Math.floor(x+radius);i++){
      let row=occupied.get(i);
      if(!row){row=new Set();occupied.set(i,row);}
      for(let j=Math.floor(z-radius);j<=Math.floor(z+radius);j++)row.add(j);
    }
  }
  function overlaps(x:number,z:number,rx:number,rz:number){
    for(let i=Math.floor(x-rx);i<=Math.floor(x+rx);i++){
      const row=occupied.get(i);
      if(row)for(let j=Math.floor(z-rz);j<=Math.floor(z+rz);j++)if(row.has(j))return true;
    }
    return false;
  }
  return {mark,overlaps,has:(x:number,z:number)=>occupied.get(Math.floor(x))?.has(Math.floor(z))??false};
}

export function cutBuildingPlots(lots:WaterfrontLot[],walks:ReturnType<typeof gardenClearance>){
  const plots=new Map<number,{x:number;z:number;y:number;cos:number;sin:number;width:number}[]>();
  for(const {site,model} of lots){
    if(site.kind==='pines')continue;
    const {x,y,z}=model.position;
    const plot={x,y,z,cos:Math.cos(model.rotation.y),sin:Math.sin(model.rotation.y),width:site.kind==='wharf'?(site.ferryTerminal?5.4:3.24):site.width/35+.8};
    for(let i=Math.floor((x-10)/10);i<=Math.floor((x+10)/10);i++){
      const bucket=plots.get(i)??[];bucket.push(plot);plots.set(i,bucket);
    }
  }
  return (x:number,z:number,natural:number)=>{
    const bucket=plots.get(Math.floor(x/10));
    if(!bucket||walks.has(x,z))return natural;
    let height=natural;
    for(const plot of bucket){
      const dx=x-plot.x,dz=z-plot.z;
      const along=Math.abs(dx*plot.cos-dz*plot.sin),across=dx*plot.sin+dz*plot.cos;
      const weight=(1-T.MathUtils.smoothstep(along,plot.width,plot.width+1.6))*
        (1-T.MathUtils.smoothstep(Math.abs(across+.9),2.7,5.2));
      height=Math.min(height,natural-weight*T.MathUtils.clamp(natural-plot.y+.12,0,1.5));
    }
    return height;
  };
}

export function* landscapeWaterfront(shop:Workshop,plants:T.Group[],templates:ReturnType<typeof courtTemplates>,neighborhoods:Neighborhoods,bankSide:Bank,from:number,to:number,lots:WaterfrontLot[],streets:T.Vector3[][],
  reserved:ReturnType<typeof gardenClearance>,grade:ReturnType<typeof cutBuildingPlots>,buildings:T.Box3[],ground:T.Group,planting:T.Group,details:T.Group,mow:(x:number,z:number,r:number)=>void,
  streetFurnishing?: (key:number)=>T.Group|undefined){
  const outward=bankSide===0?1:-1;
  const fixtures=gardenClearance();
  const approaches=new Map<number,T.Vector3[]>();
  for(const line of streets)for(let i=0;i<line.length;i+=3){
    const p=line[i]!,tile=Math.floor(p.x/8);
    const bucket=approaches.get(tile)??[];bucket.push(p);approaches.set(tile,bucket);
  }
  const footprints=new Map<number,T.Box3[]>();
  for(const box of buildings){
    for(let tile=Math.floor((box.min.x-3)/12);tile<=Math.floor((box.max.x+3)/12);tile++){
      const bucket=footprints.get(tile)??[];
      bucket.push(box);footprints.set(tile,bucket);
    }
  }
  const batches=new Map<T.Material,Strip>();
  function surface(material:T.Material,rows:T.Vector3[][]){
    let batch=batches.get(material);
    if(!batch){batch={position:[],uv:[],index:[]};batches.set(material,batch);}
    strip(batch,bankSide===0?rows:rows.map(row=>[...row].reverse()));
  }
  function open(x:number,z:number,r:number){
    return !reserved.has(x,z)&&!fixtures.overlaps(x,z,r,r)&&!footprints.get(Math.floor(x/12))?.some(b=>x>b.min.x-r&&x<b.max.x+r&&z>b.min.z-r&&z<b.max.z+r);
  }
  function courtWalk(q:T.Vector3,angle:number,width:number,depth:number){
    const tile=Math.floor(q.x/8),cs=Math.cos(angle),sn=Math.sin(angle);
    const options=[...(approaches.get(tile-1)??[]),...(approaches.get(tile)??[]),...(approaches.get(tile+1)??[])]
      .filter(p=>p.distanceToSquared(q)<64).sort((a,b)=>a.distanceToSquared(q)-b.distanceToSquared(q));
    for(const target of options){
      const dx=target.x-q.x,dz=target.z-q.z,length=Math.hypot(dx,dz);
      const edge=Math.min(width/(2*Math.abs(dx*cs-dz*sn)),depth/(2*Math.abs(dx*sn+dz*cs)));
      if(edge>=1 || (1-edge)*length<.3 || Math.abs(q.y-target.y)>(1-edge)*length*.55)continue;
      const start=new T.Vector3(q.x+edge*dx,q.y,q.z+edge*dz),steps=Math.ceil((1-edge)*length/.42);
      const points=Array.from({length:steps},(_,i)=>start.clone().lerp(target,i/steps));
      if(points.some(p=>{
        const natural=landHeight(p.x,p.z);
        return natural<.08 || grade(p.x,p.z,natural)>p.y+.04 || fixtures.has(p.x,p.z) ||
          footprints.get(Math.floor(p.x/12))?.some(b=>p.x>b.min.x-.35&&p.x<b.max.x+.35&&p.z>b.min.z-.35&&p.z<b.max.z+.35);
      }))continue;
      pavedRun(shop,planting,start,target,true,.68);
      for(const p of points){fixtures.mark(p.x,p.z,.35);mow(p.x,p.z,.45);}
      return;
    }
  }
  const patches=new Map<number,T.Matrix4[][]>(),sprig=new T.Object3D();
  function plant(kind:number,x:number,y:number,z:number,size:number,seed:number){
    const tile=Math.floor(x/24),patch=patches.get(tile)??[[],[]];
    sprig.position.set(x-tile*24-12,y,z);sprig.rotation.y=seed*2.4;sprig.scale.setScalar(size);sprig.updateMatrix();
    patch[kind]!.push(sprig.matrix.clone());patches.set(tile,patch);
  }
  const cells=new Map<string,{column:number;lane:number;lot?:WaterfrontLot}>();
  for(const lot of lots){
    const lane=lot.site.kind==='wharf'?3:lot.site.lane;
    const column=Math.round((lot.site.x-132-lot.site.lane*8)/157);
    const neighbors:[number,number][]=[[-1,0],[1,0],[0,-1],[0,1],[0,0]];
    if(lane<3&&lots.length>=5)neighbors.push([-2,0],[2,0],[2,-1],[-2,-1]);
    if(lane===1&&lots.length>=10)neighbors.push([3,0],[-3,0]);
    for(const [dc,dl] of neighbors){
      const c=column+dc,l=lane+dl,key=c+','+l;
      if(l< -1||l>3)continue;
      if(!dc&&!dl)cells.set(key,{column:c,lane:l,lot});
      else if(!cells.has(key))cells.set(key,{column:c,lane:l});
    }
  }
  for(const {column,lane,lot} of cells.values()){
    yield;
    const seed=hashPage(bankSide+'/'+column+','+lane);
    const center=(132+column*157+lane*8-900)/12.5;
    const nearby=buildings.filter(b=>b.max.x>=center-10&&b.min.x<=center+10);
    const depth=(x:number)=>lane<0?43+.9*Math.sin(x*.11):laneDepth(x,lane);
    const quay=lane===3, garden=!lot||lot.site.kind==='pines';
    const shared=sharedPlace(neighborhoods.get(districtKey({column,lane,bank:bankSide})));
    if(quay && !lot && !shared)continue;
    const west=cells.has((column-1)+','+lane),east=cells.has((column+1)+','+lane);
    const rows:T.Vector3[][]=[],faces:T.Vector3[][]=[],caps:T.Vector3[][]=[],verges:T.Vector3[][]=[];
    const point=(u:number,v:number)=>{
      const x=center+(u-.5)*12.56;
      const bend=Math.sin(x*.22+lane*.9)*.64+Math.sin(x*.49)*.25;
      const taper=garden?Math.min(west?1:.18+.82*T.MathUtils.smootherstep(u,0,.92),east?1:.18+.82*T.MathUtils.smootherstep(1-u,0,.92)):1;
      const inner=quay?(lot?-3.6:-5.7):-5.15*taper+bend;
      const outer=quay?(lot?1.2:3.2)+bend:(garden?4.7:3.85)*taper+bend;
      const z=bankPosition(x,bankSide,depth(x)-T.MathUtils.lerp(inner,outer,v));
      const natural=grade(x,z,landHeight(x,z));
      let y=natural+.075;
      if(garden&&!quay){
        const innerHeight=landHeight(x,bankPosition(x,bankSide,depth(x)-inner));
        const end=Math.min(west?1:T.MathUtils.smoothstep(u,0,.35),east?1:T.MathUtils.smoothstep(1-u,0,.35));
        y+=Math.min(1.48,Math.max(0,innerHeight-natural)*.82)*end;
      }else if(lot&&!quay){
        const weight=(1-T.MathUtils.smoothstep(v,.38,.86))*T.MathUtils.smoothstep(Math.min(u,1-u),0,.2);
        y+=T.MathUtils.clamp(lot.model.position.y-.14-y,0,1.15)*weight;
      }
      if(reserved.has(x,z))y=Math.min(y,natural+.04);
      return new T.Vector3(x,y,z);
    };
    for(let i=0;i<=16;i++){
      const u=i/16,row=Array.from({length:9},(_,j)=>point(u,j/8));
      const front=row[8]!;
      const foot=new T.Vector3(front.x,Math.min(front.y-.12,landHeight(front.x,front.z+outward*.24)-.18),front.z+outward*.24);
      rows.push(row);
      faces.push([front,foot]);
      caps.push([new T.Vector3(front.x,front.y+.025,front.z-outward*.15),new T.Vector3(front.x,front.y+.03,front.z+outward*.09)]);
      verges.push([row[0]!.clone(),point(u,.10)]);
      for(const p of verges[i]!)p.y+=.035;
      if(!garden)for(let j=0;j<row.length;j+=2)mow(row[j]!.x,row[j]!.z,1.05);
    }
    if(!quay||lot)surface(garden&&!quay?shop.materials.gardenEarth:shop.materials.court,rows);
    if(!quay||lot){
      surface(shop.materials.ashlar,faces);
      surface(shop.materials.coping,caps);
    }
    if(garden&&!quay)surface(shop.materials.gravel,verges);
    function surfacePoint(u:number,v:number){
      const along=T.MathUtils.clamp(u,0,1)*16,across=T.MathUtils.clamp(v,0,1)*8;
      const i=Math.min(15,Math.floor(along)),j=Math.min(7,Math.floor(across));
      const a=along-i,b=across-j;
      const left=rows[i]!,right=rows[i+1]!;
      if(bankSide===1){
        if(a<b)return left[j]!.clone().multiplyScalar(1-b).addScaledVector(left[j+1]!,b-a).addScaledVector(right[j+1]!,a);
        return left[j]!.clone().multiplyScalar(1-a).addScaledVector(right[j]!,a-b).addScaledVector(right[j+1]!,b);
      }
      if(a+b<=1)return left[j]!.clone().multiplyScalar(1-a-b).addScaledVector(right[j]!,a).addScaledVector(left[j+1]!,b);
      return right[j+1]!.clone().multiplyScalar(a+b-1).addScaledVector(left[j+1]!,1-a).addScaledVector(right[j]!,1-b);
    }
    if(shared && ((column+lane)%2===0 || quay || shared.place==='marketCourt' || shared.place==='goodsYard')){
      for(const [index,kind] of yards[shared.place].slice(0,shared.stage).entries()){
        const template=templates.get(kind);
        if(!template)continue;
        for(let i=0;i<courtLocations.length;i++){
          const [u,v]=courtLocations[(i+index*2+seed%courtLocations.length)%courtLocations.length]!;
          const q=surfacePoint(u,v);
          const angle=(bankSide?Math.PI:0)-Math.atan(bankPosition(q.x+.5,bankSide,0)-bankPosition(q.x-.5,bankSide,0));
          const cs=Math.abs(Math.cos(angle)),sn=Math.abs(Math.sin(angle));
          const rx=(cs*template.width+sn*template.depth)/2,rz=(sn*template.width+cs*template.depth)/2;
          if(q.y<.4 || reserved.overlaps(q.x,q.z,rx,rz) || fixtures.overlaps(q.x,q.z,rx,rz))continue;
          if(nearby.some(b=>q.x+rx>b.min.x && q.x-rx<b.max.x && q.z+rz>b.min.z && q.z-rz<b.max.z))continue;
          const du=rx/12.56,dv=rz/Math.max(1,Math.abs(surfacePoint(u,1).z-surfacePoint(u,0).z));
          if(u-du<0 || u+du>1 || v-dv<0 || v+dv>1)continue;
          const heights=[q.y];
          for(const a of [-1,1])for(const b of [-1,1])heights.push(surfacePoint(u+a*du,v+b*dv).y);
          const high=Math.max(...heights),low=Math.min(...heights);
          if(high-low>.85 || (quay && low<.45))continue;
          const group=new T.Group();
          group.add(template.model.clone());group.rotation.y=angle;group.position.set(q.x,high+.05,q.z);
          const foundation=high-low+.17;
          const groundSkin=kind==='rows'?'gardenEarth':kind==='timber'||kind==='cart'?'gravel':'ashlar';
          shop.box(group,groundSkin,0,-foundation/2,0,template.width,foundation,template.depth);
          if(kind==='stall'||kind==='canopy'||kind==='studio'||kind==='shed'||kind==='pergola')
            courtWalk(group.position,angle,template.width,template.depth);
          planting.add(group);fixtures.mark(q.x,q.z,Math.max(rx,rz));mow(q.x,q.z,Math.max(rx,rz));
          break;
        }
      }
    }
    const streetItem = streetFurnishing?.(districtKey({column,lane,bank:bankSide}));
    if (streetItem) {
      const size = new T.Box3().setFromObject(streetItem).getSize(new T.Vector3());
      const radius = Math.hypot(size.x, size.z) / 2 + .08;
      for (const u of [.20,.80,.33,.67,.12,.88,.5]) {
        let placed = false;
        for (const v of [.76,.58,.40,.25]) {
          const q = surfacePoint(u,v);
          if (q.y < .5 || !open(q.x,q.z,radius) || reserved.overlaps(q.x,q.z,radius,radius)) continue;
          const du=radius/12.56, dv=radius/Math.max(1,Math.abs(surfacePoint(u,1).z-surfacePoint(u,0).z));
          if (u-du<0 || u+du>1 || v-dv<0 || v+dv>1) continue;
          const heights=[-1,1].flatMap(a=>[-1,1].map(b=>surfacePoint(u+a*du,v+b*dv).y));
          const high=Math.max(q.y,...heights), foundation=high-Math.min(q.y,...heights)+.10;
          if (foundation>.62) continue;
          streetItem.position.set(q.x,high+.035,q.z);
          streetItem.rotation.y=bankSide ? Math.PI : 0;
          shop.box(streetItem,'ashlar',0,-foundation/2,0,size.x+.1,foundation,size.z+.1);
          planting.add(streetItem); fixtures.mark(q.x,q.z,radius); mow(q.x,q.z,radius);
          placed=true; break;
        }
        if(placed) break;
      }
    }
    if(lot&&!quay){
      let best:T.Vector3|undefined,bestRadius=0;
      for(let i=1;i<16;i++)for(let j=1;j<8;j++){
        const q=rows[i]![j]!;
        if(!open(q.x,q.z,.43))continue;
        let radius=2.25;
        for(const b of nearby)radius=Math.min(radius,Math.hypot(Math.max(b.min.x-q.x,0,q.x-b.max.x),Math.max(b.min.z-q.z,0,q.z-b.max.z)));
        while(radius>.85&&[0,1,2,3,4,5,6,7].some(k=>reserved.has(q.x+Math.cos(k*Math.PI/4)*radius,q.z+Math.sin(k*Math.PI/4)*radius)))radius-=.3;
        if(radius>bestRadius){bestRadius=radius;best=q;}
      }
      if(best&&bestRadius>.85){
        const bed=best,r=bestRadius*.8;
        const bedTop:T.Vector3[][]=[],rim:T.Vector3[][]=[];
        for(let i=0;i<=24;i++){
          const angle=i*Math.PI/12,spread=r*(1+.12*Math.sin(3*angle+seed));
          const x=bed.x+spread*Math.cos(angle),z=bed.z+spread*.79*Math.sin(angle);
          const top=bed.y+.19;
          bedTop.push([new T.Vector3(x,top,z),new T.Vector3(bed.x,top,bed.z)]);
          rim.push([new T.Vector3(x,Math.min(landHeight(x,z)-.12,top-.25),z),new T.Vector3(x,top,z)]);
        }
        surface(shop.materials.gardenEarth,bedTop);surface(shop.materials.ashlar,rim);
        shop.tree(planting,bed.x,bed.y+.16,bed.z,3.2+bestRadius*.85,seed-seed%3+1);
        for(let k=0;k<24;k++){
          const angle=k*2.4,radius=r*Math.sqrt((k+.5)/24);
          plant(k%3===0?1:0,bed.x+Math.cos(angle)*radius,bed.y+.19,bed.z+Math.sin(angle)*radius*.79,1.2,seed+k);
        }
      }
    }
    for(let i=0;i<(garden?70:22);i++){
      const bits=Math.imul(hashPage(seed+'/'+i),0x85ebca6b);
      const h=(bits^(bits>>>16))>>>0,u=(.5+(h&1023))/1024,v=(.5+((h>>>10)&1023))/1024;
      const q=surfacePoint(u,v);
      if(!open(q.x,q.z,.24)||q.y<-.28)continue;
      if(!garden && v>.86)continue;
      if(garden && !quay && i<6 && v>.15 && open(q.x,q.z,1.3)){
        shop.tree(planting,q.x,q.y,q.z,3.8+(h>>>24)/95,h-h%3+i%2);
      }else if(i%(garden?4:6)===0&&!quay&&open(q.x,q.z,.65)){
        shop.tree(planting,q.x,q.y,q.z,(garden?1.02:.62)+(h>>>24)/220,h-h%3+1);
      }else{
        const kind=quay||i%4===0?1:0;
        const scale=kind===1?.84+(h>>>24)/450:1.25+(h>>>24)/245;
        for(let k=0;k<4;k++){
          const s=surfacePoint(u+.026*Math.sin(h+k*2),v+.053*Math.cos(h+k*2));
          if(open(s.x,s.z,.1))plant(kind,s.x,s.y,s.z,scale,h+k);
        }
      }
    }
  }
  for(let cell=Math.floor(from/3);cell<=Math.ceil(to/3);cell++){
    yield;
    const seed=hashPage('strand/'+bankSide+'/'+cell);
    const center=3*(cell+(seed&255)/256);
    const bar=.5+.5*Math.sin(center*.077+bankSide*3.1+.8*Math.sin(center*.039));
    const scrub=bankPosition(center,bankSide,3.8+(seed>>>24)/54);
    if(bar>.6 && seed%5<2 && open(center,scrub,2.6))
      shop.tree(planting,center,landHeight(center,scrub),scrub,1.6+bar*1.7,seed);
    const count=2+Math.floor(bar*8);
    for(let j=0;j<count;j++){
      const bits=hashPage(seed+'/'+j);
      const x=center+3.6*((bits&255)/255-.5);
      const inland=-2.8+((bits>>>8)&255)/255*(4.8+2.4*bar);
      const z=bankPosition(x,bankSide,inland),y=landHeight(x,z);
      if(y<-.6 || !open(x,z,.8))continue;
      const size=.17+.64*((bits>>>16)&255)/255;
      if(y>.07 && y<1.5 && bar>.46 && j%3!==0){
        plant(1,x,y-.04,z,size*(1.1+bar),bits);
      }else{
        shop.piece(planting,shop.geometries.pebble,'pebble',x,y,z,size*1.35,size*.53,size*.96,bits%23);
      }
    }
  }
  const matrix=new T.Matrix4();
  for(const [tile,patch] of patches){
    yield;
    const stand=new T.Group();
    plants.forEach((plantModel,kind)=>{
      const transforms=patch[kind]!;
      if(!transforms.length)return;
      for(const part of plantModel.children){
        if(!(part instanceof T.Mesh))continue;
        part.updateMatrix();
        const instances=new T.InstancedMesh(part.geometry,part.material,transforms.length);
        transforms.forEach((placement,i)=>instances.setMatrixAt(i,matrix.multiplyMatrices(placement,part.matrix)));
        instances.receiveShadow=true;stand.add(instances);
      }
    });
    const lod=new T.LOD();
    lod.position.x=tile*24+12;lod.addLevel(stand,0);lod.addLevel(new T.Group(),170,.12);details.add(lod);
  }
  for(const [material,data] of batches){
    yield;
    const g=new T.BufferGeometry();
    g.setIndex(data.index);g.setAttribute('position',new T.Float32BufferAttribute(data.position,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));g.computeVertexNormals();
    const mesh=new T.Mesh(g,material);mesh.receiveShadow=true;mesh.castShadow=true;ground.add(mesh);
  }
}
