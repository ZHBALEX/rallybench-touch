/** Proof pages for the baked light, all shaders are the ones of the game.   /test/light.html?view=fog&frame=420 | view=sky&sun=1 | view=slices&side=4 | view=spheres | view=ground
 *  The reference pictures come from pipeline/light/ref_*.py and lie in shots/light/ref (not published). */
import { FULLSCREEN, bufferOf, initGpu, shader, type Gpu } from '../src/core/gpu';
import { loadPack } from '../src/core/pack';
import frame from '../src/render/wgsl/frame.wgsl?raw';
import ambient from '../src/render/wgsl/ambient.wgsl?raw';
import { loadLight, type LightData } from './light_data';

const q = new URLSearchParams(location.search), log = (...a: unknown[]) => console.log(...a), num = (k: string, v: number) => q.has(k) ? Number(q.get(k)) : v;
const text = (x: number, y: number, s: string) => { const e = document.createElement('span'); e.textContent = s; e.style.left = x + 'px'; e.style.top = y + 'px'; document.getElementById('t')!.append(e); };
const REF = '/shots/light/ref/';

/** Group 0 as in the game: frame, view, samplers, light. */
class Bench {
  layout: GPUBindGroupLayout; group!: GPUBindGroup; F = new Float32Array(64); V = new Float32Array(128); private fb: GPUBuffer; private vb: GPUBuffer; d: GPUDevice;
  constructor(readonly gpu: Gpu, readonly L: LightData) {
    const d = this.d = gpu.device, tex = (binding: number, viewDimension: GPUTextureViewDimension = '2d'): GPUBindGroupLayoutEntry => ({ binding, visibility: 7, texture: { viewDimension } }), uni = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: 7, buffer: { type: 'uniform' } });
    this.layout = d.createBindGroupLayout({ entries: [uni(0), uni(1), { binding: 2, visibility: 7, sampler: {} }, { binding: 3, visibility: 7, sampler: {} }, uni(10), tex(11, '3d'), tex(12), tex(13), tex(14)] });
    this.fb = d.createBuffer({ size: 256, usage: 72 }); this.vb = d.createBuffer({ size: 512, usage: 72 }); const c = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }), r = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    this.group = d.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.fb } }, { binding: 1, resource: { buffer: this.vb } }, { binding: 2, resource: c }, { binding: 3, resource: r }, { binding: 10, resource: { buffer: L.params } }, { binding: 11, resource: L.volume.createView() }, { binding: 12, resource: L.open.createView() }, { binding: 13, resource: L.sky.createView() }, { binding: 14, resource: L.ground.createView() }] });
    this.sun(0); this.F[7] = 1; this.F[23] = 1;
  }
  /** Sun of the cockpit shot: k = 0 closed sky .. 1. */
  sun(k: number) { const u = this.L.skyMeta.film.sun.hero, a = u.azimuth * Math.PI / 180, e = u.elevation * Math.PI / 180; this.F.set([Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e), k, ...u.color.map((x: number) => x * u.power), 1], 0); }
  write() { this.d.queue.writeBuffer(this.fb, 0, this.F); this.d.queue.writeBuffer(this.vb, 0, this.V); }

  /** Runs `fn value(i: u32) -> vec4f` for n values, more = storage buffers of group 1 from binding 1. */
  async compute(code: string, n: number, more: GPUBuffer[] = []): Promise<Float32Array> {
    const d = this.d, l1 = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: 4, buffer: { type: 'storage' } }, ...more.map((_, i): GPUBindGroupLayoutEntry => ({ binding: i + 1, visibility: 4, buffer: { type: 'read-only-storage' } }))] }), out = d.createBuffer({ size: n * 16, usage: 128 | 4 }), rb = d.createBuffer({ size: n * 16, usage: 1 | 8 });
    const m = shader(d, frame + this.strip() + code + `\n@group(1) @binding(0) var<storage, read_write> result: array<vec4f>; @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) { let i = id.x + id.y * 65535u * 64u; if (i < arrayLength(&result)) { result[i] = value(i); } }`, 'test'), p = d.createComputePipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [this.layout, l1] }), compute: { module: m } });
    this.write(); const e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(p); c.setBindGroup(0, this.group); c.setBindGroup(1, d.createBindGroup({ layout: l1, entries: [out, ...more].map((buffer, binding) => ({ binding, resource: { buffer } })) })); const g = Math.ceil(n / 64); c.dispatchWorkgroups(Math.min(g, 65535), Math.ceil(g / 65535)); c.end();
    e.copyBufferToBuffer(out, 0, rb, 0, n * 16); d.queue.submit([e.finish()]); await rb.mapAsync(1); const r = new Float32Array(rb.getMappedRange().slice(0)); rb.destroy(); out.destroy(); return r;
  }
  strip() { return '\n' + ambient + '\n'; }
}

