import type * as T from 'three';

export const foliageTransmission=`
  vec3 foliageTransmission(vec3 pigment,float facing,float backlight,float amount){
    float wrap=max(0.,(facing+.55)/1.55)-max(0.,facing);
    float rim=backlight*backlight*(.22+.16*(1.-abs(facing)));
    return pigment*vec3(1.36,1.12,.68)*amount*(wrap+rim);
  }
`;

export function addFoliageScattering(material:T.MeshLambertMaterial,amount:string){
  const prepare=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey();
  material.customProgramCacheKey=()=>key+'/foliage-scattering/'+amount;
  material.onBeforeCompile=(shader,renderer)=>{
    prepare(shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_lambert_pars_fragment>',`
      #include <lights_lambert_pars_fragment>
      ${foliageTransmission}
      void RE_Direct_Foliage(const in IncidentLight light,const in vec3 position,const in vec3 normal,
        const in vec3 viewDirection,const in vec3 clearcoatNormal,const in LambertMaterial material,inout ReflectedLight reflected){
        RE_Direct_Lambert(light,position,normal,viewDirection,clearcoatNormal,material,reflected);
        float facing=dot(normal,light.direction);
        float backlight=max(0.,dot(-viewDirection,light.direction));
        reflected.directDiffuse+=light.color*RECIPROCAL_PI*foliageTransmission(material.diffuseColor,facing,backlight,${amount});
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Foliage
    `);
  };
}
