// node --test test/route-stream.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RouteStream, routeWindow, distanceToPage } from '../src/core/route-stream.ts';

test('the lead reverses with travel and fits the two rendering pools', () => {
  assert.deepEqual(routeWindow(0, 0, 1), [0,1]);
  for (const direction of [1,-1]) for (let s=-20;s<1630;s++) {
    const near = routeWindow(s, 0, direction), fast = routeWindow(s, 70, direction);
    assert.ok(fast.length <= 7 && near.every(i => fast.includes(i)));
    for (let i=0;i<=9;i++) if (distanceToPage(s,i) < 260) assert.ok(fast.includes(i));
  }
  assert.ok(Math.max(...routeWindow(670,60,1)) > Math.max(...routeWindow(670,2,1)));
  assert.ok(Math.min(...routeWindow(720,60,-1)) < Math.min(...routeWindow(720,2,-1)));
});

const packet = new TextEncoder().encode(JSON.stringify({meta:{},arrays:{}}));
const bytes = new Uint8Array(8 + packet.length);
bytes.set(new TextEncoder().encode('VPK1'));
new DataView(bytes.buffer).setUint32(4,packet.length,true);
bytes.set(packet,8);
const tick = () => new Promise(r => setImmediate(r));
async function flush(route) {
  for(let n=0; n<100 && route.stats.active>=0; n++) await tick();
  assert.equal(route.stats.active, -1);
}

test('every detailed sector can leave and return during a 230 km/h forward and reverse run', async () => {
  const route = new RouteStream(async () => bytes), seen = new Set();
  for(const layer of ['forest','ground']) route.register(layer, i => {
    const key = layer + i;
    assert.ok(!seen.has(key));
    seen.add(key);
    return () => assert.ok(seen.delete(key));
  });
  await route.prime({});
  let t=0;
  for(const direction of [1,-1]) for(let a=0;a<=1600;a+=8) {
    const s=direction===1 ? a : 1600-a;
    route.update(s,64,t+=125); await flush(route);
    const { pages,wanted }=route.stats;
    assert.ok(pages.length<=7 && wanted.every(i=>pages.includes(i)));
    assert.equal(seen.size,2*pages.length);
  }
  assert.ok(route.stats.released>=14);
  assert.equal(route.stats.failures,0);
  route.dispose();
  assert.equal(seen.size,0);
});

test('stale downloads cannot overwrite a restart or keep a slot after shutdown',async()=>{
  let done;
  const wait = new Promise(resolve=>{done=resolve});
  const route = new RouteStream(path=>path.endsWith('-2.pack')?wait:Promise.resolve(bytes));
  const seen = [];
  route.register('ground',i=>{seen.push(i);return ()=>{};});
  await route.prime({});
  route.update(100,40,100);
  assert.equal(route.stats.active,2);
  route.update(1480,40,300);
  done(bytes);
  await flush(route);
  assert.ok(!seen.includes(2) && seen.includes(9));
  route.dispose();
  assert.deepEqual(route.stats.pages,[]);
});

test('failed uploads roll back, keep the base and allow other segments', async () => {
  const route = new RouteStream(async()=>bytes);
  const live = new Set();
  route.register('forest',i=>{live.add(i);return ()=>live.delete(i);});
  route.register('ground',i=>{if(i===2)throw Error('test upload');return ()=>{};});
  await route.prime({});
  route.update(170,60,200);
  await flush(route);
  assert.equal(route.stats.failures,1);
  assert.ok(!live.has(2) && live.has(3));
  route.dispose();
  assert.equal(live.size,0);
});