/** Canvas made of tiles of linear RGB numbers. */
class Sheet {
  c = document.getElementById('v') as HTMLCanvasElement; g: CanvasRenderingContext2D;
  constructor(w: number, h: number) { this.c.width = w; this.c.height = h; this.g = this.c.getContext('2d')!; this.g.fillStyle = '#1b1d1f'; this.g.fillRect(0, 0, w, h); }
  put(x: number, y: number, w: number, h: number, a: ArrayLike<number>, gain = 1, stride = 4, scale = 1, curve = true) {
    const im = new ImageData(w, h); for (let i = 0; i < w * h; i++) { for (let k = 0; k < 3; k++) { let v = Math.max(0, a[i * stride + k] * gain); if (curve) v = Math.min(1, v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055); im.data[i * 4 + k] = v * 255; } im.data[i * 4 + 3] = 255; }
    if (scale === 1) { this.g.putImageData(im, x, y); return; } const o = new OffscreenCanvas(w, h); o.getContext('2d')!.putImageData(im, 0, 0); this.g.imageSmoothingEnabled = false; this.g.drawImage(o, x, y, w * scale, h * scale);
  }
}
const half = (u: Uint16Array) => { const f = new Float32Array(u.length); for (let i = 0; i < u.length; i++) { const h = u[i], e = h >> 10 & 31, m = h & 1023; f[i] = (h & 32768 ? -1 : 1) * (e ? (e === 31 ? 65504 : 2 ** (e - 15) * (1 + m / 1024)) : 2 ** -14 * m / 1024); } return f; };
const quant = (v: number[], p: number) => { v.sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(v.length * p))]; };

async function fogView(b: Bench) {
  const f = num('frame', 420), p = await loadPack(`${REF}fog_${String(f).padStart(4, '0')}.pack`), [h, w] = p.shape('a'), A = half(await p.get('a')), B = half(await p.get('b')), pos = await p.get<Float32Array>('pos'), k = num('sun', b.L.skyMeta.film.sun.hero.frames ? 0 : 0) || ({ 420: .159, 495: .905, 528: .986 } as Record<number, number>)[f] || 0, d = b.d;
  b.sun(k); b.V.set(p.meta.cam.slice(12, 15), 64); const S = GPUBufferUsage.STORAGE, code = `@group(1) @binding(1) var<storage, read> col: array<vec4f>; @group(1) @binding(2) var<storage, read> pos: array<vec4f>; fn value(i: u32) -> vec4f { let c = col[i].rgb; let r = pos[i]; if (r.w < .5) { return vec4f(c, 0); } let f = fog_between(V.cam, V.cam + r.xyz); return vec4f(fog_apply(c, r.xyz, 1.0), f.amount); }`;
  const R = await b.compute(code, w * h, [bufferOf(d, B, S), bufferOf(d, pos, S)]), sheet = new Sheet(w * 2, h * 2), diff = new Float32Array(w * h * 4), err: number[] = []; let sa = 0, sr = 0, base = 0;
  for (let i = 0; i < w * h; i++) { let e = 0; for (let c = 0; c < 3; c++) { const x = R[i * 4 + c] - A[i * 4 + c]; diff[i * 4 + c] = Math.abs(x) * 10; e += Math.abs(x) / 3; sa += A[i * 4 + c]; sr += R[i * 4 + c]; base += Math.abs(B[i * 4 + c] - A[i * 4 + c]); } err.push(e); }
  sheet.put(0, 0, w, h, A, 3); sheet.put(w, 0, w, h, R, 3); sheet.put(0, h, w, h, B, 3); sheet.put(w, h, w, h, diff, 3); const s = `median error ${quant(err, .5).toExponential(1)}, 99 % ${quant(err, .99).toFixed(4)}, mean light ${(sr / sa).toFixed(4)} x film, fog itself changes the picture by ${(base / (w * h * 3)).toFixed(4)}`;
  text(4, 4, `film, frame ${f}, Cycles with fog`); text(w + 4, 4, `Cycles without fog + fog_apply() of the game, sun ${k}`); text(4, h + 4, 'Cycles without fog'); text(w + 4, h + 4, `difference x 10   ${s}`); log(`fog ${f}: ${s}`);
}

