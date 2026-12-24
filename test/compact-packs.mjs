// Run with node --test test/compact-packs.mjs. All output stays in memory.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parsePack } from '../src/core/pack.ts';
import { compactPack, paths } from '../tools/compact-packs.mjs';

for (const path of paths) {
  test('Shared pack preserves all metadata and decoded arrays of ' + path, async () => {
    const source = readFileSync(new URL('../public/assets/' + path, import.meta.url));
    const reference = parsePack(source, path);
    const output = await compactPack(path, source);
    const reduced = parsePack(output, 'shared/' + path);
    console.log(path, source.length, '->', output.length);
    assert.ok(output.length < source.length, 'shared pack must reduce transfer size');
    assert.deepEqual(reduced.meta, reference.meta);
    assert.deepEqual(Object.keys(reduced.entries), Object.keys(reference.entries));
    assert.ok(Object.values(reduced.entries).some(e => e.delta));
    if (path === 'car/driver.pack') {
      const { count, angles } = reference.meta.morph;
      // Positions and normals cannot share a vertex dictionary at seams.
      for (const [key, record, unique] of [['morph_pos', 8, 67532], ['morph_nrm', 2, 70918]]) {
        const entry = reduced.entry(key);
        assert.deepEqual(entry.delta.track, { record, unique, vertices: count, poses: angles.length });
        assert.ok(entry.rawBytes > count * angles.length * record, 'round trip must include trailing grip data');
      }
    }
    for (const key of Object.keys(reference.entries)) {
      assert.deepEqual(reduced.shape(key), reference.shape(key), key);
      assert.equal(reduced.entry(key).rawBytes, reference.entry(key).rawBytes, key);
      const a = await reference.get(key), b = await reduced.get(key);
      assert.equal(b.constructor, a.constructor, key);
      assert.equal(b.byteLength, a.byteLength, key);
      // Include signed zero, half-floats and padding within vertex records.
      assert.equal(Buffer.compare(new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
        new Uint8Array(b.buffer, b.byteOffset, b.byteLength)), 0, key);
    }
  });
}
