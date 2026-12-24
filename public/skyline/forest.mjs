// Instanced Trollvei 84 tree meshes and eight-way distant silhouettes on
// Shenandoah's own survey, exclusion zones and obstacle index. See park-credits.txt.
import {layout} from './timber-layout.mjs';

const {n,trees,bark}=layout;
const here=name=>new URL(name,import.meta.url).href;
async function loadTimber(){
  const response=await fetch(here('timber.bin'));
  if(!response.ok)throw Error('Tree detail unavailable');
  const body=response.body.pipeThrough(new DecompressionStream('gzip'));
  const data=new Uint8Array(await new Response(body).arrayBuffer());
  const wood=trees.reduce((a,t)=>a+t.ranges[1][1],0);
  if(data.length!==n*12+wood*4)throw Error('Unexpected tree data length');
  return data;
}
const sources=['Red oak','Red maple','White pine','Distant hardwood','Wooded valley'];
const layoutSize=trees.length;
const barkIndex=new Uint8Array(8);
bark.forEach((id,i)=>barkIndex[id]=i);

function geometry(T,bytes,tree,uvOffset){
  const g=new T.BufferGeometry();
  const [[from,leaves],[,trunk]]=tree.ranges,count=leaves+trunk;
  const xyz=new Float32Array(count*3),colour=new Uint8Array(count*4);
  const normal=new Int8Array(count*2),uv=new Float32Array(count*2);
  const p=[0,0,0],a=[0,0,0],woodTotal=(bytes.length-n*12)/4;
  for(let i=0;i<count;i++){
    const k=i+from;
    for(let j=0;j<3;j++){
      const delta=((bytes[k+n*j]|(bytes[k+n*(j+3)]<<8))<<16)>>16;
      p[j]=i%3===0?delta:p[j]+delta;
      a[j]=tree.lo[j]+p[j]*tree.size[j]/4095;
      colour[i*4+j]=bytes[k+(8+j)*n];
    }
    // Trollvei uses Z up and looks along positive Y.
    xyz[3*i]=a[0];xyz[3*i+1]=a[2];xyz[3*i+2]=-a[1];
    normal[i*2]=bytes[k+6*n];normal[i*2+1]=bytes[k+7*n];
    const packed=bytes[k+11*n];
    if(i<leaves){
      colour[4*i+3]=packed;
    }else{
      const u=12*n+2*(uvOffset+i-leaves),v=u+2*woodTotal;
      uv[i*2]=T.DataUtils.fromHalfFloat(bytes[u]|bytes[u+1]<<8);
      uv[i*2+1]=T.DataUtils.fromHalfFloat(bytes[v]|bytes[v+1]<<8);
      colour[4*i+3]=barkIndex[packed&7]*32+(packed>>3);
    }
  }
  g.setAttribute('position',new T.BufferAttribute(xyz,3));
  g.setAttribute('pigment',new T.BufferAttribute(colour,4,true));
  g.setAttribute('axis',new T.BufferAttribute(normal,2,true));
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  g.addGroup(0,leaves,0);
  if(trunk)g.addGroup(leaves,trunk,1);
  return g;
}

