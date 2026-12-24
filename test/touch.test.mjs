// Run with Node 22.18+ via node --test test/touch.test.mjs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pace} from '../src/app/pace.ts';
import {touchMode, firstMip, mobileSide, phoneScreen} from '../src/core/texture-budget.ts';

test('iPad in desktop mode, touchscreen hybrid, input overrides', () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const location = {search: ''};
  const client = {userAgent: 'Macintosh', maxTouchPoints: 5};
  try {
    Object.defineProperty(globalThis, 'navigator', {value: client, configurable:true});
    globalThis.location = location;
    globalThis.matchMedia = () => ({matches: false});
    assert.equal(touchMode(), true);
    client.maxTouchPoints = 0;
    assert.equal(touchMode(), false);
    client.maxTouchPoints = 2;
    client.userAgent = 'Windows NT';
    assert.equal(touchMode(), false);
    location.search = '?touch=1';
    assert.equal(touchMode(), true);
    client.userAgent = 'Android';
    location.search = '?touch=0';
    assert.equal(touchMode(), false);
  } finally {
    if (before) Object.defineProperty(globalThis, 'navigator', before);
    else delete globalThis.navigator;
    delete globalThis.matchMedia;
    delete globalThis.location;
  }
});

test('mobile caps respect individual layers, non-square textures and unlisted lookups', () => {
  assert.equal(firstMip(4096,4096,mobileSide('cabin base')), 2);
  assert.equal(firstMip(2048,2048,mobileSide('driver prt')), 2);
  assert.equal(firstMip(4096,2048,mobileSide('exterior base',true)), 1);
  assert.equal(firstMip(4096,2048,mobileSide('exterior base',false)), 2);
  assert.equal(firstMip(1024,512,mobileSide('bark_nrm.avif')), 1);
  assert.equal(firstMip(4096,4096,mobileSide('ground light')), 0);
  assert.equal(firstMip(256,512,1024), 0);
});

test('phone profile is orientation independent', () => {
  assert.equal(phoneScreen('Android', 844, 390), true);
  assert.equal(phoneScreen('Android', 390, 844), true);
  assert.equal(phoneScreen('Macintosh', 1024, 768), false);
  assert.equal(phoneScreen('iPhone', 1024, 768), true);
});

test('frame limits respect refresh cadence, GPU back pressure and automatic mode', () => {
  for (const hz of [60, 90, 120]) {
    const p = new Pace();
    p.period = 1000 / hz;
    for (const cap of [60, 30, 0]) {
      p.frameLimit = cap;
      const count = Array.from({length: hz}, (_, i) => p.refresh((i+1)*1000/hz)).filter(Boolean).length;
      assert.equal(count, cap === 0 ? hz : hz / Math.ceil(hz / cap));
    }
    p.frameLimit = 60;
    p.every = 4;
    assert.equal(p.every,4);
    for (let i=0; i<6; i++) assert.equal(p.refresh(2000+i*1000/hz, 4),false);
  }
});
