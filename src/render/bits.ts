/**
 * Solid bits: what flies around when the car hits something, and lies on the road afterwards. Sparks, glass, flakes of paint and plastic, splinters, dirt, leaves. See docs/fx.md.
 *
 * src/fx/throws.ts makes throws out of the bursts of the damage model. A compute shader works out where every bit is from its number and the age of its throw and nothing else, so a replay can run in any direction.
 * What lies on the ground is drawn with the world. What flies is drawn over the finished picture, with edges and motion blur of its own, because the anti-aliasing would wash it out. As long as nothing has been hit nothing runs here.
 * World and mirror use the lists that were made for the last picture: if they waited for the new ones, the graphics card could not begin with the world before the shadows are done, and that costs more than everything else here.
 */
import { bufferOf, shader, target } from '../core/gpu';
import type { Loader } from '../core/loader';
import { KIND, LAND_U, LAND_V, MOST_THROWS, SURVEY, THROW, Throws } from '../fx/throws';
import { Track } from '../world/track';
import { DEPTH, HDR, VIEW_BYTES, depthState, entry, layoutOf } from './layouts';
import type { FrameInput, WorldPart, WorldView } from './parts';
import type { Renderer } from './renderer';
import { SHARED_GROUND } from './shared';
import code from './wgsl/bits.wgsl?raw';

/** Most bits and throws of a picture (the newest win), surveys of the ground on the graphics card and new ones per picture. Farther away than FAR metres nothing is drawn, after GLOW seconds no spark glows, after AIR seconds everything lies. */
const MOST = 6144, THROWS = 1024, SURVEYS = 32, NEW = 2, FAR = 70, GLOW = 1, AIR = 10;
/** Bytes of a bit and of the uniform, corners of a bit and of a spark. */
const BIT = 128, FRAME = 160, CORNERS = 18, NOWHERE = 0xffffffff;

export class Bits implements WorldPart {
  readonly name = 'bits'; /** bits in this picture */ total = 0; private throws: Throws | null = null; private life = -1; private sent = 0; private last = 0; private back = 0; private flying = false; private glowing = false; private moved = false; /** which of the two sets of lists is made now; does the other one hold those of the last picture, with sparks? */ private set = 0; private old = false; private glowed = false; private eye = new Float64Array(3);
  private f = new Float32Array(FRAME / 4); private u = new Uint32Array(this.f.buffer); private listF = new Float32Array(THROWS * 4); private listU = new Uint32Array(this.listF.buffer); private one = new Float32Array(SURVEY); private slots = new Int16Array(SURVEYS).fill(-1); private used = new Uint32Array(SURVEYS); private turn = 0;
  private uniform!: GPUBuffer; private thrown!: GPUBuffer; private shown!: GPUBuffer; private land!: GPUBuffer; private made!: GPUBuffer[]; private lists!: GPUBuffer[]; private args!: GPUBuffer[]; private moveGroup!: GPUBindGroup[]; private layout!: GPUBindGroupLayout; private none!: GPUTexture; /** no mist */ private air!: GPUTexture; private lie!: GPUBindGroup[]; private shaded!: GPUBindGroup[]; private mirrored!: GPUBindGroup[]; private flown!: GPUBindGroup[]; private glow!: GPUBindGroup[]; private bound: (GPUTexture | null)[] = [];
  private clearPipe!: GPUComputePipeline; private movePipe!: GPUComputePipeline; private shadePipe!: GPURenderPipeline; private liePipe!: GPURenderPipeline; private flyPipe!: GPURenderPipeline; private glowPipe!: GPURenderPipeline; private mirrorPipe!: GPURenderPipeline;

  /** the water effects draw the flying bits after their mist, so that a cloud hides only what is behind it */ held = false;

  constructor(private R: Renderer) {}

