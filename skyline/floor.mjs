// Trollvei 84 land.wgsl adapted for Skyline Drive's tessellated shoulders.
// Original by Matthew Abides (MIT). Repacked surface maps under CC BY 4.0.
// The six source maps and two coverage fields cost three texture units.
const ground = `
  varying vec2 floorXZ;
  uniform float floorReady;
  uniform sampler2D floorColour, floorRelief, floorMasks;
  struct ForestBed { vec3 color; vec2 tilt; float rough; };
  struct Survey { vec2 uv; vec2 dx; vec2 dy; };
  struct Layer { vec3 rgb; vec3 shape; };

  vec3 groundTexel(sampler2D atlas, vec2 id, Survey v, mat2 scale){
    // Last 1/16 of a tile on either side repeats its opposite rim. Use
    // gradients before fract. Limit footprints at grazing angles so the
    // highest mips cannot blend unrelated tiles across the border.
    vec2 uv=.5*id+vec2(.03125)+.4375*fract(scale*v.uv);
    return textureGrad(atlas,uv,.4375*scale*v.dx,.4375*scale*v.dy).rgb;
  }
  Layer sampleBed(vec2 id,Survey v,vec2 dir){
    mat2 axes=mat2(dir,vec2(-dir.y,dir.x))/256.;
    vec3 shape=groundTexel(floorRelief,id,v,axes);
    shape.xy=(shape.xy-.5)*axes*(3.2/length(axes[0]));
    return Layer(groundTexel(floorColour,id,v,axes),shape);
  }
  ForestBed forestGround(Survey v,float gap,float up,float rain,float openness,float trail){
    // Authored fine coverage 10 m, coarse variation 75 m. Round the
    // frequencies to a shared 256 m repeat to cross floating origins.
    vec2 fine=textureGrad(floorMasks,v.uv*(26./256.),v.dx*(26./256.),v.dy*(26./256.)).rg-.5;
    float swale=textureGrad(floorMasks,v.uv*(4./256.),v.dx*(4./256.),v.dy*(4./256.)).b-.5;
    float wash=fine.y+.44*fine.x;
    float edge=gap+.21*swale+.38*wash;
    float stone=1.-smoothstep(.14,.65,edge);
    float bank=1.-smoothstep(.6,.94,up+.21*wash);
    float turf=smoothstep(.25,1.72,edge)*(1.-.63*bank);
    float grass=smoothstep(-.15,.20,wash-.54*swale+.33*openness-.17);
    float moss=smoothstep(.09,.46,fine.x+.43*swale+.22*bank);
    float loam=max(stone,max(trail,bank*.64));
    float green=turf*grass;
    Layer leaf=sampleBed(vec2(0.,0.),v,vec2(163.,21.));
    #ifndef COMPACT_FLOOR
      // The irregular cut changes the orientation of the most visibly
      // repeating tile, without warping the individual leaves.
      float cut=smoothstep(-.11,.11,fine.x);
      Layer other=sampleBed(vec2(0.,0.),v,vec2(-39.,119.));
      leaf.rgb=mix(leaf.rgb,other.rgb,cut);
      leaf.shape=mix(leaf.shape,other.shape,cut);
    #endif
    Layer field=sampleBed(vec2(0.,1.),v,vec2(-64.,111.));
    Layer soil=sampleBed(vec2(1.,1.),v,vec2(183.,-56.));
    vec3 carpet=groundTexel(floorColour,vec2(1.,0.),v,mat2(99./256.));
    // The film's litter is a mix of dead leaves and the dark humus
    // beneath. Moss creeps over the shaded bank, grass favours openings.
    vec3 duff=mix(leaf.rgb*vec3(1.04,.88,.73),vec3(.046,.031,.017),.29+.18*fine.x);
    duff=mix(duff,carpet*(.88+.96*swale),moss);
    vec3 c=mix(duff,field.rgb*vec3(1.10,1.23,.89),green);
    vec3 grit=mix(soil.rgb*vec3(1.28,1.32,1.38),vec3(.10,.081,.059),.22);
    vec3 mud=mix(soil.rgb*.83,vec3(.056,.040,.026),.34);
    c=mix(c,mix(mud,grit,stone),loam);
    // Gutter windrows collect in the lee of high grass. Break their edge
    // with individual leaves rather than a smooth orange band.
    float ridge=1.-smoothstep(.31,.97,abs(edge-.55));
    float windrow=ridge*smoothstep(.4,.76,leaf.shape.z+.31*fine.x+.21*swale+.17*leaf.rgb.r);
    c=mix(c,leaf.rgb*vec3(1.62,.83,.35),windrow);
    vec3 bump=mix(mix(leaf.shape,field.shape,max(green,.75*moss)),soil.shape,loam);
    bump=mix(bump,leaf.shape,windrow);
    float damp=rain*smoothstep(-.32,.15,swale-.77*fine.x+.2*stone+.26*(.5-bump.z));
    c*=1.32*(.89-.59*swale)*(1.-.16*rain-.29*damp);
    float sheen=damp*smoothstep(.69,.98,up);
    // The angular gravel stays rough even when saturated. Standing water
    // and the high-contrast sky reflection belong to the asphalt pass.
    return ForestBed(c,bump.xy*(.74-.18*sheen),.94-.10*rain-.22*sheen);
  }
`;

