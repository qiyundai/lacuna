import * as T from 'three';

const silhouetteVertex = `
  varying vec3 worldPoint;

  void main() {
    vec4 point = modelMatrix*instanceMatrix*vec4(position,1.);
    worldPoint = point.xyz;
    gl_Position = projectionMatrix * viewMatrix * point;
  }
`;

const silhouetteFragment = `
  uniform vec3 center, halfSize, amber, honey;
  uniform float progress, reveal, daylight;
  varying vec3 worldPoint;

  float emberDensity(vec3 point) {
    vec3 p = point - vec3(0.,progress*1.05,progress*.16);
    float folds = sin(dot(p,vec3(1.14,.84,.95))) + .33*sin(dot(p,vec3(-.91,1.55,.67)));
    return .54 + .46*smoothstep(-1.17,1.24,folds);
  }

  void main() {
    vec3 local = worldPoint-center;
    vec3 ray = normalize(worldPoint-cameraPosition);
    vec3 side = mix(vec3(-1.),vec3(1.),step(vec3(0.),ray));
    vec3 exitAt = (side*halfSize-local)/(side*max(abs(ray),vec3(.0001)));
    float depth = clamp(min(exitAt.x,min(exitAt.y,exitAt.z)),.0,3.4);
    float stepSize = (.24+depth*.78)*.25;
    vec3 detail = 2.05/(halfSize+1.5);
    float density = 0.;
    for(int i=0;i<4;i++) {
      density += emberDensity((local+ray*(float(i)+.5)*stepSize)*detail);
    }
    float scattering = 1.-exp(-density*stepSize*.68);
    float height = clamp(.5+.5*local.y/halfSize.y,0.,1.);
    float light = smoothstep(.08,.86,scattering*.68+density*.077+(1.-height)*.10);
    vec3 color = mix(amber*.92,honey*1.18,light);
    color *= mix(.50,.74,daylight)*mix(.80,1.,smoothstep(.06,.32,progress))*(1.-.24*reveal);

    float grain = emberDensity(local*detail)-.5;
    float exposed = reveal + (.50-height+grain*.12)*.72*sin(3.14159265*reveal);
    float opacity = 1.-clamp(exposed,0.,1.);
    if(opacity<.002)discard;
    gl_FragColor = vec4(color,opacity);
  }
`;

const shadowCoverageShader = `
  uniform float arrivalShadowCoverage;
  float shadowCell(vec2 cell) {
    vec2 pair = mod(cell,2.);
    return 2.*pair.x+3.*pair.y-4.*pair.x*pair.y;
  }
`;

const shadowSteps = 7;

function easeRise(progress: number) {
  const t = T.MathUtils.clamp(progress, 0, 1);
  return t**4*(35+t*(-84+t*(70-20*t)));
}

