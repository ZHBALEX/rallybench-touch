/**
 * Water in the air around the car: what the tyres throw, sheets out of puddles, mist behind the car. See docs/fx.md.
 *
 *   const fx = new Effects(renderer); await fx.load(loader);      // that is all: afterwards everything runs with every picture
 *
 * src/fx/emit.ts makes a short list of jobs out of the state of the car, compute shaders make drops and mist out of it, move and light them, and two passes draw them over the finished picture of the world
 * (after anti-aliasing and motion blur, which would wash out drops that are thinner than a pixel; edges and motion blur of their own).
 */
import { isPhone, mobileRender } from '../core/texture-budget';
import { shader, target } from '../core/gpu';
import type { Loader } from '../core/loader';
import { AMOUNT, DROP_JOBS, Emitter, JOB, MOMENTS, SLOT, SLOTS, STRIPS } from '../fx/emit';
import { CLOUD, CLOUDS, Clouds } from '../fx/clouds';
import birthCode from '../fx/birth.wgsl?raw';
import cloudCode from '../fx/cloud.wgsl?raw';
import commonCode from '../fx/common.wgsl?raw';
import drawCode from '../fx/draw.wgsl?raw';
import lightCode from '../fx/light.wgsl?raw';
import makeCode from '../fx/make.wgsl?raw';
import moveCode from '../fx/move.wgsl?raw';
import flameCode from '../fx/flame.wgsl?raw';
import rainCode from '../fx/rain.wgsl?raw';
import sheetCode from '../fx/sheet.wgsl?raw';
import steamCode from '../fx/steam.wgsl?raw';
import { centrePoint, Track } from '../world/track';
import type { Bits } from './bits';
import { DEPTH, HDR, VIEW_BYTES, entry, layoutOf } from './layouts';
import type { FrameInput } from './parts';
import type { Renderer } from './renderer';
import { SHARED } from './shared';

// Carry the exact ring sizes into WGSL: birth and move use size - 1 as a mask.
const mobile = mobileRender(), phone = mobile && isPhone();
const DROPS = mobile ? 32768 : 65536, PUFFS = mobile ? 8192 : 16384, STREAKS = mobile ? 81920 : 163840;
const limits = `const DROPS = ${DROPS}u; const PUFFS = ${PUFFS}u; const STREAKS = ${STREAKS}u;`;
// Emitter scales the area represented by each parcel to keep the spray visible.
const maxRoom = mobile ? .5 : 1;
const DROP_LIFE = 1.6, PUFF_LIFE = 2.7, WHERE: GPUTextureFormat = 'rg16float', LOW = phone ? 7 : 6, PATTERN = 1024, FOLDS = 256, ROWS = 24, RAIN = 9000;

/** Remembers how many things were born until when, so only the living part of a ring is looked at. */
class Ring {
  total = 0; private t: number[] = []; private n: number[] = [];
  constructor(readonly size: number, readonly life: number) {}
  clear() { this.t.length = this.n.length = 0; }
  /** births at the clock t → place of the first new one, of the first living one, number of the living ones */
  add(t: number, births: number): [number, number, number] {
    const head = this.total; if (births) { this.t.push(t); this.n.push(head); this.total += births; } while (this.t.length && this.t[0] < t - this.life) { this.t.shift(); this.n.shift(); }
    const from = Math.max(this.t.length ? this.n[0] : this.total, this.total - this.size); return [head % this.size, from % this.size, this.total - from];
  }
}

