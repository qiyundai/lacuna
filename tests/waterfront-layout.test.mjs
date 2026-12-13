import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, BoxGeometry, Group, Mesh, Raycaster, Vector3 } from 'three';
import { createHarborBuildings } from '../packages/frontend/src/lib/town/harbor-buildings.ts';
import { createFerryHallKit } from '../packages/frontend/src/lib/town/ferry-hall.ts';
import { createTideHouseKit } from '../packages/frontend/src/lib/town/tide-house.ts';
import { hashPage } from '../packages/frontend/src/lib/town/city-growth.ts';
import { paintedCoast } from '../packages/frontend/src/lib/town/painted-coast.ts';
import { siteHeading, sitePoint } from '../packages/frontend/src/lib/town/harbor-workshop.ts';
import { hillsidePassage, placeLot, railClearance, streetLine, streetWidth } from '../packages/frontend/src/lib/town/harbor-streets.ts';
import { courtTemplates, cutBuildingPlots, gardenClearance, landscapeWaterfront } from '../packages/frontend/src/lib/town/waterfront-gardens.ts';
import { districtKey } from '../packages/frontend/src/lib/town/river-neighborhoods.ts';
import { maxStairRise } from '../packages/frontend/src/lib/town/architectural-parts.ts';

test('lawns surround rotated foundations and extend over empty shared quays on both banks', () => {
  const materials={court:{},gardenEarth:{},gravel:{},coping:{},ashlar:{}};
  const shop={materials,geometries:{},piece(){},tree(){}};
  for(const bank of [0,1]){
    const site={kind:'houses',lane:2,bank,width:110,x:132+4*157+16,id:'garden'};
    const model=new Group(),block=new Mesh(new BoxGeometry(5,3,3));
    model.add(block);
    model.position.copy(sitePoint(site));
    model.rotation.y=siteHeading(site,model.position.x);
    const lot=placeLot(site,model);
    const neighborhood=new Map([[districtKey({column:4,lane:3,bank}),{
      density:2,anchors:[site,{...site,kind:'market',x:site.x+157}]
    }]]);
    const walks=gardenClearance(),paving=gardenClearance(1),ground=new Group();
    const grade=cutBuildingPlots([lot],walks);
    Array.from(landscapeWaterfront(shop,[],new Map(),neighborhood,bank,-1,1,[lot],[],walks,grade,
      [new Box3().setFromObject(model)],paving,ground,new Group(),new Group(),()=>{}));
    const court=ground.children.find(mesh=>mesh.material===materials.court).geometry;
    const {position,paving:weights}=court.attributes;
    assert.equal(weights.count,position.count);
    let grass=0,foundation=0;
    for(let i=0;i<position.count;i++){
      const p=model.worldToLocal(new Vector3().fromBufferAttribute(position,i));
      const distance=Math.max(Math.abs(p.x)-2.5,Math.abs(p.z)-1.5);
      if(distance<=0){
        assert.equal(weights.getX(i),1);
        foundation++;
      }else if(distance>1){
        assert.equal(weights.getX(i),0);
        grass++;
      }
    }
    assert.ok(foundation>0 && grass>position.count/2);
    const quay=sitePoint({...site,lane:3,x:site.x+8});
    assert.equal(paving.has(quay.x,quay.z),false);
    const ray=new Raycaster(new Vector3(quay.x,10,quay.z),new Vector3(0,-1,0));
    const lawn=ground.children.find(mesh=>mesh.material===materials.gardenEarth);
    assert.ok(ray.intersectObject(lawn).length>0);
    assert.equal(ray.intersectObject(ground.children.find(mesh=>mesh.material===materials.court)).length,0);
    for(const mesh of ground.children)mesh.geometry.dispose();
    block.geometry.dispose();
    block.material.dispose();
  }
});

test('court buildings seat their doors on the platform and bury their footings', () => {
  const kit=createHarborBuildings();
  try {
    const templates=courtTemplates({...kit,lantern(){}},new Map());
    for(const kind of ['studio','shed']){
      const {model}=templates.get(kind);
      const bounds=new Box3().setFromObject(model);
      const door=model.getObjectByName('Door threshold').getWorldPosition(new Vector3());
      assert.ok(bounds.min.y<0 && door.y>0 && door.y<.16,kind);
    }
  } finally {kit.dispose();}
});