export function createBuildingArrival(daylight: T.IUniform<number>) {
  const minimumRadius = new T.Vector3(.25, .25, .25);
  const halo = {value:0};
  const uniforms = {
    center: {value: new T.Vector3()},
    halfSize: {value: new T.Vector3(1, 1, 1)},
    amber: {value: new T.Color('#a65129')},
    honey: {value: new T.Color('#ffc279')},
    progress: {value: 0},
    reveal: {value: 0},
    daylight,
  };
  const material = new T.ShaderMaterial({
    name: 'Building arrival light',
    uniforms, vertexShader: silhouetteVertex, fragmentShader: silhouetteFragment,
    transparent: true, toneMapped: false, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    blending: T.CustomBlending,
    blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
  });
  const shadowCoverage = {value:0};
  const shadowMaterial = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.BackSide});
  shadowMaterial.name = 'Building arrival shadow';
  shadowMaterial.customProgramCacheKey = ()=>'building-arrival-shadow';
  shadowMaterial.onBeforeCompile = shader=>{
    shader.uniforms.arrivalShadowCoverage=shadowCoverage;
    shader.fragmentShader=shadowCoverageShader+shader.fragmentShader.replace('#include <alphatest_fragment>',`
      #include <alphatest_fragment>
      vec2 shadowPixel = floor(gl_FragCoord.xy);
      float rank = (4.*shadowCell(shadowPixel)+shadowCell(floor(shadowPixel*.5))+.5)/16.;
      if(rank>=arrivalShadowCoverage)discard;
    `);
  };
  const warmupGeometry = new T.BoxGeometry(1, 1, 1);
  const warmup = new T.Group();
  const warmupSilhouette = new T.InstancedMesh(warmupGeometry, material, 1);
  const warmupShadow = new T.InstancedMesh(warmupGeometry, shadowMaterial, 1);
  warmup.add(warmupSilhouette, warmupShadow);
  warmup.visible = false;

  function start(root: T.Group, bounds: T.Box3, ground: number, withGlow: boolean) {
    const finalY = root.position.y;
    const depth = Math.max(1, bounds.max.y-ground+.14);
    const shadowCasters: T.Object3D[] = [];
    root.traverse(part => {
      if (part.castShadow) {
        shadowCasters.push(part);
        part.castShadow = false;
      }
    });

    const architecture: T.InstancedMesh[] = [];
    const silhouette = new T.Group();
    silhouette.name = 'Building arrival silhouette';
    if (withGlow) {
      for (const part of root.children) {
        if (!(part instanceof T.InstancedMesh) || !part.visible) continue;
        architecture.push(part);
        const proxy = new T.InstancedMesh(part.geometry, material, part.count);
        proxy.instanceMatrix.array.set(part.instanceMatrix.array);
        proxy.boundingSphere = part.boundingSphere?.clone() ?? null;
        proxy.position.copy(part.position);
        proxy.quaternion.copy(part.quaternion);
        proxy.scale.copy(part.scale);
        proxy.renderOrder = 4;
        silhouette.add(proxy);
        part.visible = false;
      }
    }
    const glowing = architecture.length > 0;
    const duration = glowing ? 3720 : 1760;
    const fadingCasters=shadowCasters.filter(part=>glowing&&part.parent===root&&part instanceof T.InstancedMesh&&part.customDepthMaterial===undefined);
    const shadowDuration=fadingCasters.length?560:0;
    if (glowing) root.add(silhouette);
    root.updateWorldMatrix(true, false);
    const worldBounds = bounds.clone().applyMatrix4(root.matrixWorld);
    worldBounds.getCenter(uniforms.center.value);
    worldBounds.getSize(uniforms.halfSize.value).multiplyScalar(.5).max(minimumRadius);
    const centerY = uniforms.center.value.y;
    root.position.y = finalY-depth;
    root.visible = false;
    uniforms.progress.value = 0;
    uniforms.reveal.value = 0;
    halo.value = 0;
    shadowCoverage.value = 0;
    material.depthWrite = true;
    let painted = !glowing;
    let settled = false;
    let shadowStep = 0;

    function showBuilding() {
      if (painted) return;
      for (const part of architecture) part.visible = true;
      painted = true;
      material.depthWrite = false;
    }

    function settle() {
      if (settled) return;
      settled = true;
      root.position.y = finalY;
      root.visible = true;
      showBuilding();
      halo.value = 0;
      silhouette.removeFromParent();
      for (const part of silhouette.children) if (part instanceof T.InstancedMesh) part.dispose();
    }

    function sampleShadow(progress: number) {
      const step=progress>=1?shadowSteps:Math.min(shadowSteps-1,Math.round(progress*shadowSteps));
      if(step===shadowStep)return false;
      const firstStep=shadowStep===0;
      shadowStep=step;
      if(progress>=1){
        for(const part of fadingCasters)part.customDepthMaterial=undefined;
        for(const part of shadowCasters)part.castShadow=true;
      }else{
        shadowCoverage.value=T.MathUtils.smoothstep(step,0,shadowSteps);
        if(firstStep)for(const part of fadingCasters){
          part.customDepthMaterial=shadowMaterial;
          part.castShadow=true;
        }
      }
      return true;
    }

    return {
      duration, shadowDuration, sampleShadow,
      sample(progress: number) {
        if (settled) return false;
        if (progress >= 1) {
          settle();
          return true;
        }
        const lift = glowing ? easeRise((progress-.025)/.71) : T.MathUtils.smootherstep(progress,.065,1);
        root.position.y = finalY-depth*(1-lift);
        root.visible = true;
        if (glowing) {
          uniforms.center.value.y = centerY+root.position.y-finalY;
          uniforms.progress.value = progress;
          uniforms.reveal.value = T.MathUtils.smoothstep(progress,.57,1);
          halo.value=T.MathUtils.smoothstep(progress,.15,.41)*(1.-.3*uniforms.reveal.value);
          if (uniforms.reveal.value > 0) showBuilding();
        }
        return false;
      },
      finish() {
        settle();
        sampleShadow(1);
      },
    };
  }

  return {
    warmup, start,
    halo:{strength:halo,center:uniforms.center.value,halfSize:uniforms.halfSize.value},
    dispose() {
      warmupSilhouette.dispose();
      warmupShadow.dispose();
      warmupGeometry.dispose();
      material.dispose();
      shadowMaterial.dispose();
    },
  };
}