async function skyView(b: Bench) {
  const k = num('sun', 0), p = await loadPack(`${REF}sky_${k ? 'sun' : 'closed'}.pack`), [h, w] = p.shape('a'), A = half(await p.get('a')); b.sun(k);
  const R = await b.compute(`fn value(i: u32) -> vec4f { let x = (f32(i % ${w}u) + .5) / ${w}; let y = (f32(i / ${w}u) + .5) / ${h}; let u = (.5 - x) * 2 * PI; let t = y * PI; return vec4f(sky_color(vec3f(cos(u) * sin(t), sin(u) * sin(t), cos(t))), 1); }`, w * h), sheet = new Sheet(w, h * 3), D = new Float32Array(w * h * 4), err: number[] = [];
  for (let i = 0; i < w * h; i++) { const e = Math.abs(R[i * 4 + 1] - A[i * 4 + 1]) / A[i * 4 + 1]; err.push(e); for (let c = 0; c < 3; c++) D[i * 4 + c] = Math.abs(R[i * 4 + c] - A[i * 4 + c]) * 10; } const g = k ? .4 : 1;
  sheet.put(0, 0, w, h, A, g); sheet.put(0, h, w, h, R, g); sheet.put(0, h * 2, w, h, D, g); const s = `relative error: mean ${(err.reduce((a, x) => a + x, 0) / err.length * 100).toFixed(2)} %, 99 % ${(quant(err, .99) * 100).toFixed(2)} %, largest ${(quant(err, 1) * 100).toFixed(2)} %`; text(4, 4, `film (Cycles), sun ${k}`); text(4, h + 4, 'sky_color() of the game'); text(4, h * 2 + 4, `difference x 10   ${s}`); log(`sky, sun ${k}: ${s}`);
}

/** Maps over (s, d) at the heights of the nodes; side 6 = mean of all. */
async function slicesView(b: Bench) {
  const side = num('side', 4), w = 1604, h = 120, hs: number[] = b.L.meta.amb.h, S = GPUBufferUsage.STORAGE, names = ['+X', '-X', '+Y', '-Y', '+Z', '-Z', 'mean'], sheet = new Sheet(w, h * hs.length + 20), gain = num('gain', side === 5 ? 12 : 2.2);
  const field = ['c.xp', 'c.xn', 'c.yp', 'c.yn', 'c.zp', 'c.zn', 'ambient_mean(c)'][side];
  for (let i = 0; i < hs.length; i++) { const R = await b.compute(`@group(1) @binding(1) var<storage, read> H: array<f32>; fn value(i: u32) -> vec4f { let s = f32(i % ${w}u) + .5; let y = f32(i / ${w}u) + .5; let c = ambient_fetch(vec2f(s, y - ${h / 2}), H[0]); return vec4f(${field}, 1); }`, w * h, [bufferOf(b.d, new Float32Array([hs[i], 0, 0, 0]), S)]); sheet.put(0, h * i, w, h, R, gain); text(4, h * i + 3, `light from ${names[side]}, ${hs[i].toFixed(2)} m above the ground; left to right s = 0..1604 m, top to bottom d = -60..60 m`); }
}

async function groundView(b: Bench) {
  const w = 1600, L = 400, r = 112, sheet = new Sheet(w, r * 4), g = num('gain', 2.2);
  for (let k = 0; k < 4; k++) { const R = await b.compute(`fn value(i: u32) -> vec4f { let s = (f32(i % ${w}u) + .5) * ${L / w} + ${k * L}.0; let y = (f32(i / ${w}u) + .5) * ${32 / r} - 16.0; return vec4f(ground_light(vec2f(s, y), ${num('lod', 0)}.0), 1); }`, w * r); sheet.put(0, r * k, w, r, R, g); text(4, r * k + 3, `ground_light(), s = ${k * L}..${k * L + L} m, d = -16..16 m (beyond 13 m from the volume)`); }
}