export class Effects {
  readonly emit = new Emitter(); /** for measurements, what is left out: 1 drops, 2 parcels of mist, 4 rain, 8 sheets, 16 everything that is computed, 32 picture of the mist, 64 all that is drawn over the world, 128 the mist over it, 256 clouds after a blow */ skip = 0; private drops = new Ring(DROPS, DROP_LIFE); private puffs = new Ring(PUFFS, PUFF_LIFE); private f = new Float32Array(72); private u = new Uint32Array(this.f.buffer);
  private uniform!: GPUBuffer; private jobs!: GPUBuffer; private args!: GPUBuffer; private compute!: GPUBindGroup; private birthLayout!: GPUBindGroupLayout; private drawLayout!: GPUBindGroupLayout; private streaks!: GPUBuffer; private blobs!: GPUBuffer; private birth!: GPUBindGroup;
  private pipe!: Record<'birthDrops' | 'birthPuffs' | 'moveDrops' | 'movePuffs' | 'moveClouds' | 'settle', GPUComputePipeline>; private blobPipe!: GPURenderPipeline; private mistPipe!: GPURenderPipeline; private streakPipe!: GPURenderPipeline; private sheetPipe!: GPURenderPipeline; private rainPipe!: GPURenderPipeline; private flamePipe!: GPURenderPipeline; private veilPipe!: GPURenderPipeline; private steamPipe!: GPURenderPipeline; private pattern!: GPUTexture; private smeared!: GPUTexture; private folds!: GPUTexture; private wrap!: GPUSampler; private slots!: GPUBuffer; private strips!: GPUBuffer; private none!: GPUTexture; private light: GPUTexture | null = null; private where!: GPUTexture; private groups = new Map<string, GPUBindGroup>(); private bound: unknown[] = [];
  private busy = false; private alive = [0, 0, 0]; private fog = [0, 0, 0]; private rain = 0; /** pictures of another size, still in use until the next picture */ private old: GPUTexture[] = []; private back = 1 / 60; private gain = 0; private flame = 0; private length = 0; private pops: { t: number; size: number }[] = []; private at = centrePoint();

  /** solid bits share the pass that moves everything */
  private bits: Bits | undefined; private clouds: Clouds | null = null; private cloudList!: GPUBuffer;

  constructor(private R: Renderer) {}

