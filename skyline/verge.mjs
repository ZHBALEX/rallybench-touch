// Cast the original Park Explore ground-cover placements as real Trollvei 84
// plants. All forms share a single shadow-receiving, double-sided material.
// See tools/skyline-verge.mjs for format, credit and regeneration.
import {forms} from './verge-forms.mjs';

const {min,max,abs,hypot,round,imul}=Math;
function geometry(T,[,lo,size,tint], [count,length,packed]){
  const buf=Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
  const data=new DataView(buf.buffer);
  const positions=new Float32Array(count*3),normals=new Float32Array(count*3);
  const rgb=new Float32Array(count*3),leaf=new Uint8Array(count*2);
  const pigment=new T.Color();
  for(let i=0;i<count;i++){
    const k=i*11,at=i*3,word=data.getUint32(k,true);
    // The source uses Z up, the Park camera looks along local -Z.
    positions[at]=lo[0]+(word&1023)*size[0]/1023;
    positions[at+1]=lo[2]+(word>>>20)*size[2]/1023;
    positions[at+2]=-lo[1]-((word>>>10)&1023)*size[1]/1023;
    let x=data.getInt8(k+4)/127,z=data.getInt8(k+5)/127;
    const y=1-abs(x)-abs(z),fold=max(0,-y);
    x+=x<0?fold:-fold;
    z+=z<0?fold:-fold;
    const unit=1/hypot(x,y,z);
    normals[at]=x*unit; normals[at+1]=y*unit; normals[at+2]=-z*unit;
    const sky=.18+.82*buf[k+9]/255;
    pigment.setRGB(buf[k+6]/255,buf[k+7]/255,buf[k+8]/255,T.SRGBColorSpace);
    rgb[at]=pigment.r*tint[0]*sky;
    rgb[at+1]=pigment.g*tint[1]*sky;
    rgb[at+2]=pigment.b*tint[2]*sky;
    leaf[i*2]=(buf[k+10]>>4)*17;
    leaf[i*2+1]=(buf[k+10]&15)*17;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(positions,3));
  g.setAttribute('normal',new T.BufferAttribute(normals,3));
  g.setAttribute('color',new T.BufferAttribute(rgb,3));
  g.setAttribute('leaf',new T.BufferAttribute(leaf,2,true));
  if(length!==count){
    const indices=new Uint16Array(length);
    for(let i=0;i<length;i++)indices[i]=data.getUint16(count*11+i*2,true);
    g.setIndex(new T.BufferAttribute(indices,1));
  }
  return g;
}

