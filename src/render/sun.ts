/**
 * The low sun: baked visibility of its disc for the whole stage (a volume and a map of the ground), the shadow of the car, beams in the haze. See docs/sun.md.
 *
 *   const sun = new Sun(renderer); await sun.load(loader);      // that is all: afterwards prepare() and encode() are part of every frame
 *
 * Nothing in the renderer changes before the data are there and all pipelines work. When something fails, load() throws, the sun has no shadows and the haze is that of the film.
 */
import type { Loader } from '../core/loader';
import { shader, target } from '../core/gpu';
import { mat4, type Mat4 } from '../core/math';
import { DEPTH, VIEW_BYTES, entry, layoutOf } from './layouts';
import { SHARED } from './shared';
import type { Renderer } from './renderer';
import type { FrameInput } from './parts';
import shaftCode from './wgsl/shaft.wgsl?raw';

type Four = [number, number, number, number];
/** box: u0, a0, u1, a1 in metres (u = to the right of the sun, a = towards it); vol, height, ground: x, y, w, h in the textures */
interface Box { box: Four; vol: Four; height: Four; ground?: Four }
interface BakedSun { name: string; azimuth: number; elevation: number; dir: number[]; right: number[]; ahead: number[]; fine: Box; wide: Box; mean: Box }
interface SunMeta { layers: number; step: number; look: number; volume: { size: [number, number, number]; file: string; columns: number }; ground: { size: [number, number]; file: string }; height: [number, number]; suns: BakedSun[] }

import { mobileShadowSide } from '../core/texture-budget';
const AIR: GPUTextureFormat = 'rg16float', GRAY: GPUTextureFormat = 'r8unorm', RAD = Math.PI / 180, CAR_MAP = mobileShadowSide / 2;
/** Light camera of CarLayer.prepare (cabin.ts): looks at this point of the car (metres in car space) from 6 m away, picture 5.2 m wide, depth from 3 to 9 m. */
const CAR = { at: [0, .1, .75], from: 6, half: 2.6, near: 3, far: 9 };

const TRIANGLE = `struct O { @builtin(position) p: vec4f, @location(0) @interpolate(flat) k: u32 }
@vertex fn v(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> O { var o: O; o.p = vec4f(f32((i << 1u) & 2u) * 2 - 1, f32(i & 2u) * 2 - 1, 0, 1); o.k = k; return o; }`;
/** Depth map of the car at half the size, the part nearest to the sun wins. */
const SHRINK = `@group(0) @binding(0) var t: texture_depth_2d; ${TRIANGLE}
@fragment fn f(o: O) -> @builtin(frag_depth) f32 { let q = vec2i(o.p.xy) * 2; return max(max(textureLoad(t, q, 0), textureLoad(t, q + vec2i(1, 0), 0)), max(textureLoad(t, q + vec2i(0, 1), 0), textureLoad(t, q + vec2i(1, 1), 0))); }`;

export class Sun {
  readonly uniform: GPUBuffer; private f = new Float32Array(64); private meta: SunMeta | null = null;
  /** number of the baked sun that belongs to the sun of this frame, -1 = none: then only the car throws a shadow */
  active = -1; /** video memory of the baked data */ bytes = 0; /** false: load() has not finished, the renderer knows nothing of this */ ready = false;
  /** Beams. strength 0 = the even haze of the film, 1 = as deep as the shadows are; steps through the air, reach in metres; most = brightest place against the film; base = softens the contrast where hardly any sun arrives; wide, fine = how much is kept of the large differences (open road, dark wood) and of the beams themselves */
  readonly beams = { strength: 1, steps: 12, far: 240, most: 2.6, sharp: 6, base: .12, wide: .2, fine: 2.8 };
  private layout!: GPUBindGroupLayout; private pipes: Record<'march' | 'small' | 'mean' | 'blur' | 'done', GPURenderPipeline> | null = null; private bufs: GPUBuffer[] = []; private air: GPUTexture[] = []; private steps: { name: 'march' | 'small' | 'mean' | 'blur' | 'done'; out: GPUTextureView; group: GPUBindGroup }[] = []; private bound: GPUTexture | null = null;
  private carMap!: GPUTexture; private shrink!: GPURenderPipeline; private shrinkGroup!: GPUBindGroup;

