import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameFence } from '../src/app/frame-fence.ts';
import { activate } from '../src/ui/activate.ts';

test('probe a stalled GPU without submitting another picture or releasing live work', async () => {
  const pending = [], queue = { onSubmittedWorkDone: () => new Promise(resolve => pending.push(resolve)) };
  const fence = new FrameFence();
  fence.sent(queue); fence.sent(queue);
  const now = performance.now();
  assert.equal(fence.stalled(queue, now + 100), false);
  assert.equal(pending.length, 2);
  assert.equal(fence.stalled(queue, now + 800), false);
  assert.equal(pending.length, 3);
  assert.equal(fence.stalled(queue, now + 5300), true);
  assert.equal(fence.pending, 2);
  pending[2](); await Promise.resolve();
  assert.equal(fence.pending, 0);
  fence.sent(queue);
  pending[1](); pending[0](); await Promise.resolve();
  assert.equal(fence.pending, 1);
});

test('touch release starts once with or without a click, slides and cancellations do not start', () => {
  let runs = 0;
  const button = new EventTarget();
  button.getBoundingClientRect = () => ({left:0,top:0,right:200,bottom:40});
  const emit = (type, x=10, detail=1) => button.dispatchEvent(Object.assign(new Event(type), {
    clientX:x, clientY:12, isPrimary:true, pointerId:7, pointerType:'touch', detail
  }));
  activate(button, () => runs++);
  emit('pointerdown'); emit('pointerup');
  assert.equal(runs, 1);
  emit('click'); assert.equal(runs, 1);
  emit('pointerdown'); emit('pointerup', 210);
  emit('pointerdown'); emit('pointercancel'); emit('pointerup');
  assert.equal(runs, 1);
  emit('click', 10, 0);
  assert.equal(runs, 2);
});
