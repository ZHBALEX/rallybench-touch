/** The picture: all passes of a frame in their order. See docs/ARCHITECTURE.md. */
import type { Gpu } from '../core/gpu';
import { FULLSCREEN, Timer, bufferOf, shader, target } from '../core/gpu';
import type { Loader } from '../core/loader';
import { Textures } from '../core/textures';
import { mobileRender } from '../core/texture-budget';
import { cross, dot, halton, mat4, norm, type Mat4, type Vec3 } from '../core/math';
import { burning } from '../damage/parts';
import { DEPTH, FRAME_BYTES, HDR, VIEW_BYTES, depthState, entry, layoutOf, MOVE } from './layouts';
import { ViewData } from './view';
import { Scatter, type ViewOptions } from './scatter';
import { loadAmbient, type Ambient } from './ambient';
import { CarLayer } from './cabin';
import { FilmPost, HERO, OUTSIDE } from './post/film';
import { SHARED } from './shared';
import type { FrameInput, ViewTarget, WorldPart, WorldView } from './parts';
import passCode from './wgsl/passes.wgsl?raw';
import taaCode from './wgsl/taa.wgsl?raw';
import motionCode from './wgsl/motion.wgsl?raw';

export { SHARED } from './shared';
export type { FrameInput } from './parts';
export interface RenderOptions { width: number; height: number; /** size of the world picture before the anti-aliasing / size of the output */ scale: number }
export interface SunBaked { volume: GPUTexture; ground: GPUTexture; height: GPUTexture }
export interface ViewSpec { name: string; target: ViewTarget; /** null = depth only */ format?: GPUTextureFormat | null; /** the camera matrix contains a reflection (mirror, cube faces) */ mirrored?: boolean; far?: number; /** which plants, null = none */ scatter?: Partial<ViewOptions> | null }

const SLOTS = 48;

export class Renderer {
  private readonly compact = mobileRender();
  readonly textures: Textures; readonly timer: Timer; readonly frameLayout: GPUBindGroupLayout; readonly scatter: Scatter; private frameBuf: GPUBuffer; private viewBuf: GPUBuffer; private sunBuf: GPUBuffer; private frameData = new Float32Array(FRAME_BYTES / 4); private lit: [number, number, number] = [1, 1, 1]; private frameU32 = new Uint32Array(this.frameData.buffer);
  readonly views: ViewData[] = Array.from({ length: SLOTS }, () => new ViewData()); frame = 0; private slots = 0; ambient!: Ambient; group!: GPUBindGroup; private noise: GPUTexture; private samplers: GPUSampler[]; private sunMap: GPUTexture; private sunBaked: SunBaked; readonly white: GPUTexture;
  private pass1: GPUBindGroupLayout; private taaLayout: GPUBindGroupLayout; private mbLayout: GPUBindGroupLayout; private pipes: Record<string, GPURenderPipeline> = {}; private taaBuf: GPUBuffer; private mbBuf: [GPUBuffer, GPUBuffer];
  t!: Record<'color' | 'depth' | 'fogged' | 'motion' | 'world', GPUTexture> & { blurA?: GPUTexture; hist: [GPUTexture, GPUTexture] }; opt: RenderOptions = { width: 0, height: 0, scale: 1 }; rw = 0; rh = 0; reset = true; readonly main: WorldView; readonly car: CarLayer; input: FrameInput | null = null; film: FilmPost | null = null; /** the last picture before lens and film, for tests */ hdr!: GPUTexture; private blitPipe!: GPURenderPipeline; halfPipe!: GPURenderPipeline; private carPrev = mat4.create(); private ghostPrev = mat4.create(); private ghostSeen = false; private groups = new Map<string, GPUBindGroup>(); private shaftBound: GPUTexture | null = null;
  /** everything that stands in the world, drawn in this order */
  readonly parts: WorldPart[] = [];
  /** passes that run before the world is drawn: shadows of the sun, mirror, cube around the car */
  readonly before: ((enc: GPUCommandEncoder, i: FrameInput) => void)[] = [];
  /** passes after the world is drawn and before the fog is put over it: share of the sun that reaches the air, result in `shaft` */
  readonly air: ((enc: GPUCommandEncoder, i: FrameInput) => void)[] = []; shaft: GPUTexture | null = null;
  /** passes that draw into the finished, blurred picture of the world: water, smoke and dirt in the air, with motion blur and smooth edges of their own (colour only, alpha stays). front = depth of the bonnet when the camera sits in the car */
  readonly over: ((enc: GPUCommandEncoder, i: FrameInput, picture: GPUTexture, front: GPUTexture | null) => void)[] = [];
  /** group 1 of the ground shaders */
  readonly aroundLayout: GPUBindGroupLayout; readonly aroundNone: GPUBindGroup;

