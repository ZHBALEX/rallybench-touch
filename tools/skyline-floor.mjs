/**
 * Repack the supplied Trollvei 84 land scans for the scenery on Skyline Drive.
 * Original stage by Matthew Abides, CC BY 4.0, see CREDITS.md and licence.
 * Scan names and encodings follow pipeline/road/textures.py. No fetches.
 * Run from the project root with node tools/skyline-floor.mjs.
 */
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';

const stage=new URL('../public/assets/stage/',import.meta.url);
const output=new URL('../public/skyline/',import.meta.url);
const layout=JSON.parse(await readFile(new URL('tex.json',stage)));
const size=1024,area=size*size;
const unit=x=>Math.max(0,Math.min(1,x));
const byte=x=>Math.round(unit(x)*255);
const mix=(a,b,t)=>a+(b-a)*t;
const layers=['litter','moss','turf','mud','gravel','needles'];
async function input(name,n){
  const {file,size:dimensions,layers:count,tiles}=layout[name];
  const {data,info}=await sharp(await readFile(new URL(file,stage))).raw().toBuffer({resolveWithObject:true});
  assert.deepEqual(dimensions,[size,size]);
  assert.deepEqual([info.width,info.height,info.channels],[size,size*count,n]);
  if(name!=='noise')assert.deepEqual(tiles.slice(0,6).map(t=>t[0]),layers);
  return data;
}
const colour=await input('tile_c',4);
const relief=await input('tile_n',3);
const noise=await input('noise',4);
const rgb=Buffer.alloc(area*3),shape=Buffer.alloc(area*3);
const albedo=[],slopes=[];
const image=pixels=>sharp(pixels,{raw:{width:size,height:size,channels:3}});
for(let i=0;i<4;++i){
  for(let k=0;k<area;k++){
    const id=i*area+k;
    // Fold rank-selected needles into the turf and moss, and sparse loose
    // gravel into the clay. This removes four extra image fetches at runtime.
    const spare=(i===3?4:5)*area+k;
    const threshold=[.05,.16,.23,.24][i];
    const density=unit((threshold-colour[4*spare+3]/255)*24+.5);
    const h=relief[id*3+2]/255;
    const occlusion=1+.48*(h-(i===1?.65:.47));
    for(let c=0;c<3;c++){
      const stone=colour[4*spare+c]/255;
      rgb[3*k+c]=byte(mix(colour[4*id+c]/255*occlusion,stone,density));
      shape[3*k+c]=byte(mix(relief[3*id+c]/255,relief[3*spare+c]/255+(c===2?.41:0),density));
    }
  }
  // Repeat the rim before mip generation. The shader supplies explicit
  // gradients across fract(), and fades the scan before the rim runs out.
  async function tile(buffer,side){
    const edge=side/16;
    return image(buffer).resize(side-2*edge,side-2*edge)
      .extend({top:edge,bottom:edge,left:edge,right:edge,extendWith:'repeat'})
      .raw().toBuffer();
  }
  albedo.push(await tile(rgb,512));slopes.push(await tile(shape,288));
}
async function atlas(tiles,side,name,quality){
  const data=Buffer.alloc(12*side*side);
  tiles.forEach((t,i)=>{
    assert.equal(t.length,3*side*side);
    for(let y=0;y<side;++y){
      t.copy(data,(2*(y+(i>>1)*side)+(i&1))*side*3,y*side*3,(y+1)*side*3);
    }
  });
  const encoded=await sharp(data,{raw:{width:2*side,height:2*side,channels:3}})
    .webp({quality,effort:5,smartSubsample:true}).toBuffer();
  await writeFile(new URL('floor-'+name+'.webp',output),encoded);
  console.log(name,encoded.length);
}
await atlas(albedo,512,'colour',74);
await atlas(slopes,288,'slopes',77);

// 10 m fine coverage and 75 m coarse variation. Keep the two signals in
// different channels so the shader can sample them at their authored scales.
for(let k=0;k<area;k++){
  const f=4*(k+area*2),b=4*(k+area*3);
  rgb[3*k]=byte(.5+2.4*(noise[f]/255-.5));
  rgb[3*k+1]=byte(.5+2.2*(noise[f+3]/255-.5));
  rgb[3*k+2]=byte(.5+2.1*(noise[b+1]/255-.5));
}
const masks=await image(rgb).resize(256,256).jpeg({quality:86,chromaSubsampling:'4:4:4'}).toBuffer();
await writeFile(new URL('floor-masks.jpg',output),masks);
console.log('mask',masks.length);