// Measure footprints outside divergent control flow. The same world-space
// lookup is used above and below the translucent shoulder, so irregular
// road edges and plant shadows do not swim when crossing terrain chunks.
const point = `
  Survey survey=Survey(floorXZ,dFdx(floorXZ),dFdy(floorXZ));
  float footprintBed=max(length(survey.dx),length(survey.dy));
  float closeBed=floorReady*(1.-smoothstep(23.,63.,length(vViewPosition)))*
    (1.-smoothstep(.21,.94,footprintBed));
  float lodBed=.86*min(1.,.082/max(footprintBed,.001));
  survey.dx*=lodBed;
  survey.dy*=lodBed;
  float faceUp=dot(normalize(vNormal),viewMatrix[1].xyz);
  ForestBed bedSample=ForestBed(vec3(0.),vec2(0.),.93);
`;
const hillside = point+`
  closeBed*=1.-.85*max(cliff,max(pressure,compressed));
  if(closeBed>.001){
    float glade=smoothstep(.069,.23,diffuseColor.g);
    bedSample=forestGround(survey,verge.w,faceUp,rain,glade,path);
    earth=mix(earth,bedSample.color*(1.-.26*rut),closeBed*(1.-.34*path));
  }
`;
const apron = point+`
  // The asphalt apron is a separate ribbon. Preserve road paint, light
  // streaks and water film, carrying the gravel only into the broken edge.
  closeBed*=outside;
  if(closeBed>.001){
    bedSample=forestGround(survey,edge,faceUp,rainLoad,.43+vVerge.y*.45,0.);
    ground=mix(ground,bedSample.color,closeBed);
  }
`;

function hook(material, verge, compact, uniforms){
  const setup=material.onBeforeCompile, key=material.customProgramCacheKey;
  material.customProgramCacheKey=()=>key.call(material)+'-ground-scans-'+Number(compact);
  material.onBeforeCompile=(shader,renderer)=>{
    setup.call(material,shader,renderer);
    const source=shader.fragmentShader;
    const replace=verge?[
      ['diffuseColor.rgb=mix(tar,ground,outside);',apron+'diffuseColor.rgb=mix(tar,ground,outside);'],
      ['float pigment=max(stripe.x,stripe.y);','roughnessFactor=mix(roughnessFactor,bedSample.rough,closeBed); float pigment=max(stripe.x,stripe.y);'],
      ['vec3 grainTilt=', 'facet=mix(facet,bedSample.tilt/.21,closeBed); vec3 grainTilt=']
    ]:[
      ['float ao=texture2D(shelterMap,',hillside+'float ao=texture2D(shelterMap,'],
      ['vec2 crossway=', 'roughnessFactor=mix(roughnessFactor,bedSample.rough,closeBed*(1.-puddle)); vec2 crossway='],
      ['relief-=gradient*','relief=mix(relief,bedSample.tilt,closeBed); relief-=gradient*']
    ];
    if(!replace.every(([find])=>source.includes(find))||!shader.vertexShader.includes('#include <begin_vertex>')){
      console.warn('Unrecognised Skyline ground material, keeping the existing surface');
      return;
    }
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec2 floorXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n floorXZ=position.xz-256.*floor(cameraPosition.xz/256.);');
    shader.fragmentShader=(compact?'#define COMPACT_FLOOR\n':'')+ground+
      replace.reduce((text,[find,patch])=>text.replace(find,patch),source);
  };
  material.needsUpdate=true;
  return ()=>{
    material.onBeforeCompile=setup;
    material.customProgramCacheKey=key;
    material.needsUpdate=true;
  };
}

export function createFloor(T,scene,region,mobile=false){
  const loader=new T.TextureLoader();
  let arrived=0, ready=Infinity, groundMat, previousRain, resetFloor, resetVerge;
  function get(file,colour=false){
    const value=loader.load(new URL(file,import.meta.url).href,()=>{
      if(++arrived===3)ready=performance.now();
    });
    if(colour)value.colorSpace=T.SRGBColorSpace;
    value.flipY=false;
    value.wrapS=value.wrapT=T.RepeatWrapping;
    value.anisotropy=mobile?1:2;
    return {value};
  }
  const uniforms={floorColour:get('floor-colour.webp',true),floorRelief:get('floor-slopes.webp'),
    floorMasks:get('floor-masks.jpg'),floorReady:{value:0}};
  function update(run,camera){
    uniforms.floorReady.value=Math.min(1,Math.max(0,(performance.now()-ready)/430));
    if(!resetFloor){
      groundMat=scene.getObjectByName('Blue Ridge terrain')?.children[0]?.material;
      if(groundMat){
        previousRain=groundMat.userData.rain.value;
        resetFloor=hook(groundMat,false,mobile,uniforms);
      }
    }
    if(!resetVerge){
      const material=scene.getObjectByName('Skyline Drive · asphalt')?.material;
      if(material)resetVerge=hook(material,true,mobile,uniforms);
    }
    if(groundMat)groundMat.userData.rain.value=Number(!!run.downpour);
  }
  function dispose(){
    resetVerge?.();resetFloor?.();
    if(groundMat)groundMat.userData.rain.value=previousRain;
    for(const k of ['floorColour','floorRelief','floorMasks'])uniforms[k].value.dispose();
  }
  return {update,dispose};
}
