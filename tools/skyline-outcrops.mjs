// node tools/skyline-outcrops.mjs
// Select complete indexed LODs from Matthew Abides' Trollvei 84, CC BY 4.0.
// https://github.com/matthewthedude/rallybench  See CREDITS.md for rock scans.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {parsePack} from '../src/core/pack.ts';

const dest = new URL('../public/skyline/',import.meta.url);
const source = file=>new URL('../public/assets/veg/'+file,import.meta.url);
await mkdir(dest,{recursive:true});
const pack=parsePack(await readFile(source('veg.pack')));
const [vb,ib]=await Promise.all([pack.get('vb'),pack.get('ib')]);
assert.equal(pack.entry('vb').stride,20);
const rock=pack.meta.bark.findIndex(x=>x.name==='rock');
const moss=pack.meta.bark.findIndex(x=>x.name==='moss');
assert.equal(pack.meta.barkSecond[rock],moss);

// Keep packed octahedral normals, UV seams, moss weights, AO and tint.
// Indices refer only to vertices in this LOD. There are no runtime pack requests.
function extract(name,lod){
  const variant=pack.meta.variants[name];
  const level=variant.lods[lod];
  assert.equal(level.parts.length,1);
  const p=level.parts[0];
  assert.equal(p.tex,rock);
  assert.equal(p.tex2,moss);
  const indices=Buffer.alloc(p.count*2), remap=new Map();
  for(let i=0;i<p.count;i++){
    const k=ib[p.first+i];
    assert.ok(k*20+20<=vb.byteLength);
    if(!remap.has(k))remap.set(k,remap.size);
    indices.writeUInt16LE(remap.get(k),i*2);
  }
  const vertices=Buffer.alloc(remap.size*20);
  for(const [k,id] of remap)vertices.set(vb.subarray(k*20,k*20+20),id*20);
  return {name,lod,size:variant.size,lo:variant.lo,top:p.zhi,
    vertices:vertices.toString('base64'),indices:indices.toString('base64')};
}
const rocks=[extract('stone_c',3),extract('boulder_a',2),extract('boulder_c',2),extract('boulder_e',2)];
const ratio=pack.meta.bark[rock].uvTile/pack.meta.bark[moss].uvTile;
const output='// Trollvei 84 rock meshes by Matthew Abides (CC BY 4.0), selected by tools/skyline-outcrops.mjs\n'
  +'export const mossRatio='+ratio+', rocks='+JSON.stringify(rocks,null,2)+';\n';
await writeFile(new URL('outcrops-data.mjs',dest),output);
let bytes=Buffer.byteLength(output);
async function atlas(name,slices){
  const {data,info}=await sharp(await readFile(source(name))).raw().toBuffer({resolveWithObject:true});
  const edge=info.width;
  assert.equal(info.height,edge*pack.meta.bark.length);
  for(const [layer,size,quality,stem] of slices){
    const raw=data.subarray(layer*edge*edge*info.channels,(layer+1)*edge*edge*info.channels);
    const file=await sharp(raw,{raw:{width:edge,height:edge,channels:info.channels}})
      .removeAlpha().resize(size,size).webp({quality,effort:5,smartSubsample:true}).toBuffer();
    await writeFile(new URL('outcrops-'+stem+'.webp',dest),file);
    bytes+=file.byteLength;
  }
}
await atlas('bark_base.avif',[[rock,384,86,'rock'],[moss,224,81,'moss']]);
await atlas('bark_nrm.avif',[[rock,320,92,'normal']]);
console.log('Trollvei outcrops:',bytes,'bytes,',rocks.map(r=>r.name+' LOD '+r.lod).join(', '));
