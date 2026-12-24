/** Proof page for the outside of the car (public/assets/car/exterior*). A small renderer of its own, so that the files are tested alone; pipeline/car/out_ref.py renders the same views with Cycles.
 *    /test/car_out.html?view=lit | base | nrm | geo | orm | emit | prt | cavity | open | back      back = faces seen from behind in magenta, prt = light under an even white sky (sum of the 24 lobes), &lobe=3 = one lobe only
 *    &cam=34 | front | rear | side | left | r34 | wheel | chase | top | hero   (car_out_cams.json)   &lod=1   &ex=1 (exposure of `lit`)   &flat=1 (without the normal map)   &cull=0
 *    &lamps=head,aux,rear,brake,indicator,reverse   &steer=20 &spin=40 &heave=.05 (degrees, metres)   &sets=exterior,cabin,driver,wheel   &dir=/assets/car   &at=x,y,z &az= &el= &dist= &fov= (own camera: point, degrees, metres)
 *  Mouse: drag = turn around the car, wheel = distance. The light is the sky of the film (car_out_sky.ts) above a ground of albedo .12. */
import { loadPack } from '../src/core/pack';
import CAMS from './car_out_cams.json';
import { SKY } from './car_out_sky';

const q = new URLSearchParams(location.search), num = (k: string, v: number) => q.has(k) ? Number(q.get(k)) : v, rad = Math.PI / 180;
const VIEWS = ['lit', 'base', 'nrm', 'geo', 'orm', 'emit', 'prt', 'cavity', 'open', 'back'], view = Math.max(0, VIEWS.indexOf(q.get('view') ?? 'lit')), SETS = (q.get('sets') ?? 'exterior').split(','), dir = (q.get('dir') ?? '/assets/car') + '/', lod = num('lod', 0), lamps = new Set((q.get('lamps') ?? '').split(','));

type M4 = Float32Array; type V3 = number[];
const mul = (a: M4, b: M4): M4 => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const move = (t: V3): M4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...t, 1]);
const rot = (axis: number, a: number): M4 => { const c = Math.cos(a), s = Math.sin(a), m = move([0, 0, 0]), i = (axis + 1) % 3, j = (axis + 2) % 3; m[i * 4 + i] = c; m[i * 4 + j] = s; m[j * 4 + i] = -s; m[j * 4 + j] = c; return m; };
const sub = (a: V3, b: V3) => a.map((x, i) => x - b[i]), dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V3, b: V3) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: V3) => { const l = Math.hypot(...a); return a.map(x => x / l); };