  async load(_: Loader) {
    const R = this.R, d = R.gpu.device, U = GPUBufferUsage, { tex, uni, sto, rw } = entry, buf = (label: string, size: number, usage: number) => d.createBuffer({ label, size, usage }), b = (binding: number, buffer: GPUBuffer) => ({ binding, resource: { buffer } });
    this.uniform = buf('bits', FRAME, U.UNIFORM | U.COPY_DST); this.thrown = buf('bits, throws', MOST_THROWS * THROW * 4, U.STORAGE | U.COPY_DST); this.shown = buf('bits, throws of the picture', THROWS * 16, U.STORAGE | U.COPY_DST); this.land = buf('bits, ground', SURVEYS * SURVEY * 4, U.STORAGE | U.COPY_DST);
    const two = <T>(f: (k: number) => T) => [0, 1].map(f); this.made = two(() => buf('bits, places', MOST * BIT, U.STORAGE)); this.lists = two(() => buf('bits, lists', MOST * 16, U.STORAGE)); this.args = two(() => bufferOf(d, new Uint32Array([CORNERS, 0, 0, 0, CORNERS, 0, 0, 0, 6, 0, 0, 0, 6, 0, 0, 0]), U.STORAGE | U.INDIRECT, 'bits, draws')); this.none = target(d, { w: 1, h: 1, format: DEPTH, label: 'bits, no depth' }); this.air = target(d, { w: 1, h: 1, format: HDR, label: 'bits, no mist' });
    const move = layoutOf(R.gpu, 'bits move', [uni(0, false, 4), sto(1, 4), sto(2, 4), sto(3, 4), rw(4), rw(5), rw(6)]); this.moveGroup = two(s => d.createBindGroup({ label: 'bits move', layout: move, entries: [this.uniform, this.thrown, this.shown, this.land, this.made[s], this.lists[s], this.args[s]].map((q, k) => b(k, q)) }));
    this.layout = layoutOf(R.gpu, 'bits draw', [uni(0, false, 3), sto(1, 3), sto(2, 1), tex(3, 'depth', '2d', 2), tex(4, 'depth', '2d', 2), tex(5, 'float', '2d', 1), tex(6, 'float', '2d', 1)]); this.lie = this.groups(0, this.none, this.none); this.shaded = this.groups(3, this.none, this.none); this.mirrored = this.groups(2, this.none, this.none);
    const module = shader(d, `${SHARED_GROUND}\nconst LAND_U = ${LAND_U}u; const LAND_V = ${LAND_V}u;\n${code}`, 'bits'), layout = d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, R.aroundLayout, this.layout] });
    const draw = (name: string, blend: GPUBlendState | undefined, writeMask: number, depthStencil?: GPUDepthStencilState) => d.createRenderPipelineAsync({ label: `bits ${name}`, layout, vertex: { module, entryPoint: `${name}_vs` }, fragment: { module, entryPoint: `${name}_fs`, targets: [{ format: HDR, writeMask, ...(blend ? { blend } : {}) }] }, ...(depthStencil ? { depthStencil } : {}) });
    const sum: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' }, dim: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'src-alpha' }, over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    const compute = (entryPoint: string) => d.createComputePipelineAsync({ label: entryPoint, layout: d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, move] }), compute: { module, entryPoint } });
    [this.clearPipe, this.movePipe, this.shadePipe, this.liePipe, this.flyPipe, this.glowPipe, this.mirrorPipe] = await Promise.all([compute('clear_lists'), compute('move_bits'), draw('shade', { color: dim, alpha: dim }, 7, depthState(false)), draw('lying', undefined, 15, depthState()), draw('flying', { color: over, alpha: over }, 7), draw('spark', { color: sum, alpha: sum }, 7), draw('spark_mirror', { color: sum, alpha: sum }, 7, depthState())]);
    R.over.push((enc, _i, picture, front) => { if (!this.held) this.over(enc, picture, front); });
  }
  /** list: 0 what lies, 1 what flies, 2 sparks, 3 what lies and throws a shadow */
  private groups(list: number, depth: GPUTexture, front: GPUTexture, mist: readonly [GPUTexture, GPUTexture] = [this.air, this.air]) { return [0, 1].map(s => this.R.gpu.device.createBindGroup({ label: 'bits draw', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: { buffer: this.made[s] } }, { binding: 2, resource: { buffer: this.lists[s], offset: list * MOST * 4, size: MOST * 4 } }, { binding: 3, resource: depth.createView() }, { binding: 4, resource: front.createView() }, { binding: 5, resource: mist[0].createView() }, { binding: 6, resource: mist[1].createView() }] })); }

  /** Which throws belong into this picture. */
  prepare(i: FrameInput) {
    this.old = this.moved; this.glowed = this.old && this.glowing; this.moved = false; this.set = 1 - this.set; this.total = 0; const D = i.damage, step = D ? D.t - this.last : 0; if (!D) return; this.last = D.t; this.back = step; if (!D.state.bursts.length || !Track.last) return;
    const T = this.throws ??= new Throws(Track.last), q = this.R.gpu.queue, f = T.f, F = this.listF, u = this.listU, x = i.camera[12], y = i.camera[13], slots = this.slots; T.follow(D.state); if (T.life !== this.life) { this.life = T.life; this.sent = 0; slots.fill(-1); this.old = false; }
    if (T.length > this.sent) { q.writeBuffer(this.thrown, this.sent * THROW * 4, f, this.sent * THROW, (T.length - this.sent) * THROW); this.sent = T.length; } let n = 0, total = 0, room = NEW; const turn = ++this.turn; this.flying = this.glowing = false;
    for (let k = T.length - 1; k >= 0 && n < THROWS && total < MOST; k--) {
      const age = D.t - T.time[k], spark = T.kind[k] === KIND.spark, site = T.site[k]; if (age < 0 || (spark && age > GLOW) || Math.abs(f[k * THROW] - x) > FAR || Math.abs(f[k * THROW + 1] - y) > FAR) continue; let slot = 0;
      if (site >= 0) { slot = slots.indexOf(site); if (slot < 0) { if (!room) continue; slot = 0; for (let j = 1; j < SURVEYS; j++) if (this.used[j] < this.used[slot]) slot = j; if (this.used[slot] === turn) continue; room--; T.survey(site, this.one, 0); q.writeBuffer(this.land, slot * SURVEY * 4, this.one); slots[slot] = site; } this.used[slot] = turn; }
      const o = n++ * 4; u[o] = k; u[o + 1] = total; u[o + 2] = site < 0 ? NOWHERE : slot * SURVEY / 4; F[o + 3] = age; total += Math.min(T.bits[k], MOST - total); if (spark) this.glowing = true; else if (age < AIR) this.flying = true;
    }
    if (!total) return; this.total = total; q.writeBuffer(this.shown, 0, F, 0, n * 4); this.u[33] = n;
  }
  /** Where everything is now. The water effects call this inside their own pass: one more pass between the others would cost ten times as much as the work that is done in it. */
  move(p: GPUComputePassEncoder) {
    if (!this.total || this.moved) return; this.moved = true; const R = this.R, i = R.input!, v = R.main.data, f = this.f, moving = i.dt > 0 && !v.jumped && !i.cut, W = R.opt.width, H = R.opt.height; f.set(v.f.subarray(moving ? 32 : 16, moving ? 48 : 32), 0); for (let k = 0; k < 3; k++) { f[16 + k] = moving ? v.f[68 + k] : 0; f[20 + k] = v.pos[k]; } f[19] = moving ? this.back : 0; f[23] = moving ? i.shutter / Math.max(i.dt, 1 / 240) : 0;
    for (let k = 0; k < 3; k++) { f[36 + k] = this.eye[k] - v.pos[k]; this.eye[k] = v.pos[k]; }
    f[24] = W; f[25] = H; f[26] = 1 / W; f[27] = 1 / H; f[28] = R.t.depth.width; f[29] = R.t.depth.height; f[30] = i.near ?? .08; f[31] = .04; const m = i.camera, c = i.car; this.u[32] = this.total; this.u[34] = MOST; this.u[39] = i.cockpit ? 1 : 0; f[35] = i.cockpit ? 2.3 : Math.log2(Math.max(Math.hypot(m[12] - c[12], m[13] - c[13], m[14] - c[14]), 1)); R.gpu.queue.writeBuffer(this.uniform, 0, f);
    p.setBindGroup(0, R.group, [R.main.slot * VIEW_BYTES]); p.setBindGroup(1, this.moveGroup[this.set]); p.setPipeline(this.clearPipe); p.dispatchWorkgroups(1); p.setPipeline(this.movePipe); p.dispatchWorkgroups(Math.ceil(this.total / 64));
  }
  /** With no water in the air there is no pass to share. */
  cull(enc: GPUCommandEncoder, v: WorldView) { if (!this.total || this.moved || v.target !== 'main') return; const p = enc.beginComputePass({ label: 'bits', timestampWrites: this.R.timer.pass('bits move') as GPUComputePassTimestampWrites | undefined }); this.move(p); p.end(); }
  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const main = v.target === 'main', s = 1 - this.set; if (!this.total || !this.old || (!main && (v.target !== 'mirror' || !this.glowed))) return; pass.setPipeline(main ? this.liePipe : this.mirrorPipe); pass.setBindGroup(1, v.around); pass.setBindGroup(2, (main ? this.lie : this.mirrored)[s]); pass.drawIndirect(this.args[s], main ? 0 : 32);
  }
  /** Shadows of the larger pieces: when the road is drawn, it comes last. */
  late(pass: GPURenderPassEncoder, v: WorldView) { if (!this.total || !this.old || v.target !== 'main') return; const s = 1 - this.set; pass.setPipeline(this.shadePipe); pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.shaded[s]); pass.drawIndirect(this.args[s], 48); }
  /** What flies, into a pass over the finished picture. mist = light and distance of the clouds in this picture (fx.ts), if there are any */
  fly(p: GPURenderPassEncoder, front: GPUTexture | null, mist?: readonly [GPUTexture, GPUTexture]) {
    if (!this.inAir) return; const R = this.R, s = this.set, now = [R.t.depth, front, mist?.[0] ?? null]; if (now.some((q, k) => q !== this.bound[k])) { this.flown = this.groups(1, R.t.depth, front ?? this.none, mist); this.glow = this.groups(2, R.t.depth, front ?? this.none, mist); this.bound = now; }
    p.setBindGroup(0, R.group, [R.main.slot * VIEW_BYTES]); p.setBindGroup(1, R.main.around); p.setBindGroup(2, this.flown[s]); p.setPipeline(this.flyPipe); p.drawIndirect(this.args[s], 16); p.setBindGroup(2, this.glow[s]); p.setPipeline(this.glowPipe); p.drawIndirect(this.args[s], 32);
  }
  private get inAir() { return this.total > 0 && (this.flying || this.glowing); }
  /** The same in a pass of its own, when the water effects have none. */
  over(enc: GPUCommandEncoder, picture: GPUTexture, front: GPUTexture | null) {
    if (!this.inAir) return; const p = enc.beginRenderPass({ label: 'bits over', colorAttachments: [{ view: picture.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'load', storeOp: 'store' }], timestampWrites: this.R.timer.pass('bits over') }); this.fly(p, front); p.end();
  }
}
