// Run between vite build and the manifest splitter. Only the geometry pack
// changes: the scatter IDs, physical obstacles and distant tree atlas stay shared.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { parsePack } from '../src/core/pack.ts';

const folder = process.argv[2] ?? 'dist/assets/veg';
const source = parsePack(readFileSync(join(folder, 'veg.pack')));
const [vertices, indices] = await Promise.all([source.get('vb'), source.get('ib'), MeshoptEncoder.ready]);
if (source.entry('vb').stride !== 20 || source.entry('ib').stride !== 4 || !(indices instanceof Uint32Array)) throw Error('Unexpected vegetation format');

// Keep the original LOD numbers. The first level is never selected by the
// compact renderer. The remaining parts may share vertices across slices.
const parts = [];
let count = 0;
for (const variant of Object.values(source.meta.variants)) {
  const [near, ...kept] = variant.lods;
  if (!kept[0]?.parts.length) throw Error('Missing mobile geometry for ' + variant.kind);
  near.tris = near.until = 0;
  near.parts = [];
  for (const level of kept) for (const p of level.parts) {
    parts.push(p);
    count += p.count;
  }
}
const remap = new Int32Array(vertices.length / 20).fill(-1);
const vb = new Uint8Array(count * 20), ib = new Uint32Array(count);
let nv = 0, ni = 0;
for (const p of parts) {
  const end = p.first + p.count, start = p.first;
  if (end > indices.length || p.count % 3) throw Error('Invalid vegetation draw range');
  p.first = ni;
  for (let k = start; k < end; k++) {
    const original = indices[k];
    if (original >= remap.length) throw Error('Invalid vegetation vertex');
    if (remap[original] < 0) {
      vb.set(vertices.subarray(original * 20, original * 20 + 20), nv * 20);
      remap[original] = nv++;
    }
    ib[ni++] = remap[original];
  }
}

// Same VPK1 layout and codecs as pipeline/lib/squeeze.mjs.
const buffers = [], arrays = {};
let offset = 0;
function store(key, codec, bytes, shape) {
  arrays[key] = { ...source.entry(key), codec, shape, count: shape[0], rawBytes: shape[0] * source.entry(key).stride, offset, bytes: bytes.length };
  const pad = Buffer.alloc((8 - bytes.length % 8) % 8);
  buffers.push(bytes, pad);
  offset += bytes.length + pad.length;
}
store('vb', 'mvgz', gzipSync(MeshoptEncoder.encodeVertexBuffer(vb.subarray(0, nv * 20), nv, 20)), [nv, 20]);
store('ib', 'migz', gzipSync(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ib.buffer), ni, 4)), [ni]);
const meta = Buffer.from(JSON.stringify({ meta: source.meta, arrays }));
const header = Buffer.alloc(8);
const padding = Buffer.alloc((8 - meta.length % 8) % 8, 32);
header.write('VPK1');
header.writeUInt32LE(meta.length + padding.length, 4);
const packed = Buffer.concat([header, meta, padding, ...buffers]);
writeFileSync(join(folder, 'veg-mobile.pack'), packed);
console.log('Mobile vegetation:', nv, 'vertices,', ni / 3, 'triangles,', packed.length, 'bytes');
