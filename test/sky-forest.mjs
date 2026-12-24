import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {T,park,shenWorld} from '../public/skyline/park.mjs';
import {createForest} from '../public/skyline/forest.mjs';
import {layout} from '../public/skyline/timber-layout.mjs';

test('Skyline can start and stream with only the canopy, then add real near trees',async t=>{
  const scene=new T.Scene();
  const world=shenWorld(T,scene,park);
  const cam=new T.PerspectiveCamera(47,1.7,.12,1800);
  const target=new T.Vector3();
  const run={route:{kind:'car',vehicle:'quattro'},speed:0,time:0,light:'day'};
  const {promise,resolve}=Promise.withResolvers();
  t.mock.method(globalThis,'fetch',async url=>{
    await promise;
    return new Response(await readFile(new URL(url)));
  });
  class TextureLoader {
    async loadAsync(url){
      const file=await readFile(new URL(url));
      assert.equal(file.toString('ascii',8,12),'WEBP');
      return new T.Texture();
    }
  }
  const trees=await createForest({...T,TextureLoader},scene,true);
  const group=scene.getObjectByName('Trollvei · forest');
  const trunk=scene.getObjectByName('Red oak');
  assert.equal(trunk.visible,false);
  function move(d){
    const p=world.tracks.car.pose(d,1.58);
    target.set(p.x,p.y,p.z);
    cam.position.copy(target).add(new T.Vector3(Math.sin(p.yaw)*8,2.7,Math.cos(p.yaw)*8));
    cam.lookAt(target);
    cam.updateMatrixWorld();
    run.x=p.x;run.s=-p.z;
    world.stream(cam,target,false,run);
    trees.update(run,cam);
    for(const mesh of group.children){
      assert.ok(mesh.count<=mesh.instanceMatrix.count);
      assert.ok(mesh.instanceMatrix.array.subarray(0,16*mesh.count).every(Number.isFinite));
    }
    assert.ok(group.children[0].count>0);
  }
  move(41929);
  assert.equal(group.children.length,1);
  const visibleTrees=group.children[0].count;
  resolve();
  for(let i=0;i<200&&group.children.length===1;i++)await wait(10);
  assert.equal(group.children.length,1+layout.trees.length);
  move(41929);
  assert.equal(group.children[0].count,visibleTrees);
  assert.ok(group.children.slice(1).some(mesh=>mesh.count>0));
  for(const [i,mesh] of group.children.slice(1).entries()){
    // Rowan branches are included in its crown, without a separate bark mesh.
    const tree=layout.trees[i];
    assert.equal(mesh.name,tree.name);
    assert.deepEqual(mesh.geometry.groups.map(g=>g.count),tree.ranges.map(r=>r[1]).filter(Boolean));
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  }
  move(142350);
  trees.dispose();
  assert.equal(trunk.visible,true);
  assert.equal(group.parent,null);
});
