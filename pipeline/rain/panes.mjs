// The other windows of the car for the drops on them: node pipeline/rain/panes.mjs [public/assets/car/exterior.pack] [public/assets/rain/panes.json]
// Takes the outer faces of the draws glass_door_*, glass_quarter_* and glass_rear out of the car set and gives every vertex its place on the pane in millimetres: x = the way the air pushes the water
// (backwards on the sides, down on the rear window), y = across. One row per vertex: position (3), normal (3), place (2), number of the pane (1).
// Pane 9 is no glass: the outer skin of the body around the door windows (coarse level). From the seat it closes the gaps between door frame, pillar and roof, through which one would see the world.
import { readFileSync, writeFileSync } from 'fs'; import { gunzipSync } from 'zlib'; import { MeshoptDecoder } from 'meshoptimizer/decoder';
const [, , src = 'public/assets/car/exterior.pack', out = 'public/assets/rain/panes.json'] = process.argv, d = readFileSync(src), n = d.readUInt32LE(4), h = JSON.parse(d.subarray(8, 8 + n).toString()); await MeshoptDecoder.ready;
const get = k => { const e = h.arrays[k], at = 8 + n + e.offset, b = d.subarray(at, at + e.bytes); if (e.codec === 'raw') return new Uint8Array(b); const z = new Uint8Array(gunzipSync(b)); if (e.codec === 'gz') return z; const o = new Uint8Array(e.count * e.stride); (e.codec === 'mvgz' ? MeshoptDecoder.decodeVertexBuffer : MeshoptDecoder.decodeIndexBuffer)(o, e.count, e.stride, z); return o; };
const stride = h.arrays.vb.stride ?? h.arrays.vb.shape[1], vb = get('vb'), raw = get('ib'), ie = h.arrays.ib, ib = ie.dtype === 'u16' ? new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2) : new Uint32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4), dv = new DataView(vb.buffer, vb.byteOffset, vb.byteLength);
const V = [], I = [], seen = new Map(), names = ['glass_door_l', 'glass_door_r', 'glass_quarter_l', 'glass_quarter_r', 'glass_rear'], f3 = v => +v.toFixed(5);
for (const node of h.meta.nodes) for (const x of node.draws) {
  const pane = names.indexOf(x.name); if (pane < 0) continue; const rear = pane === 4, side = pane % 2 ? 1 : -1; let kept = 0, area = 0;
  const pos = i => [0, 1, 2].map(k => node.lo[k] + node.size[k] * dv.getUint16(i * stride + k * 2, true) / 65535), oct = i => { const a = Math.max(-1, dv.getInt16(i * stride + 8, true) / 32767), b = Math.max(-1, dv.getInt16(i * stride + 10, true) / 32767), z = 1 - Math.abs(a) - Math.abs(b), t = Math.max(-z, 0), v = [a + (a >= 0 ? -t : t), b + (b >= 0 ? -t : t), z], l = Math.hypot(...v); return v.map(q => q / l); };
  for (let t = x.first; t < x.first + x.count; t += 3) {
    const k = [ib[t], ib[t + 1], ib[t + 2]], p = k.map(pos), a = p[1].map((v, i) => v - p[0][i]), b = p[2].map((v, i) => v - p[0][i]), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c); if (l < 1e-9) continue;
    const m = k.map(oct).reduce((s, v) => s.map((q, i) => q + v[i] / 3), [0, 0, 0]), out1 = rear ? -m[1] : m[0] * side; if (out1 < .55) continue; kept++; area += l / 2;
    for (let j = 0; j < 3; j++) { const key = pane + ':' + k[j]; let at = seen.get(key); if (at === undefined) { const q = oct(k[j]), w = p[j]; at = V.length / 9; seen.set(key, at); V.push(...w.map(f3), ...q.map(f3), ...(rear ? [(-.494 * w[1] - .870 * w[2]) * 1000, w[0] * 1000] : [-w[1] * 1000, w[2] * 1000]).map(v => +v.toFixed(2)), pane); } I.push(at); }
  }
  console.log(x.name, 'triangles', kept, 'of', x.count / 3, 'area m2', area.toFixed(3));
}
{ // skin: in front of and above the door windows, from the front edge of the pillar to the middle post; it comes first, so the drops lie over it
  const node = h.meta.nodes.find(q => q.name === 'body'), S = [], J = [], at = new Map();
  for (const x of node.draws) { if (x.kind !== 'opaque' || (x.lod ?? 0) !== 1) continue; for (let t = x.first; t < x.first + x.count; t += 3) {
    const k = [ib[t], ib[t + 1], ib[t + 2]], p = k.map(i => [0, 1, 2].map(q => node.lo[q] + node.size[q] * dv.getUint16(i * stride + q * 2, true) / 65535)), m = [0, 1, 2].map(q => (p[0][q] + p[1][q] + p[2][q]) / 3), X = -m[1] * 1000, Z = m[2] * 1000;
    if (Math.abs(m[0]) < .50 || Math.abs(m[0]) > .82 || Z < 900 || X > 430 || X < -660 || p.some(v => Math.abs(v[0]) > .85)) continue; if ((X + 575) * 385 - (Z - 1040) * 365 < -10 * 530) continue;      // in front of the pillar: bonnet and windscreen
    if (p.some(v => Math.abs(v[0]) - (.98815 - .24753 * v[2]) > .016)) continue;      // stands out from the plane of the door glass: arm and housing of the mirror
    for (let j = 0; j < 3; j++) { let i = at.get(k[j]); if (i === undefined) { i = S.length / 9; at.set(k[j], i); S.push(...p[j].map(f3), 0, 0, 0, 0, 0, 9); } J.push(i); } } }
  const more = S.length / 9; for (let i = 0; i < I.length; i++) I[i] += more; V.unshift(...S); I.unshift(...J); console.log('skin triangles', J.length / 3, 'vertices', more);
}
writeFileSync(out, JSON.stringify({ about: 'windows of the car for the drops, made by pipeline/rain/panes.mjs', stride: 9, vertices: V, indices: I })); console.log('vertices', V.length / 9, 'bytes', JSON.stringify({ V, I }).length);
const lim = k => { let a = 1e9, b = -1e9; for (let i = k; i < V.length; i += 9) { a = Math.min(a, V[i]); b = Math.max(b, V[i]); } return [a, b]; }; console.log('x', lim(0), 'y', lim(1), 'z', lim(2));
for (let p = 0; p < 5; p++) { let c = 0, s = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < V.length; i += 9) if (V[i + 8] === p) { c++; for (let k = 0; k < 6; k++) s[k] += V[i + k]; } console.log(names[p], c, s.map(v => (v / c).toFixed(3)).join(' ')); }
