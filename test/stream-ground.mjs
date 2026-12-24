// node test/stream-ground.mjs [dist/assets]
// Compare all vertex attributes of every triangle, including fallback LODs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { unpackRoute } from '../src/core/route-decode.ts';
import { buildGround } from '../tools/stream-ground.mjs';

const root = process.argv[2] || 'public/assets', files = new Map();
if (!process.argv[2]) await buildGround(root, (path, data) => files.set(path, data));
const read = name => files.get(name) ?? readFileSync(join(root, 'stage/stream', name));
const stage = name => parsePack(readFileSync(join(root, 'stage', name + '.pack')));
const road = stage('road'), land = stage('land');
const [{ vb: rv, ib: ri, chunks: rc }, { vb: lv, ib: li, chunks: lc, water_vb, water_ib }] =
  await Promise.all([road.all('vb', 'ib', 'chunks'), land.all('vb', 'ib', 'chunks', 'water_vb', 'water_ib')]);
const base = parsePack(read('ground-base.pack'));
const { roadSector, localRoad, landSector, baseStep } = base.meta;
const fields = await base.all('rv', 'ri', 'rc', 'lv', 'li', 'lc', 'wv', 'wi');
assert.deepEqual(road.meta, base.meta.road);
assert.deepEqual(land.meta, base.meta.land);
assert.deepEqual(rc, fields.rc);
for (let i = 0; i < lc.length; i++) {
  if (![10, 12, 14].includes(i % 20)) assert.equal(fields.lc[i], lc[i]);
}
const words = a => new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);
const pages = [];
for (let index = 0; index < 10; index++) {
  const { meta, arrays: { rv, lv, li } } = await unpackRoute(read('ground-' + index + '.pack'));
  assert.equal(meta.index, index);
  for (const data of [rv, lv, li]) assert.equal(data.byteLength % 4, 0);
  pages.push({ rv: words(rv), lv: words(lv), li: meta.indexBytes === 2 ? new Uint16Array(li.buffer, li.byteOffset, li.byteLength / 2) : words(li) });
}

let triangles = 0;
function compare(label, size, oldVB, oldIB, oldFirst, oldBase, newVB, newIB, newFirst, newBase, count) {
  const same = (a, b) => {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a * size >= oldVB.length || b * size >= newVB.length) return false;
    for (let i = 0; i < size; i++) if (oldVB[a * size + i] !== newVB[b * size + i]) return false;
    return true;
  };
  for (let k = 0; k < count; k += 3) {
    const a = oldBase + oldIB[oldFirst + k], b = oldBase + oldIB[oldFirst + k + 1], c = oldBase + oldIB[oldFirst + k + 2];
    const x = newBase + newIB[newFirst + k], y = newBase + newIB[newFirst + k + 1], z = newBase + newIB[newFirst + k + 2];
    // Meshopt may cyclically rotate a triangle, but never reverse its winding.
    if (!(same(a,x) && same(b,y) && same(c,z) || same(a,y) && same(b,z) && same(c,x) || same(a,z) && same(b,x) && same(c,y))) {
      assert.fail(label + ': triangle ' + k / 3 + ' changed');
    }
    triangles++;
  }
}

const step = road.meta.rows * road.meta.cols;
assert.equal(roadSector.length, rc.length / 8);
assert.equal(landSector.length, lc.length / 20);
for (const [i, sector] of roadSector.entries()) {
  assert.equal(sector, Math.min(9, Math.floor((rc[8 * i + 3] + rc[8 * i + 4]) / 320)));
  for (const [k, { first, count }] of road.meta.lods.entries()) {
    const vb = k < 2 ? pages[sector].rv : words(fields.rv);
    const offset = k < 2 ? localRoad[i] * step : i * baseStep;
    compare('road ' + i + '/' + k, 9, words(rv), ri, first, i * step, vb, fields.ri, first, offset, count);
  }
}
for (const [i, sector] of landSector.entries()) {
  const start = i * 20, outer = land.meta.bands[lc[start + land.meta.bandColumn]] === 'far';
  assert.equal(sector, outer ? -1 : Math.min(9, Math.floor((lc[start + 16] + lc[start + 17]) / 320)));
  for (let k = 0; k <= 2; k++) {
    const offset = start + 10 + k * 2;
    const tile = k < 2 && sector >= 0 ? pages[sector] : { lv: words(fields.lv), li: fields.li };
    compare('land ' + i + '/' + k, 5, words(lv), li, lc[offset], 0, tile.lv, tile.li, fields.lc[offset], 0, lc[offset + 1]);
  }
}
compare('water', 6, words(water_vb), water_ib, 0, 0, words(fields.wv), fields.wi, 0, 0, water_ib.length);
const startup = ['base', 0, 1].reduce((total, n) => total + read('ground-' + n + '.pack').length, 0);
assert.ok(startup < 6e6);
console.log('Ground:', triangles, 'triangles match across all levels,', startup, 'initial bytes');
