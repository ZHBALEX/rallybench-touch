// node tools/import-park.mjs ../HikerForest
// Standalone, local-only extraction of the metric Shenandoah world and
// garage. The Touch site build needs neither HikerForest nor this tool.
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const source = process.argv[2];
if (!source) throw Error('Usage: node tools/import-park.mjs path/to/HikerForest');
const src = resolve(source,'web','src');
const dest = new URL('../public/skyline/',import.meta.url);
const local = name => import(pathToFileURL(join(src,name)).href);
const text = async name => (await readFile(join(src,name),'utf8')).replaceAll('\r\n','\n');
const { rolldown } = createRequire(import.meta.resolve('vite'))('rolldown');

// Evaluate the route selector in Node. Publishing its dependency tree would
// include the other parks' terrain, the menu and all the other activities.
const { openPark } = await local('tour-explore.mjs');
const { park } = openPark('shen','car','park');
const { whole, geography, bounds, ...details } = park;
assert.ok(whole.metric && whole.ridge && whole.code === 'shen');
assert.deepEqual(bounds,whole.bounds);
const extras = Object.fromEntries(Object.entries(geography).filter(([k])=>!(k in whole)));
const shape = `
  const whole = ${JSON.stringify(whole)};
  const {bounds,width,height}=whole;
  whole.point=([u,v])=>[bounds.left+u*width,bounds.start+v*height];
  export const park={...${JSON.stringify(details)},whole,bounds,geography:{...whole,...${JSON.stringify(extras)}}};
`;
const entry = join(src,'skyline-static-entry.mjs');
const frame = join(src,'skyline-static-frame.mjs');
const { classes, observations } = await local('tour-observations.mjs');
const { roads } = await local('tour-roads.mjs');
const { shenSpine, skylandIndex } = await local('shen-spine.mjs');
const { SPURS } = await local('shen-spurs.mjs');
const { TRACKS } = await local('shenandoah-tracks.mjs');
const { relief, minimum, maximum } = await local('shen-relief.mjs');

// Save changes of direction rather than thousands of absolute coordinates.
// Keep the source's exact cm / microdegree precision, even at switchbacks.
// JSON.parse avoids asking mobile JS engines to compile 35,000 array literals.
function unpack(sequence, scales) {
  const a = scales.map(()=>0), delta = a.slice();
  const list = JSON.parse(sequence), points = [];
  for (let i=0; i<list.length;) {
    const point = [];
    for (let j=0; j<scales.length; j++) {
      delta[j] += list[i++];
      a[j] += delta[j];
      point.push(a[j]/scales[j]);
    }
    points.push(point);
  }
  return points;
}
function pathData(points) {
  const scales = points[0].length===3 ? [100,100,100] : [1e6,1e6,10,10,10];
  const a = scales.map(()=>0), delta = a.slice(), list = [];
  for (const point of points) {
    for (let j=0; j<scales.length; j++) {
      const value = Math.round(point[j]*scales[j]), step = value-a[j];
      list.push(step-delta[j]);
      a[j] = value;
      delta[j] = step;
    }
  }
  const sequence = JSON.stringify(list);
  assert.deepEqual(unpack(sequence,scales),points,'Path loss during compression');
  return `unpack('${sequence}',${JSON.stringify(scales)})`;
}
function pathModule(name, routes) {
  const rows = routes.map(({points,...info})=>`{...${JSON.stringify(info)},points:${pathData(points)}}`);
  return `${unpack} export const ${name}=[${rows.join(',')}];`;
}

// The height raster is smooth between neighbouring rows. Store byte deltas
// and integrate them in the existing one-time decode loop.
const grid = Buffer.from(relief,'base64');
assert.equal(grid.length,681*1061);
for (let i=grid.length-1; i>=681; i--) grid[i]-=grid[i-681];
const residual = grid.toString('base64');
for (let i=681; i<grid.length; i++) grid[i]+=grid[i-681];
assert.equal(grid.toString('base64'),relief);