const WGSL = /* wgsl */`
struct Un { vp: mat4x4f, eye: vec4f, opt: vec4f, ground: vec4f, gbox: vec4f, ray0: vec4f, ray1: vec4f, ray2: vec4f }                               // opt: view, exposure, lobe, flat
struct Node { r0: vec4f, r1: vec4f, r2: vec4f, lo: vec4f, size: vec4f }
@group(0) @binding(0) var<uniform> U: Un; @group(0) @binding(1) var<storage, read> nodes: array<Node>; @group(0) @binding(2) var S: sampler; @group(0) @binding(3) var<uniform> L: array<vec4f, 48>; @group(0) @binding(4) var env: texture_2d<f32>; @group(0) @binding(5) var W: sampler; @group(0) @binding(6) var shade: texture_2d<f32>;
@group(1) @binding(0) var tBase: texture_2d<f32>; @group(1) @binding(1) var tNrm: texture_2d<f32>; @group(1) @binding(2) var tOrm: texture_2d<f32>; @group(1) @binding(3) var tEmit: texture_2d<f32>; @group(1) @binding(4) var tPrt: texture_2d_array<f32>; @group(1) @binding(5) var<uniform> scale: array<vec4f, 6>;
struct Draw { a: vec4f, tint: vec4f }                                                                      // a: node, kind, strength of the lamp, -
@group(2) @binding(0) var<uniform> D: Draw;
fn oct(e: vec2f) -> vec3f { var n = vec3f(e, 1 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0); n.y += select(t, -t, n.y >= 0); return normalize(n); }
struct Vo { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) t: vec4f, @location(3) uv: vec2f }
@vertex fn vs(@location(0) v: vec4f, @location(1) nq: vec2f, @location(2) tq: vec4f, @location(3) uv: vec2f) -> Vo {
  let N = nodes[u32(D.a.x)]; let p = vec4f(N.lo.xyz + N.size.xyz * v.xyz, 1); let n = oct(nq); let t = oct(tq.xy); var o: Vo; o.p = vec3f(dot(N.r0, p), dot(N.r1, p), dot(N.r2, p));
  o.n = vec3f(dot(N.r0.xyz, n), dot(N.r1.xyz, n), dot(N.r2.xyz, n)); o.t = vec4f(dot(N.r0.xyz, t), dot(N.r1.xyz, t), dot(N.r2.xyz, t), sign(tq.z)); o.uv = uv; o.pos = U.vp * vec4f(o.p, 1); return o;
}
fn sky(d: vec3f, rough: f32) -> vec3f { let c = textureSampleLevel(env, W, vec2f(.5 + atan2(d.x, d.y) / 6.2831853, .5 - asin(clamp(d.z, -1, 1)) / 3.1415927), max(rough * 7.0 - .3, 0)).rgb; return mix(U.ground.rgb, c, smoothstep(-.01 - rough * .5, .01 + rough * .5, d.z)); }
fn F(c: f32) -> f32 { return .04 + .96 * pow(1 - c, 5.0); }
fn shade_car(i: Vo) -> vec4f {
  let kind = u32(D.a.y); var g = normalize(i.n); let v = normalize(U.eye.xyz - i.p); let vw = i32(U.opt.x); let b = textureSample(tBase, S, i.uv).rgb; let q = textureSample(tNrm, S, i.uv).rgb; let o = textureSample(tOrm, S, i.uv).rgb; let e = textureSample(tEmit, S, i.uv).rgb * D.a.z;
  let t = normalize(i.t.xyz - g * dot(g, i.t.xyz)); let bt = cross(g, t) * i.t.w; let k = q.rg * 2 - 1; var n = normalize(t * k.x + bt * k.y + g * sqrt(max(1 - dot(k, k), 0.0))); if (U.opt.w > .5) { n = g; }
  var sum = 0.0; var E = vec3f(0); var dir = vec3f(0); var w = 0.0;
  for (var j = 0u; j < 8u; j++) { let p = textureSample(tPrt, S, i.uv, j).rgb; for (var c = 0u; c < 3u; c++) { let l = j * 3u + c; let T = p[c] * p[c] * scale[l >> 2u][l & 3u]; if (U.opt.z < 0 || u32(U.opt.z) == l) { sum += T; } let x = L[l].rgb * T; E += x; let y = dot(x, vec3f(.2126, .7152, .0722)); dir += L[24u + l].xyz * y; w += y; } }
  let open = clamp(sum * 1.1, 0.0, 1.0);
  switch (vw) { case 1: { return vec4f(b, 1); } case 2: { return vec4f(n * .5 + .5, 1); } case 3: { return vec4f(g * .5 + .5, 1); } case 4: { return vec4f(o, 1); } case 5: { return vec4f(e, 1); } case 6: { return vec4f(vec3f(sum), 1); } case 7: { return vec4f(vec3f(q.b), 1); } case 8: { return vec4f(vec3f(open), 1); } default: {} }
  if (dot(n, v) < .02) { n = normalize(n + v * (.02 - dot(n, v))); }
  let len = length(dir); if (len > 0) { let s = len / max(w, 1e-6); let d = dir / len; E *= max(1 - s + s * max(dot(n, d), 0.0), .05) / max(1 - s + s * max(dot(g, d), 0.0), .15); }
  if (kind == 3u) {                                                                                        // panes and stickers: dirt or print covers, the rest is a mirror and lets the background through
    if (dot(g, v) < 0) { g = -g; n = -n; } let f = F(max(dot(n, v), 0.0)); let c = o.r; let r = sky(reflect(-v, n), .02) * open; return vec4f((b * E * c + r * f * (1 - c * .8) + e) * U.opt.y, 1 - (1 - c) * (1 - f) * dot(D.tint.rgb, vec3f(.333)));
  }
  let NoV = max(dot(n, v), .02); let F0 = mix(vec3f(.04), b, o.b); let r = reflect(-v, n); let hor = clamp(1 + 1.2 * dot(r, g), 0.0, 1.0); let ro = o.g; let k0 = vec4f(-1, -.0275, -.572, .022) * ro + vec4f(1, .0425, 1.04, -.04); let a4 = min(k0.x * k0.x, exp2(-9.28 * NoV)) * k0.x + k0.y; let ab = vec2f(-1.04, 1.04) * a4 + k0.zw;
  var c = b * (1 - o.b) * E * q.b + sky(r, ro) * (F0 * ab.x + ab.y) * hor * hor * open * q.b;
  if (o.r > .01) { let f = F(NoV) * o.r; c = c * (1 - f) + sky(r, clamp(.04 + .65 * (1 - o.r), .03, .5)) * f * hor * open; }
  return vec4f((c + e) * U.opt.y, 1);
}
@fragment fn fs_back(i: Vo, @builtin(front_facing) f: bool) -> @location(0) vec4f { if (!f) { return vec4f(1, 0, 1, 1); } return vec4f(vec3f(.12 + .5 * abs(dot(normalize(i.n), normalize(U.eye.xyz - i.p)))), 1); }
@fragment fn fs(i: Vo) -> @location(0) vec4f { return shade_car(i); }
@fragment fn fs_mirror(i: Vo) -> @location(0) vec4f { let g = normalize(i.n); let v = normalize(U.eye.xyz - i.p); if (U.opt.x > 0) { return shade_car(i); } return vec4f(sky(reflect(-v, g), 0) * vec3f(.84, .86, .86) * U.opt.y, 1); }
struct So { @builtin(position) pos: vec4f, @location(0) q: vec2f }
@vertex fn vs_sky(@builtin(vertex_index) k: u32) -> So { let q = vec2f(f32((k << 1u) & 2u) * 2 - 1, f32(k & 2u) * 2 - 1); return So(vec4f(q, 1, 1), q); }
@fragment fn fs_sky(i: So) -> @location(0) vec4f { if (U.opt.x > 0) { return vec4f(.03, .03, .035, 1); } return vec4f(sky(normalize(U.ray0.xyz + U.ray1.xyz * i.q.x + U.ray2.xyz * i.q.y), 0) * U.opt.y, 1); }
struct Go { @builtin(position) pos: vec4f, @location(0) p: vec3f }
@vertex fn vs_ground(@builtin(vertex_index) k: u32) -> Go { let c = vec2f(f32(k & 1u), f32(k >> 1u)) * 80 - 40; var o: Go; o.p = vec3f(c, 0); o.pos = U.vp * vec4f(o.p, 1); return o; }
@fragment fn fs_ground(i: Go) -> @location(0) vec4f {
  let u = vec2f((i.p.x - U.gbox.x) / (U.gbox.y - U.gbox.x), (U.gbox.w - i.p.y) / (U.gbox.w - U.gbox.z)); let a = textureSampleLevel(shade, S, u, 0).r; let s = select(1.0, a, all(u > vec2f(0)) && all(u < vec2f(1)));
  if (U.opt.x == 6) { return vec4f(vec3f(s), 1); } if (U.opt.x > 0) { return vec4f(.03, .03, .035, 1); } return vec4f(U.ground.rgb * s * U.opt.y, 1); }`;