/** White balls (albedo .8) in the forest: Cycles in the film scene, the game's volume in front of the same background, Cycles averaged over the cell of the volume. */
async function spheresView(b: Bench) {
  const p = await loadPack(REF + 'spheres.pack'), [n, h, w] = p.shape('pic'), A = half(await p.get('pic')), C = half(await p.get('cell')), m = p.meta, S = GPUBufferUsage.STORAGE, info = new Float32Array(n * 16), t = Math.tan(m.fov * Math.PI / 360);
  for (let k = 0; k < n; k++) info.set([m.s[k], m.d[k], m.h[k], 0, ...m.P.slice(k * 3, k * 3 + 3), 0, ...m.ahead.slice(k * 3, k * 3 + 3), 0, ...m.right.slice(k * 3, k * 3 + 3), 0], k * 16);
  const R = await b.compute(`struct Place { sdh: vec4f, p: vec4f, ahead: vec4f, right: vec4f } @group(1) @binding(1) var<storage, read> places: array<Place>;
fn value(i: u32) -> vec4f {
  let q = places[i / ${w * h}u]; let x = (f32(i % ${w}u) + .5) / ${w} * 2 - 1; let y = 1 - (f32((i / ${w}u) % ${h}u) + .5) / ${h} * 2; let D = normalize(vec3f(x * ${t}, y * ${t}, 1)); let b = -D.z * ${m.dist.toFixed(4)}; let disc = b * b - ${(m.dist ** 2 - m.radius ** 2).toFixed(6)}; if (disc <= 0) { return vec4f(0); }
  let c = (D * (-b - sqrt(disc)) - vec3f(0, 0, ${m.dist.toFixed(4)})) / ${m.radius}; let n = q.right.xyz * c.x + vec3f(0, 0, 1) * c.y + q.ahead.xyz * c.z; let o = c * ${m.radius};
  return vec4f(.8 * ambient_cube(q.p.xyz + n * ${m.radius}, q.sdh.xy + vec2f(o.z, o.x), q.sdh.z + o.y, n), 1);
}`, n * w * h, [bufferOf(b.d, info, S)]);
  const cols = 4, bw = w * 3 + 10, bh = h + 38, sheet = new Sheet(cols * bw, Math.ceil(n / cols) * bh), rel: number[] = [], relc: number[] = [], sum = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    const x = k % cols * bw, y = Math.floor(k / cols) * bh, o = k * w * h * 4, a = A.slice(o, o + w * h * 4), r = R.slice(o, o + w * h * 4), c = C.slice(o, o + w * h * 4); let sa = 0, sr = 0, sc = 0, e = 0, ec = 0, q = 0;
    for (let i = 0; i < w * h; i++) if (r[i * 4 + 3] > 0 && c[i * 4 + 3] > 0) { q++; sa += a[i * 4 + 1]; sr += r[i * 4 + 1]; sc += c[i * 4 + 1]; e += (r[i * 4 + 1] - a[i * 4 + 1]) ** 2; ec += (r[i * 4 + 1] - c[i * 4 + 1]) ** 2; } else if (r[i * 4 + 3] <= 0) { r.set(a.subarray(i * 4, i * 4 + 4), i * 4); } else r.set([0, 0, 0, 0], i * 4);
    const g = .32 / (sa / q); sheet.put(x, y + 34, w, h, a, g); sheet.put(x + w, y + 34, w, h, r, g); sheet.put(x + 2 * w, y + 34, w, h, c, g); rel.push(sr / sa); relc.push(sr / sc); sum[0] += sa; sum[1] += sr; sum[2] += sc;
    text(x, y + 1, `${m.names[k]}   s ${m.s[k]} d ${m.d[k]} h ${m.h[k]}\nCycles ${(sa / q).toFixed(3)} | game ${(sr / q).toFixed(3)} | mean of cell ${(sc / q).toFixed(3)}, rms ${(Math.sqrt(ec / q) / (sc / q) * 100).toFixed(0)} %`); log(`${m.names[k].padEnd(26)} Cycles ${(sa / q).toFixed(4)}  cell ${(sc / q).toFixed(4)}  game ${(sr / q).toFixed(4)}  game/place ${(sr / sa).toFixed(3)}  game/cell ${(sr / sc).toFixed(3)}  rms to cell ${(Math.sqrt(ec / q) / (sc / q)).toFixed(3)}`);
  }
  log(`balls: sum game / place ${(sum[1] / sum[0]).toFixed(3)}, game / cell ${(sum[1] / sum[2]).toFixed(3)}; geometric mean ${Math.exp(rel.reduce((x, v) => x + Math.log(v), 0) / n).toFixed(3)} and ${Math.exp(relc.reduce((x, v) => x + Math.log(v), 0) / n).toFixed(3)}`);
}