const commonVertex=`
  uniform vec3 skyFill,keyColour,sunVector;
  uniform float seconds,limit;
  varying vec3 radiance;
  varying float transition,depth;
  varying vec2 atlas;
  varying vec2 layer;
  varying vec3 instanceTint;
  float amount(vec3 root){
    // Stagger the handoff across a grove so adjacent trunks never dissolve as a wall.
    float radius=limit-1.8*fract(dot(root.xz,vec2(.71,.19)));
    return smoothstep(radius-2.2,radius,distance(root.xz,cameraPosition.xz));
  }
`;
const leafVertex=commonVertex+`
  attribute vec4 pigment;
  attribute vec2 axis;
  vec3 unpackAxis(vec2 xy){
    vec3 n=vec3(xy,1.-abs(xy.x)-abs(xy.y));
    if(n.z<0.)n.xy=(1.-abs(n.yx))*sign(n.xy);
    return normalize(vec3(n.x,n.z,-n.y));
  }
  void main(){
    vec3 root=instanceMatrix[3].xyz;
    vec3 n=normalize(mat3(instanceMatrix)*unpackAxis(axis));
    vec3 world=(instanceMatrix*vec4(position,1.)).xyz;
    vec3 tint=instanceColor;
    vec3 base=pow(pigment.rgb,vec3(2.2));
    float sky=clamp(.68+.024*position.y+.21*n.y,.46,1.15);
    float nl=dot(sunVector,n);
    #ifdef WOOD
      float code=floor(pigment.a*255.+.5);
      layer=vec2(floor(code/32.),mod(code,32.)/31.);
      atlas=uv;
      radiance=base*1.66*(skyFill*sky+keyColour*max(nl,0.));
    #else
      vec3 line=normalize(cameraPosition-world);
      float trans=clamp(pigment.a,0.,.72);
      float front=nl*clamp(dot(line,n)*3.,-1.,1.);
      vec3 light=vec3(max(front,0.))*(1.-trans)+vec3(1.23,1.24,.74)*trans*max(-front,0.);
      radiance=base*tint*(skyFill*sky+keyColour*(light+.055))+vec3(.004,.006,.004);
      float wind=sin(dot(root.xz,vec2(.125,.088))+seconds*1.7+.41*position.y);
      world.xz+=vec2(.026,.012)*wind*smoothstep(.2,9.,position.y);
    #endif
    transition=amount(root);
    vec4 eye=viewMatrix*vec4(world,1.);
    depth=-eye.z;
    gl_Position=projectionMatrix*eye;
  }`;
// Also reused by the road mirror. The road pass uses only this very small
// silhouette geometry, with the same instance buffer and azimuth selection.
const cardVertex=commonVertex+`
  uniform vec4 clipRoad;
  varying float above;
  void main(){
    vec3 root=instanceMatrix[3].xyz;
    instanceTint=instanceColor;
    vec4 descriptor=instanceMatrix[0];
    #ifdef SHADE
      vec2 to=normalize(vec2(viewMatrix[0][2],viewMatrix[2][2]));
    #else
      vec2 to=normalize(cameraPosition.xz-root.xz);
    #endif
    float theta=atan(-to.y,to.x)-instanceMatrix[1].x-.392699;
    float column=mod(floor(theta*1.273239545+.5),8.);
    vec2 cell=vec2(column,descriptor.w);
    atlas=(cell+vec2(.012+.976*uv.x,.996-.992*uv.y))/vec2(8.,${layoutSize}.);
    vec3 world=root;
    world.xz+=vec2(to.y,-to.x)*position.x*descriptor.x;
    world.y+=descriptor.z+uv.y*descriptor.y;
    above=dot(vec4(world,1.),clipRoad);
    vec4 eye=viewMatrix*vec4(world,1.);
    depth=-eye.z;
    float widthLight=dot(vec2(to.y,-to.x),sunVector.xz);
    float light=.28+.24*sunVector.y+.44*position.x*widthLight;
    radiance=instanceColor*(skyFill*(.70+.35*uv.y)+keyColour*max(.07,light)*.62);
    transition=instanceMatrix[1].y>.5?1.:amount(root);
    gl_Position=projectionMatrix*eye;
  }`;
