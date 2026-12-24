// Skyline Drive uses Park Explore's metre UVs, paint, lamp positions and
// contact fields. The stone, repair maps and water film are adapted from
// Trollvei 84 by @matthewabides, https://github.com/matthewthedude/rallybench
// (MIT for code, CC BY 4.0 for the reduced maps; see tools/skyline-road.mjs).

const film = `
  uniform sampler2D aggregateAtlas, patchAtlas;
  uniform vec2 atlasReady;
  // Water Fresnel and fitted slope-variance correction from
  // src/render/wgsl/road_common.wgsl (water_fresnel and film_share).
  float filmShare(float c,float r,float s2){
    float m=max(.67*r-.0192,0.);
    c=sqrt(c*c/(1.+45.5*s2/(1.+204.*s2))+.0308*sqrt(s2)+m*m);
    float g=sqrt(.7689+c*c);
    float a=(g-c)/(g+c), b=(c*(g+c)-1.)/(c*(g-c)+1.);
    return .5*a*a*(1.+b*b);
  }
`;

const asphalt = `
  // Both periods wrap on the same 512 m boundary as the lane UVs. The
  // 5.6 x 22.4 m repair field is adjusted by less than 3% to make this exact.
  vec2 repairUV=tile*vec2(89.,23.)/512.+vec2(.5,.03);
  repairUV+=vec2(.031,.012)*(bank.gg-.5);
  vec3 patchInfo=mix(vec3(0.,0.,.5),texture2D(patchAtlas,repairUV).rgb,atlasReady.y);
  // Nearly 1.5 m, with a small rotation across the driving line.
  vec2 detailUV=mat2(334.,68.,-68.,334.)*tile/512.;
  vec3 grain=mix(vec3(.5),texture2D(aggregateAtlas,detailUV).rgb,atlasReady.x)-.5;
  grain*=stoneEdge*(1.-motion);
  float crack=clamp(1.73*patchInfo.r,0.,1.)*smoothstep(.2,.56,bank.g+.12*streak);
  float band=patchInfo.g*(1.-.42*motion);
  float chipHeight=grain.b+.29*grit;
  float bare=clamp(.5+chipHeight,0.,1.);
`;

const oxidation = `
  // Uneven oxidation across the repair blocks. Crevices become damp
  // first, with the flat tops of the chips still visible in a thin film.
  float block=patchInfo.b-.5;
  float aged=clamp(.78+.22*block+.065*slab.g+.83*grain.b,.38,1.37);
  tar*=aged*(1.-.58*crack)*(1.-.48*band);
  tar*=1.-.14*wet*(1.-bare);
  wear*=clamp(1.+.29*grain.b-.55*crack-.35*band,.22,1.);
`;

const reflected = `
  if(rainLoad>.001){
    float sight=clamp(dot(normal,normalize(vViewPosition)),.002,1.);
    float slopeLoss=.024*clamp(pixel*62.,0.,1.)*(1.-pool);
    float surfaceR=mix(.36-.17*wet+.06*bare,.036,pool);
    float share=filmShare(sight,surfaceR,slopeLoss);
    float filmCover=mix(wet*(.67+.32*wash),1.,pool);
    filmCover*=(1.-outside)*(1.-.69*pigment)*(1.-.59*crack);
    // A rough skim sees a broad patch of canopy. As the chips disappear
    // beneath standing water its reflection resolves into individual limbs.
    vec3 vista=vec3(.28,.34,.39);
    #ifdef USE_ENVMAP
      vista=mix(vista,1.16*radiance/(1.+.82*radiance),.57);
    #endif
    if(mirrorAmount>0.&&vMirror.w>.05){
      vec2 distortion=mix((grain.rg+.35*facet)*.063,grain.rg*.005,pool);
      distortion+=vec2(streak-.5,stone.g-.5)*(.021-.015*pool);
      distortion+=droplet.xy*.024;
      vec2 proj=vMirror.xy/vMirror.w+distortion;
      vec2 border=smoothstep(vec2(0.),vec2(.036),min(proj,1.-proj));
      float mask=border.x*border.y*(1.-smoothstep(25.,66.,length(vViewPosition)));
      float lod=mix(1.35+2.1*surfaceR,.32,pool);
      vec3 grove=textureLod(roadMirror,proj,lod).rgb;
      vista=mix(vista,grove,mirrorAmount*mask);
    }
    float sheen=min(.8,share+.025+.04*pool)*filmCover;
    outgoingLight=mix(outgoingLight,vista,sheen);
    outgoingLight+=vec3(.25,.28,.33)*(froth+.34*pool*droplet.z);
  }
`;

