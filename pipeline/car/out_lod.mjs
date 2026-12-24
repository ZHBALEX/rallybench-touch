// Mesh reduction of the car's outside with meshoptimizer: positions, normals and atlas coordinates count, chart borders stay borders.
//   node pipeline/car/out_lod.mjs in.pack out.pack      (called by out_lod.py)
import fs from 'fs'; import { MeshoptSimplifier as S } from 'meshoptimizer/simplifier';
await S.ready;
const [, , src, dst] = process.argv, d = fs.readFileSync(src), n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), base = 8 + n;
const arr = (k, T) => { const e = h.arrays[k]; return new T(d.buffer.slice(d.byteOffset + base + e.offset, d.byteOffset + base + e.offset + e.bytes)); };
const pos = arr('pos', Float32Array), nrm = arr('nrm', Float32Array), uv = arr('uv', Float32Array), idx = arr('idx', Uint32Array), out = [], rows = [];
for (const g of h.meta.groups) {
  // own small vertex list of the group
  const map = new Map(), list = [], I = new Uint32Array(g.count);
  for (let i = 0; i < g.count; i++) { const v = idx[g.first + i]; let q = map.get(v); if (q === undefined) { q = list.length; map.set(v, q); list.push(v); } I[i] = q; }
  const P = new Float32Array(list.length * 3), A = new Float32Array(list.length * 5); list.forEach((v, i) => { for (let c = 0; c < 3; c++) { P[i * 3 + c] = pos[v * 3 + c]; A[i * 5 + c] = nrm[v * 3 + c]; } A[i * 5 + 3] = uv[v * 2]; A[i * 5 + 4] = uv[v * 2 + 1]; });
  const ext = S.getScale(P, 3), run = (I, e, wn, wu, flags, target = 0) => S.simplifyWithAttributes(I, P, 3, A, 5, [wn, wn, wn, wu, wu].map(w => w * e / ext), null, target, e, ['ErrorAbsolute', ...flags])[0];
  // an error e in the position weighs as much as a normal turned by 1 / wn rad or an atlas shift of 1 / wu
  let L0 = I.length < 60 ? I : run(I, g.e0, g.wn0, g.wu0, ['Prune']); if (L0.length > 3e4) L0 = run(L0, g.e0, g.wn0, g.wu0, ['Prune']);
  let L1 = g.e1 > 0 ? run(L0, g.e1, g.wn1, g.wu1, ['Prune']) : new Uint32Array(0); if (g.e1 > 0 && L1.length > 300) L1 = run(L1, g.e1, g.wn1, g.wu1, ['Prune']);
  const back = L => Uint32Array.from(L, i => list[i]); out.push([back(L0), back(L1)]); rows.push({ name: g.name, tris: [g.count / 3, L0.length / 3, L1.length / 3] });
}
let off = 0; const tab = {}, blobs = []; const put = (k, a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((8 - b.length % 8) % 8); tab[k] = { dtype: 'u32', shape: [a.length], offset: off, rawBytes: b.length, bytes: b.length, codec: 'raw' }; blobs.push(b, pad); off += b.length + pad.length; };
for (const l of [0, 1]) { const t = out.reduce((s, o) => s + o[l].length, 0), a = new Uint32Array(t), c = new Uint32Array(out.length); let p = 0; out.forEach((o, i) => { a.set(o[l], p); p += o[l].length; c[i] = o[l].length; }); put('lod' + l, a); put('count' + l, c); }
let j = Buffer.from(JSON.stringify({ meta: { rows }, arrays: tab })); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const head = Buffer.alloc(8); head.write('VPK1', 'latin1'); head.writeUInt32LE(j.length, 4); fs.writeFileSync(dst, Buffer.concat([head, j, ...blobs]));