const fragment=`
  uniform sampler2D sheet;
  uniform vec3 haze;
  uniform vec2 fogRange;
  varying vec3 radiance;
  varying float transition,depth;
  varying vec2 atlas;
  varying vec2 layer;
  #ifdef CARD
    varying vec3 instanceTint;
    varying float above;
  #endif
  void main(){
    float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec3 lit=radiance;
    #ifdef CARD
      #ifdef MIRROR
        if(above<-.13)discard;
      #else
        if(noise>=transition)discard;
      #endif
      vec4 b=texture2D(sheet,atlas);
      if(b.a<.29+.19*noise)discard;
      // Keep white bark neutral. Colour variation belongs to the crown.
      vec3 neutral=lit/max(instanceTint,vec3(.015));
      float chroma=abs(b.r-b.b)+abs(b.g-b.b);
      float diffuse=smoothstep(.055,.23,chroma)*smoothstep(.21,.41,1.-fract(atlas.y*5.));
      vec3 bole=neutral*vec3(.54,.52,.48)*dot(b.rgb,vec3(.3,.6,.1));
      lit=mix(bole,lit*b.rgb,diffuse);
      lit+=vec3(.009,.013,.010)*(1.-smoothstep(.0,.055,lit.g));
    #else
      #ifdef WOOD
        if(transition>.65)discard;
      #else
        if(noise<transition)discard;
      #endif
      #ifdef WOOD
        vec2 p=fract(atlas);
        vec2 q=vec2(p.x,(layer.x+.004+.992*p.y)*.25);
        vec2 dx=dFdx(atlas)*vec2(1.,.25),dy=dFdy(atlas)*vec2(1.,.25);
        vec3 bark=textureGrad(sheet,q,dx,dy).rgb;
        // Dark, damp bole at the foot of the pale birch.
        if(layer.x==1.)bark=mix(bark,vec3(.058,.046,.037),layer.y);
        if(layer.x==2.)bark=mix(bark,textureGrad(sheet,q+vec2(0.,.25),dx,dy).rgb,layer.y);
        lit*=bark;
      #endif
      if(depth<4. && noise>smoothstep(.2,3.8,depth))discard;
    #endif
    #ifdef MIRROR
      float fade=smoothstep(3.,112.,depth)*.86;
    #else
      float fade=smoothstep(fogRange.x,fogRange.y,depth);
    #endif
    gl_FragColor=vec4(mix(lit,haze,fade),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export async function createForest(T,scene,mobile){
  const woods=scene.getObjectByName('Shenandoah · ridge woods');
  const source=sources.map(name=>woods.getObjectByName(name));
  const read=new T.TextureLoader();
  const timber=loadTimber().catch(e=>{console.warn('Using the eight-view forest',e);return null});
  const [sheet,skin]=await Promise.all(['canopy.webp','trunks.webp'].map(name=>read.loadAsync(here(name))));
  for(const map of [sheet,skin]){
    map.colorSpace=T.SRGBColorSpace;map.flipY=false;
    map.anisotropy=mobile?1:2;
  }
  skin.wrapS=T.RepeatWrapping;
  const limit=mobile?24:34;
  const uniforms={
    skyFill:{value:new T.Color()},keyColour:{value:new T.Color()},sunVector:{value:new T.Vector3()},
    haze:{value:new T.Color()},fogRange:{value:new T.Vector2()},limit:{value:-1},seconds:{value:0},
    clipRoad:{value:new T.Vector4()}
  };
  function material(defines,texture){
    return new T.ShaderMaterial({defines,uniforms:{...uniforms,sheet:{value:texture}},
      vertexShader:defines.CARD?cardVertex:leafVertex,fragmentShader:fragment,side:T.DoubleSide});
  }
  const foliage=material({},skin),wood=material({WOOD:1},skin),billboard=material({CARD:1},sheet);
  const root=new T.Group();
  root.name='Trollvei · forest';
  const shrubs=['Laurel thicket','Sumac'].map(name=>woods.getObjectByName(name));
  const stands=[...source,...shrubs];
  const capacity=stands.reduce((s,b)=>s+b.instanceMatrix.count,0);
  function batch(geo,mat,count,name){
    const mesh=new T.InstancedMesh(geo,mat,count);
    mesh.name=name;mesh.count=0;mesh.frustumCulled=false;
    mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(count*3),3);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    root.add(mesh);
    return mesh;
  }
  const cards=batch(new T.PlaneGeometry(),billboard,capacity,'Ridge line');
  if(mobile){
    // Cast the sun-facing packed silhouette. Only the camera-facing
    // detail must be submitted as true leaf triangles on a phone.
    cards.castShadow=true;
    cards.customDepthMaterial=new T.ShaderMaterial({
      uniforms:billboard.uniforms,side:T.DoubleSide,defines:{SHADE:1},vertexShader:cardVertex,
      fragmentShader:`
        #include <packing>
        varying vec2 atlas;
        uniform sampler2D sheet;
        void main(){
          if(texture2D(sheet,atlas).a<.38)discard;
          gl_FragColor=packDepthToRGBA(gl_FragCoord.z);
        }`
    });
  }
  let uvOffset=0;
  const detailed=[];
  let disposed=false,detailStart=Infinity;
  function addTimber(bytes){
    if(disposed||!bytes)return;
    for(const tree of trees){
      const geo=geometry(T,bytes,tree,uvOffset);
      uvOffset+=tree.ranges[1][1];
      const mesh=batch(geo,[foliage,wood],260,tree.name);
      mesh.castShadow=!mobile;
      detailed.push(mesh);
    }
    lastVersion=-1;
    detailStart=performance.now();
  }
  const batches=root.children;
  for(const mesh of source)mesh.visible=false;
  scene.add(root);
  let lastX=Infinity,lastZ=Infinity,lastVersion=-1,previous=-1,sun,sky;
  const {sin,cos,hypot}=Math;
  const sizeY=[1.07,1.05,1.21,1.31,2.02],sizeX=[1.36,1.38,1.55,1.76,1.88];
  const frustum=new T.Frustum(),clip=new T.Matrix4(),sphere=new T.Sphere(),view=new T.Quaternion();
  // Let the atlas carry the forest when bandwidth is scarce. The near
  // meshes become visible over a short moving boundary at the same roots.
  timber.then(addTimber).catch(error=>{
    for(const mesh of detailed){mesh.removeFromParent();mesh.geometry.dispose();mesh.dispose()}
    detailed.length=0;
    console.warn('Keeping the eight-view forest',error);
  });
  function place(eye){
    const x=eye.position.x,z=eye.position.z;
    const version=stands.reduce((n,m)=>n+m.instanceMatrix.version+m.count,0);
    if(version===lastVersion && (lastX-x)**2+(lastZ-z)**2<1.8 && Math.abs(view.dot(eye.quaternion))>.9996)return;
    view.copy(eye.quaternion);
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse));
    lastVersion=version;lastX=x;lastZ=z;
    for(const mesh of batches)mesh.count=0;
    for(const pool of stands){
      const young=shrubs.includes(pool);
      const matrices=pool.instanceMatrix.array,colours=pool.instanceColor.array;
      for(let j=0;j<pool.count;j++){
        const at=j*16,px=matrices[at+12],py=matrices[at+13],pz=matrices[at+14];
        const angle=Math.atan2(matrices[at+8],matrices[at]);
        const width=hypot(matrices[at+8],matrices[at+10]);
        const h=matrices[at+5],dist=(px-x)**2+(pz-z)**2;
        // Keep a given tree's species across tile boundaries. The far Park
        // pools group species, but carry the original colour and transform.
        const seed=(Math.imul(Math.floor(px*16),17881)^Math.imul(Math.floor(pz*16),140051))>>>0;
        const r=(seed&65535)/65536;
        // Saplings break up the empty strip below mature crowns. Reuse
        // shrub anchors so gaps at signs and lookouts stay clear.
        if(young&&(r>.16||h<.73||dist>84**2))continue;
        const stand=sin(px*.050+pz*.022)*.52+cos(pz*.033)*.48;
        const green=colours[j*3+1]>colours[j*3]*1.1;
        const pine=young?r>.065:green||r<.46+.27*stand;
        const id=young?(pine?0:4):h<.51&&!green?4:pine?(r>.36?1:0):(r>.74?2:3);
        const tree=trees[id],v=tree.vary;
        const scaleH=young?Math.min(1.38,h)*(pine?.19:.59):h*sizeY[id];
        const scaleW=young?Math.min(width,1.35)*(pine?.43:.72):width*sizeX[id];
        const t=((seed>>>8)&255)/255;
        const gain=(v.bright[0]+t*(v.bright[1]-v.bright[0]))*(pine?1.32:.89);
        const warm=colours[j*3]-.7*colours[j*3+1];
        const red=gain*(v.tint0[0]+(v.tint1[0]-v.tint0[0])*t)*(pine?1:1.03+warm*.42);
        const lime=gain*(v.tint0[1]+(v.tint1[1]-v.tint0[1])*t)*(pine?1:1.-warm*.44);
        const blue=gain*v.tint1[2]*(pine?1:.82-warm*.39);
        const m=cards.instanceMatrix.array,q=cards.instanceColor.array,i=cards.count++;
        m[i*16]=tree.width*scaleW;m[i*16+1]=tree.height*scaleH;m[i*16+2]=tree.foot*scaleH;m[i*16+3]=id;
        m[i*16+4]=angle;m[i*16+5]=Number(young);m[i*16+12]=px;m[i*16+13]=py;m[i*16+14]=pz;
        q[i*3]=red;q[i*3+1]=lime;q[i*3+2]=blue;
        if(!detailed.length||dist>(limit+2)**2||young)continue;
        if(mobile){
          sphere.center.set(px,py+.49*tree.height*scaleH,pz);
          sphere.radius=tree.height*scaleH*.52+3.4;
          if(!frustum.intersectsSphere(sphere))continue;
        }
        const mesh=detailed[id];
        if(mesh.count>=mesh.instanceMatrix.count){m[i*16+5]=1;continue}
        const index=mesh.count++,m0=mesh.instanceMatrix.array,c=mesh.instanceColor.array;
        const u=cos(angle)*scaleW,w=sin(angle)*scaleW,offset=index*16;
        m0[offset]=u;m0[offset+2]=-w;m0[offset+5]=scaleH;
        m0[offset+8]=w;m0[offset+10]=u;
        m0[offset+12]=px;m0[offset+13]=py;m0[offset+14]=pz;
        c[index*3]=red;c[index*3+1]=lime;c[index*3+2]=blue;
      }
    }
    for(const mesh of batches)if(mesh.count){
      for(const attr of [mesh.instanceMatrix,mesh.instanceColor]){
        attr.clearUpdateRanges();attr.addUpdateRange(0,mesh.count*attr.itemSize);attr.needsUpdate=true;
      }
    }
  }
  function update(run,camera){
    if(previous!==run.light){
      previous=run.light;
      sun=scene.children.find(o=>o.isDirectionalLight&&o.castShadow);
      sky=scene.children.find(o=>o.isHemisphereLight);
    }
    if(sun){
      uniforms.sunVector.value.subVectors(sun.position,sun.target.position).normalize();
      uniforms.keyColour.value.copy(sun.color).multiplyScalar(sun.intensity*.49);
    }
    if(sky)uniforms.skyFill.value.copy(sky.color).multiplyScalar(sky.intensity*.65);
    uniforms.limit.value=-1+(limit+1)*Math.min(1,Math.max(0,(performance.now()-detailStart)/420));
    uniforms.seconds.value=run.time;
    uniforms.haze.value.copy(scene.fog.color);
    uniforms.fogRange.value.set(scene.fog.near,scene.fog.far);
    place(camera);
  }
  function mirror(view,clip){
    const mat=material({CARD:1,MIRROR:1},sheet);
    mat.uniforms.clipRoad={value:clip};
    const proxy=new T.InstancedMesh(cards.geometry,mat,0);
    proxy.frustumCulled=false;proxy.instanceMatrix=cards.instanceMatrix;proxy.instanceColor=cards.instanceColor;
    view.add(proxy);
    return {proxy,source:cards};
  }
  function dispose(){
    disposed=true;
    cards.customDepthMaterial?.dispose();
    for(const node of source)node.visible=true;
    for(const mesh of batches){mesh.geometry.dispose();mesh.dispose()}
    for(const item of [skin,sheet,wood,foliage,billboard])item.dispose();
    root.removeFromParent();
  }
  return {update,dispose,mirror};
}