  constructor(private R: Renderer) { this.uniform = R.gpu.device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'sun' }); }

  async load(loader: Loader) {
    const R = this.R, d = R.gpu.device, p = await loader.pack<SunMeta>('sun/sun.pack'), m = p.meta;
    const [volume, ground, heights] = await Promise.all([loader.bytes('sun/' + m.volume.file).then(b => this.volume(b, m)), loader.bytes('sun/' + m.ground.file).then(b => this.flat(b, m.ground.size)), p.bytes('height'), this.car(), this.shafts().catch(e => { this.pipes = null; console.error('no beams in the haze:', String(e)); })]);
    const height = d.createTexture({ size: m.height, format: 'r16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label: 'sun, height of the ground' }); d.queue.writeTexture({ texture: height }, heights as BufferSource, { bytesPerRow: m.height[0] * 2 }, m.height);
    this.bytes = m.volume.size.reduce((a, b) => a * b) + m.ground.size[0] * m.ground.size[1] * 4 / 3 + m.height[0] * m.height[1] * 2 + CAR_MAP * CAR_MAP * 4; this.meta = m; this.ready = true;
    R.setSun(this.carMap, this.uniform, { volume, ground, height }); R.before.unshift((enc, i) => { this.prepare(i); this.encodeCar(enc, i); }); if (this.pipes) R.air.push((enc, i) => this.encode(enc, i));
  }

  // ---------------------------------------------------------------- once
  private pipe(label: string, code: string, format: GPUTextureFormat) { const d = this.R.gpu.device, module = shader(d, code, label), depth = format === DEPTH; return d.createRenderPipelineAsync({ label, layout: 'auto', vertex: { module, entryPoint: 'v' }, fragment: { module, entryPoint: 'f', targets: depth ? [] : [{ format }] }, ...(depth ? { depthStencil: { format, depthWriteEnabled: true, depthCompare: 'always' as const } } : {}) }); }
  /** The depth map of the car goes into a texture of its own: the renderer binds that one in every pass, also in the pass that draws the original. */
  private async car() {
    const R = this.R, d = R.gpu.device; this.carMap = target(d, { w: CAR_MAP, h: CAR_MAP, format: DEPTH, label: 'car, seen from the sun' }); this.shrink = await this.pipe('car shadow, half size', SHRINK, DEPTH); this.shrinkGroup = d.createBindGroup({ layout: this.shrink.getBindGroupLayout(0), entries: [{ binding: 0, resource: R.car.shadow.createView() }] });
  }
  private async shafts() {
    const R = this.R, d = R.gpu.device, { tex, uni } = entry; this.layout = layoutOf(R.gpu, 'shaft', [tex(0, 'float', '2d', 2), tex(1, 'depth', '2d', 2), tex(2, 'float', '2d', 2), uni(3, false, 2), tex(4, 'float', '2d', 2)]); this.bufs = [0, 1].map(() => d.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }));
    const module = shader(d, SHARED + '\n' + shaftCode, 'shaft'), layout = d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, this.layout] }), pipe = (entryPoint: string) => d.createRenderPipelineAsync({ label: entryPoint, layout, vertex: { module, entryPoint: 'shaft_vs' }, fragment: { module, entryPoint, targets: [{ format: AIR }] } }); const [march, small, mean, blur, done] = await Promise.all(['march', 'small', 'mean', 'blur', 'done'].map(n => pipe('shaft_' + n))); this.pipes = { march, small, mean, blur, done };
  }
  private async picture(bytes: Uint8Array): Promise<GPUTexture> {
    const d = this.R.gpu.device, b = await createImageBitmap(new Blob([bytes as BlobPart]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), size = [b.width, b.height], U = GPUTextureUsage, t = d.createTexture({ size, format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT, label: 'sun, file' }); d.queue.copyExternalImageToTexture({ source: b }, { texture: t }, size); b.close(); return t;
  }
  /** One full-screen triangle. (Must not be called "draw": the scene takes parts with a method of that name for things that stand in the world.) */
  private blit(enc: GPUCommandEncoder, pipe: GPURenderPipeline, src: GPUTextureView, out: GPURenderPassColorAttachment, instance = 0) { const p = enc.beginRenderPass({ colorAttachments: [out] }); p.setPipeline(pipe); p.setBindGroup(0, this.R.gpu.device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: src }] })); p.draw(3, 1, 0, instance); p.end(); }
  /** A picture of tiles with three layers each (red, green, blue; square roots) becomes a volume with one channel. */
  private async volume(bytes: Uint8Array, m: SunMeta): Promise<GPUTexture> {
    const d = this.R.gpu.device, [w, h, n] = m.volume.size, c = m.volume.columns, [src, pipe] = await Promise.all([this.picture(bytes), this.pipe('sun volume', `@group(0) @binding(0) var t: texture_2d<f32>; ${TRIANGLE} @fragment fn f(o: O) -> @location(0) vec4f { let q = o.k / 3u; let x = textureLoad(t, vec2u(o.p.xy) + vec2u((q % ${c}u) * ${w}u, (q / ${c}u) * ${h}u), 0)[o.k % 3u]; return vec4f(x * x); }`, GRAY)]);
    const out = d.createTexture({ size: [w, h, n], dimension: '3d', format: GRAY, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, label: 'sun, volume' }), from = src.createView(), to = out.createView(), enc = d.createCommandEncoder();
    for (let k = 0; k < n; k++) this.blit(enc, pipe, from, { view: to, depthSlice: k, loadOp: 'clear', storeOp: 'store' }, k); d.queue.submit([enc.finish()]); d.queue.onSubmittedWorkDone().then(() => src.destroy()); return out;
  }
  /** Square roots to values, with smaller levels for the distance. */
  private async flat(bytes: Uint8Array, [w, h]: [number, number]): Promise<GPUTexture> {
    const d = this.R.gpu.device, head = `@group(0) @binding(0) var t: texture_2d<f32>; ${TRIANGLE} @fragment fn f(o: O) -> @location(0) vec4f`; const [src, first, next] = await Promise.all([this.picture(bytes), this.pipe('sun ground', `${head} { let x = textureLoad(t, vec2u(o.p.xy), 0).r; return vec4f(x * x); }`, GRAY), this.pipe('sun ground, smaller', `${head} { let q = vec2u(o.p.xy) * 2u; return (textureLoad(t, q, 0) + textureLoad(t, q + vec2u(1, 0), 0) + textureLoad(t, q + vec2u(0, 1), 0) + textureLoad(t, q + vec2u(1, 1), 0)) * .25; }`, GRAY)]);
    const levels = Math.floor(Math.log2(Math.min(w, h))) - 2, out = d.createTexture({ size: [w, h], format: GRAY, mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, label: 'sun, ground' }), v = (k: number) => out.createView({ baseMipLevel: k, mipLevelCount: 1 }), enc = d.createCommandEncoder();
    for (let k = 0; k < levels; k++) this.blit(enc, k ? next : first, k ? v(k - 1) : src.createView(), { view: v(k), loadOp: 'clear', storeOp: 'store' }); d.queue.submit([enc.finish()]); d.queue.onSubmittedWorkDone().then(() => src.destroy()); return out;
  }

  // ---------------------------------------------------------------- every frame
  /** Whoever sits in the car (or looks over its bonnet) must see where the road goes: this share of the ground mist of the evening is left out there. */
  seat = .75; private clear = 0;
  /** Uniforms: which of the baked suns shines, where the car throws its shadow. */
  prepare(i: FrameInput) {
    const c = i.camera, k = i.car, clear = Math.hypot(c[12] - k[12], c[13] - k[13], c[14] - k[14]) < 2.6 ? this.seat : 0; if (clear !== this.clear && this.R.ambient) { this.clear = clear; this.R.gpu.queue.writeBuffer(this.R.ambient.params, 12, new Float32Array([clear])); }
    const f = this.f, m = this.meta, D = i.sunDir, l = Math.hypot(D[0], D[1], D[2]) || 1; let best = -1, near = Math.cos(6 * RAD); m?.suns.forEach((s, k) => { const c = (s.dir[0] * D[0] + s.dir[1] * D[1] + s.dir[2] * D[2]) / l; if (c > near) { near = c; best = k; } }); this.active = best; f[2] = 0;
    if (m && best >= 0) {
      const s = m.suns[best], [W, H] = m.volume.size, [hw, hh] = m.height, [gw, gh] = m.ground.size, part = (r: Four, w: number, h: number) => [r[0] / w, r[1] / h, r[2] / w, r[3] / h], box = (b: Box) => [b.box[0], b.box[1], 1 / (b.box[2] - b.box[0]), 1 / (b.box[3] - b.box[1]), ...part(b.vol, W, H), ...part(b.height, hw, hh)], B = s.fine.box, soft = 8;
      f.set([s.right[0], s.right[1], 1, 1 / m.step, s.ahead[0], s.ahead[1], 1 / m.layers, m.look, ...box(s.fine), ...box(s.wide), ...part(s.mean.vol, W, H), ...part(s.fine.ground!, gw, gh), (B[2] - B[0]) / soft, (B[3] - B[1]) / soft, .5 / s.wide.vol[2], .5 / s.wide.vol[3]]);
    }
    f.set(this.carMatrix(i), 44); f.set([CAR.half * 2, CAR.far - CAR.near, i.sun > 0 && this.R.car.car.sets.size ? 1 : 0, .8 * RAD], 60); this.R.gpu.queue.writeBuffer(this.uniform, 0, f);
  }
  /** World to the depth map of the car, the same camera as in CarLayer.prepare. */
  private carMatrix(i: FrameInput): Mat4 {
    const D = i.sunDir, c = i.car, l = [0, 1, 2].map(k => D[0] * c[k * 4] + D[1] * c[k * 4 + 1] + D[2] * c[k * 4 + 2]), cam = mat4.lookAlong(mat4.create(), [CAR.at[0] + l[0] * CAR.from, CAR.at[1] + l[1] * CAR.from, CAR.at[2] + l[2] * CAR.from], [-l[0], -l[1], -l[2]], [0, 0, 1]), h = CAR.half;
    const m = mat4.mul(mat4.create(), mat4.ortho(mat4.create(), -h, h, -h, h, CAR.near, CAR.far), mat4.invRigid(mat4.create(), cam)); return mat4.mul(mat4.create(), m, mat4.invRigid(mat4.create(), c));
  }
  private encodeCar(enc: GPUCommandEncoder, i: FrameInput) { if (i.sun <= 0 || !this.R.car.car.sets.size) return; const p = enc.beginRenderPass({ label: 'car shadow, half size', colorAttachments: [], depthStencilAttachment: { view: this.carMap.createView(), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'store' } }); p.setPipeline(this.shrink); p.setBindGroup(0, this.shrinkGroup); p.draw(3); p.end(); }

  /** Beams, between the world and its fog. */
  encode(enc: GPUCommandEncoder, i: FrameInput) {
    const R = this.R, b = this.beams, d = R.gpu.device, P = this.pipes; if (!P || this.active < 0 || i.sun < .01 || b.strength <= 0) { R.shaft = null; return; }
    if (this.bound !== R.t.color) {
      const w = Math.ceil(R.rw / 2), h = Math.ceil(R.rh / 2), t = (k: number, w: number, h: number) => d.createTexture({ size: [Math.max(w, 1), Math.max(h, 1)], format: AIR, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, label: 'shaft ' + k }); this.bound = R.t.color; this.air.forEach(x => x.destroy());
      this.air = [t(0, w, h), t(1, w, h), t(2, Math.ceil(w / 8), Math.ceil(h / 8)), t(3, Math.ceil(w / 8), Math.ceil(h / 8))]; const v = this.air.map(x => x.createView()), color = R.t.color.createView(), depth = R.t.depth.createView(), white = R.white.createView();
      const g = (src: GPUTextureView, buf: number, mean = white) => d.createBindGroup({ layout: this.layout, label: 'shaft', entries: [{ binding: 0, resource: color }, { binding: 1, resource: depth }, { binding: 2, resource: src }, { binding: 3, resource: { buffer: this.bufs[buf] } }, { binding: 4, resource: mean }] });
      this.steps = [{ name: 'march', out: v[0], group: g(white, 0) }, { name: 'small', out: v[2], group: g(v[0], 0) }, { name: 'mean', out: v[3], group: g(v[2], 0) }, { name: 'mean', out: v[2], group: g(v[3], 1) }, { name: 'blur', out: v[1], group: g(v[0], 0) }, { name: 'done', out: v[0], group: g(v[1], 1, v[2]) }];
    }
    this.bufs.forEach((q, k) => R.gpu.queue.writeBuffer(q, 0, new Float32Array([b.far, b.steps, b.strength, b.most, k ? 0 : 1, k ? 1 : 0, b.sharp, b.base, b.wide, b.fine, 0, 0])));
    for (const s of this.steps) { const p = enc.beginRenderPass({ label: 'shaft ' + s.name, colorAttachments: [{ view: s.out, loadOp: 'clear', storeOp: 'store' }], timestampWrites: R.timer.pass(s.name === 'march' ? 'shaft' : 'shaft blur') }); p.setPipeline(P[s.name]); p.setBindGroup(0, R.group, [R.main.slot * VIEW_BYTES]); p.setBindGroup(1, s.group); p.draw(3); p.end(); }
    R.shaft = this.air[0];
  }
}