/** ambient_fetch() against traced places that took no part in the fit, by distance from the road and height; then the same with the sun out (its beam and the light of lit trees left out). */
async function placesView(b: Bench) {
  const p = await loadPack(REF + 'places.pack'), lines: string[] = [], S = GPUBufferUsage.STORAGE;
  for (const [set, name] of [['place', 'closed sky'], ['sunPlace', 'sun out']] as const) {
    if (!p.has(set)) continue; const P = await p.get<Float32Array>(set), L = half(await p.get(set === 'place' ? 'light' : 'sunLight')), n = P.length / 4; b.sun(set === 'place' ? 0 : 1);
    const R = await b.compute(`@group(1) @binding(1) var<storage, read> P: array<vec4f>; fn value(i: u32) -> vec4f { let p = P[i / 6u]; let c = ambient_fetch(p.xy, p.z); switch (i % 6u) { case 0u: { return vec4f(c.xp, 1); } case 1u: { return vec4f(c.xn, 1); } case 2u: { return vec4f(c.yp, 1); } case 3u: { return vec4f(c.yn, 1); } case 4u: { return vec4f(c.zp, 1); } default: { return vec4f(c.zn, 1); } } }`, n * 6, [bufferOf(b.d, P, S)]);
    for (const [lo, hi] of [[0, 3], [3, 7], [7, 14], [14, 40]]) for (const [h0, h1] of [[0, 1], [1, 4], [4, 27]]) {
      const sum = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0]); let w = 0, c = 0;
      for (let i = 0; i < n; i++) { const d = Math.abs(P[i * 4 + 1]), h = P[i * 4 + 2]; if (d < lo || d >= hi || h < h0 || h >= h1) continue; const g = P[i * 4 + 3]; w += g; c++; for (let k = 0; k < 6; k++) { const t = L[(i * 6 + k) * 3 + 1], r = R[(i * 6 + k) * 4 + 1], q = sum[k]; q[0] += g * t; q[1] += g * r; q[2] += g * (r - t) ** 2; q[3] += g * L[(i * 6 + k) * 3]; q[4] += g * R[(i * 6 + k) * 4]; } }
      if (c > 100) lines.push(`${name.padEnd(10)} |d| ${lo}..${hi} m, h ${h0}..${h1} m, ${String(c).padStart(5)} places | game / traced for +X -X +Y -Y +Z -Z: green ${sum.map(q => (q[1] / q[0]).toFixed(3)).join(' ')} | red ${sum.map(q => (q[4] / q[3]).toFixed(3)).join(' ')} | rms ${sum.map(q => (Math.sqrt(q[2] / w) / (q[0] / w)).toFixed(2)).join(' ')}`);
    }
  }
  if (p.has('groundPlace')) {                                                                           // ground_light() against places on the ground, sky closed; the small levels must keep the mean
    const P = await p.get<Float32Array>('groundPlace'), L = half(await p.get('groundLight')), n = P.length / 2, lods = [0, 1, 2, 3, 4], sums = [[0, 2.5], [4, 7], [7, 10], [10, 13], [13, 20], [20, 40], [40, 80]].map(r => ({ r, n: 0, t: 0, g: lods.map(() => 0), e: 0 })); b.sun(0);
    for (const lod of lods) {
      const R = await b.compute(`@group(1) @binding(1) var<storage, read> P: array<vec2f>; fn value(i: u32) -> vec4f { return vec4f(ground_light(P[i], ${lod}.0), 1); }`, n, [bufferOf(b.d, P, S)]);
      for (let i = 0; i < n; i++) { const d = Math.abs(P[i * 2 + 1]), z = sums.find(z => d >= z.r[0] && d < z.r[1]); if (!z) continue; const t = L[i * 3 + 1], g = R[i * 4 + 1]; z.g[lod] += g; if (!lod) { z.n++; z.t += t; z.e += (g - t) ** 2; } }
    }
    for (const z of sums) lines.push(`ground |d| ${z.r[0]}..${z.r[1]} m, ${String(z.n).padStart(6)} places | traced ${(z.t / z.n).toFixed(4)} | game / traced at level 0..4: ${z.g.map(g => (g / z.t).toFixed(3)).join(' ')} | rms at level 0 ${(Math.sqrt(z.e / z.n) / (z.t / z.n)).toFixed(2)}`);
  }
  new Sheet(1500, lines.length * 20 + 30); lines.forEach((l, i) => { text(6, 6 + i * 20, l); log(l); });
}

async function main() {
  const gpu = await initGpu(r => log('device lost', r)), L = await loadLight(gpu), b = new Bench(gpu, L), view = q.get('view') ?? 'fog'; log(gpu.name);
  await ({ fog: fogView, sky: skyView, slices: slicesView, ground: groundView, spheres: spheresView, places: placesView } as Record<string, (b: Bench) => Promise<void>>)[view](b); (window as any).__ready = true;
}
main().catch(e => { (window as any).__fail = e.stack || String(e); });