function program(material, uniforms){
  const setup=material.onBeforeCompile;
  const key=material.customProgramCacheKey;
  material.defines.ROAD_MIRROR=1;
  material.customProgramCacheKey=()=>key.call(material)+'-skyline-rally-road-v1';
  material.onBeforeCompile=(shader,renderer)=>{
    setup.call(material,shader,renderer);
    Object.assign(shader.uniforms,uniforms);
    // Preserve the original tunnel, edge feather, white and yellow lane
    // masks and tail-light breakup. Replace its noise-only canopy estimate.
    const source=shader.fragmentShader;
    const start=source.indexOf('if(pool>.005){');
    const tail=source.indexOf('froth+.32*pool*droplet.z',start);
    const end=source.indexOf('#endif',tail);
    // A future pavement export may change the stages. Leave its stock
    // material intact rather than emitting a partially modified shader.
    if(start<0||tail<start||end<tail||!source.includes('float wash=')){
      console.warn('Skyline pavement changed, using Park Explore road film');
      return;
    }
    shader.fragmentShader=film+(source.slice(0,start)+reflected+source.slice(end))
      .replace('float wash=',asphalt+'float wash=')
      .replace('pool=film.y*',`
        // Tarmac undulations agree with the CPU's spray samples; sharpen
        // the waterline around the stones without changing the basin.
        film.y=clamp(film.y+(.16*crack-.20*chipHeight)*film.y*(1.-film.y)*4.,0.,1.);
        pool=film.y*`)
      .replace('float vergeNoise=',oxidation+'float vergeNoise=')
      .replace('roughnessFactor=mix(roughnessFactor',`
        roughnessFactor=clamp(roughnessFactor+.16*grain.b-.22*band,.19,.97);
        roughnessFactor=mix(roughnessFactor`)
      .replace('vec3 grainTilt=',`
        facet=.56*facet+.92*grain.rg;
        vec3 grainTilt=`)
      .replace('.22*dampRoad+lampState.x','.39*dampRoad+lampState.x');
  };
  material.needsUpdate=true;
  return ()=>{
    delete material.defines.ROAD_MIRROR;
    material.onBeforeCompile=setup;
    material.customProgramCacheKey=key;
    material.needsUpdate=true;
  };
}