function foliage(T,wind){
  const m=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true});
  m.customProgramCacheKey=()=> 'trollvei-understory';
  m.onBeforeCompile=shader=>{
    shader.uniforms.underWind=wind;
    shader.vertexShader='uniform vec2 underWind; attribute vec2 leaf; varying float throughLeaf;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec2 base=instanceMatrix[3].xz;
        float pulse=sin(dot(base,vec2(.31,-.23))+underWind.x*1.7);
        float effect=leaf.x*leaf.x*max(0.,position.y);
        transformed.xz+=vec2(.057,-.023)*effect*pulse;
        transformed.y-=.009*effect*underWind.y;
        throughLeaf=leaf.y;
      `);
    // Broad light wrap at grazing angles and warmer transmission through
    // the reverse side. Keep Park's actual sun and shadow map.
    shader.fragmentShader='varying float throughLeaf;\n'+shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>',`
        #include <lights_lambert_pars_fragment>
        #undef RE_Direct
        #define RE_Direct vergeDirect
        void vergeDirect(const in IncidentLight beam, const in vec3 pos,
            const in vec3 n, const in vec3 eye, const in vec3 coat,
            const in LambertMaterial surface, inout ReflectedLight light){
          float angle=dot(n,beam.direction);
          float wrap=.16+max(0.,angle)*.76;
          float opposite=max(0.,-angle)*throughLeaf*(1.+max(0.,-dot(eye,beam.direction)));
          vec3 tint=vec3(wrap)+vec3(1.45,1.38,.80)*opposite;
          light.directDiffuse+=beam.color*tint*BRDF_Lambert(surface.diffuseColor);
        }
      `);
  };
  return m;
}

// Each entry is an instance budget per level, closest first. There is no
// per-clump draw. Do not spend a full detailed mesh on a windblown tuft
// behind the driver, even though it is within the current terrain ring.
const budgets={
  grass_short_c:[90,340,1250,2300],grass_tall_a:[64,235,920,1600],
  fern_a:[42,140,360],bracken_b:[80,270,490],blueberry_a:[85,300,580],
  heather_a:[380],leaves_a:[180]
};
const widths=[1.12,1.44,1.54,1.66,1.33,1.96,1.20,1.22];
const heights=[.44,1.04,.79,1.01,.68,1.93,.63,1.13];
function fillClumps(T,wind,capacity){
  const vertices=[],uv=[],index=[],normals=[],leaf=[];
  // Arch three clump silhouettes through the actual three-dimensional
  // plants. All eight species share one texture and one instanced draw.
  for(let j=0;j<3;j++){
    const a=.31+j*Math.PI*2/3,c=Math.cos(a),s=Math.sin(a);
    const base=vertices.length/3;
    for(const row of [0,1])for(const side of [-1,1]){
      const width=side*(row?.48:.37),lean=row?.14:-.05;
      vertices.push(c*width-s*lean,row?1-.09*j:-.17,s*width+c*lean);
      uv.push(side>0?.991:.009,row?.991:.009);
      normals.push(.35*c*side,.932,.35*s*side);
      leaf.push(row,.48);
    }
    index.push(base,base+1,base+2,base+2,base+1,base+3);
  }
  const g=new T.BufferGeometry();
  for(const [name,a,n] of [['position',vertices,3],['uv',uv,2],['normal',normals,3],['leaf',leaf,2]])
    g.setAttribute(name,new T.Float32BufferAttribute(a,n));
  g.setIndex(index);
  const layers=new T.InstancedBufferAttribute(new Float32Array(capacity*2),2);
  layers.setUsage(T.DynamicDrawUsage);
  g.setAttribute('layer',layers);
  const material=foliage(T,wind);
  material.vertexColors=false;
  material.alphaTest=.29;
  material.map=new T.TextureLoader().load(new URL('./verge-leaves.webp',import.meta.url).href);
  material.map.colorSpace=T.SRGBColorSpace;
  material.customProgramCacheKey=()=> 'trollvei-clumps';
  const prepare=material.onBeforeCompile;
  material.onBeforeCompile=shader=>{
    prepare(shader);
    shader.vertexShader='attribute vec2 layer;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n vMapUv=(vMapUv+layer)*vec2(.25,.5);');
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n normal=normalize(vNormal);');
  };
  const mesh=new T.InstancedMesh(g,material,capacity);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  mesh.name='Trollvei · leaf cover';mesh.receiveShadow=true;mesh.frustumCulled=false;mesh.count=0;
  return mesh;
}
function hash(x,z){
  let a=imul(round(x*32),73856093)^imul(round(z*32),19349663);
  a=imul(a^(a>>>16),0x45d9f3b);
  return ((a^(a>>>16))>>>0)/4294967296;
}
export function createVerge(T,scene,region,mobile){
  const wind={value:new T.Vector2()},material=foliage(T,wind);
  const root=new T.Group(); root.name='Skyline Drive · Trollvei understory';
  const models={},batches=[];
  const source=['Bent grass','Woodland ferns','Verge grasses','Laurel thicket','Sumac']
    .map(name=>scene.getObjectByName(name));
  if(source.some(m=>!m?.isInstancedMesh))throw Error('Missing Skyline ground-cover instances');
  const shown=source.map(m=>m.visible);
  const cards=fillClumps(T,wind,mobile?3000:6500),layers=cards.geometry.attributes.layer;
  for(const form of forms){
    const [name,,,,levels]=form;
    models[name]=levels.map((data,i)=>{
      const g=geometry(T,form,data),cap=budgets[name][i];
      const mesh=new T.InstancedMesh(g,material,cap);
      mesh.name='Trollvei · '+name+' / '+i;
      mesh.frustumCulled=false;mesh.receiveShadow=true;
      mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(cap*3),3);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceColor.setUsage(T.DynamicDrawUsage);
      mesh.count=0;root.add(mesh);batches.push(mesh);
      return mesh;
    });
  }
  const {grass_short_c:short,grass_tall_a:tall,fern_a:fern,shrub_b:bush,
    sapling_a:young,heather_a:heather,blueberry_a:berry,bracken_b:bracken,leaves_a:litter}=models;
  const species=Object.values(models);
  root.add(cards);
  scene.add(root);
  for(const m of source)m.visible=false;
  const pose=new T.Matrix4(),view=new T.Frustum(),sphere=new T.Sphere();
  const last=new T.Vector3(Infinity,Infinity,Infinity),turn=new T.Quaternion();
  const versions=source.map(()=>-1);
  const eye=new T.Vector3();
  const reach=mobile?14:22;
  // Preserve source bank, heading, aspect ratio and placement. Only adapt
  // the scale and pigmentation from the placeholder's units to metres.
  function plant(model,lod,a,k,col,j,w,h,d,dip,lum){
    if(model!==litter&&cards.count<cards.instanceMatrix.count){
      const tile=species.indexOf(model),n=cards.count++,dst=cards.instanceMatrix.array,p=n*16;
      const width=widths[tile]*w;
      const height=heights[tile]*h;
      const deep=width*d/w;
      for(let i=0;i<3;i++){
        dst[p+i]=width*a[k+i];dst[p+i+4]=height*a[k+i+4];
        dst[p+i+8]=deep*a[k+i+8];dst[p+i+12]=a[k+i+12];
      }
      dst[p+13]-=dip*.5;
      layers.setXY(n,tile%4,tile<4?1:0);
      const gain=(tile===0?.51:tile===1?.274:tile===5||tile===7?.34:.36)*lum;
      const olive=tile===0||tile===2||tile===3;
      cards.instanceColor.setXYZ(n,gain*((olive?.58:.41)+col[j]*1.48),
        gain*((olive?.42:.48)+col[j+1]*(olive?1.10:1.43)),gain*(.79+col[j+2]*2.16));
    }
    // On the original shrubs the simplified distant foliage reaches a
    // metre across. Keep the finest-level silhouette at ground level.
    if(model===bush||model===young)return;
    // Far clumps keep their full-detail cutout after the last mesh level.
    while(lod<model.length&&model[lod].count===model[lod].instanceMatrix.count)lod++;
    if(lod>=model.length)return;
    const m=model[lod],n=m.count++,b=m.instanceMatrix.array,p=n*16;
    for(let i=0;i<3;i++){
      b[p+i]=w*a[k+i];
      b[p+i+4]=h*a[k+i+4];
      b[p+i+8]=d*a[k+i+8];
      b[p+i+12]=a[k+i+12];
    }
    b[p+13]-=dip;
    // Keep some of the parent grove's green/gold progression and shelter.
    const c=m.instanceColor.array;
    c[n*3]=lum*(.68+col[j]*1.2);
    c[n*3+1]=lum*(.62+col[j+1]*1.48);
    c[n*3+2]=lum*(.69+col[j+2]*2);
  }
  const bed=new Float32Array(16),color=new Float32Array(3);
  // A mown shoulder has irregular tussocks rather than a hedge. Reuse the
  // banked road section's roots, moving small clumps across the same local
  // tangent plane in a noisy patch. No terrain queries or new draws.
  function scatter(a,k,x,z,seed,lum){
    const patch=.52+.26*Math.sin(.74*x+.36*z)+.21*Math.sin(.23*x-.47*z);
    if(patch<.1)return;
    const many=2+round(patch*4);
    for(let c=0;c<many;c++){
      const r=hash(x+c*.7,z+seed+.35),s=hash(z+c*.87,x-seed-.32);
      const u=(r-.5)*1.97,v=(s-.5)*1.08;
      for(let i=0;i<3;i++){
        bed[i]=a[k+i];bed[i+4]=a[k+i+4];bed[i+8]=a[k+i+8];
        bed[i+12]=a[k+i+12]+a[k+i]*u+a[k+i+8]*v;
      }
      const straw=Math.abs(.8-r*.43-patch*.6);
      color[0]=.45+straw*.55;
      color[1]=.46-straw*.16;
      color[2]=.061;
      const width=1.02+1.04*s;
      plant(short,short.length,bed,0,color,0,width,1.23+1.83*r*patch,.59+.29*r,-.016,lum*(1.08+straw*.61));
    }
  }
  function update(run,camera){
    wind.value.set(run.time,Number(run.downpour));
    material.color.setScalar(run.downpour?1.03:1.20);
    cards.material.color.setScalar(run.downpour?.9:1.08);
    if(eye.distanceToSquared(camera.position)<4&&abs(turn.dot(camera.quaternion))>.999&&
       (last.x-run.x)**2+(last.z+run.s)**2<4&&
       source.every((m,i)=>m.instanceMatrix.version===versions[i]))return;
    last.set(run.x,0,-run.s);
    turn.copy(camera.quaternion);eye.copy(camera.position);
    view.setFromProjectionMatrix(pose.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    cards.count=0;
    for(const mesh of batches)mesh.count=0;
    for(let group=0;group<source.length;group++){
      const src=source[group],a=src.instanceMatrix.array,col=src.instanceColor?.array;
      versions[group]=src.instanceMatrix.version;
      if(!col)continue;
      for(let i=0;i<src.count;i++){
        const k=i*16,j=i*3,x=a[k+12],z=a[k+14];
        sphere.center.set(x,a[k+13]+.35,z);
        sphere.radius=group<2?3:5;
        if(!view.intersectsSphere(sphere))continue;
        const seed=hash(x,z);
        const cam=sphere.center.distanceTo(eye),radius=hypot(x-run.x,z+run.s);
        const dist=cam*(.87+.26*seed)*(mobile?1.31:1);
        const lum=.86+.37*seed;
        if(group===0||group===1){
          const far=a[k]*a[k]+a[k+2]*a[k+2]>2.89;
          const f=radius/reach;
          const amount=far?min(1,max(0,(f-.41)*2.3),max(0,(2.18-f)*1.8)):
            min(1,max(0,(1-f)*2.7));
          if(amount<=0)continue;
          const w=1.14*amount;
          if(group===1){
            plant(fern,dist<12?0:dist<21?1:2,a,k,col,j,w,amount*1.45,w,.025,lum);
          }else{
            const type=seed>.64?tall:short;
            const lod=far?(dist<26?2:3):dist<8?0:dist<15?1:dist<26?2:3;
            plant(type,lod,a,k,col,j,w,amount*(type===tall?1.18:1.9),w,.022,lum);
          }
        }else if(group===2){
          const inner=a[k+5]<.47;
          const type=inner||seed<.46?short:tall;
          const lod=dist<10?0:dist<21?1:dist<40?2:3;
          if(inner&&cam<56&&a[k]*a[k]+a[k+2]*a[k+2]<.37)scatter(a,k,x,z,seed,lum);
          if(inner&&seed<.32)continue;
          const size=inner?.43+.62*seed:.73+.31*seed;
          plant(type,lod,a,k,col,j,size*(inner?1.18:1.29),size*(type===short?2.37:1.12),
            size*(inner?.81:1.34),inner?.033:.046,lum);
          if(inner&&cam<24&&seed<.71)plant(litter,0,a,k,col,j,1.1,1,.83,-.028,lum*.72);
        }else{
          const high=a[k+5]>.76;
          if(group===3 && high){
            plant(seed<.7?bush:young,0,a,k,col,j,1.26,1.19,1.26,.05,lum);
          }else if(group===4 && seed>.65){
          plant(heather,0,a,k,col,j,1.45,2.41,1.45,.10,lum);
          }else{
            const type=group===3?bracken:berry;
            plant(type,dist<22?0:dist<44?1:2,a,k,col,j,1.41,type===berry?2.02:1.41,1.41,.056,lum);
          }
        }
      }
    }
    if(cards.count)for(const a of [cards.instanceMatrix,cards.instanceColor,layers]){
      a.clearUpdateRanges();a.addUpdateRange(0,cards.count*a.itemSize);a.needsUpdate=true;
    }
    for(const mesh of batches)if(mesh.count){
      for(const a of [mesh.instanceMatrix,mesh.instanceColor]){
        a.clearUpdateRanges();a.addUpdateRange(0,mesh.count*a.itemSize);a.needsUpdate=true;
      }
    }
  }
  function dispose(){
    root.removeFromParent();material.dispose();
    cards.material.map.dispose();cards.dispose();cards.geometry.dispose();cards.material.dispose();
    for(const m of batches){m.geometry.dispose();m.dispose()}
    source.forEach((m,i)=>m.visible=shown[i]);
  }
  return {update,dispose};
}