const POST = /* wgsl */`
@group(0) @binding(0) var hdr: texture_2d<f32>; @group(0) @binding(1) var<uniform> Q: vec4f;
fn enc(c: vec3f) -> vec3f { return select(1.055 * pow(max(c, vec3f(0)), vec3f(1 / 2.4)) - .055, c * 12.92, c < vec3f(.0031308)); }
@vertex fn full(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2 - 1, f32(i & 2u) * 2 - 1, 0, 1); }
@fragment fn show(@builtin(position) p: vec4f) -> @location(0) vec4f { let c = textureLoad(hdr, vec2u(p.xy), 0).rgb; if (Q.x == 0) { return vec4f(enc(1 - exp(-c)), 1); } if (Q.x == 1 || Q.x == 5 || Q.x == 6) { return vec4f(enc(c), 1); } return vec4f(c, 1); }`;
const MIP = `@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var s: sampler; struct O { @builtin(position) p: vec4f, @location(0) u: vec2f }
@vertex fn v(@builtin(vertex_index) i: u32) -> O { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return O(vec4f(q.x * 2 - 1, 1 - q.y * 2, 0, 1), q); } @fragment fn f(o: O) -> @location(0) vec4f { return textureSample(t, s, o.u); }`;

async function main() {
  const adapter = (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))!; const d = await adapter.requestDevice({ requiredLimits: { maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 30), maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 1 << 30) } });
  d.addEventListener('uncapturederror', e => console.error((e as GPUUncapturedErrorEvent).error.message)); const cv = document.getElementById('v') as HTMLCanvasElement, cx = cv.getContext('webgpu')!, fmt = navigator.gpu.getPreferredCanvasFormat(); cx.configure({ device: d, format: fmt, alphaMode: 'opaque' });
  const buf = (a: ArrayBufferView, usage: number) => { const n = (a.byteLength + 3) & ~3, b = d.createBuffer({ size: Math.max(16, n), usage: usage | 8 }), u = new Uint8Array(n); u.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); d.queue.writeBuffer(b, 0, u); return b; };
  const S = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 }), wrap = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat' });
  const mm = d.createShaderModule({ code: MIP }), mp = new Map<string, GPURenderPipeline>(), missing: string[] = [];
  const mips = (t: GPUTexture) => { let p = mp.get(t.format); if (!p) mp.set(t.format, p = d.createRenderPipeline({ layout: 'auto', vertex: { module: mm }, fragment: { module: mm, targets: [{ format: t.format }] } })); const e = d.createCommandEncoder();
    for (let l = 0; l < t.depthOrArrayLayers; l++) for (let m = 1; m < t.mipLevelCount; m++) { const V = (k: number) => t.createView({ dimension: '2d', baseArrayLayer: l, arrayLayerCount: 1, baseMipLevel: k, mipLevelCount: 1 }), r = e.beginRenderPass({ colorAttachments: [{ view: V(m), loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(p); r.setBindGroup(0, d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: V(m - 1) }, { binding: 1, resource: S }] })); r.draw(3); r.end(); } d.queue.submit([e.finish()]); };
  async function pictures(names: string[], srgb: boolean, stand: number[]): Promise<GPUTexture> {
    const usage = 4 | 2 | 16, format: GPUTextureFormat = srgb ? 'rgba8unorm-srgb' : 'rgba8unorm';
    try { let t: GPUTexture | null = null; for (let i = 0; i < names.length; i++) { const r = await fetch(dir + names[i] + '.avif'); if (!r.ok || !(r.headers.get('content-type') ?? '').includes('image')) throw 0; const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); t ??= d.createTexture({ size: [b.width, b.height, names.length], format, usage, mipLevelCount: Math.floor(Math.log2(b.width)) + 1 }); d.queue.copyExternalImageToTexture({ source: b }, { texture: t, origin: [0, 0, i] }, [b.width, b.height]); b.close(); } mips(t!); return t!; }
    catch { missing.push(names[0]); const t = d.createTexture({ size: [1, 1, names.length], format, usage }); for (let i = 0; i < names.length; i++) d.queue.writeTexture({ texture: t, origin: [0, 0, i] }, new Uint8Array(stand), {}, [1, 1]); return t; }
  }

  // ---------------------------------------------------------------- light: the sky of the film as a small picture, its mean colours in the 24 lobes, light on the ground
  const raw = Uint8Array.from(atob(SKY.data), c => c.charCodeAt(0)), SW = SKY.w, SH = SKY.h, img = new Float32Array(SW * SH * 3); for (let i = 0; i < SW * SH; i++) { const f = 2 ** (raw[i * 4 + 3] - 136); for (let c = 0; c < 3; c++) img[i * 3 + c] = raw[i * 4 + c] * f; }
  const EL = [-25, 8, 45], lobes = new Float32Array(192), wsum = new Float64Array(24), E = [0, 0, 0];
  for (let y = 0; y < SH / 2; y++) for (let x = 0; x < SW; x++) {
    const el = (.5 - (y + .5) / SH) * Math.PI, az = ((x + .5) / SW - .5) * 2 * Math.PI, dw = Math.cos(el), k = (y * SW + x) * 3, ed = el / rad, t0 = Math.min(1, Math.max(0, (ed - EL[0]) / 33)), t1 = Math.min(1, Math.max(0, (ed - EL[1]) / 37)), B = [Math.cos(Math.PI / 2 * t0) ** 2, ed < EL[1] ? Math.sin(Math.PI / 2 * t0) ** 2 : Math.cos(Math.PI / 2 * t1) ** 2, Math.sin(Math.PI / 2 * t1) ** 2];
    for (let j = 0; j < 8; j++) { const da = Math.abs(((az / rad - 45 * j + 540) % 360 + 360) % 360 - 180); if (da >= 45) continue; const A = Math.cos(Math.PI / 2 * da / 45) ** 2; for (let b = 0; b < 3; b++) { const w = A * B[b] * dw, i = b * 8 + j; wsum[i] += w; for (let c = 0; c < 3; c++) lobes[i * 4 + c] += w * img[k + c]; } }
    for (let c = 0; c < 3; c++) E[c] += img[k + c] * Math.sin(el) * dw;
  }
  for (let i = 0; i < 24; i++) { for (let c = 0; c < 3; c++) lobes[i * 4 + c] /= wsum[i]; const az = (i % 8) * 45 * rad, el = Math.max(EL[i >> 3], 3) * rad; lobes.set([Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)], 96 + i * 4); }
  const ground = E.map(x => .12 * x * (Math.PI / SH) * (2 * Math.PI / SW) / Math.PI);
  const half = (v: number) => { const f = new Float32Array([v]), x = new Uint32Array(f.buffer)[0], e = ((x >> 23) & 255) - 112; return e <= 0 ? 0 : Math.min(e, 30) << 10 | (x >> 13) & 1023; }, env = d.createTexture({ size: [SW, SH], format: 'rgba16float', usage: 6, mipLevelCount: 8 });
  for (let m = 0, w = SW, h = SH, a = img; m < 8 && h >= 1; m++) { const o = new Uint16Array(w * h * 4); for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = half(a[i * 3 + c]); o[i * 4 + 3] = 15360; } d.queue.writeTexture({ texture: env, mipLevel: m }, o, { bytesPerRow: w * 8 }, [w, h]);
    const W = w >> 1, H = h >> 1, b = new Float32Array(Math.max(1, W * H) * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0, n = 0; for (let dy = -1; dy < 3; dy++) for (let dx = -1; dx < 3; dx++) { const yy = Math.min(h - 1, Math.max(0, y * 2 + dy)), g = (dx === -1 || dx === 2 ? 1 : 3) * (dy === -1 || dy === 2 ? 1 : 3); s += a[(yy * w + (x * 2 + dx + w) % w) * 3 + c] * g; n += g; } b[(y * W + x) * 3 + c] = s / n; } w = W; h = H; a = b; }

  // ---------------------------------------------------------------- files
  const V: GPUVertexBufferLayout[] = [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm16x2' }, { shaderLocation: 2, offset: 12, format: 'snorm8x4' }, { shaderLocation: 3, offset: 16, format: 'unorm16x2' }] }];
  const t2 = (binding: number, viewDimension: GPUTextureViewDimension = '2d'): GPUBindGroupLayoutEntry => ({ binding, visibility: 2, texture: { viewDimension } }), ub = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: 3, buffer: { type: 'uniform' } }), sa = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: 2, sampler: {} });
  const l0 = d.createBindGroupLayout({ entries: [ub(0), { binding: 1, visibility: 1, buffer: { type: 'read-only-storage' } }, sa(2), ub(3), t2(4), sa(5), t2(6)] }), l1 = d.createBindGroupLayout({ entries: [t2(0), t2(1), t2(2), t2(3), t2(4, '2d-array'), ub(5)] }), l2 = d.createBindGroupLayout({ entries: [ub(0)] }), mod = d.createShaderModule({ code: WGSL });
  const pipe = (vs: string, fs: string, cullMode: GPUCullMode, groups: GPUBindGroupLayout[], glass = false) => d.createRenderPipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: groups }), vertex: { module: mod, entryPoint: vs, buffers: vs === 'vs' ? V : [] }, fragment: { module: mod, entryPoint: fs, targets: [{ format: 'rgba16float', ...(glass ? { blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: {} } as GPUBlendState } : {}) }] }, primitive: { topology: vs === 'vs_ground' ? 'triangle-strip' : 'triangle-list', cullMode }, depthStencil: { format: 'depth32float', depthWriteEnabled: !glass, depthCompare: vs === 'vs_sky' ? 'less-equal' : 'less' }, multisample: { count: 4 } });
  const G = [l0, l1, l2], solid = pipe('vs', view === 9 ? 'fs_back' : 'fs', num('cull', 1) && view !== 9 ? 'back' : 'none', G), mirror = pipe('vs', 'fs_mirror', 'back', G), pane = pipe('vs', 'fs', 'none', G, view === 0), floor = pipe('vs_ground', 'fs_ground', 'none', [l0]), heaven = pipe('vs_sky', 'fs_sky', 'none', [l0], true);
  interface Part { set: number; node: number; draw: any; group: GPUBindGroup } const sets: { vb: GPUBuffer; ib: GPUBuffer; group: GPUBindGroup; meta: any }[] = [], nodes: any[] = [], parts: Part[] = []; const KIND: Record<string, number> = { opaque: 0, mirror: 1, lamp: 2, glass: 3 }, T0 = performance.now();
  for (const s of SETS) {
    const p = await loadPack(`${dir}${s}.pack`), m = p.meta, sc = new Float32Array(24).fill(1); (m.prtScale ?? []).forEach((x: number, i: number) => { sc[i] = x; });
    const [b, n, o, e, prt] = await Promise.all([pictures([s + '_base'], true, [150, 150, 150, 255]), pictures([s + '_nrm'], false, [128, 128, 255, 255]), pictures([s + '_orm'], false, [0, 130, 0, 255]), pictures([s + '_emit'], true, [0, 0, 0, 255]), pictures([0, 1, 2, 3, 4, 5, 6, 7].map(i => `${s}_prt${i}`), false, [52, 52, 52, 255])]); if (missing.includes(s + '_prt0')) sc.fill(1);
    sets.push({ meta: m, vb: buf(await p.bytes('vb'), 32), ib: buf(await p.bytes('ib'), 16), group: d.createBindGroup({ layout: l1, entries: [b, n, o, e].map((t, binding) => ({ binding, resource: t.createView() as GPUBindingResource })).concat([{ binding: 4, resource: prt.createView({ dimension: '2d-array' }) }, { binding: 5, resource: { buffer: buf(sc, 64) } }]) }) });
    for (const x of m.nodes) { nodes.push(x); for (const w of x.draws) { if ((w.lod ?? 0) !== lod || !(w.kind in KIND)) continue; const on = w.kind === 'lamp' && (lamps.has(w.light) || lamps.has('all') || view === 5) ? (w.strength ?? 1) * (m.emitScale ?? 1) : 0; parts.push({ set: sets.length - 1, node: nodes.length - 1, draw: w, group: d.createBindGroup({ layout: l2, entries: [{ binding: 0, resource: { buffer: buf(new Float32Array([nodes.length - 1, KIND[w.kind], on, 0, ...(w.tint ?? [1, 1, 1]), 1]), 64) } }] }) }); } }
  }
  const gm = sets[0].meta.groundAO ?? { x0: -1, x1: 1, y0: -1, y1: 1 }, shade = await pictures(['ground_ao'], false, [255, 255, 255, 255]);

  // ---------------------------------------------------------------- pose, camera, picture
  const steer = -num('steer', 0) * rad, spin = -num('spin', 0) * rad, heave = num('heave', 0), nd = new Float32Array(nodes.length * 20);
  nodes.forEach((n, i) => { const c = n.pivot ?? [0, 0, 0], left = n.name.endsWith('l'); let m = move([0, 0, 0]); if (/^(wheel|hub)_/.test(n.name)) { m = move([0, 0, heave]); if (n.name.includes('_f')) m = mul(m, rot(2, steer)); if (n.name.startsWith('wheel_')) m = mul(m, rot(0, spin)); } if (n.name.startsWith('arm_')) m = rot(1, (left ? 1 : -1) * Math.asin(heave / .37));
    const w = mul(mul(move(c), m), move(c.map((x: number) => -x))); for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) nd[i * 20 + r * 4 + k] = w[k * 4 + r]; nd.set([...n.lo, 0, ...n.size, 0], i * 20 + 12); });
  const un = d.createBuffer({ size: 176, usage: 72 }), g0 = d.createBindGroup({ layout: l0, entries: [{ binding: 0, resource: { buffer: un } }, { binding: 1, resource: { buffer: buf(nd, 128) } }, { binding: 2, resource: S }, { binding: 3, resource: { buffer: buf(lobes, 64) } }, { binding: 4, resource: env.createView() }, { binding: 5, resource: wrap }, { binding: 6, resource: shade.createView() }] });
  const pm = d.createShaderModule({ code: POST }), show = d.createRenderPipeline({ layout: 'auto', vertex: { module: pm }, fragment: { module: pm, targets: [{ format: fmt }] } }), pq = buf(new Float32Array([view, 0, 0, 0]), 64);
  const cam = (CAMS as unknown as Record<string, [V3, V3, number]>)[q.get('cam') ?? '34'] ?? CAMS['34'], aim = q.has('at') ? q.get('at')!.split(',').map(Number) : cam[1] as V3, off = sub(cam[0] as V3, aim); let dist = num('dist', Math.hypot(...off)), az = q.has('az') ? num('az', 0) * rad : Math.atan2(off[0], off[1]), el = q.has('el') ? num('el', 10) * rad : Math.asin(off[2] / Math.hypot(...off)); const fov = num('fov', cam[2] as number);
  let color!: GPUTexture, flat!: GPUTexture, depth!: GPUTexture;
  function frame() {
    const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio); if (!color || cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; const t = (format: GPUTextureFormat, sampleCount: number, usage: number) => d.createTexture({ size: [w, h], format, sampleCount, usage }); color = t('rgba16float', 4, 16); flat = t('rgba16float', 1, 20); depth = t('depth32float', 4, 16); }
    const eye = [aim[0] + dist * Math.sin(az) * Math.cos(el), aim[1] + dist * Math.cos(az) * Math.cos(el), aim[2] + dist * Math.sin(el)], f = unit(sub(aim, eye)), r = unit(cross(f, [0, 0, 1])), u = cross(r, f), near = .03, far = 200, tx = 1 / Math.tan(fov / 2 * rad), ty = tx * w / h;
    const view4 = new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1]), P = new Float32Array([tx, 0, 0, 0, 0, ty, 0, 0, 0, 0, far / (near - far), -1, 0, 0, near * far / (near - far), 0]);
    d.queue.writeBuffer(un, 0, new Float32Array([...mul(P, view4), ...eye, 1, view, num('ex', 1), num('lobe', -1), num('flat', 0), ...ground, 1, gm.x0, gm.x1, gm.y0, gm.y1, ...f, 0, ...r.map(x => x / tx), 0, ...u.map(x => x / ty), 0]));
    const e = d.createCommandEncoder(), bg = view === 0 ? [.25, .28, .32] : [.03, .03, .035], p = e.beginRenderPass({ colorAttachments: [{ view: color.createView(), resolveTarget: flat.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [...bg, 1] }], depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 } }); p.setBindGroup(0, g0); p.setPipeline(heaven); p.draw(3);
    if (num('ground', 1)) { p.setPipeline(floor); p.draw(4); } let tris = 0;
    for (const k of [0, 1, 2, 3]) { p.setPipeline([solid, mirror, solid, pane][k]); for (const x of parts) { if (KIND[x.draw.kind] !== k) continue; const s = sets[x.set]; p.setBindGroup(1, s.group); p.setBindGroup(2, x.group); p.setVertexBuffer(0, s.vb); p.setIndexBuffer(s.ib, 'uint32'); p.drawIndexed(x.draw.count, 1, x.draw.first); tris += x.draw.count / 3; } }
    p.end(); const s = e.beginRenderPass({ colorAttachments: [{ view: cx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] }); s.setPipeline(show); s.setBindGroup(0, d.createBindGroup({ layout: show.getBindGroupLayout(0), entries: [{ binding: 0, resource: flat.createView() }, { binding: 1, resource: { buffer: pq } }] })); s.draw(3); s.end(); d.queue.submit([e.finish()]);
    document.getElementById('t')!.textContent = q.has('clean') ? '' : `${VIEWS[view]}  ${tris} triangles, ${parts.length} draws${missing.length ? '  missing: ' + missing.join(' ') : ''}`;
  }
  frame(); addEventListener('resize', frame); cv.addEventListener('pointermove', e => { if (!e.buttons) return; az -= e.movementX * .006; el = Math.min(1.5, Math.max(-.1, el + e.movementY * .006)); frame(); }); cv.addEventListener('wheel', e => { dist = Math.min(40, Math.max(.4, dist * Math.exp(e.deltaY * .001))); frame(); e.preventDefault(); }, { passive: false });
  await d.queue.onSubmittedWorkDone(); console.log(`ready in ${Math.round(performance.now() - T0)} ms, missing: ${missing.join(' ') || 'nothing'}`); (window as any).__ready = true;
}
main().catch(e => { console.error(String(e?.stack ?? e)); document.getElementById('t')!.textContent = String(e); (window as any).__ready = true; });