// Shenandoah already uses the finer ridge DEM for ground and hillshade.
// Reuse that grid and retain only the WorldCover band of the coarser survey.
const [cols,rows,low,high,,runs] = observations.shenR;
const survey = `
  import {hill} from './shen-field.mjs';
  const classes=${JSON.stringify(classes)}, r=atob('${runs}');
  const cover=new Uint8Array(${cols*rows});
  for(let i=0,n=0;i<r.length;i++){
    const byte=r.charCodeAt(i),end=n+1+(byte>>4);
    cover.fill(classes[byte&15],n,end);n=end;
  }
  const clamp=v=>Math.max(0,Math.min(1,v));
  const land=(u,v)=>cover[Math.round(clamp(u)*${cols-1})+Math.round(clamp(1-v)*${rows-1})*${cols}];
  const metres=(u,v)=>hill((u-.5)*68000,165+(v-.5)*106000);
  const data={land,metres,low:${low},high:${high},cols:${cols},rows:${rows}};
  export const survey=()=>data;
  export const landClass=(code,u,v)=>land(u,v);
`;
const bundle = await rolldown({
  cwd:src, input:entry,
  treeshake:{ moduleSideEffects:false },
  plugins:[{
    name:'skyline-only',
    resolveId(id) {
      if (id===entry) return entry;
      if (id==='./skyline-static-frame.mjs') return frame;
    },
    async load(id) {
      if (id===entry) return `
        import * as T from './three.module.mjs';
        export {T};
        export {park} from './skyline-static-frame.mjs';
        export {shenWorld} from './shen-world.mjs';
        export {createTourCar,garage} from './tour-garage.mjs';
      `;
      if (id===frame) return shape;
      if (basename(id)==='shen-spine.mjs')
        return `${unpack} export const skylandIndex=${skylandIndex},shenSpine=${pathData(shenSpine)};`;
      if (basename(id)==='shen-spurs.mjs') return pathModule('SPURS',SPURS);
      if (basename(id)==='shenandoah-tracks.mjs') return pathModule('TRACKS',TRACKS);
      if (basename(id)==='shen-relief.mjs')
        return `export const relief='${residual}',minimum=${minimum},maximum=${maximum};`;
      if (basename(id)==='shen-ground.mjs') {
        // Prepare one incoming tile per moving frame. The original 11 × 11
        // visible grid is intact even on a teleport or sudden reversal.
        const source=await text('shen-ground.mjs');
        const from=source.indexOf('  const tiles=new Map();');
        const to=source.indexOf('  const tileAt=',from);
        assert.ok(from>0 && to>from && source.includes('span=48,n=24'));
        return source.slice(0,from)+`
  const tiles=new Map(),spare=[];
  let lastX,lastS,px,ps,predX,predS,cursor=0;
  function install(u,v,visible){
    const k=u*4096+v;
    let item=tiles.get(k);
    if(!item){
      const mesh=spare.pop()??tile();
      fill(mesh,u,v);
      tiles.set(k,item={mesh,u,v});
    }
    item.mesh.visible=visible;
  }
  function roll(x,s){
    const cx=floor(x/span),cs=floor(s/span);
    const dx=x-px,ds=s-ps;
    px=x;ps=s;
    if(cx!==lastX||cs!==lastS){
      lastX=cx;lastS=cs;predX=undefined;
      for(const [k,{u,v,mesh}] of tiles)if(abs(u-cx)>r||abs(v-cs)>r){
        mesh.visible=false;spare.push(mesh);tiles.delete(k);
      }
      for(let u=cx-r;u<=cx+r;u++)for(let v=cs-r;v<=cs+r;v++)install(u,v,true);
      return;
    }
    if(dx*dx+ds*ds<.0025)return;
    const nx=clampStep(x+dx*32,cx),ns=clampStep(s+ds*32,cs);
    if(nx!==predX||ns!==predS){
      predX=nx;predS=ns;cursor=0;
      for(const [k,{u,v,mesh}] of tiles)if(!mesh.visible&&(abs(u-nx)>r||abs(v-ns)>r)){
        spare.push(mesh);tiles.delete(k);
      }
    }
    if(nx===cx&&ns===cs)return;
    while(cursor<(r*2+1)**2){
      const u=nx-r+floor(cursor/(r*2+1)),v=ns-r+cursor%(r*2+1);
      cursor++;
      if(tiles.has(u*4096+v))continue;
      install(u,v,false);
      break;
    }
  }
  function clampStep(x,here){ return min(here+1,max(here-1,floor(x/span))); }
`+source.slice(to);
      }
      if (basename(id)==='shen-field.mjs') {
        const original=await text('shen-field.mjs');
        const code=original.replace('heights[i]=raw.charCodeAt(i);',
          'heights[i]=raw.charCodeAt(i)+(i>=681?heights[i-681]:0);');
        assert.notEqual(code,original,'Check the height raster decoder.');
        return code;
      }
      if (basename(id)==='tour-survey.mjs') return survey;
      if (basename(id)==='tour-course.mjs') {
        // The array map builds the multi-park selection menu. It has no
        // side effects, and only the shared math helpers are needed here.
        const full = await text('tour-course.mjs');
        return full.replace('parks=settings.map(', 'parks=/* @__PURE__ */settings.map(');
      }
      if (basename(id)==='tour-elevation.mjs') {
        return "import {park} from './skyline-static-frame.mjs'; export const elevations={shen:park.whole};";
      }
      if (basename(id)==='tour-roads.mjs') return `export const roads={shen:${JSON.stringify(roads.shen)}};`;
      if (basename(id)==='tour-ortho.mjs') {
        // The ground-only Skyline trial has no atlas photo overlay.
        return "export const ortho={shenR:[null,0,0,1,1,true]};";
      }
      if (basename(id)==='tour-regions.mjs') {
        // Reuse the same region raster used by openPark above.
        const full = await text('tour-regions.mjs');
        const code = full.replace(/export const regions=\{[\s\S]*?\n\};/,
          "import {park} from './skyline-static-frame.mjs'; export const regions={shen:park.whole};");
        assert.notEqual(code,full,'Check the format of the region data.');
        return code;
      }
    }
  }]
});
const { output } = await bundle.generate({ format:'es', minify:true });
await bundle.close();
assert.equal(output.length,1);
const [chunk] = output;
assert.deepEqual(chunk.imports,[]);
assert.deepEqual(chunk.dynamicImports,[]);
assert.deepEqual(chunk.exports.sort(),['T','createTourCar','garage','park','shenWorld']);
assert.ok(!chunk.code.includes(src) && !chunk.code.includes(src.replaceAll('\\','/')));
const modules = Object.entries(chunk.modules).map(([id,info])=>[basename(id),info.renderedLength])
  .filter(([,length])=>length>0).sort((a,b)=>b[1]-a[1]);
