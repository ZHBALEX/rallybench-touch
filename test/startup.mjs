// node --test test/startup.mjs after the production build.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../dist/assets/', import.meta.url);
const read = file => readFileSync(new URL(file, root));
const plan = JSON.parse(read('boot.json')), legacy = JSON.parse(read('manifest.json'));
const names = q => Object.keys(q.members ?? { [q.name ?? q.path]: true });
const late = /^car\/(hurt\.|scratch\.|under[_.])/;
const original = new Set(legacy.files.map(q => q.path).filter(p => !/^ui\/|^car\/ground_ao|^veg\/veg-mobile/.test(p)));

for (const mode of ['desktop', 'mobile']) test(mode + ' resolves each render path to exactly one verified payload', () => {
  const mobile = mode === 'mobile', seen = new Set();
  for (const q of plan[mode]) {
    const data = q.parts ? Buffer.concat(Array.from({length:q.parts}, (_,i) => read(q.path + '.' + i))) : read(q.path);
    assert.equal(q.bytes, data.length);
    assert.equal(createHash('sha256').update(data).digest('hex').slice(0,12), q.hash, q.path);
    let end = 0;
    for (const name of names(q)) {
      assert.ok(!seen.has(name), name);
      seen.add(name);
      const file = mobile && name === 'veg/veg.pack' ? 'veg/veg-mobile.pack'
        : mobile && existsSync(new URL('mobile/' + name, root)) ? 'mobile/' + name
        : existsSync(new URL('shared/' + name, root)) ? 'shared/' + name : name;
      if (q.members) {
        const [offset, length] = q.members[name];
        assert.equal(offset, end);
        end += length;
        assert.ok(data.subarray(offset, end).equals(read(file)), file);
      } else assert.equal(q.path, file);
    }
    if (q.members) assert.equal(end, data.length);
  }
  assert.deepEqual(seen, original);
});

test('mobile loader shares material bytes and cabin data, limits concurrency and defers damage', async t => {
  const host = 'https://example.test/';
  const original = { fetch: globalThis.fetch, location: globalThis.location };
  t.after(() => Object.assign(globalThis, original));
  globalThis.location = new URL(host + '?touch=1');
  let active = 0, peak = 0;
  const requests = new Map();
  globalThis.fetch = async url => {
    const path = new URL(url, host).pathname.slice('/assets/'.length);
    requests.set(path, (requests.get(path) ?? 0) + 1);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return new Response(read(path));
  };
  const { Files } = await import('../src/app/files.ts');
  const loader = new Files(), progress = [];
  loader.onProgress = value => progress.push(value);
  await loader.init(false);
  const targets = plan.mobile.filter(q => !late.test(names(q)[0]) && !q.path.startsWith('audio/'));
  await Promise.all(targets.flatMap(names).reverse().map(async name => {
    const data = await loader.bytes(name);
    assert.ok(data.byteLength, name);
  }));
  const cabin = await loader.bytes('car/cabin.pack');
  assert.ok(Buffer.from(cabin).equals(read('car/cabin.pack')));
  assert.equal(loader.network, loader.total);
  assert.equal(progress.at(-1), 1);
  assert.equal(requests.size, targets.length + 1);
  assert.ok(peak > 1 && peak <= 4);
  assert.ok(loader.total < 110e6);
  assert.ok(!requests.has('car/hurt.pack') && !requests.has('audio/audio.pack'));
  assert.ok(!requests.has('veg/veg.pack.0') && requests.has('veg/veg-mobile.pack'));
  loader.release();
  await loader.bytes('car/hurt.pack');
  assert.equal(requests.get('car/hurt.pack'), 1);
  assert.ok([...requests.values()].every(n => n === 1));
});

test('streamed start fetches two sectors and no full-stage alternatives', async t => {
  const original = { fetch: globalThis.fetch, location: globalThis.location };
  t.after(() => Object.assign(globalThis, original));
  globalThis.location = new URL('https://example.test/?touch=1');
  const paths = new Set();
  globalThis.fetch = async url => {
    const path = new URL(url, location.href).pathname.slice('/assets/'.length);
    paths.add(path);
    return new Response(read(path));
  };
  const { Files } = await import('../src/app/files.ts');
  const loader = new Files();
  await loader.init(true, 0);
  assert.equal(plan.stream.length, 22);
  const always = plan.mobile.filter(q => !late.test(names(q)[0]) && !/^stage\/(scatter|road|land)\.pack$/.test(names(q)[0]));
  const start = plan.stream.filter(q => /-(base|0|1)\.pack$/.test(q.path));
  assert.equal(start.length, 6);
  await Promise.all([...always, ...start].flatMap(names).map(path => loader.bytes(path)));
  assert.equal(loader.network, loader.total);
  assert.ok(loader.total < 91e6);
  assert.deepEqual(paths, new Set(['boot.json', ...[...always,...start].map(q=>q.path)]));
  loader.release();
  const initial = loader.total;
  for (const q of plan.stream) {
    if (start.includes(q)) continue;
    const bytes = await loader.bytes(q.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0,12), q.hash);
  }
  assert.equal(loader.total, initial);
  assert.ok(loader.network > initial);
  loader.route.dispose();
});