  constructor(readonly gpu: Gpu) {
    const d = gpu.device, { tex, smp, uni } = entry; this.textures = new Textures(gpu); this.timer = new Timer(gpu);
    this.frameLayout = layoutOf(gpu, 'frame', [uni(0), uni(1, true, 7, VIEW_BYTES), smp(2), smp(3), smp(4, 'comparison'), tex(5), tex(6, 'depth', '2d-array'), uni(7), tex(8, 'float', '3d'), tex(9), uni(10), tex(11, 'float', '3d'), tex(12), tex(13), tex(14), tex(15)]);
    this.frameBuf = d.createBuffer({ size: FRAME_BYTES, usage: 72, label: 'frame' }); this.viewBuf = d.createBuffer({ size: VIEW_BYTES * SLOTS, usage: 72, label: 'views' }); this.sunBuf = d.createBuffer({ size: 256, usage: 72, label: 'sun' });
    this.samplers = [d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }), d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }), d.createSampler({ compare: 'greater-equal', magFilter: 'linear', minFilter: 'linear' })];
    this.noise = blueNoise(gpu); this.sunMap = target(d, { w: 16, h: 16, layers: 2, format: DEPTH, label: 'sun map' });
    const one = (dimension: GPUTextureDimension) => { const t = d.createTexture({ size: [1, 1, 1], dimension, format: 'rgba8unorm', usage: 6, label: 'white' }); gpu.queue.writeTexture({ texture: t }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 256 }, [1, 1]); return t; }; this.white = one('2d'); this.sunBaked = { volume: one('3d'), ground: this.white, height: this.white };
    this.aroundLayout = layoutOf(gpu, 'around', [tex(0, 'float', '2d', 2), tex(1, 'float', 'cube', 2)]); this.aroundNone = this.aroundGroup(target(d, { w: 1, h: 1, format: HDR }), target(d, { w: 1, h: 1, layers: 6, format: HDR }));
    this.scatter = new Scatter(gpu, this.frameLayout, SHARED); this.main = this.addView({ name: 'main', target: 'main', far: 900, scatter: { lodMin: 0, lodMax: 3, maxDist: 320, minSize: .0011 } }); this.parts.push(this.plants());
    const F2 = 2; this.pass1 = layoutOf(gpu, 'pass', [tex(0, 'float', '2d', F2), tex(1, 'depth', '2d', F2), tex(2, 'float', '2d', F2)]); this.taaLayout = layoutOf(gpu, 'taa', [tex(0, 'float', '2d', F2), tex(1, 'depth', '2d', F2), tex(2, 'float', '2d', F2), uni(3, false, F2)]); this.mbLayout = layoutOf(gpu, 'motion blur', [tex(0, 'float', '2d', F2), tex(1, 'float', '2d', F2), uni(2, false, F2)]);
    this.taaBuf = d.createBuffer({ size: 160, usage: 72 }); this.mbBuf = [d.createBuffer({ size: 16, usage: 72 }), d.createBuffer({ size: 16, usage: 72 })];
    const m = shader(d, SHARED + passCode, 'passes'), full = (name: string, module: GPUShaderModule, entryPoint: string, formats: GPUTextureFormat[], l1: GPUBindGroupLayout | null, ds?: GPUDepthStencilState) => this.pipes[name] = d.createRenderPipeline({ label: name, layout: d.createPipelineLayout({ bindGroupLayouts: l1 ? [this.frameLayout, l1] : [this.frameLayout] }), vertex: { module, entryPoint: 'fs_vertex' }, fragment: { module, entryPoint, targets: formats.map(format => ({ format })) }, ...(ds ? { depthStencil: ds } : {}) });
    full('sky', m, 'sky', [HDR], null, depthState(false, 'greater-equal')); full('fog', m, 'fog', [HDR], this.pass1); full('mirrorFog', m, 'mirror_fog', [HDR], this.pass1); full('down', m, 'down', [HDR], this.pass1); full('copy', m, 'copy', [HDR], this.pass1); full('show', m, 'show', [gpu.canvasFormat], this.pass1); full('raw', m, 'raw', [HDR], this.pass1);
    this.halfPipe = d.createRenderPipeline({ label: 'half', layout: d.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.pass1] }), vertex: { module: m, entryPoint: 'fs_vertex' }, fragment: { module: m, entryPoint: 'copy', targets: [{ format: 'rgba8unorm-srgb' }] } });
    this.blitPipe = d.createRenderPipeline({ label: 'blit', layout: d.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.pass1] }), vertex: { module: m, entryPoint: 'fs_vertex' }, fragment: { module: m, entryPoint: 'copy_world', targets: [{ format: HDR }, { format: MOVE, writeMask: 0 }] }, depthStencil: depthState(false, 'always') });
    const fsv = passCode.slice(passCode.indexOf('@vertex'), passCode.indexOf('@fragment')); full('taa', shader(d, SHARED + taaCode + fsv, 'taa'), 'taa', [HDR, HDR], this.taaLayout); full('blur', shader(d, SHARED + motionCode + fsv, 'motion blur'), 'blur', [HDR], this.mbLayout);
    this.car = new CarLayer(this); this.parts.unshift(this.car.part());
  }

  async load(loader: Loader) {
    // Film pipelines and ambient maps are independent. Both use the same
    // manifest and cache, and neither needs the scene's frame bind group.
    [this.film, this.ambient] = await Promise.all([
      FilmPost.create(this.gpu.device, loader, this.gpu.canvasFormat).catch(e => { console.warn('no film look:', String(e)); return null; }),
      loadAmbient(this.gpu, loader, this.textures),
    ]);
    this.bindFrame();
    await Promise.all([this.scatter.load(loader, this.textures).catch(e => console.warn('no plants yet:', String(e))), this.car.load(loader)]);
  }
  bindFrame() {
    const a = this.ambient, v = (t: GPUTexture, dimension?: GPUTextureViewDimension) => t.createView(dimension ? { dimension } : {});
    this.group = this.gpu.device.createBindGroup({ layout: this.frameLayout, label: 'frame', entries: [{ binding: 0, resource: { buffer: this.frameBuf } }, { binding: 1, resource: { buffer: this.viewBuf, size: VIEW_BYTES } }, { binding: 2, resource: this.samplers[0] }, { binding: 3, resource: this.samplers[1] }, { binding: 4, resource: this.samplers[2] }, { binding: 5, resource: v(this.noise) }, { binding: 6, resource: v(this.sunMap, '2d-array') }, { binding: 7, resource: { buffer: this.sunBuf } }, { binding: 8, resource: v(this.sunBaked.volume, '3d') }, { binding: 9, resource: v(this.sunBaked.ground) }, { binding: 15, resource: v(this.sunBaked.height) }, { binding: 10, resource: { buffer: a.params } }, { binding: 11, resource: v(a.volume) }, { binding: 12, resource: v(a.open) }, { binding: 13, resource: v(a.sky) }, { binding: 14, resource: v(a.ground) }] });
  }

  resize(o: RenderOptions) {
    if (o.width === this.opt.width && o.height === this.opt.height && o.scale === this.opt.scale) return; const same = this.t && o.width === this.opt.width && o.height === this.opt.height; this.opt = o; const d = this.gpu.device, W = o.width, H = o.height, w = this.rw = Math.max(8, Math.round(W * o.scale / 2) * 2), h = this.rh = Math.max(8, Math.round(H * o.scale / 2) * 2); this.groups.clear(); const inner = () => ({ color: target(d, { w, h, format: HDR, label: 'world color' }), depth: target(d, { w, h, format: DEPTH, label: 'world depth' }), fogged: target(d, { w, h, format: HDR, label: 'world fogged' }) });
    if (same) { this.t.color.destroy(); this.t.depth.destroy(); this.t.fogged.destroy(); Object.assign(this.t, inner()); return; }   // only the inner resolution changes: the history stays
    if (this.t) for (const t of Object.values(this.t).flat()) t.destroy();
    // Mobile samples the world at level 0. The windscreen has its own mip chain.
    // Keep the intermediate HDR target only for the two-pass desktop shutter.
    const intermediate = this.compact ? {} : { blurA: target(d, { w: W, h: H, format: HDR, label: 'blur a' }) };
    this.film?.resize(W, H, W, H); this.t = { ...inner(), motion: target(d, { w: W, h: H, format: HDR, label: 'motion' }), ...intermediate, world: target(d, { w: W, h: H, format: HDR, mips: this.compact ? 1 : 6, label: 'world' }), hist: [target(d, { w: W, h: H, format: HDR, label: 'history 0' }), target(d, { w: W, h: H, format: HDR, label: 'history 1' })] }; this.reset = true;
  }

  /** Uniforms of the frame and of the main view. */
  prepare(i: FrameInput) {
    this.input = i; if (i.cut) this.reset = true;
    const f = this.frameData, q = this.gpu.queue, n = this.frame++, j = n % 16 + 1, jx = halton(j, 2) - .5, jy = halton(j, 3) - .5, c = i.car, lit = burning(i.damage, this.lit);
    f.set([...i.sunDir, i.sun, ...i.sunColor, i.sky, c[12], c[13], c[14], i.time, c[0], c[1], c[2], i.rain, c[4], c[5], c[6], 1, c[8], c[9], c[10], i.fog, ...i.road, ...i.wind, 0, i.sd[0], i.sd[1], i.speed, i.dt, (i.lamps?.head ?? 0) * lit[0], (i.lamps?.aux ?? 0) * lit[1], (i.state?.brake ?? 0) > .04 ? lit[2] : 0, (i.lamps?.tail ?? 0) * lit[2]]); this.frameU32[31] = n; q.writeBuffer(this.frameBuf, 0, f);
    const v = this.main.data; for (const p of this.parts) p.prepare?.(i); v.set(i.camera, { tanX: i.tanX, tanY: i.tanY, near: i.near ?? .08 }, this.rw, this.rh, jx, jy, 0, i.lodScale); if (v.jumped) this.reset = true; this.writeView(this.main.slot);
    if (this.ambient.haze !== (i.haze ?? .8)) { this.ambient.haze = i.haze ?? .8; q.writeBuffer(this.ambient.params, 7 * 16 + 12, new Float32Array([this.ambient.haze])); }
  }
  /** Finished picture as background of a pass that has a depth buffer; alpha 0 = world. */
  blitInto(p: GPURenderPassEncoder, src: GPUTextureView, offsets: number[]) { p.setPipeline(this.blitPipe); p.setBindGroup(0, this.group, offsets); p.setBindGroup(1, this.pictureGroup(src)); p.draw(3); }
  /** Group 1 of the full-screen passes that read one picture. */
  pictureGroup(src: GPUTextureView) { return this.gpu.device.createBindGroup({ layout: this.pass1, entries: [{ binding: 0, resource: src }, { binding: 1, resource: this.t.depth.createView() }, { binding: 2, resource: this.noise.createView() }] }); }
  /** Level m of a picture from the level before. */
  down(enc: GPUCommandEncoder, t: GPUTexture, m: number) { const v = (k: number) => t.createView({ baseMipLevel: k, mipLevelCount: 1 }); this.fullscreen(enc, 'down', [v(m)], this.pictureGroup(v(m - 1))); }
  writeView(slot: number) { this.gpu.queue.writeBuffer(this.viewBuf, slot * VIEW_BYTES, this.views[slot].f); }
  cone(v: ViewData) { const f = v.forward, l = Math.hypot(f[0], f[1]); const h = Math.atan(Math.hypot(v.lens.tanX, v.lens.tanY)) + Math.abs(Math.asin(Math.min(1, Math.abs(f[2])))) * .5; if (l < .3 || h > 1.5) return null; return { x: f[0] / l, y: f[1] / l, cos: Math.cos(h), sin: Math.sin(h) }; }

  private bind(key: string, layout: GPUBindGroupLayout, res: (GPUTextureView | GPUBuffer)[]): GPUBindGroup { let g = this.groups.get(key); if (!g) { g = this.gpu.device.createBindGroup({ layout, label: key, entries: res.map((r, binding) => ({ binding, resource: 'mapState' in r ? { buffer: r } : r })) }); this.groups.set(key, g); } return g; }
  fullscreen(enc: GPUCommandEncoder, name: string, out: GPUTextureView[], group: GPUBindGroup | null, slot = this.main.slot, load: GPULoadOp = 'clear', label = name) {
    const p = enc.beginRenderPass({ label, colorAttachments: out.map(view => ({ view, loadOp: load, storeOp: 'store', clearValue: [0, 0, 0, 0] })), timestampWrites: this.timer.pass(label) }); p.setPipeline(this.pipes[name]); p.setBindGroup(0, this.group, [slot * VIEW_BYTES]); if (group) p.setBindGroup(1, group); p.draw(3); p.end();
  }

  /** What the wet ground reflects: mirrored picture and cube. */
  aroundGroup(mirror: GPUTexture, cube: GPUTexture): GPUBindGroup { return this.gpu.device.createBindGroup({ layout: this.aroundLayout, label: 'around', entries: [{ binding: 0, resource: mirror.createView() }, { binding: 1, resource: cube.createView({ dimension: 'cube' }) }] }); }
  /** Light of the sun: depth map of the car (2d-array), uniform, baked visibility (volume over the stage, fine map of the ground, height of the ground). Bindings 6 - 9 and 15 of group 0. */
  setSun(map: GPUTexture | null, uniform: GPUBuffer, baked?: SunBaked) { if (map) this.sunMap = map; this.sunBuf = uniform; if (baked) this.sunBaked = baked; if (this.ambient) this.bindFrame(); }

  /** A new camera for the world. Set `view.data` every frame, then writeView(view.slot), then encodeView(). */
  addView(o: ViewSpec): WorldView {
    const slot = this.slots++, format = o.format === undefined ? HDR : o.format, frontFace: GPUFrontFace = o.mirrored ? 'cw' : 'ccw'; if (slot >= SLOTS) throw new Error('too many views');
    return { name: o.name, target: o.target, slot, data: this.views[slot], format, frontFace, around: this.aroundNone, far: o.far ?? 900, scatter: o.scatter === null ? null : this.scatter.addView({ name: o.name, lodMin: 2, lodMax: 3, maxDist: 160, minSize: .01, formats: format ? [format] : [], depthOnly: !format, frontFace, ...o.scatter }) };
  }
  /** Draw the world into a picture: choose what is visible, all parts, sky. The matrices of the view must have been written before. */
  encodeView(enc: GPUCommandEncoder, w: WorldView, color: GPUTextureView | null, depth: GPUTextureView, sky = true) {
    const off = [w.slot * VIEW_BYTES]; for (const q of this.parts) q.cull?.(enc, w);
    const p = enc.beginRenderPass({ label: w.name, colorAttachments: color ? [{ view: color, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] : [], depthStencilAttachment: { view: depth, depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'store' }, timestampWrites: this.timer.pass(w.name) });
    for (const q of this.parts) { p.setBindGroup(0, this.group, off); q.draw(p, w); } if (color && sky) { p.setPipeline(this.pipes.sky); p.setBindGroup(0, this.group, off); p.draw(3); } for (const q of this.parts) if (q.late) { p.setBindGroup(0, this.group, off); q.late(p, w); } p.end();
  }
  private plants(): WorldPart {
    const S = this.scatter, made = new Map<WorldView, GPUBindGroup>(); return { name: 'plants',
      cull: (enc, w) => { const v = w.scatter; if (!v || !S.instances) return; S.reset(enc, v); const c = enc.beginComputePass({ label: 'cull', timestampWrites: this.timer.pass('cull') }); S.cull(c, v, this.group, [w.slot * VIEW_BYTES], w.data.pos, w.target === 'shadow' ? null : this.cone(w.data), w.target === 'main' && v.maskTexture !== null); c.end(); },
      draw: (pass, w) => { const v = w.scatter; if (!v || !S.instances) return; if (!v.bundle || made.get(w) !== this.group) { v.bundle = S.bundle(v, this.group, [w.slot * VIEW_BYTES]); made.set(w, this.group); } pass.executeBundles([v.bundle]); } };
  }

  /** The world layer up to the finished, blurred picture in t.world. */
  world(enc: GPUCommandEncoder, i: FrameInput) {
    const t = this.t, view = this.main.data, v = (x: GPUTexture, m = 0) => x.createView({ baseMipLevel: m, mipLevelCount: 1 }); this.car.encodeShadow(enc, i); for (const f of this.before) f(enc, i); this.car.encodeMask(enc, i);
    this.encodeView(enc, this.main, v(t.color), v(t.depth));
    for (const f of this.air) f(enc, i); const shaft = this.shaft ?? this.white; if (shaft !== this.shaftBound) { this.groups.delete('fog'); this.shaftBound = shaft; }
    this.fullscreen(enc, 'fog', [v(t.fogged)], this.bind('fog', this.pass1, [v(t.color), v(t.depth), v(shaft)]));
    // resolve over time, blur along the motion
    const a = this.frame & 1, step = mat4.create(), inv = mat4.create(), g = i.ghost;
    // relative to the cameras: prev = step * (rel + cam) - camPrev
    const cam = view.pos, f = new Float32Array(40), put = (at: number, now: Mat4, was: Mat4) => { mat4.mul(step, was, mat4.invert(inv, now)); f.set(step, at); for (let k = 0; k < 3; k++) f[at + 12 + k] = step[k] * cam[0] + step[4 + k] * cam[1] + step[8 + k] * cam[2] + step[12 + k] - (cam[k] - view.f[68 + k]); mat4.copy(was, now); }; f[0] = this.reset ? 1 : 0; f[1] = this.opt.scale < .95 ? 1.6 : 2.4; f[2] = this.opt.width; f[3] = this.opt.height; put(4, i.car, this.carPrev); if (g) { if (!this.ghostSeen) mat4.copy(this.ghostPrev, g.car); put(20, g.car, this.ghostPrev); } this.ghostSeen = !!g; this.gpu.queue.writeBuffer(this.taaBuf, 0, f); this.reset = false;
    this.fullscreen(enc, 'taa', [v(t.hist[a]), v(t.motion)], this.bind('taa' + a, this.taaLayout, [v(t.fogged), v(t.depth), v(t.hist[1 - a]), this.taaBuf]));
    const sh = i.dt > 0 ? i.shutter / Math.max(i.dt, 1 / 240) : 0;
    this.gpu.queue.writeBuffer(this.mbBuf[0], 0, new Float32Array([sh, t.blurA ? 9 : 5, 0, .12]));
    this.fullscreen(enc, 'blur', [v(t.blurA ?? t.world)], this.bind('mb' + a, this.mbLayout, [v(t.hist[a]), v(t.motion), this.mbBuf[0]]), this.main.slot, 'clear', 'blur wide');
    if (t.blurA) {
      this.gpu.queue.writeBuffer(this.mbBuf[1], 0, new Float32Array([sh, 5, 1, .12]));
      this.fullscreen(enc, 'blur', [v(t.world)], this.bind('mb2', this.mbLayout, [v(t.blurA), v(t.motion), this.mbBuf[1]]), this.main.slot, 'clear', 'blur fine');
    }
    if (!i.cockpit || !this.car.car.sets.size) for (const f of this.over) f(enc, i, t.world, null);
    for (let m = 1; m < t.world.mipLevelCount; m++) this.fullscreen(enc, 'down', [v(t.world, m)], this.bind('down' + m, this.pass1, [v(t.world, m - 1), v(t.depth), v(this.noise)]), this.main.slot, 'clear', 'down');
  }
  /** The whole frame, to the canvas. */
  render(i: FrameInput, out: GPUTextureView) { const enc = this.gpu.device.createCommandEncoder(); this.timer.begin(); this.prepare(i); this.car.prepare(i); this.world(enc, i); const hdr = this.hdr = this.car.encode(enc, i, this.t.world); if (this.film && this.useFilm) { const look = i.look ?? (i.cockpit ? HERO : OUTSIDE); if (i.cut) this.film.cut(); this.film.render(enc, hdr.createView({ baseMipLevel: 0, mipLevelCount: 1 }), out, { ...look, grain: look.grain * (i.grain ?? 1), autoExposure: i.autoExposure ?? 1, time: i.time, frame: this.frame, dt: i.dt }); } else this.show(enc, hdr, out); const done = this.timer.end(enc); this.gpu.queue.submit([enc.finish()]); done(); }
  useFilm = true;
  /** Copy a rgba16float picture to the CPU (tests). */
  async read(t: GPUTexture): Promise<{ w: number; h: number; data: Uint16Array }> {
    const d = this.gpu.device, row = Math.ceil(t.width * 8 / 256) * 256, tmp = target(d, { w: t.width, h: t.height, format: HDR, usage: 1 | 16 }), b = d.createBuffer({ size: row * t.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), enc = d.createCommandEncoder();
    this.fullscreen(enc, 'raw', [tmp.createView()], this.pictureGroup(t.createView({ baseMipLevel: 0, mipLevelCount: 1 }))); enc.copyTextureToBuffer({ texture: tmp }, { buffer: b, bytesPerRow: row }, [t.width, t.height]); d.queue.submit([enc.finish()]);
    await b.mapAsync(GPUMapMode.READ); const src = new Uint8Array(b.getMappedRange()), out = new Uint8Array(t.width * t.height * 8); for (let y = 0; y < t.height; y++) out.set(src.subarray(y * row, y * row + t.width * 8), y * t.width * 8); b.unmap(); b.destroy(); tmp.destroy(); return { w: t.width, h: t.height, data: new Uint16Array(out.buffer) };
  }
  /** Test output without the film look. */
  show(enc: GPUCommandEncoder, src: GPUTexture, out: GPUTextureView) { this.fullscreen(enc, 'show', [out], this.pictureGroup(src.createView({ baseMipLevel: 0, mipLevelCount: 1 }))); }
}

/** 128 x 128 noise whose neighbours differ as much as possible, made once at start (void and cluster in a cheap form: filtered white noise, ranks restored). */
function blueNoise(gpu: Gpu): GPUTexture {
  const n = 128, N = n * n, out = new Uint8Array(N * 4); let seed = 7; const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 3266489917 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
  for (let c = 0; c < 4; c++) {
    let a = new Float32Array(N).map(rnd); for (let it = 0; it < 7; it++) {
      const b = new Float32Array(N); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, w = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const g = Math.exp(-(i * i + j * j) / 2.2); s += a[((y + j) & 127) * n + ((x + i) & 127)] * g; w += g; } b[y * n + x] = a[y * n + x] - s / w; }
      const o = Array.from(b.keys()).sort((p, q) => b[p] - b[q]); o.forEach((k, r) => a[k] = (r + .5) / N);
    }
    for (let k = 0; k < N; k++) out[k * 4 + c] = Math.floor(a[k] * 256);
  }
  const t = gpu.device.createTexture({ size: [n, n], format: 'rgba8unorm', usage: 6, label: 'blue noise' }); gpu.queue.writeTexture({ texture: t }, out, { bytesPerRow: n * 4 }, [n, n]); return t;
}
