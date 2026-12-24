// node test/sky-physics.mjs [--sync]
// --sync refreshes only the standalone solver for the static Skyline page.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--sync')) {
  // Vite already provides Rolldown. Compile just the solver exports
  // directly, without loading the game, WebGPU, audio or any stage assets.
  const { rolldown } = createRequire(import.meta.resolve('vite'))('rolldown');
  const root = new URL('../', import.meta.url);
  const dir = new URL('public/skyline/', root);
  const entry = fileURLToPath(new URL('src/physics/sky-core.ts', root));
  const license = await readFile(new URL('LICENSE', root), 'utf8');
  const bundle = await rolldown({
    input: entry,
    cwd: fileURLToPath(root),
    plugins: [{
      name: 'skyline-solver',
      resolveId(id) { if (id === entry) return entry; },
      load(id) {
        if (id === entry) return [
          "export { Car } from './car.ts';",
          "export { Driver, newInput } from './driver.ts';",
          "export { DT, CAR } from './params.ts';"
        ].join('\n');
      }
    }]
  });
  try {
    const { output } = await bundle.generate({ format:'es', minify:true });
    assert.equal(output.length, 1);
    assert.deepEqual(output[0].imports, []);
    const banner = '/* Generated from src/physics by node test/sky-physics.mjs --sync\n' + license.trim().replaceAll('\r\n','\n') + '\n*/\n';
    await mkdir(dir, { recursive:true });
    await writeFile(new URL('physics-core.mjs', dir), banner + output[0].code);
  } finally {
    await bundle.close();
  }
}

const { SkylineDrive } = await import('../public/skyline/physics.mjs');
const go = { throttle:1 }, brake = { brake:1 };
const flat = () => ({ y:100, surface:'road' });
function drive(car, seconds, input=go, wet=0, fps=60) {
  for (let i=0; i<seconds*fps; ++i) car.update(1/fps,input,wet);
  return car;
}
function stop(wet) {
  const car = new SkylineDrive(flat).reset(0,0,0,30);
  drive(car,.5,brake,wet);
  const [fl,fr,rl,rr] = car.wheels;
  assert.ok(fl.load+fr.load > rl.load+rr.load && car.pitch < -.01);
  for (let i=0; i<300 && car.speed>.5; ++i) car.update(1/60,brake,wet);
  assert.ok(car.speed<=.5);
  return car.s;
}
const dry = stop(0), wet = stop(1);
assert.ok(dry>38 && dry<53 && wet>dry*1.1 && wet<70);
function accelerate(fps,surface='road') {
  let probes = 0;
  const car = new SkylineDrive(() => { ++probes; return { y:0, surface }; }).reset(0,0);
  drive(car,6,go,1,fps);
  assert.equal(probes,4+6*60*4);
  assert.ok(Math.abs(car.x)<.01 && car.wheelSpin>50);
  return car;
}
const road = accelerate(60);
assert.equal(road.gear,6);
assert.equal(road.s,accelerate(30).s);
assert.equal(road.s,accelerate(120).s);
assert.ok(road.speed>accelerate(60,'grass').speed);
const turn = steer => drive(new SkylineDrive(flat).reset(0,0,0,20),1,{steer,analog:true,throttle:.4},1);
const left = turn(-1), right = turn(1);
assert.ok(right.x>1 && left.x<-1 && Math.abs(right.x+left.x)<.001);
assert.ok(right.roll>.03 && right.slip<-.05 && right.heading<0);
const hill = new SkylineDrive((x,s) => ({y:s*.08,surface:'road'})).reset(0,0);
drive(hill,4,{});
assert.ok(Math.abs(hill.s)<.01 && hill.pitch>.07);
assert.ok(drive(hill,6,go,1).speed<road.speed);
drive(road.reset(0,0),2,brake);
assert.ok(road.gear===-1 && road.velocity<-3);
road.reset(0,0);
assert.equal(road.wheelSpin,0);
assert.ok(Math.abs(road.wheels[0].y-1.23)<.001 && road.gear===1);
assert.ok(road.update(60,go).car.t<.101);
console.log('Skyline physics OK. 108 km/h → <1.8 km/h, dry/wet metres:',dry.toFixed(2),wet.toFixed(2));

// Exercise the same adapter, streamed GIS terrain and vehicle rig that
// the static page loads. No browser or WebGPU is needed for this check.
const {T,park,shenWorld,createTourCar} = await import('../public/skyline/park.mjs');
assert.ok(park.whole.metric && park.whole.ridge);
assert.deepEqual(park.whole.point([.5,.5]),[0,165]);
const scene = new T.Scene(), region = shenWorld(T,scene,park);
const spine = region.tracks.car;
assert.ok(spine.length>168000 && spine.length<170000);
const pose = spine.pose(region.skyland,1.6);
const car = new SkylineDrive(region.terrain).reset(pose.x,-pose.z,pose.yaw);
const camera = new T.PerspectiveCamera(60,16/9,.1,600);
const target = new T.Vector3();
const model = createTourCar(T,'quattro');
const run = { route:{kind:'car',vehicle:model.vehicle}, downpour:true };
region.lighting.setLight('rain');
let offset = 0;
for (let frame=0; frame<600; frame++) {
  const yaw = car.heading;
  car.update(1/60,go,1);
  assert.ok(Math.abs(car.heading-yaw)<.05, 'camera discontinuity crossing south');
  const near = region.terrain.roadAt(car.x,car.s);
  offset = Math.max(offset,Math.abs(near.offset));
  assert.ok(Math.abs(car.y-near.y)<.03);
  if (frame%30) continue;
  target.set(car.x,car.y,-car.s);
  camera.position.copy(target).y+=4;
  Object.assign(run,{x:car.x,s:car.s,heading:car.heading,speed:car.speed,velocity:car.velocity,time:frame/60});
  region.stream(camera,target,false,run,target);
  region.lighting.update(camera,target,'chase',1,run.time,target);
  model.update({speed:car.velocity,wet:true,depth:0,tyres:car.tyres,light:'rain',dt:1/60});
  car.applySuspension(model);
  assert.equal(car.rig.hubs.length,4);
  assert.equal(car.rig.hubs[0].rotation.y,-car.wheels[0].steer);
  assert.ok(Math.abs(car.rig.hubs[0].position.y-car.rig.rest[0]-car.wheels[0].heave)<1e-6);
}
assert.ok(car.speed>35 && offset<2);
console.log('Skyland, 10s full throttle in rain:', (3.6*car.speed).toFixed(1),
  'km/h, max centreline offset',offset.toFixed(2),'m.');
model.dispose();
region.dispose();
