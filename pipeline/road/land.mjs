// Second step of land.py: simplify the terrain of the film and cut it into chunks.   node pipeline/road/land.mjs   (BUILD_DIR)
// Level 0 is made of a whole side at once, so it has no chunk borders. Then the triangles are sorted into pieces along s; points that two pieces share are locked while levels 1 and 2 are made.
import fs from 'fs'; import path from 'path'; import { MeshoptSimplifier as S } from 'meshoptimizer/simplifier'; import { MeshoptEncoder as E } from 'meshoptimizer/encoder';
await S.ready; await E.ready; const DIR = path.join(process.env.BUILD_DIR || 'build', 'road'), T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1) + 's', ...a);
const CT = { f32: Float32Array, u32: Uint32Array };
function read(f) { const d = fs.readFileSync(f), n = d.readUInt32LE(4), h = JSON.parse(d.toString('utf8', 8, 8 + n)), o = {}; for (const [k, e] of Object.entries(h.arrays)) { const at = 8 + n + e.offset; o[k] = new CT[e.dtype](d.buffer.slice(d.byteOffset + at, d.byteOffset + at + e.bytes)); } return [h.meta, o]; }
function write(f, meta, arrays) {
  const t = {}, blobs = []; let off = 0; for (const [k, [dtype, shape, a]] of Object.entries(arrays)) { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = Buffer.alloc((8 - b.length % 8) % 8); t[k] = { dtype, shape, offset: off, rawBytes: b.length, codec: 'raw', bytes: b.length }; blobs.push(b, pad); off += b.length + pad.length; }
  let j = Buffer.from(JSON.stringify({ meta, arrays: t })); j = Buffer.concat([j, Buffer.alloc((8 - (8 + j.length) % 8) % 8, 32)]); const head = Buffer.alloc(8); head.write('VPK1', 'latin1'); head.writeUInt32LE(j.length, 4); fs.writeFileSync(f, Buffer.concat([head, j, ...blobs]));
}
const [meta, A] = read(path.join(DIR, 'land_bands.pack'));
// allowed error in metres per level; the masks count as well: a change of 1 over the distance d weighs like d * weight in height. outer = [distance from the centre line, error of level 0 beyond it]
const PLAN = { verge: { err: [.0085, .03, .09], outer: [6.5, .016], normal: .006, mask: .02 }, mid: { err: [.035, .09, .25], normal: .02, mask: .05 }, far: { err: [.12, .35, .9], normal: .05, mask: .1 } };
const vid = [], vsd = [], ib = [], chunks = []; let vAt = 0, iAt = 0, bi = 0;
for (const [band, o] of Object.entries(meta)) {
  const pos = A[band + '_pos'], nrm = A[band + '_nrm'], mask = A[band + '_mask'], sd = A[band + '_sd'], tri = A[band + '_tri'], n = pos.length / 3, plan = PLAN[band], K = 9, w = [plan.normal, plan.normal, plan.normal, ...Array(6).fill(plan.mask)];
  // positions near zero keep the precision of floats
  let mx = 0, my = 0; for (let i = 0; i < n; i++) { mx += pos[3 * i] / n; my += pos[3 * i + 1] / n; } const P = new Float32Array(pos.length); for (let i = 0; i < n; i++) { P[3 * i] = pos[3 * i] - mx; P[3 * i + 1] = pos[3 * i + 1] - my; P[3 * i + 2] = pos[3 * i + 2]; }
  const at = new Float32Array(n * K); for (let i = 0; i < n; i++) { at.set(nrm.subarray(3 * i, 3 * i + 3), K * i); at.set(mask.subarray(6 * i, 6 * i + 6), K * i + 3); }
  const simp = (t, err, lock) => S.simplifyWithAttributes(t, P, 3, at, K, w, lock, 3, err, ['ErrorAbsolute', 'Sparse']);
  const mid = (t, i) => (sd[2 * t[i]] + sd[2 * t[i + 1]] + sd[2 * t[i + 2]]) / 3;
  /** Long meshes in pieces of 100 m (the simplifier works with 32 bit numbers relative to the size of the mesh), twice with shifted cuts, so that no cut stays visible. */
  const simpLong = (t, err, lock) => { for (const shift of [0, 50]) { const seg = new Map(), own = new Int32Array(n).fill(-1), l = lock.slice(); for (let i = 0; i < t.length; i += 3) { const b = Math.floor((mid(t, i) + shift) / 100); let q = seg.get(b); if (!q) seg.set(b, q = []); q.push(t[i], t[i + 1], t[i + 2]); for (let k = 0; k < 3; k++) { const v = t[i + k]; if (own[v] >= 0 && own[v] !== b) l[v] = 1; own[v] = b; } } const out = []; let c = 0; for (const q of seg.values()) { const r = simp(new Uint32Array(q), err, l)[0]; out.push(r); c += r.length; } t = new Uint32Array(c); c = 0; for (const r of out) { t.set(r, c); c += r.length; } } return t; };
  // level 0, side by side
  const sides = [[], []]; for (let i = 0; i < tri.length; i += 3) sides[sd[2 * tri[i] + 1] > 0 ? 1 : 0].push(tri[i], tri[i + 1], tri[i + 2]); const seen = new Uint8Array(n), lockSide = new Uint8Array(n);
  sides[0].forEach(v => { seen[v] = 1; }); sides[1].forEach(v => { if (seen[v]) lockSide[v] = 1; });
  for (const q of [0, 1]) {
    const src = new Uint32Array(sides[q]); let t0 = simpLong(src, plan.err[0], lockSide);
    if (plan.outer) { const l = lockSide.slice(); for (let i = 0; i < n; i++) if (Math.abs(sd[2 * i + 1]) < plan.outer[0]) l[i] = 1; t0 = simpLong(t0, plan.outer[1], l); }
    log(band, q ? 'right' : 'left', src.length / 3, '->', t0.length / 3, 'triangles');
    const bins = new Map(), owner = new Int32Array(n).fill(-1), lock = lockSide.slice();
    for (let i = 0; i < t0.length; i += 3) { const s = mid(t0, i), b = Math.min(Math.floor(s / o.bin), Math.ceil(1604 / o.bin) - 1); let l = bins.get(b); if (!l) bins.set(b, l = []); l.push(t0[i], t0[i + 1], t0[i + 2]); for (let k = 0; k < 3; k++) { const v = t0[i + k]; if (owner[v] >= 0 && owner[v] !== b) lock[v] = 1; owner[v] = b; } }
    for (const b of [...bins.keys()].sort((x, y) => x - y)) {
      const lods = [new Uint32Array(bins.get(b))]; for (const k of [1, 2]) lods.push(simp(lods[k - 1], plan.err[k], lock)[0]);
      // own points of the chunk; triangles across a jump of s get copies of their points with fitting stage coordinates
      const map = new Map(), ids = [], sds = []; const local = lods.map(t => { const out = new Uint32Array(t.length); for (let i = 0; i < t.length; i += 3) { const S3 = [0, 1, 2].map(k => sd[2 * t[i + k]]), ref = S3.slice().sort((x, y) => x - y)[1]; for (let k = 0; k < 3; k++) { const v = t[i + k]; let key = v, s = S3[k], d = sd[2 * v + 1]; const far = Math.abs(s - ref) > o.jump; if (far) { key = v + n * (1 + Math.round(ref)); s = ref; } let j = map.get(key); if (j === undefined) { j = ids.length; map.set(key, j); ids.push(v); sds.push(s, d); } out[i + k] = j; } } return out; });
      // order for the caches: the finest level decides the order of the points
      const [remap] = E.reorderMesh(local[0], true, false), used = ids.length, full = new Uint32Array(used); let next = 0; for (let i = 0; i < used; i++) { const r = i < remap.length ? remap[i] : 0xffffffff; full[i] = r === 0xffffffff ? 0xffffffff : r; if (r !== 0xffffffff) next = Math.max(next, r + 1); } for (let i = 0; i < used; i++) if (full[i] === 0xffffffff) full[i] = next++;
      for (const k of [1, 2]) { const t = local[k].map(v => full[v]), c = t.slice(), [rm] = E.reorderMesh(c, true, false), inv = new Uint32Array(rm.length); rm.forEach((r, i) => { if (r !== 0xffffffff) inv[r] = i; }); local[k] = c.map(v => inv[v]); }
      const oi = new Uint32Array(used), os = new Float32Array(2 * used); for (let i = 0; i < used; i++) { oi[full[i]] = ids[i]; os[2 * full[i]] = sds[2 * i]; os[2 * full[i] + 1] = sds[2 * i + 1]; }
      const row = [bi, vAt, used]; for (const t of local) { row.push(iAt, t.length); ib.push(t); iAt += t.length; } chunks.push(row); vid.push(oi); vsd.push(os); vAt += used;
    }
  }
  bi++;
}
const cat = (T, l) => { const n = l.reduce((a, b) => a + b.length, 0), o = new T(n); let i = 0; for (const x of l) { o.set(x, i); i += x.length; } return o; };
const I = cat(Uint32Array, ib), V = cat(Uint32Array, vid), D = cat(Float32Array, vsd), C = new Uint32Array(chunks.flat()); write(path.join(DIR, 'land_lods.pack'), {}, { ib: ['u32', [I.length], I], vid: ['u32', [V.length], V], vsd: ['f32', [V.length, 2], D], chunks: ['u32', [chunks.length, 9], C], sd0: ['f32', [chunks.length], new Float32Array(chunks.length)] });
log(chunks.length, 'chunks', V.length, 'points', I.length / 3, 'triangles in all levels');
