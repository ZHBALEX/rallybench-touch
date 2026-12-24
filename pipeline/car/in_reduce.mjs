// Reduces the triangles of one set with the simplifier of meshoptimizer. Points stay points of the original (so uv, normals and poses stay exact), every point has its own tolerance.
//   node in_reduce.mjs <folder> [factor]
// folder: job.json { attrs, weights (metres per unit), groups: [{ first, count, name }], levels: [metres, coarse first] }, v.f32 (xyz), a.f32 (attrs per point), t.f32 (tolerance per point, metres), i.u32 -> o.u32, o.json { groups: [[first, count], ...] }
import fs from 'fs'; import path from 'path'; import { Worker, isMainThread, workerData, parentPort } from 'worker_threads'; import { fileURLToPath } from 'url';
const read = (f, T) => { const b = fs.readFileSync(f), s = new SharedArrayBuffer(b.byteLength); new Uint8Array(s).set(b); return new T(s); };
if (isMainThread) {
  const [, , dir, factor = '1'] = process.argv, job = JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8')), V = read(path.join(dir, 'v.f32'), Float32Array), A = read(path.join(dir, 'a.f32'), Float32Array), T = read(path.join(dir, 't.f32'), Float32Array), I = read(path.join(dir, 'i.u32'), Uint32Array);
  const order = job.groups.map((g, i) => i).sort((a, b) => job.groups[b].count - job.groups[a].count), out = new Array(order.length); let at = 0;
  await Promise.all(Array.from({ length: +(process.env.THREADS || 7) }, () => new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { job, V, A, T, I, factor: +factor } }); const next = () => { if (at < order.length) w.postMessage(order[at++]); else { w.terminate(); ok(); } }; w.on('message', m => { if (m.i !== undefined) out[m.i] = m.idx; next(); }); w.on('error', no); })));
  const n = out.reduce((s, x) => s + x.length, 0), O = new Uint32Array(n), G = []; let p = 0; for (const x of out) { O.set(x, p); G.push([p, x.length]); p += x.length; }
  fs.writeFileSync(path.join(dir, 'o.u32'), O); fs.writeFileSync(path.join(dir, 'o.json'), JSON.stringify({ groups: G })); console.log(`${I.length / 3} -> ${n / 3} triangles`);
} else {
  const { MeshoptSimplifier: M } = await import('meshoptimizer/simplifier'); await M.ready; const { job, V, A, T, I, factor } = workerData, K = job.attrs;
  parentPort.on('message', i => {
    const g = job.groups[i], src = I.subarray(g.first, g.first + g.count), [remap, n] = (() => { const m = new Map(); let k = 0; const r = new Uint32Array(src.length); for (let j = 0; j < src.length; j++) { let q = m.get(src[j]); if (q === undefined) m.set(src[j], q = k++); r[j] = q; } return [{ r, m }, k]; })();
    const back = new Uint32Array(n), v = new Float32Array(n * 3), a = new Float32Array(n * K), t = new Float32Array(n), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const [k, q] of remap.m) { back[q] = k; for (let c = 0; c < 3; c++) { const x = V[k * 3 + c]; v[q * 3 + c] = x; lo[c] = Math.min(lo[c], x); hi[c] = Math.max(hi[c], x); } for (let c = 0; c < K; c++) a[q * K + c] = A[k * K + c]; t[q] = T[k] * factor; }
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6), w = job.weights.map(x => x / ext); let idx = remap.r, lock = new Uint8Array(n);
    if (src.length >= 60) for (const L of job.levels.map(x => x * factor)) { let free = 0; for (let q = 0; q < n; q++) { lock[q] = t[q] < L * .999 ? 1 : 0; free += 1 - lock[q]; } if (free < 3) continue; [idx] = M.simplifyWithAttributes(idx, v, 3, a, K, w, lock, 0, L, ['ErrorAbsolute']); }
    const o = new Uint32Array(idx.length); for (let j = 0; j < o.length; j++) o[j] = back[idx[j]]; parentPort.postMessage({ i, idx: o });
  });
  parentPort.postMessage({});
}
