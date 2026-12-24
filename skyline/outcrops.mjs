// Four Trollvei 84 stone meshes and the two original scan layers. The park
// still owns the geology placements, solid footprints and streaming window.
import {rocks,mossRatio} from './outcrops-data.mjs';

const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const fract=x=>x-Math.floor(x);
const clamp=x=>Math.max(0,Math.min(x,1));
function shape(T,rock){
  const {lo,size,top}=rock;
  const g=new T.BufferGeometry(),v=bytes(rock.vertices),n=v.length/20;
  const data=new DataView(v.buffer),normal=new T.Vector3(),color=new T.Color();
  const pos=new Float32Array(3*n),norm=new Float32Array(3*n),uv=new Float32Array(2*n);
  const tint=new Float32Array(3*n),moss=new Float32Array(n);
  const f16=k=>T.DataUtils.fromHalfFloat(data.getUint16(k,true));
  for(let i=0;i<n;i++){
    const k=20*i;
    const x=data.getUint16(k,true)/65535*2-1;
    const z=1-data.getUint16(k+2,true)/65535*2;
    const y=(lo[2]+size[2]*data.getUint16(k+4,true)/65535)/top;
    // In the film the buried base ends just below level ground. Extend
    // the same lower ring into the steep banks without moving the crown.
    const base=clamp((.31-y)*2.73);
    const support=1+base*clamp(.91-Math.hypot(x,z))*.94;
    pos.set([x*support,y-1.2*base*base,z*support],i*3);
    let u=data.getInt8(k+8)/127,w=data.getInt8(k+9)/127;
    const h=1-Math.abs(u)-Math.abs(w);
    u+=Math.sign(u)*Math.min(0,h);
    w+=Math.sign(w)*Math.min(0,h);
    normal.set(u*size[0]*.5,h*top,-w*size[1]*.5).normalize().toArray(norm,i*3);
    color.setRGB(v[k+12]/255,v[k+13]/255,v[k+14]/255,T.SRGBColorSpace)
      .multiplyScalar((v[k+10]/255)*2*(.50+.50*clamp((y+.06)*1.97))).toArray(tint,i*3);
    moss[i]=(v[k+11]>>3)/31;
    uv.set([2*f16(k+16)/size[0],2*f16(k+18)/size[0]],i*2);
  }
  g.setAttribute('position',new T.BufferAttribute(pos,3));
  g.setAttribute('normal',new T.BufferAttribute(norm,3));
  g.setAttribute('color',new T.BufferAttribute(tint,3));
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  g.setAttribute('mossWeight',new T.BufferAttribute(moss,1));
  g.setIndex(new T.BufferAttribute(new Uint16Array(bytes(rock.indices).buffer),1));
  return g;
}