// A short tangent mirror, using only the four already-culled tree batches.
// Reuse the forest's 14-triangle distant oak, leaf atlas and instance buffers
// (no placement copies, additional shadow maps, terrain passes or readbacks).
// The small colour mip chain doubles as the blur pyramid for broken films.
function canopyMirror(T,scene,renderer,line,mobile,uniforms,forest){
  const view=new T.Scene(), eye=new T.PerspectiveCamera();
  const normal=new T.Vector3(),look=new T.Vector3(),plane=new T.Plane();
  const last=new T.Vector3(),turn=new T.Quaternion(),clip=new T.Vector4();
  const density=new T.Color(), sky=new T.Color(0xd3dee5);
  view.background=sky;
  let target,material,stamp=-Infinity;
  const batches=[];
  function attach(){
    if(forest){
      const batch=forest.mirror(view,clip);
      material=batch.proxy.material;
      batches.push(batch);
    }else{
    const trees=scene.getObjectByName('Shenandoah · ridge woods');
    const oak=trees?.getObjectByName('Wooded valley');
    if(!oak)return false;
    material=new T.ShaderMaterial({
      vertexColors:true,side:T.DoubleSide,
      uniforms:{brush:{value:oak.material.map},clipRoad:{value:clip},mist:{value:density}},
      vertexShader:`
        uniform vec4 clipRoad;
        varying vec2 brushUV;
        varying vec3 tint;
        varying vec2 range;
        void main(){
          vec4 world=instanceMatrix*vec4(position,1.);
          vec4 p=viewMatrix*world;
          brushUV=uv;
          vec3 ink=(uv.x<.25&&uv.y<.5)?vec3(1.):instanceColor;
          tint=color*ink*.47;
          range=vec2(dot(clipRoad,world),-p.z);
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`
        uniform sampler2D brush;
        uniform vec3 mist;
        varying vec2 brushUV;
        varying vec3 tint;
        varying vec2 range;
        void main(){
          vec4 leaf=texture2D(brush,brushUV);
          if(leaf.a<.27||range.x<-.12)discard;
          float fog=smoothstep(3.,109.,range.y)*.87;
          gl_FragColor=vec4(mix(tint*leaf.rgb+.012,mist,fog),1.);
        }`,
    });
    for(const name of ['Red oak','Red maple','White pine','Distant hardwood']){
      const source=trees.getObjectByName(name);
      if(!source)continue;
      const proxy=new T.InstancedMesh(oak.geometry,material,0);
      proxy.frustumCulled=false;
      proxy.instanceMatrix=source.instanceMatrix;
      proxy.instanceColor=source.instanceColor;
      batches.push({proxy,source});
      view.add(proxy);
    }
    }
    target=new T.WebGLRenderTarget(1,1,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
    target.texture.name='Skyline Drive · canopy reflection';
    uniforms.roadMirror.value=target.texture;
    return true;
  }
  function update(camera,run,wet,now){
    if(!wet||!line||!camera.isPerspectiveCamera){
      uniforms.mirrorAmount.value=0;
      return;
    }
    const moving=last.distanceToSquared(camera.position);
    const facing=Math.abs(turn.dot(camera.quaternion));
    const lens=camera.projectionMatrix.elements;
    if(uniforms.mirrorAmount.value&&lens[0]===eye.projectionMatrix.elements[0]&&lens[5]===eye.projectionMatrix.elements[5]){
      if(moving<.0001&&facing>.9999995)return;
      // Retain the previous *world projection* between samples but never
      // reproject a large camera jump across a cut, teleport or orbit.
      if(now-stamp<(mobile?62:36)&&moving<2.5&&facing>.99935)return;
    }
    const at=line.nearest(run.x,run.s);
    if(!at||Math.abs(at.offset)>18){
      uniforms.mirrorAmount.value=0;
      return;
    }
    normal.set(-at.grade*at.dx,1,at.grade*at.ds).normalize();
    plane.set(normal,-(normal.x*at.x+normal.y*(at.y+.014)-normal.z*at.s));
    const height=plane.distanceToPoint(camera.position);
    if(height<.14||height>28||(!target&&!attach())){
      uniforms.mirrorAmount.value=0;
      return;
    }
    clip.set(normal.x,normal.y,normal.z,plane.constant);
    eye.position.copy(camera.position).addScaledVector(normal,-2*height);
    camera.getWorldDirection(look).reflect(normal).add(eye.position);
    eye.up.set(0,1,0).applyQuaternion(camera.quaternion).reflect(normal);
    eye.lookAt(look);
    eye.updateMatrixWorld();
    eye.aspect=camera.aspect;
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrix.elements[8]*=-1;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    uniforms.roadProjection.value.set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1)
      .multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
    for(const {proxy,source} of batches)proxy.count=source.count;
    density.copy(scene.fog?.color??sky);
    const span=mobile?224:384;
    target.setSize(Math.max(80,Math.round(span*Math.min(1,eye.aspect))),
      Math.max(80,Math.round(span*Math.min(1,1/eye.aspect))));
    const saved=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(target);
      renderer.render(view,eye);
    }finally{
      renderer.setRenderTarget(saved);
    }
    last.copy(camera.position);
    turn.copy(camera.quaternion);
    stamp=now;
    uniforms.mirrorAmount.value=1;
  }
  return {update,dispose(){
    target?.dispose();
    material?.dispose();
    for(const {proxy} of batches)proxy.dispose();
  }};
}

export function createSkylineRoad(T,{scene,renderer,tracks,mobile=false,forest}){
  const uniforms={
    aggregateAtlas:{value:null},patchAtlas:{value:null},atlasReady:{value:new T.Vector2()},
    roadMirror:{value:null},roadProjection:{value:new T.Matrix4()},mirrorAmount:{value:0}
  };
  const loader=new T.TextureLoader(),arrived=[Infinity,Infinity];
  // Neither texture gates the first frame. If one is missing the matching
  // procedural inputs remain neutral. Fade in each map independently.
  function load(file,slot){
    const tex=loader.load(new URL(file,import.meta.url).href,()=>{
      arrived[slot]=performance.now();
    });
    tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.flipY=false;
    tex.anisotropy=mobile?1:2;
    return tex;
  }
  uniforms.aggregateAtlas.value=load('aggregate.jpg',0);
  uniforms.patchAtlas.value=load('patches.jpg',1);
  const mirror=canopyMirror(T,scene,renderer,tracks?.car,mobile,uniforms,forest);
  let root,restore;
  function update(camera,run){
    root??=scene.getObjectByName('Skyline Drive');
    if(!root?.visible)return;
    if(!restore){
      const asphalt=root.getObjectByName('Skyline Drive · asphalt');
      if(!asphalt)return;
      restore=program(asphalt.material,uniforms);
    }
    const now=performance.now();
    uniforms.atlasReady.value.set((now-arrived[0])/400,(now-arrived[1])/400).clampScalar(0,1);
    mirror.update(camera,run,root.userData.rain.value>0,now);
  }
  return {update,dispose(){
    restore?.();
    mirror.dispose();
    uniforms.aggregateAtlas.value.dispose();
    uniforms.patchAtlas.value.dispose();
  }};
}
