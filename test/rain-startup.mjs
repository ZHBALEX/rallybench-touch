// node --test test/rain-startup.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RainStartup } from '../src/rain/startup.ts';

const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};

test('a stalled rain shader frees resources once and cannot submit late work', async () => {
  const startup = new RainStartup(true);
  const shader = deferred();
  let destroyed = 0, installed = false, resumed, made = 0;
  startup.onCancel(() => destroyed++);
  await assert.rejects(startup.run(() => {
    resumed = startup.pipelines([
      () => shader.promise,
      async () => ++made,
      async () => ++made,
    ]).then(() => { startup.check(); installed = true; });
    return resumed;
  }, 10), /Timed out/);
  assert.equal(startup.timedOut, true);
  assert.equal(destroyed, 1);
  shader.resolve();
  await assert.rejects(resumed, /stopped/);
  startup.cancel();
  assert.equal(destroyed, 1);
  assert.equal(installed, false);
  assert.equal(made, 1);
});

test('image or module completion after cancellation cannot attach to the renderer', async () => {
  const startup = new RainStartup(true);
  const image = deferred();
  let closed = 0, attached = false;
  const pending = image.promise.then(bitmap => {
    try { startup.check(); attached = true; }
    finally { bitmap.close(); }
  });
  await assert.rejects(startup.run(() => pending, 10), /Timed out/);
  image.resolve({ close() { closed++; } });
  await assert.rejects(pending, /stopped/);
  assert.equal(closed, 1);
  assert.equal(attached, false);
});

test('a failed parallel job suppresses new pipelines and cancels its siblings', async () => {
  const startup = new RainStartup(true);
  const sibling = deferred();
  let made = 0, cleanups = 0;
  const other = sibling.promise.then(() => startup.check());
  startup.onCancel(() => cleanups++);
  await assert.rejects(startup.run(() => startup.pipelines([
    () => other, async () => { throw new Error('shader failure'); }, async () => ++made,
  ])), /shader failure/);
  sibling.resolve();
  await assert.rejects(other, /stopped/);
  assert.equal(made, 0);
  assert.equal(cleanups, 1);
  assert.equal(startup.timedOut, false);
});

test('mobile compiles two shaders at a time without changing pipeline order or quality', async () => {
  const progress = [], startup = new RainStartup(true, x => progress.push(x));
  let active = 0, peak = 0, destroyed = false;
  startup.onCancel(() => { destroyed = true; });
  const keys = Array.from({ length: 8 }, (_, k) => k);
  const out = await startup.run(() => startup.pipelines(keys.map(k => async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return k;
  })));
  startup.commit();
  assert.equal(peak, 2);
  assert.deepEqual(out, keys);
  assert.equal(progress.length, keys.length);
  assert.equal(destroyed, false);
  assert.equal(startup.timedOut, false);
});