function stoneSurface(T){
  // Start on the atlas averages, then replace each layer independently.
  // An interrupted texture transfer leaves a shaded surface in place.
  const loader=new T.TextureLoader(),maps=[];
  let disposed=false;
  function layer(name,rgb,linear=false){
    const tex=new T.DataTexture(new Uint8Array([...rgb,255]),1,1);
    if(!linear)tex.colorSpace=T.SRGBColorSpace;
    tex.needsUpdate=true;
    maps.push(tex);
    const url=new URL('./outcrops-'+name+'.webp',import.meta.url);
    const full=loader.load(url.href,()=>{
      if(disposed)return;
      if(name==='rock')mat.map=full;
      else if(name==='normal')mat.normalMap=full;
      else cover.value=full;
    });
    full.colorSpace=tex.colorSpace;
    full.wrapS=full.wrapT=T.RepeatWrapping;
    full.flipY=false;
    maps.push(full);
    return tex;
  }
  const cover={value:layer('moss',[81,91,35])};
  const mat=new T.MeshStandardMaterial({
    map:layer('rock',[89,88,76]),normalMap:layer('normal',[128,128,255],true),
    vertexColors:true,roughness:.86,normalScale:new T.Vector2(1.35,1.35)
  });
  mat.name='Trollvei · mossy rock';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.coverMap=cover;
    const varyings='varying float stoneMoss; varying vec3 beds;\n';
    shader.vertexShader='attribute float mossWeight; '+varyings+shader.vertexShader
      .replace('#include <uv_vertex>',`#include <uv_vertex>
        float footprint=length(instanceMatrix[0].xyz);
        vec2 jitter=fract(instanceMatrix[3].xz*vec2(.1243,.3172));
        vec3 cut=(instanceMatrix*vec4(position,0.)).xyz;
        beds=vec3(vec2(.58*cut.x+.46*cut.z,.77*cut.y+.07*cut.z)+jitter,
          smoothstep(.88,2.5,length(instanceMatrix[1].xyz)/footprint));
        vMapUv=uv*footprint+jitter;
        vNormalMapUv=vMapUv;
        stoneMoss=mossWeight;`);
    shader.fragmentShader='uniform sampler2D coverMap; '+varyings+shader.fragmentShader
      .replace('#include <map_fragment>',`
        vec3 rock=texture2D(map,vMapUv).rgb;
        vec3 bryophyte=texture2D(coverMap,vMapUv*${mossRatio.toFixed(4)}).rgb;
        // A second world-scale projection keeps the exposed bedding and
        // moss edges sharp on columns stretched up a road cut.
        if(beds.z>.01)rock=mix(rock,texture2D(map,beds.xy).rgb,beds.z*.64);
        float growth=smoothstep(.03,.97,stoneMoss+(bryophyte.g-.115)*1.18);
        diffuseColor.rgb*=mix(rock,bryophyte,growth*.88);
        // Keep the car visible if a wide chase camera crosses a ridge.
        if(vViewPosition.z<6.0){
          float mask=(1.0-smoothstep(1.8,6.0,vViewPosition.z))*
            (1.0-smoothstep(.72,1.68,length(vViewPosition.xy)));
          if(mask>fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))) discard;
        }`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.91,growth);`);
  };
  mat.addEventListener('dispose',()=>{disposed=true;for(const m of maps)m.dispose()});
  return mat;
}

export function createOutcrops(T,scene,region,mobile){
  const group=scene.getObjectByName('Shenandoah · ridge woods');
  const slab=group?.getObjectByName('Rock outcrop');
  if(!slab?.isInstancedMesh)throw Error('Skyline rock placement source missing');
  const visible=slab.visible,mat=stoneSurface(T),capacity=slab.instanceMatrix.count;
  const batches=rocks.map((data,i)=>{
    const obj=new T.InstancedMesh(shape(T,data),mat,capacity+(i===0?256:0));
    obj.name='Trollvei · '+data.name;
    obj.frustumCulled=false;
    obj.castShadow=i>=1;obj.receiveShadow=true;
    obj.count=0;
    obj.instanceMatrix.setUsage(T.DynamicDrawUsage);
    obj.instanceColor=new T.InstancedBufferAttribute(new Float32Array(obj.instanceMatrix.count*3),3)
      .setUsage(T.DynamicDrawUsage);
    group.add(obj);
    return obj;
  });
  slab.visible=false;
  const scratch=new T.Object3D(),tint=new T.Color();
  const line=region.tracks.car;
  const shoulder=new Map();
  // Use the *rendered* bank, not the finer analytical height function.
  // The 2 m ground triangles can be appreciably lower at a convex crest.
  const floor=scene.getObjectByName('Blue Ridge terrain'),patches=new Map();
  function readTiles(){
    patches.clear();
    for(const tile of floor.children){
      const a=tile.geometry?.attributes.position.array;
      if(tile.visible&&a?.length===25*25*3)patches.set(a[0]/48*4096-a[2]/48,a);
    }
  }
  function grade(x,z,fallback){
    const u=Math.floor(x/48),v=Math.floor(-z/48),a=patches.get(u*4096+v);
    if(!a)return fallback;
    const i=(x-48*u)/2,j=(-z-48*v)/2,p=Math.floor(i),q=Math.floor(j);
    const m=i-p,n=j-q,k=3*(p+25*q)+1;
    return m+n<1?a[k]*(1-m-n)+a[k+3]*m+a[k+75]*n:
      a[k+78]*(m+n-1)+a[k+3]*(1-n)+a[k+75]*(1-m);
  }
  // Tiny loose chips near the edge are purely visual. Cache short strips
  // in route coordinates so reversing and approaching a bend agree.
  function chips(index){
    const rows=[];
    let seed=Math.imul(index,1291771)^48263;
    const rand=()=>((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296;
    for(const side of [-1,1]){
      if(rand()<.31)continue;
      const d=(index+rand())*8;
      const edge=line.pose(d,side);
      if(edge.open>.25||edge.edge>4)continue;
      const dist=edge.edge+.34+.75*rand();
      for(let i=0;i<(mobile?6:9);i++){
        const w=.043+.20*rand()**3;
        const p=line.pose(d+(rand()-.5)*3.7,side*Math.max(edge.edge+w+.12,dist+rand()-.5));
        const ground=region.terrain(p.x,-p.z);
        if(ground.sheltered||ground.surface!=='grass')continue;
        scratch.position.set(p.x,grade(p.x,p.z,ground.y)-.006,p.z);
        scratch.rotation.set(p.pitch,p.yaw+.7*rand(),.12*rand(),'YXZ');
        scratch.scale.set(w,w*(.35+.5*rand()),w*(.72+.55*rand()));
        scratch.updateMatrix();
        rows.push({matrix:scratch.matrix.clone(),shade:.55+.47*rand()});
      }
    }
    return rows;
  }
  function scatter(x,s){
    const near=line.nearest(x,s);
    if(!near||Math.abs(near.offset)>14)return;
    const at=Math.floor(near.d/8),reach=mobile?5:6;
    for(const k of shoulder.keys())if(Math.abs(k-at)>reach)shoulder.delete(k);
    const batch=batches[0];
    for(let k=Math.max(0,at-reach);k<=at+reach&&k*8<line.length;k++){
      if(!shoulder.has(k))shoulder.set(k,chips(k));
      for(const row of shoulder.get(k)){
        batch.setMatrixAt(batch.count,row.matrix);
        batch.setColorAt(batch.count++,tint.setScalar(row.shade));
      }
    }
  }
  let version=-1,count=-1,wet;
  function update(run,camera){
    if(wet!==!!run.downpour){
      wet=!!run.downpour;
      mat.roughness=wet?.55:.85;
      mat.color.setRGB(wet?.85:1.08,wet?.86:1.08,wet?.90:1.10);
    }
    if(version===slab.instanceMatrix.version&&count===slab.count)return;
    version=slab.instanceMatrix.version;count=slab.count;
    for(const batch of batches)batch.count=0;
    readTiles();
    const m=slab.instanceMatrix.array,c=slab.instanceColor.array;
    for(let i=0;i<count;i++){
      const k=i*16;
      const h=Math.hypot(m[k+4],m[k+5],m[k+6]);
      const pick=fract(m[k+12]*.31457+m[k+14]*.87121);
      const batch=batches[h<.16?0:h<.33?1:pick<.5?2:3],j=batch.count++;
      const dst=batch.instanceMatrix.array,t=j*16;
      for(let b=0;b<16;b++)dst[t+b]=m[k+b];
      // Flat talus in the Park data can be several metres wide and only
      // 10 cm tall. Bury the underside so it meets the downhill bank, but
      // leave its crest at the same height as the terrain contact model.
      const w2=m[k]*m[k]+m[k+2]*m[k+2],d2=m[k+8]*m[k+8]+m[k+10]*m[k+10];
      const x=m[k+12],z=m[k+14],y=grade(x,z,m[k+13]);
      const spread=Math.sqrt(Math.max(w2,d2));
      const slope=clamp(1.18-h/Math.max(.001,spread));
      // Tilt horizontal bedding to the sampled bank. Leave upright cliffs
      // vertical, and never alter a gameplay obstacle or its footprint.
      dst[t+13]=y;
      if(slope>.02){
        for(let b=0;b<=8;b+=8){
          const dx=m[k+b],dz=m[k+b+2];
          const rise=(grade(x+dx,z+dz,y)-grade(x-dx,z-dz,y))*.5;
          dst[t+b+1]+=slope*(rise-dst[t+b+1]);
        }
      }
      const embed=Math.max(0,spread*.43-h*.7);
      if(embed>0&&h>.0001){
        for(let b=4;b<=6;b++){
          const delta=m[k+b]*embed/h;
          dst[t+b]+=delta;dst[t+b+8]-=delta*.90;
        }
      }
      // The park colours encode local quartzite versus greenstone, not
      // absolute albedo. Retain some hue variation without tinting twice.
      tint.fromArray(c,3*i).multiplyScalar(.46).addScalar(.8+.12*pick);
      batch.setColorAt(j,tint);
    }
    scatter(run.x,run.s);
    for(const b of batches)if(b.count)for(const attr of [b.instanceMatrix,b.instanceColor]){
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,b.count*attr.itemSize);
      attr.needsUpdate=true;
    }
  }
  function dispose(){
    slab.visible=visible;
    shoulder.clear();patches.clear();
    for(const b of batches){b.removeFromParent();b.dispose();b.geometry.dispose()}
    mat.dispose();
  }
  return {update,dispose};
}