  async load(_loader: Loader) {
    const R = this.R; this.bits = R.parts.find(p => p.name === 'bits') as Bits | undefined; const d = R.gpu.device, U = GPUBufferUsage, { tex, uni, sto, rw } = entry, buf = (label: string, size: number, usage: number) => d.createBuffer({ label, size, usage });
    this.uniform = buf('fx', 288, U.UNIFORM | U.COPY_DST); this.jobs = buf('fx jobs', this.emit.f.byteLength, U.STORAGE | U.COPY_DST); this.args = buf('fx draws', 32, U.STORAGE | U.INDIRECT | U.COPY_DST);
    const drops = buf('fx drops', DROPS * 64, U.STORAGE), puffs = buf('fx mist', PUFFS * 64, U.STORAGE); this.streaks = buf('fx streaks', STREAKS * 48, U.STORAGE); this.blobs = buf('fx blobs', PUFFS * 48, U.STORAGE); this.slots = buf('fx wheels', SLOTS * SLOT * 4, U.STORAGE | U.COPY_DST); this.strips = buf('fx sheets', STRIPS * 4, U.STORAGE | U.COPY_DST); this.none = target(d, { w: 1, h: 1, format: DEPTH, label: 'fx no bonnet' }); this.cloudList = buf('fx clouds', CLOUDS * CLOUD * 4, U.STORAGE | U.COPY_DST);
    this.birthLayout = layoutOf(R.gpu, 'fx birth', [uni(0, false, 4), sto(1, 4), rw(2), rw(3)]); const moveLayout = layoutOf(R.gpu, 'fx move', [uni(0, false, 4), sto(1, 4), rw(2), rw(3), rw(4), rw(5), rw(6)]); this.drawLayout = layoutOf(R.gpu, 'fx draw', [uni(0, false, 3), sto(1, 1), sto(2, 1), tex(3, 'depth', '2d', 2), tex(4, 'depth', '2d', 2), tex(5, 'float', '2d', 3), tex(6, 'float', '2d', 3), tex(7, 'float', '2d', 2), entry.smp(8), sto(9, 1), sto(10, 1), tex(11, 'float', '2d', 2), tex(12, 'float', '2d', 2)]);
    const b = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } }); this.birth = d.createBindGroup({ label: 'fx birth', layout: this.birthLayout, entries: [b(0, this.uniform), b(1, this.jobs), b(2, drops), b(3, puffs)] }); this.compute = d.createBindGroup({ label: 'fx move', layout: moveLayout, entries: [b(0, this.uniform), b(1, this.cloudList), b(2, drops), b(3, puffs), b(4, this.streaks), b(5, this.blobs), b(6, this.args)] });
    const head = `${SHARED}\n${limits}\n${commonCode}\n`, mb = shader(d, head + birthCode, 'fx birth'), mm = shader(d, `${head}${lightCode}\n${moveCode}\n${cloudCode}`, 'fx move'), md = shader(d, `${head}${lightCode}\n${drawCode}\n${sheetCode}\n${rainCode}\n${flameCode}\n${steamCode}`, 'fx draw'), lay = (l: GPUBindGroupLayout) => d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, l] });
    const c = (module: GPUShaderModule, entryPoint: string, l: GPUBindGroupLayout) => d.createComputePipelineAsync({ label: entryPoint, layout: lay(l), compute: { module, entryPoint } }), one = (dstFactor: GPUBlendFactor): GPUBlendComponent => ({ srcFactor: 'one', dstFactor });
    const draw = (vertex: string, fragment: string, targets: GPUColorTargetState[], topology: GPUPrimitiveTopology) => d.createRenderPipelineAsync({ label: fragment, layout: lay(this.drawLayout), vertex: { module: md, entryPoint: vertex }, fragment: { module: md, entryPoint: fragment, targets }, primitive: { topology } }), sum = { color: one('one'), alpha: one('one') };
    const over = (color: GPUBlendFactor): GPUColorTargetState => ({ format: HDR, writeMask: 7, blend: { color: one(color), alpha: one('one') } });
    const [birthDrops, birthPuffs, moveDrops, movePuffs, moveClouds, settle, blob, mist, streak, sheet, rain, flame, veil, steam] = await Promise.all([c(mb, 'birth_drops', this.birthLayout), c(mb, 'birth_puffs', this.birthLayout), c(mm, 'move_drops', moveLayout), c(mm, 'move_puffs', moveLayout), c(mm, 'move_clouds', moveLayout), c(mm, 'settle', moveLayout), draw('blob_vertex', 'blob_fragment', [{ format: HDR, blend: sum }, { format: WHERE, blend: sum }], 'triangle-strip'),
      draw('over_vertex', 'mist_over', [over('src-alpha')], 'triangle-list'), draw('streak_vertex', 'streak_fragment', [over('one-minus-src-alpha')], 'triangle-strip'), draw('sheet_vertex', 'sheet_fragment', [over('one-minus-src-alpha')], 'triangle-strip'), draw('rain_vertex', 'rain_fragment', [over('one-minus-src-alpha')], 'triangle-strip'), draw('flame_vertex', 'flame_fragment', [over('one')], 'triangle-strip'), draw('over_vertex', 'veil_fragment', [{ format: HDR, blend: sum }, { format: WHERE, blend: sum }], 'triangle-list'), draw('steam_vertex', 'steam_fragment', [over('one-minus-src-alpha')], 'triangle-strip'), this.tear()]);
    this.pipe = { birthDrops, birthPuffs, moveDrops, movePuffs, moveClouds, settle }; this.blobPipe = blob; this.mistPipe = mist; this.streakPipe = streak; this.sheetPipe = sheet; this.rainPipe = rain; this.flamePipe = flame; this.veilPipe = veil; this.steamPipe = steam; this.hook();
  }

  /** The pattern in which the sheets tear and the folds of the steam, with all their smaller levels. */
  private async tear() {
    const d = this.R.gpu.device, m = shader(d, makeCode, 'fx pattern'), mips = 8, make = (w: number, label: string, h = PATTERN) => d.createTexture({ label, size: [w, h], format: 'rgba8unorm', mipLevelCount: mips, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }), v = (t: GPUTexture, k: number) => t.createView({ baseMipLevel: k, mipLevelCount: 1 });
    this.pattern = make(PATTERN, 'fx pattern'); this.smeared = make(PATTERN / 4, 'fx pattern, smeared'); this.folds = make(FOLDS, 'fx folds', FOLDS); this.wrap = d.createSampler({ label: 'fx wrap', addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 12 });
    const pipes = await Promise.all(['make', 'smear', 'half', 'folds'].map(entryPoint => d.createComputePipelineAsync({ label: `fx ${entryPoint}`, layout: 'auto', compute: { module: m, entryPoint } }))), enc = d.createCommandEncoder({ label: 'fx pattern' });
    const run = (q: GPUComputePipeline, to: GPUTextureView, w: number, h: number, from?: GPUTextureView) => { const p = enc.beginComputePass(); p.setPipeline(q); p.setBindGroup(0, d.createBindGroup({ layout: q.getBindGroupLayout(0), entries: [{ binding: 0, resource: to }, ...(from ? [{ binding: 1, resource: from }] : [])] })); p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8)); p.end(); };
    run(pipes[0], v(this.pattern, 0), PATTERN, PATTERN); run(pipes[1], v(this.smeared, 0), PATTERN / 4, PATTERN, v(this.pattern, 0)); run(pipes[3], v(this.folds, 0), FOLDS, FOLDS); for (const t of [this.pattern, this.smeared, this.folds]) for (let k = 1; k < mips; k++) run(pipes[2], v(t, k), t.width >> k, t.height >> k, v(t, k - 1)); d.queue.submit([enc.finish()]);
  }

  private hook() { this.R.before.push((enc, i) => this.early(enc, i)); const b = this.bits; if (b) b.held = true; this.R.over.push((enc, i, picture, front) => { if (!this.late(enc, i, picture, front)) b?.over(enc, picture, front); }); }

  /** A new run: nothing is in the air. */
  reset() { this.emit.reset(); this.drops.clear(); this.puffs.clear(); }

  /** Before the world is drawn: what is new, where is everything now, the picture of the mist. Nothing of this needs the world, so the graphics card can do it beside other work. */
  private early(enc: GPUCommandEncoder, i: FrameInput) {
    const R = this.R, q = R.gpu.queue, e = this.emit; this.busy = false; for (const t of this.old.splice(0)) t.destroy(); if (!i.state) return; e.room = Math.min(maxRoom, (i.lodScale || 1) ** -1.5); e.step(i); if (e.fresh) { this.drops.clear(); this.puffs.clear(); }
    const D = this.alive = this.drops.add(e.now, e.drops), P = this.fog = this.puffs.add(e.now, e.puffs), rain = this.rain = this.skip & 4 ? 0 : Math.round(RAIN * e.room * Math.min(1, i.rain * 1.25)), clouds = this.smoke(i); if (!D[2] && !P[2] && !e.stripCount && !rain && !clouds && !this.clouds?.steam.n) return; this.busy = true;
    if (e.dropJobs) q.writeBuffer(this.jobs, 0, e.f, 0, e.dropJobs * JOB); if (e.puffJobs) q.writeBuffer(this.jobs, DROP_JOBS * JOB * 4, e.f, DROP_JOBS * JOB, e.puffJobs * JOB); q.writeBuffer(this.args, 0, new Uint32Array([4, 0, 0, 0, 4, 0, 0, 0]));
    if (e.stripCount) q.writeBuffer(this.strips, 0, e.strips, 0, e.stripCount); const all = e.fresh1 - e.fresh0 >= MOMENTS || e.fresh; if (all) q.writeBuffer(this.slots, 0, e.slots); else { const a = (e.fresh0 + 1) % MOMENTS, n = e.fresh1 - e.fresh0, n0 = Math.min(n, MOMENTS - a), w = 4 * SLOT; if (n0 > 0) q.writeBuffer(this.slots, a * w * 4, e.slots, a * w, n0 * w); if (n > n0) q.writeBuffer(this.slots, 0, e.slots, 0, (n - n0) * w); q.writeBuffer(this.slots, MOMENTS * w * 4, e.slots, MOMENTS * w, w); }
    const off = [R.main.slot * VIEW_BYTES], T = R.timer, c = enc.beginComputePass({ label: 'fx move', timestampWrites: T.pass('fx move') as GPUComputePassTimestampWrites | undefined }), run = (p: GPUComputePipeline, n: number) => { if (n && !(this.skip & 16)) { c.setPipeline(p); c.dispatchWorkgroups(Math.ceil(n / 64)); } };
    c.setBindGroup(0, R.group, off); c.setBindGroup(1, this.birth); run(this.pipe.birthDrops, e.drops); run(this.pipe.birthPuffs, e.puffs); c.setBindGroup(1, this.compute); run(this.pipe.moveDrops, this.skip & 1 ? 0 : D[2]); run(this.pipe.movePuffs, this.skip & 2 ? 0 : P[2]); run(this.pipe.moveClouds, clouds); run(this.pipe.settle, 1); this.bits?.move(c); c.end();
    if (!this.light || this.skip & 32) return;
    const p = enc.beginRenderPass({ label: 'fx mist', colorAttachments: [this.light!, this.where].map(t => ({ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] })), timestampWrites: T.pass('fx mist') }); p.setBindGroup(0, R.group, off); p.setBindGroup(1, this.groups.get('blobs')!); p.setPipeline(this.blobPipe); p.drawIndirect(this.args, 16); if (e.veil > .05 && !i.cockpit && !(this.skip & 2)) { p.setPipeline(this.veilPipe); p.draw(3); } p.end();
  }

  /** Dust and steam of a damaged car: how many parcels of dust there are now. */
  private smoke(i: FrameInput): number {
    const D = i.damage, s = i.state!; if (this.clouds) this.clouds.steam.n = 0; if (!D || !D.state.bursts.length || !Track.last || this.skip & 256) return 0; const C = this.clouds ??= new Clouds(Track.last); C.list(D, i.rain, i.camera, Math.hypot(s.vx, s.vy));
    if (C.length) this.R.gpu.queue.writeBuffer(this.cloudList, 0, C.f, 0, C.length * CLOUD); return C.parcels;
  }

  /** Over the finished picture of the world. The bits of a blow come last, in the same pass: one more over the whole picture would cost as much as they do. False = nothing to draw. */
  private late(enc: GPUCommandEncoder, i: FrameInput, picture: GPUTexture, front: GPUTexture | null) {
    if (!this.busy || this.skip & 64) return false; const R = this.R, e = this.emit, rain = this.rain, off = [R.main.slot * VIEW_BYTES], T = R.timer, steam = this.clouds?.steam.n ?? 0; this.sizes(picture, front); this.write(i, this.alive, this.fog, picture);
    const p = enc.beginRenderPass({ label: 'fx over', colorAttachments: [{ view: picture.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'load', storeOp: 'store' }], timestampWrites: T.pass('fx over') }); p.setBindGroup(0, R.group, off); p.setBindGroup(1, this.groups.get('over')!); if (this.length > .02 && !i.cockpit) { p.setPipeline(this.flamePipe); p.draw(4); } if (!(this.skip & 128)) { p.setPipeline(this.mistPipe); p.draw(3); } if (steam) { p.setPipeline(this.steamPipe); p.draw(4, steam); } if (e.stripCount && !(this.skip & 8)) { p.setPipeline(this.sheetPipe); p.draw(ROWS * 2 + 2, e.stripCount); } p.setPipeline(this.streakPipe); p.drawIndirect(this.args, 0); if (rain) { p.setPipeline(this.rainPipe); p.draw(4, rain); } this.bits?.fly(p, front, [this.light!, this.where]); p.end(); return true;
  }

  /** Pictures that depend on the size of the window. */
  private sizes(picture: GPUTexture, front: GPUTexture | null) {
    const R = this.R, d = R.gpu.device, now = [picture, front, R.t.depth, picture.width, picture.height]; if (this.light && now.every((v, k) => v === this.bound[k])) return; this.bound = now; const w = Math.ceil(picture.width / LOW), h = Math.ceil(picture.height / LOW);
    if (!this.light || this.light.width !== w || this.light.height !== h) { if (this.light) this.old.push(this.light, this.where); this.light = target(d, { w, h, format: HDR, label: 'fx mist' }); this.where = target(d, { w, h, format: WHERE, label: 'fx mist, distance' }); }
    const g = (light: GPUTexture, where: GPUTexture, depth: GPUTexture, front: GPUTexture) => d.createBindGroup({ label: 'fx draw', layout: this.drawLayout, entries: [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: { buffer: this.streaks } }, { binding: 2, resource: { buffer: this.blobs } }, { binding: 3, resource: depth.createView() }, { binding: 4, resource: front.createView() }, { binding: 5, resource: light.createView() }, { binding: 6, resource: where.createView() }, { binding: 7, resource: this.pattern.createView() }, { binding: 8, resource: this.wrap }, { binding: 9, resource: { buffer: this.slots } }, { binding: 10, resource: { buffer: this.strips } }, { binding: 11, resource: this.smeared.createView() }, { binding: 12, resource: this.folds.createView() }] });
    this.groups.set('blobs', g(R.white, R.white, this.none, this.none)); this.groups.set('over', g(this.light, this.where, R.t.depth, front ?? this.none));
  }

  private write(i: FrameInput, D: number[], P: number[], picture: GPUTexture) {
    const R = this.R, f = this.f, u = this.u, v = R.main.data, s = i.state!, e = this.emit, c = i.car, W = picture.width, H = picture.height, moving = i.dt > 0 && !v.jumped && !i.cut;
    // while the game stands still the drops keep the streaks of their own movement
    if (moving) { f.set(v.f.subarray(32, 48), 0); f.set(v.f.subarray(68, 71), 16); this.back = i.dt; this.gain = i.shutter / Math.max(i.dt, 1 / 240); } else { f.set(v.f.subarray(16, 32), 0); f[16] = f[17] = f[18] = 0; this.back = Math.max(i.shutter, 1e-4); this.gain = i.shutter > 0 ? 1 : 0; }
    f[19] = e.now; const T = Track.last, a = T ? T.sample(i.sd[0], this.at).heading : s.yaw, fx = Math.sin(a), fy = Math.cos(a); f[20] = fx; f[21] = fy; f[22] = this.back; f[23] = this.gain; f.set([W, H, 1 / W, 1 / H, R.t.depth.width, R.t.depth.height, i.near ?? .08, .04, s.vx, s.vy, s.vz, 0], 24);
    u.set([e.drops, D[0], D[1], D[2], e.puffs, P[0], P[1], P[2], e.dropJobs, e.puffJobs, DROP_JOBS, this.clouds?.length ?? 0], 36); f.set([this.light!.width, this.light!.height, 1 / this.light!.width, 1 / this.light!.height], 48); const m = i.camera, far = i.cockpit ? 30 : Math.max(Math.hypot(m[12] - c[12], m[13] - c[13], m[14] - c[14]) - 1, 2); const near = Math.max(Math.hypot(m[12] - c[12], m[13] - c[13], m[14] - c[14]), 1); if (e.fresh || i.cut) this.pops.length = 0; for (const q of i.events ?? []) if (q.type === 'backfire') this.pops.push({ t: e.now, size: .26 + .50 * q.strength }); this.pops = this.pops.filter(q => e.now >= q.t && e.now - q.t < .14); this.length = this.flame = 0; for (const q of this.pops) { const a = (e.now - q.t) / .14, b = (e.now - q.t) / .045; this.length = Math.max(this.length, q.size * (1 - a * a)); this.flame = Math.max(this.flame, q.size * .36 * (1 - b * b)); } f.set([.0024 / i.tanX, 1 / far, i.cockpit ? 2.3 : Math.log2(near), this.flame > .02 ? this.flame : 0, this.length, Math.floor(e.now * 60) % 97 * 1.37, 1, e.room], 52); const sp = Math.hypot(s.vx, s.vy); f.set([e.veil / Math.max(sp, 6), Math.max(-.05, Math.min(.05, s.yawRate / Math.max(sp, 6))), sp, 1.1 + Math.min(Math.max(sp, 6) * 1.1, 26)], 60); const z = this.clouds?.steam; if (z?.n) f.set([z.since, z.leak, z.life, s.yawRate, z.x, z.open, i.cockpit ? 1 : 0, z.n], 64); this.R.gpu.queue.writeBuffer(this.uniform, 0, f);
  }
}