test('residential rows keep daylight between neighboring roofs, balconies and footings', () => {
  const kit=createHarborBuildings();
  try {
    for(const kind of ['houses','steps','terraces','crescent','apartments','beacon','belfry','crane']){
      for(const width of [6.3,8.78]){
        const row=kit.build(kind,hashPage(kind+width),width,2);
        row.updateMatrixWorld(true);
        const boxes=row.children.map(part=>new Box3().setFromObject(part,true));
        for(const [i,box] of boxes.entries()){
          for(const other of boxes.slice(i+1))assert.ok(!box.intersectsBox(other),kind);
        }
      }
    }
  } finally {kit.dispose();}
});

test('each hillside flight climbs from the route marker to its own front door', () => {
  const kit=createHarborBuildings();
  const ray=new Raycaster(undefined,new Vector3(0,-1,0));
  try {
    const row=kit.build('steps',42,8.78);
    for(const home of row.children){
      const marker=home.getObjectByName('Door threshold');
      const floor=home.position.y;
      const start=marker.position.clone();
      for(const part of home.children)part.updateMatrixWorld(true);
      assert.ok(Math.abs(start.y+floor-.105)<1e-6);
      let previous=start.y;
      for(let z=start.z-.01;z>1.89;z-=.025){
        ray.ray.origin.set(start.x,.5,z);
        const hit=ray.intersectObjects(home.children,true)[0];
        assert.ok(hit);
        const rise=hit.point.y-previous;
        assert.ok(rise>=-1e-5 && rise<=maxStairRise+1e-5);
        previous=hit.point.y;
      }
      assert.ok(Math.abs(previous-.105)<1e-5);
    }
  } finally {kit.dispose();}
});

test('hillside paths bend around occupied lots and leave both ends connected', () => {
  const model=new Group(),block=new Mesh(new BoxGeometry(2,3,2));
  model.add(block);
  model.position.set(0,3,6);
  model.rotation.y=.28;
  const clearance=railClearance([placeLot({bank:0,lane:2,kind:'houses'},model)]);
  const a=new Vector3(0,4,1),b=new Vector3(0,3,11);
  const shop={box:()=>new Group(),piece:()=>new Group(),geometries:{arcade:block.geometry}};
  const route=hillsidePassage(shop,new Group(),a,b,0,clearance);
  assert.equal(route[0],a);
  assert.equal(route.at(-1),b);
  for(const p of route){
    const local=model.worldToLocal(p.clone());
    assert.ok(Math.max(Math.abs(local.x),Math.abs(local.z))>=1.54);
  }
  block.geometry.dispose();
  block.material.dispose();
});

test('curving streets clear rotated buildings on both banks through ferry approaches', () => {
  const kit=createHarborBuildings(),ferry=createFerryHallKit(),tide=createTideHouseKit();
  try {
    for(const seed of [0,4,7,21]){
      const plan=paintedCoast(Array.from({length:120},(_,i)=>({id:'street-test-'+i+'-'+seed,created_at:i,riverEdition:5})));
      for(const bank of [0,1]){
        const lots=plan.sites.filter(s=>s.bank===bank && s.kind!=='pines').map(site=>{
          const model=new Group(),salt=hashPage(site.id);
          model.add(site.kind==='wharf'?ferry.build(5):site.kind==='towers'?tide.build(7+salt%5+site.lights,salt%5):
            kit.build(site.kind,salt,site.width/16.5,site.lights,site.district,site.elevation));
          model.position.copy(sitePoint(site));
          model.rotation.y=siteHeading(site,model.position.x);
          return placeLot(site,model);
        });
        for(const lane of [0,1,2,3]){
          const line=streetLine(lots.filter(l=>l.site.lane===lane),lane,[],lots);
          for(let i=1;i<line.length;i++)assert.ok(line[i].distanceTo(line[i-1])<.61);
          for(const {model,site,footprint} of lots){
            model.updateMatrixWorld(true);
            const inverse=model.matrixWorld.clone().invert();
            const point=new Vector3();
            for(const p of line){
              if(Math.abs(p.x-model.position.x)>9)continue;
              point.copy(p).applyMatrix4(inverse);
              const dx=Math.max(0,point.x-footprint.max.x,footprint.min.x-point.x)*model.scale.x;
              const dz=Math.max(0,point.z-footprint.max.y,footprint.min.y-point.z)*model.scale.z;
              assert.ok(Math.hypot(dx,dz)>=streetWidth/2,site.id+' '+site.kind);
            }
          }
        }
      }
    }
  } finally {kit.dispose();ferry.dispose();tide.dispose();}
});
