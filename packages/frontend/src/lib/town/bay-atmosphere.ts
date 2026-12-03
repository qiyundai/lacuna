import {windowShafts,type RoomSource} from './room-light.js';
import type {CityLight} from './city-clock.js';
import * as T from 'three';
import type { createLowCloud } from './low-cloud.js';
import {sunbreak} from './sunbreak.js';
import {createSunlitPollen} from './sunlit-pollen.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { worldGradeMaterial } from './world-grade.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const screenVertex=`
  varying vec2 screenUv;
  void main(){screenUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

export function createBayAtmosphere(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,
  sun:T.DirectionalLight,direction:T.Vector3,mist:ReturnType<typeof createLowCloud>,afterglow:boolean,daylight:T.IUniform<number>,beamLimit:number,
  overcast:T.IUniform<number>,arrivalHalo:{strength:T.IUniform<number>;center:T.Vector3;halfSize:T.Vector3}){
  const hdr=renderer.extensions.has('EXT_color_buffer_float');
  const targetType=hdr?T.HalfFloatType:T.UnsignedByteType;
  const beauty=new T.WebGLRenderTarget(1,1,{type:targetType,samples:Math.min(2,renderer.capabilities.maxSamples)});
  beauty.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
  const windows=windowShafts(beauty.depthTexture,camera,beamLimit);
  const air=new T.WebGLRenderTarget(1,1,{type:targetType,depthBuffer:false});
  const vapor=new T.WebGLRenderTarget(1,1,{type:targetType,depthBuffer:false});
  const clearColor=new T.Color();
  mist.depth.value=beauty.depthTexture;
  const sunUv=new T.Vector3(), eye=new T.Vector3();
  const pollen=afterglow?createSunlitPollen(direction,sun.shadow.matrix):null;
  if(pollen)scene.add(pollen.points);
  const uniforms={
    daylight,overcast,geometryDepth:{value:beauty.depthTexture},shadowDepth:{value:null as T.DepthTexture|null},
    invProjection:{value:camera.projectionMatrixInverse},eyeFrame:{value:camera.matrixWorld},
    shadowFrame:{value:sun.shadow.matrix},sunDir:{value:direction},eye:{value:eye},seconds:{value:0},
    sceneColor:{value:beauty.texture},arrivalHalo:arrivalHalo.strength,haloSpread:{value:new T.Vector2()},haloBounds:{value:new T.Vector4()},
  };
  const haloCorner=new T.Vector3();
  function projectHalo(){
    const {center,halfSize}=arrivalHalo;
    const bounds=uniforms.haloBounds.value.set(1,1,0,0);
    for(let corner=0;corner<8;corner++){
      haloCorner.set((corner&1)?halfSize.x:-halfSize.x,(corner&2)?halfSize.y:-halfSize.y,(corner&4)?halfSize.z:-halfSize.z);
      haloCorner.add(center).applyMatrix4(camera.matrixWorldInverse);
      if(haloCorner.z>=-camera.near){bounds.set(0,0,1,1);return;}
      haloCorner.applyMatrix4(camera.projectionMatrix);
      const x=haloCorner.x*.5+.5,y=haloCorner.y*.5+.5;
      bounds.set(Math.min(bounds.x,x),Math.min(bounds.y,y),Math.max(bounds.z,x),Math.max(bounds.w,y));
    }
  }
  const haze=new T.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,vertexShader:screenVertex,fragmentShader:`
    varying vec2 screenUv;
    uniform sampler2D geometryDepth,sceneColor;
    uniform highp sampler2DShadow shadowDepth;
    uniform mat4 invProjection,eyeFrame,shadowFrame;
    uniform vec3 sunDir,eye;
    uniform vec2 haloSpread;
    uniform vec4 haloBounds;
    uniform float seconds,daylight,overcast,arrivalHalo;
    ${afterglow?sunbreak:''}
    float silhouetteMask(vec2 uv){
      return 1.-clamp(texture2D(sceneColor,uv).a,0.,1.);
    }
    vec3 warmHalo(){
      if(arrivalHalo<.001)return vec3(0.);
      vec2 margin=haloSpread*1.05;
      if(any(lessThan(screenUv,haloBounds.xy-margin))||any(greaterThan(screenUv,haloBounds.zw+margin)))return vec3(0.);
      float coverage=0.;
      float weight=0.;
      for(int i=0;i<16;i++){
        float r=sqrt((float(i)+.5)/16.);
        float angle=float(i)*2.39996323;
        vec2 offset=vec2(cos(angle),sin(angle))*r*haloSpread;
        float influence=1.-.63*r;
        coverage+=silhouetteMask(screenUv+offset)*influence;
        weight+=influence;
      }
      float outside=1.-.56*silhouetteMask(screenUv);
      return vec3(.96,.43,.135)*arrivalHalo*coverage/weight*mix(.46,.39,daylight)*outside;
    }
    void main(){
      vec3 halo=warmHalo();
      float strength=daylight*(1.-overcast);
      if(strength<.001){gl_FragColor=vec4(halo,1.);return;}
      float z=texture2D(geometryDepth,screenUv).r;
      vec4 endpoint=invProjection*vec4(screenUv*2.-1.,z*2.-1.,1.);
      vec3 sight=mat3(eyeFrame)*(endpoint.xyz/endpoint.w);
      float reach=min(length(sight),195.);
      vec3 ray=normalize(sight);
      float light=0.;
      const int steps=${afterglow?32:18};
      float stepSize=reach/float(steps);
      float jitter=fract(dot(floor(gl_FragCoord.xy),vec2(.75487767,.56984029)));
      for(int i=0;i<steps;i++){
        float d=(float(i)+jitter)*stepSize;
        vec3 p=eye+ray*d;
        vec3 sc=(shadowFrame*vec4(p,1.)).xyz;
        float visibility=1.;
        if(all(greaterThan(sc,vec3(0.)))&&all(lessThan(sc,vec3(1.))))
          visibility=texture(shadowDepth,vec3(sc.xy,sc.z-.0004));
        ${afterglow?`
        float layer=exp(-max(0.,p.y)*.025);
        light+=sunbreakAt(p,seconds,sunDir)*visibility*layer*exp(-d*.004)*stepSize;`:`
        float layer=exp(-max(0.,p.y)*.070);
        float gap=.55+.45*sin(dot(p.xz,vec2(.075,.041))-p.y*.39+seconds*.14);
        light+=visibility*layer*gap*exp(-d*.009)*stepSize;`}
      }
      float phase=.34+2.45*pow(max(dot(ray,sunDir),0.),9.);
      gl_FragColor=vec4(halo+${afterglow?'vec3(1.,.83,.53)*light*.012*(.64+.48*phase)':'vec3(1.,.72,.45)*light*.00130*phase'}*strength,1.);
    }`});
  const shafts=new FullScreenQuad(haze);
  const combine=new ShaderPass(new T.ShaderMaterial({
    uniforms:{daylight,overcast,beauty:{value:beauty.texture},vapor:{value:vapor.texture},air:{value:air.texture},geometryDepth:{value:beauty.depthTexture},
      sunUv:{value:sunUv},aspect:{value:1},seconds:uniforms.seconds,sunDir:uniforms.sunDir,invProjection:uniforms.invProjection,
      eyeFrame:uniforms.eyeFrame,shadowFrame:uniforms.shadowFrame,shadowDepth:uniforms.shadowDepth},depthTest:false,depthWrite:false,vertexShader:screenVertex,fragmentShader:`
      varying vec2 screenUv;
      uniform sampler2D beauty,air,geometryDepth,vapor;
      uniform vec3 sunUv;
      uniform float aspect,daylight,overcast;
      uniform mat4 invProjection;
      ${afterglow?`
      uniform mat4 eyeFrame,shadowFrame;
      uniform highp sampler2DShadow shadowDepth;
      uniform float seconds;
      uniform vec3 sunDir;
      ${sunbreak}
      vec3 valleyLight(vec3 color,float depth){
        vec4 local=invProjection*vec4(screenUv*2.-1.,depth*2.-1.,1.);
        vec3 viewPoint=local.xyz/local.w;
        vec3 p=(eyeFrame*vec4(viewPoint,1.)).xyz;
        float pool=sunbreakAt(p,seconds,sunDir);
        vec3 sc=(shadowFrame*vec4(p,1.)).xyz;
        float shade=1.;
        if(all(greaterThan(sc,vec3(0.)))&&all(lessThan(sc,vec3(1.)))) shade=texture(shadowDepth,vec3(sc.xy,sc.z-.0004));
        pool*=shade*(1.-smoothstep(45.,100.,p.y));
        return color*(1.+pool*daylight*vec3(.24,.17,.07));
      }`:''}
      void main(){
        vec3 lit=texture2D(beauty,screenUv).rgb;
        ${afterglow?'lit=mix(valleyLight(lit,texture2D(geometryDepth,screenUv).r),lit,overcast);':''}
        vec4 cloud=texture2D(vapor,screenUv);
        if(overcast>.001){
          float depth=texture2D(geometryDepth,screenUv).r;
          vec4 point=invProjection*vec4(0.,0.,depth*2.-1.,1.);
          float distanceToEye=-point.z/max(.000001,point.w);
          float veil=overcast*(1.-exp(-max(0.,distanceToEye-17.)*.00165));
          vec3 haze=mix(vec3(.014,.023,.038),vec3(.17,.225,.251),daylight);
          lit=mix(lit,haze,veil*.80);
          cloud.rgb=mix(cloud.rgb,haze*cloud.a,overcast*.50);
        }
        lit=lit*(1.-cloud.a)+cloud.rgb+texture2D(air,screenUv).rgb*(1.-.7*cloud.a);
        vec2 aspectScale=vec2(aspect,1.);
        float visibility=0.;
        if(sunUv.z>0. && all(greaterThan(sunUv.xy,vec2(0.))) && all(lessThan(sunUv.xy,vec2(1.)))){
          for(int i=0;i<7;i++){
            float angle=2.4*float(i);
            vec2 spot=sunUv.xy+vec2(cos(angle),sin(angle))*sqrt(float(i))*.002/aspectScale;
            float depth=texture2D(geometryDepth,spot).r;
            float lum=dot(texture2D(beauty,spot).rgb,vec3(.2126,.7152,.0722));
            visibility+=step(.99999,depth)*smoothstep(1.05,3.3,lum)/7.;
          }
        }
        vec2 axis=sunUv.xy-.5,screen=screenUv-.5;
        float source=length((screen-axis)*aspectScale);
        float amber=length((screen+axis*.49)*aspectScale);
        float teal=length((screen+axis*.78)*aspectScale);
        vec3 flare=vec3(1.,.52,.22)*(.20*exp(-source*15.)+.033*(1.-smoothstep(.038,.054,amber)));
        flare+=vec3(.38,.84,.77)*(.028*exp(-pow(abs(teal-.074)/.014,2.))+.018*exp(-teal*17.));
        gl_FragColor=vec4(lit+flare*visibility*daylight*(1.-overcast),1.);
      }`}));
  const composer=new EffectComposer(renderer,hdr?undefined:new T.WebGLRenderTarget(1,1,{type:targetType}));
  const bloom=new UnrealBloomPass(new T.Vector2(1,1),afterglow ? .36 : .23,.48,afterglow ? 1.24 : 1.12),output=new ShaderPass(worldGradeMaterial());
  composer.addPass(combine);if(hdr)composer.addPass(bloom);composer.addPass(output);
  return {
    invalidateRooms:windows.invalidate,
    prepare(object:T.Object3D=scene){
      if(!renderer.extensions.has('KHR_parallel_shader_compile'))return;
      const target=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(beauty);
        const materials=renderer.compileAsync(object,camera,scene);
        if(object!==scene)return materials;
        renderer.setRenderTarget(vapor);
        return Promise.all([materials,renderer.compileAsync(mist.cloud,camera)]);
      }
      finally{renderer.setRenderTarget(target);}
    },
    resize(w:number,h:number){
      const dpr=renderer.getPixelRatio();
      if(pollen)pollen.uniforms.pixelRatio.value=dpr;
      beauty.setSize(Math.round(w*dpr),Math.round(h*dpr));
      air.setSize(Math.max(1,Math.round(w*dpr*.36)),Math.max(1,Math.round(h*dpr*.36)));
      const haloRadius=Math.min(w,h)*.081;
      uniforms.haloSpread.value.set(haloRadius/w,haloRadius/h);
      windows.screen.set(air.width,air.height);
      windows.invalidate();
      mist.screen.set(Math.max(1,Math.round(w*dpr*.55)),Math.max(1,Math.round(h*dpr*.55)));
      vapor.setSize(mist.screen.x,mist.screen.y);
      combine.uniforms.aspect!.value=w/h;
      composer.setSize(w,h);
    },
    render(seconds:number,sources:RoomSource[],light:CityLight,dt:number,skip?:number){
      output.uniforms.daylight!.value=light.daylight;
      uniforms.seconds.value=seconds;
      if(pollen){
        pollen.uniforms.seconds.value=seconds;
        pollen.uniforms.shadowDepth.value=sun.shadow.map?.depthTexture??null;
        pollen.points.visible=daylight.value>.25 && overcast.value<.28 && Boolean(pollen.uniforms.shadowDepth.value);
      }
      renderer.setRenderTarget(beauty);renderer.render(scene,camera);
      const clearAlpha=renderer.getClearAlpha();
      renderer.getClearColor(clearColor);renderer.setClearColor(0,0);
      renderer.setRenderTarget(vapor);renderer.render(mist.cloud,camera);
      renderer.setClearColor(clearColor,clearAlpha);
      eye.setFromMatrixPosition(camera.matrixWorld);
      sunUv.copy(eye).addScaledVector(direction,1000).project(camera);
      const facing=sunUv.z<1;
      sunUv.set(sunUv.x*.5+.5,sunUv.y*.5+.5,Number(facing));
      uniforms.shadowDepth.value=sun.shadow.map?.depthTexture??null;
      if(arrivalHalo.strength.value>=.001)projectHalo();
      renderer.setRenderTarget(air);shafts.render(renderer);
      const fading=windows.render(renderer,sources,light,seconds,dt,skip);
      renderer.setRenderTarget(null);composer.render();return fading;
    },
    dispose(){
      if(pollen){scene.remove(pollen.points);pollen.dispose();}
      windows.dispose();beauty.dispose();vapor.dispose();air.dispose();shafts.dispose();haze.dispose();combine.dispose();bloom.dispose();output.dispose();composer.dispose();
    }
  };
}