if (process.argv.includes('--report')) console.table(Object.fromEntries(modules));
for (const [module] of modules) {
  assert.doesNotMatch(module,/^(?:tour-(?:app|explore|atlas|online|motion|world)|game-hub|park-(?:tracks|catalog)|skyline-(?:app|sound))\.mjs$/);
}

// Keep the asset authors and licenses with the generated files even
// when minification removes the original header comments.
const mit = (await readFile(new URL('../LICENSE',import.meta.url),'utf8')).replaceAll('\r\n','\n');
const credits = `PARK EXPLORE  /  SHENANDOAH
Skyline Drive, Virginia

This driving scene uses HikerForest's Park Explore world, garage and projected route in metres.
Source and survey notes
https://github.com/ZHBALEX/HikerForest
https://github.com/ZHBALEX/HikerForest/blob/main/docs/runner-research/SHEN-SPINE.md

The road, trails and fire roads are adapted for play. Some connections are fictional.
Do not use the simulation for navigation or to determine public vehicle access.

GEOGRAPHY

U.S. Census Bureau TIGERweb, National Park Service, USGS The National Map, 3DEP and NHD.
Mapzen Terrain Tiles, resampled, projected, smoothed and adjusted for the road surface.
https://registry.opendata.aws/terrain-tiles/
https://github.com/tilezen/joerd/blob/master/docs/attribution.md

ESA WorldCover 2021 v200, resampled to guide tree cover.
© ESA WorldCover project / Contains modified Copernicus Sentinel data (2021)
processed by ESA WorldCover consortium.
https://esa-worldcover.org/en/data-access
CC BY 4.0 https://creativecommons.org/licenses/by/4.0/

GARAGE

Ferrari 458 Italia by vicent091036, exterior extracted, rescaled, mirrored, simplified and repacked.
https://sketchfab.com/3d-models/ferrari-458-italia-57bf6cc56931426e87494f554df1dab6
Porsche 911 Turbo S by fewdd (SeKali), sampled, rescaled and refitted.
https://sketchfab.com/3d-models/porsche-911-turbo-s-68d8ef218d7e42adbd4425dc43629705
2005 Porsche Carrera GT by koyd, sampled, rescaled and refitted.
https://sketchfab.com/3d-models/2005-porsche-carrera-gt-0920bd50e34041269a6c5144eb1016e6
All three models licensed under CC BY 4.0 https://creativecommons.org/licenses/by/4.0/

SOFTWARE

Three.js https://threejs.org/
Copyright 2010-2024 Three.js Authors
Golden Line https://github.com/StarKnightt/golden-line (3b3b3eac)
Adapted noise, random generation and effects.
Copyright (c) 2026 Prasenjit (StarKnightt)
Strada https://github.com/Leonxlnx/Strada (49c6e860)
Adapted damage and coachwork sections.
Copyright (c) 2026 Leonxlnx and Strada contributors
Trollvei 84 by Matthew Abides (@matthewabides)
https://github.com/matthewthedude/rallybench
Car, Driver and suspension adapted to a local tangent plane under each wheel.
The film table was downsampled to 22 cubed. Asphalt grain, height and crack masks
were repacked for Three.js. Asset adaptations licensed under CC BY 4.0.
https://creativecommons.org/licenses/by/4.0/
Skyline Drive forest adaptation by ZHBALEX, CC BY 4.0.
Five tree meshes, eight-view canopies, bark, nine ground cover forms,
four rock meshes and their surface maps were selected and repacked
from Matthew Abides' Trollvei 84. Six ground layers were downsampled and
combined for the forest floor, with scans from Poly Haven (CC0).
https://polyhaven.com/
https://github.com/matthewthedude/rallybench/blob/main/CREDITS.md
See ../licences.txt for the original distribution's credits.
${mit.trim()}
`;
await mkdir(dest,{recursive:true});
const banner = '/*! Generated by tools/import-park.mjs. Credits and licenses also in park-credits.txt.\n'+credits+'*/\n';
await writeFile(new URL('park-credits.txt',dest),credits);
await writeFile(new URL('park.mjs',dest),banner+chunk.code.replace(/[ \t]+$/gm,''));
console.log('Skyline Drive:',modules.length,'modules,',Buffer.byteLength(chunk.code),
  'bytes,',gzipSync(chunk.code).length,'bytes gzipped, no runtime imports.');
