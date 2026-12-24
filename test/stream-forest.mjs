// node test/stream-forest.mjs [dist/assets]
// Reconstruct every placement from GPU-addressable slots, including both
// mirrored ends. Verify stable appearance seeds and recycling after a jump.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { routeWindow } from '../src/core/route-stream.ts';
import { unpackRoute } from '../src/core/route-decode.ts';
import { ForestWindow } from '../src/render/forest-window.ts';
import { splitForest } from '../tools/stream-forest.mjs';

const root = process.argv[2] ?? 'public/assets';
const source = parsePack(readFileSync(join(root, 'stage/scatter.pack')));
const built = process.argv[2] ? null : await splitForest(source);
const read = id => built?.get(id) ?? readFileSync(join(root, 'stage/stream/forest-' + id + '.pack'));
const words = b => new Uint32Array(b.buffer, b.byteOffset, b.byteLength / 4);
const inst = words(await source.bytes('inst')), sd = words(await source.bytes('sd'));
const base = await unpackRoute(read('base'));
const { meta } = base;
assert.equal(meta.total, sd.length);
assert.deepEqual(meta.variants, source.meta.variants);
assert.deepEqual(meta.tilt, source.meta.tilt);

const seen = new Uint8Array(sd.length);
const group = new Uint8Array(sd.length);
const expected = new Int8Array(sd.length).fill(-1);
const starts = new Map();
const near = meta.variants.map(() => 0), legacyGroup = near.slice();
source.meta.classes.forEach(({name, first, count, cell}, g) => {
  const staticGroup = source.meta.big.includes(name) || /^(young_spruce|small_birch|rowan|shrub|sapling|log|stump|root_plate|boulder)$/.test(name);
  const bins = meta.variants.map(() => new Uint32Array(cell.length-1));
  group.fill(g, first, first + count);
  for (let k = 0; k + 1 < cell.length; k++) {
    if (cell[k] !== cell[k+1]) starts.set(cell[k], cell[k+1]-cell[k]);
    const position = (source.meta.firstCell+k) * source.meta.cellSize;
    const page = Math.min(9, Math.max(0, Math.floor(position / 160)));
    if (!staticGroup) expected.fill(page, cell[k], cell[k+1]);
    for (let i = cell[k]; i < cell[k+1]; i++) {
      const v = inst[i*4+3] >>> 24;
      legacyGroup[v] = g; // Some adjacent groups use the same shape.
      bins[v][k]++;
    }
  }
  bins.forEach((values, v) => {
    for (let k = 0; k < values.length; k++) {
      let n = 0;
      for (let j = Math.max(0, k-27); j <= Math.min(k+27, values.length-1); j++) n += values[j];
      near[v] = Math.max(near[v], n);
    }
  });
});
assert.deepEqual(meta.near, near);
assert.deepEqual(meta.group, legacyGroup);

globalThis.GPUBufferUsage = { STORAGE: 128, COPY_DST: 8 };
let install;
const route = {
  started: false, distanceTo: i => i === 5 ? 50 : 300,
  register(key, fn) { assert.equal(key, 'forest'); install = fn; },
};
const device = {
  createBuffer: ({size}) => new Uint8Array(size),
  queue: { writeBuffer: (b, start, data) => b.set(data, start) },
};
const upload = async (b, data, start) => b.set(data, start);
const fields = meta.classes.map(c => ({ ...c, maxDist: 999, cells: [] }));
const forest = new ForestWindow(route, device, meta, fields, base.arrays, true);
const gpu = words(forest.inst), light = words(forest.sd);
assert.ok(forest.inst.length + forest.sd.length < inst.byteLength + sd.byteLength);
function validate(groups, index) {
  for (const g of groups) for (const {first, count} of g.cells) {
    const origin = gpu[first*5+4];
    assert.equal(count, starts.get(origin));
    for (let i = first; i < first + count; i++) {
      const id = gpu[i*5+4];
      assert.equal(id, origin + i - first);
      assert.equal(expected[id], index);
      assert.equal(g.name, meta.classes[group[id]].name);
      assert.equal(seen[id]++, 0);
      assert.equal(light[i], sd[id]);
      for (let j = 0; j < 4; j++) assert.equal(gpu[i*5+j], inst[id*4+j]);
    }
  }
}
validate(forest.classes, -1);
const first = forest.classes.length;
const pending = [], pageCells = [];
for (let index = 0; index < 10; index++) {
  if (index === 2) route.started = true;
  if (pending.length === 7) pending.shift()();
  const previous = forest.classes.length;
  const page = await unpackRoute(read(index));
  const bounds = page.arrays.cells;
  pageCells.push(new Float32Array(bounds.buffer, bounds.byteOffset, bounds.length / 4));
  pending.push(await install(index, page, upload));
  const added = forest.classes.slice(previous);
  assert.ok(added.length);
  assert.ok(added.every(g => !!g.since === (index === 5)));
  validate(added, index);
}
assert.ok(seen.every(k => k === 1));
for (const dispose of pending) dispose();
assert.equal(forest.classes.length, first);

const next = await unpackRoute(read(2));
for (let i = 0; i < 8; i++) {
  await assert.rejects(install(2, next, async () => { throw Error('cancelled'); }), /cancelled/);
  assert.equal(forest.classes.length, first);
}
const remove = await install(2, next, upload);
assert.ok(forest.classes.length > first);
remove();
assert.equal(forest.classes.length, first);
// At every 25 cm track sample, include both driving directions and the
// hairpin. Even the smallest (stationary) window should cover the 96 m
// tablet draw distance with room for the camera and lateral travel.
const track = parsePack(readFileSync(join(root, 'stage/track.pack')));
const { x, y } = await track.all('x','y');
let closest = Infinity;
for (let k = 0; k < x.length; k++) for (const direction of [1, -1]) {
  const visible = routeWindow(k * track.meta.ds, 0, direction);
  for (let i = 0; i < pageCells.length; i++) {
    if (visible.includes(i)) continue;
    const a = pageCells[i];
    for (let j = 0; j < a.length; j += 6) {
      const dx = a[j+3] - x[k], dy = a[j+4] - y[k];
      closest = Math.min(closest, Math.sqrt(dx*dx + dy*dy) - a[j+5]);
    }
  }
}
assert.ok(closest > 96 + 40);
console.log('Nearest unrequested ground cover bounding circle:', closest.toFixed(2), 'm');
console.log('Forest checked', seen.length, 'original placements, including', base.arrays.sd.length / 4, 'resident placements and both mirror ends.');
