// Last step of every asset: rewrite a pack with the mesh codecs of meshoptimizer and gzip.
//   node pipeline/lib/squeeze.mjs in.pack out.pack
import fs from 'fs'; import zlib from 'zlib'; import { MeshoptEncoder } from 'meshoptimizer/encoder';
await MeshoptEncoder.ready;
const SIZE = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f16: 2 };
const [, , src, dst] = process.argv, d = fs.readFileSync(src); if (d.toString('latin1', 0, 4) !== 'VPK1') throw new Error('not a pack: ' + src);
const n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), base = 8 + n, blobs = []; let off = 0; const rows = [];
for (const [k, e] of Object.entries(h.arrays)) {
  let raw = d.subarray(base + e.offset, base + e.offset + e.bytes); if (e.codec === 'gz') raw = zlib.gunzipSync(raw); else if (e.codec !== 'raw') throw new Error(k + ' is already squeezed');
  const a = new Uint8Array(raw); let best = zlib.gzipSync(a, { level: 9 }), codec = 'gz';
  if (e.hint === 'vertex') {
    const count = e.shape[0], stride = e.shape.slice(1).reduce((p, q) => p * q, 1) * SIZE[e.dtype]; if (stride % 4 || stride > 256) throw new Error(`${k}: row size ${stride}`);
    const m = zlib.gzipSync(MeshoptEncoder.encodeVertexBuffer(a, count, stride), { level: 9 }); if (m.length < best.length) { best = m; codec = 'mvgz'; } e.count = count; e.stride = stride;
  } else if (e.hint === 'index') {
    const s = SIZE[e.dtype], count = a.byteLength / s; if (count % 3) throw new Error(k + ': not a triangle list');
    const m = zlib.gzipSync(MeshoptEncoder.encodeIndexBuffer(a, count, s), { level: 9 }); if (m.length < best.length) { best = m; codec = 'migz'; } e.count = count; e.stride = s;
  }
  if (best.length > a.length * .98) { best = Buffer.from(a); codec = 'raw'; }
  Object.assign(e, { codec, offset: off, bytes: best.length }); const pad = Buffer.alloc((8 - best.length % 8) % 8); blobs.push(best, pad); off += best.length + pad.length; rows.push(`${k} ${e.dtype}[${e.shape}] ${codec} ${(a.length / 1e6).toFixed(2)} -> ${(best.length / 1e6).toFixed(2)} MB`);
}
let j = Buffer.from(JSON.stringify(h)); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const head = Buffer.alloc(8); head.write('VPK1', 'latin1'); head.writeUInt32LE(j.length, 4);
fs.writeFileSync(dst, Buffer.concat([head, j, ...blobs])); console.log(rows.join('\n')); console.log(`${dst}: ${((8 + j.length + off) / 1e6).toFixed(2)} MB (was ${(d.length / 1e6).toFixed(2)})`);
