/** Water on the windscreen: simulation of the drops, wiper, textures and bindings for the glass shader (glass.wgsl). docs/rain.md explains the whole. */
import { isPhone, mobileRender } from '../core/texture-budget';
import { Loader } from '../core/loader';
import { BOX, SURFACE, SURFACE_WGSL, inset, planeOfSweep } from './surface';
import { Wiper } from './wiper';
import { RainStartup } from './startup';
import simCode from './sim.wgsl?raw';
import splatCode from './splat.wgsl?raw';
import mipCode from './mips.wgsl?raw';
import grimeCode from './grime.wgsl?raw';
import behindCode from './behind.wgsl?raw';
import glassCode from './glass.wgsl?raw';
import dropsCode from './drops.wgsl?raw';
import sidesCode from './sides.wgsl?raw';
import cracksCode from '../render/wgsl/cracks.wgsl?raw';

/** What the water feels in one frame. Accelerations are those of the car: speeding up, to the right, upwards, m/s², without gravity. */
export interface RainInput { dt: number; /** 0 … 1 */ rain: number; /** forward, m/s */ speed: number; ax: number; ay: number; az: number; /** strength 0 … 1 of a puddle hit in this frame, else 0 */ splash?: number; /** −1 left … +1 right */ splashSide?: number; /** the windscreen has fallen out: the wiper finishes its stroke and stays parked, nothing runs on the glass, only the other windows go on */ bare?: boolean }
/** Camera and light for the glass, all in car space. env: axes of the car in the space of the surroundings cube. */
export interface GlassView { pos: ArrayLike<number>; right: ArrayLike<number>; up: ArrayLike<number>; forward: ArrayLike<number>; tanX: number; tanY: number; width: number; height: number; envX?: ArrayLike<number>; envY?: ArrayLike<number>; envZ?: ArrayLike<number>; sunDir?: ArrayLike<number>; /** irradiance of the sun at normal incidence */ sunColor?: ArrayLike<number>; /** finished matrix from car space to clip space (reversed depth, jitter); WiperView takes it instead of making its own from the camera */ clip?: ArrayLike<number>; /** distance of the near plane, m (reversed depth = near / distance); default: that of the cabin, .04 */ near?: number }
export interface RainOptions { /** places for drops */ drops?: number; /** texels across the pane; 2688 = 0.53 mm */ width?: number }

// The two smaller atlases cover exactly the same pane. All contact and wipe
// coordinates stay in millimetres, including the simulation's spatial grid.
const mobile = mobileRender(), phone = mobile && isPhone();
const beadPitch = mobile ? 5 : 4;
const waterWidth = mobile ? 1792 : 2688;
const lightSide = mobile ? 960 : 1920;
const DROPS = phone ? 16384 : mobile ? 20480 : 32768, SLOTS = 8, STEP = 256, RAINFALL = 512, BIRTH = 32, CELL = 6, RIDGE = 64, HDR: GPUTextureFormat = 'rgba16float', LEVELS = 5;
const WARM_STEPS = 2, WARM_BATCH = mobile ? SLOTS / WARM_STEPS : 1;
const [X0, Y0, X1, Y1] = BOX, SX = X1 - X0, SY = Y1 - Y0, TAU = Math.PI * 2;

export class Random { constructor(public s: number) {} next() { let t = (this.s = (this.s + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; } int() { return (this.next() * 4294967296) >>> 0; } gauss() { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(TAU * this.next()); } poisson(l: number) { if (l <= 0) return 0; if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * this.gauss())); const e = Math.exp(-l); let k = 0, q = 1; do { k++; q *= this.next(); } while (q > e); return k - 1; } }

export class Rain {
  readonly wiper = new Wiper();
  /** Layout of @group(2) of the glass pipeline. */
  readonly layout: GPUBindGroupLayout;
  /** water texture: slope along X and Y, curvature (1/mm), height (mm); five levels */
  readonly water: GPUTexture; readonly field: GPUTexture;
  /** living drops, a moment ago */
  count = 0; time = 0;
  /** seconds of picture time that the last call of update() has simulated */
  private exposure = 0; private rnd: Random; private spray = 0; private spraySide = 0; private lastAngle: number; private debt = 0;
  private steps: GPUBuffer; private stepData = new ArrayBuffer(STEP * SLOTS); private falls: GPUBuffer; private fallData = new ArrayBuffer(SLOTS * RAINFALL * BIRTH); private P: GPUBuffer; private U: GPUBuffer; private uData = new Float32Array(48);
  private pipes: Record<string, GPUComputePipeline> = {}; private simGroup: GPUBindGroup; private splat!: Record<string, GPURenderPipeline>; private splatGroup: GPUBindGroup[]; private trackGroup: GPUBindGroup[]; private mipSteps: GPUBindGroup[] = []; private mipPipe: GPUComputePipeline; private counters: GPUBuffer; private readBuf: GPUBuffer; private reading = false; private sampler: GPUSampler; private grime: GPUTexture;
  private behind: { key: GPUTextureView | null; open: GPUTextureView | null; w: number; h: number; tex: GPUTexture; groups: GPUBindGroup[]; sizes: number[][] } | null = null; private firstPipe: GPUComputePipeline; private downPipe: GPUComputePipeline; private bound = new WeakMap<GPUTextureView, WeakMap<GPUTextureView, GPUBindGroup>>(); private n: number; private streaks: { r: number; w: number; s: number; at: number; next: number }[] = []; private micro: [number, number, number] = [Math.ceil(SX / beadPitch), Math.ceil(SY / beadPitch), beadPitch];

  static async create(device: GPUDevice, assets: Loader | string = 'assets/', o: RainOptions = {}, startup = new RainStartup()): Promise<Rain> {
    const loader = typeof assets === 'string' ? new Loader(assets.replace(/\/?$/, '/')) : assets;
    const r = new Rain(device, o);
    startup.onCancel(() => {
      for (const b of Object.values(r.store)) b.destroy();
      for (const x of [r.counters, r.readBuf, r.steps, r.falls, r.P, r.U, r.panes?.vb, r.panes?.ib,
        r.water, r.field, r.grime, r.dot, r.behind?.tex, r.drops?.light, r.drops?.sun]) x?.destroy();
    });
    await Promise.all([r.compile(startup), r.windows(loader, startup)]);
    startup.check();
    // The hidden cockpit probe exercises the same shaders with a single
    // simulation step. Don't submit nine seconds (225 buffers) just to
    // discard them on the next reset. The displayed scene gets normal rain.
    r.reset(7, !startup.preview);
    return r;
  }

  private constructor(private d: GPUDevice, private o: RainOptions) {
    const n = this.n = o.drops ?? DROPS, S = GPUBufferUsage, T = GPUTextureUsage, buf = (size: number, usage: number, label: string) => d.createBuffer({ size, usage: usage | S.COPY_DST, label: 'rain ' + label }); this.rnd = new Random(1); this.lastAngle = this.wiper.angle;
    const gw = Math.floor(SX / CELL) + 1, gh = Math.floor(SY / CELL) + 1, H = buf(n * 16, S.STORAGE, 'drops'), D = buf(n * 32, S.STORAGE, 'motion'), W = buf(n * 32, S.STORAGE, 'exchange'), head = buf(gw * gh * 4, S.STORAGE, 'cells'), idle = buf(n * 4 + 256, S.STORAGE, 'free places'), births = buf(1024 * BIRTH, S.STORAGE, 'births');
    this.counters = buf(512, S.STORAGE | S.COPY_SRC, 'counters'); this.readBuf = d.createBuffer({ size: 512, usage: S.MAP_READ | S.COPY_DST }); this.steps = buf(STEP * SLOTS, S.UNIFORM, 'steps'); this.falls = buf(SLOTS * RAINFALL * BIRTH, S.STORAGE, 'rainfall'); this.P = buf(WARM_BATCH * STEP, S.UNIFORM, 'splat'); this.U = buf(this.uData.byteLength, S.UNIFORM, 'glass');
    this.store = { H, D, W, head, idle, births };
    const w = (o.width ?? waterWidth) & ~31, h = Math.round(w * SY / SX / 32) * 32; this.water = d.createTexture({ label: 'rain water', size: [w, h], format: HDR, mipLevelCount: LEVELS, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING | T.STORAGE_BINDING | T.COPY_SRC | T.COPY_DST });
    this.field = d.createTexture({ label: 'rain field', size: [SX, SY], format: 'rg32float', usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING }); this.grime = d.createTexture({ label: 'glass grime', size: [SX, SY], format: 'rgba8unorm', usage: T.STORAGE_BINDING | T.TEXTURE_BINDING });
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    // compute
    const C = GPUShaderStage.COMPUTE, V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
    const simLayout = d.createBindGroupLayout({ label: 'rain sim', entries: [{ binding: 0, visibility: C, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 64 } }, ...[1, 2, 3, 4, 5, 6, 7].map(binding => ({ binding, visibility: C, buffer: { type: 'storage' as const } })), { binding: 8, visibility: C, buffer: { type: 'read-only-storage', hasDynamicOffset: true } }] });
    this.simGroup = d.createBindGroup({ layout: simLayout, entries: [{ binding: 0, resource: { buffer: this.steps, size: 64 } }, ...[H, D, W, head, this.counters, idle, births].map((buffer, i) => ({ binding: i + 1, resource: { buffer } })), { binding: 8, resource: { buffer: this.falls, size: RAINFALL * BIRTH } }] });
    this.simPL = d.createPipelineLayout({ bindGroupLayouts: [simLayout] });
    // drawing into the water texture and the field
    const splatLayout = d.createBindGroupLayout({ label: 'rain splat', entries: [{ binding: 0, visibility: V | F, buffer: { type: 'uniform' } }, ...[1, 2, 3].map(binding => ({ binding, visibility: V, buffer: { type: 'read-only-storage' as const } })), { binding: 4, visibility: V, texture: { sampleType: 'unfilterable-float' } }] });
    const trackLayout = d.createBindGroupLayout({ label: 'rain track', entries: [{ binding: 0, visibility: V | F, buffer: { type: 'uniform' } }, ...[1, 2].map(binding => ({ binding, visibility: V, buffer: { type: 'read-only-storage' as const } }))] });
    // Distinct aligned uniform slices keep each field pass's wiper angle
    // and exposure intact while several frames share a command buffer.
    const fieldParams = (i: number) => ({ binding: 0, resource: { buffer: this.P, offset: i * STEP, size: 64 } });
    const waterField = this.field.createView();
    this.splatGroup = Array.from({ length: WARM_BATCH }, (_, i) => d.createBindGroup({ layout: splatLayout, entries: [
      fieldParams(i), ...[H, D, this.counters].map((buffer, j) => ({ binding: j + 1, resource: { buffer } })),
      { binding: 4, resource: waterField },
    ] }));
    this.trackGroup = Array.from({ length: WARM_BATCH }, (_, i) => d.createBindGroup({ layout: trackLayout, entries: [
      fieldParams(i), ...[H, D].map((buffer, j) => ({ binding: j + 1, resource: { buffer } })),
    ] }));
    this.splatPL = d.createPipelineLayout({ bindGroupLayouts: [splatLayout] }); this.trackPL = d.createPipelineLayout({ bindGroupLayouts: [trackLayout] });
    const downLayout = d.createBindGroupLayout({ label: 'rain levels', entries: [{ binding: 0, visibility: C, texture: {} }, { binding: 1, visibility: C, sampler: {} }, { binding: 2, visibility: C, storageTexture: { format: HDR } }] }), downPL = d.createPipelineLayout({ bindGroupLayouts: [downLayout] }); this.downLayout = downLayout;
    const mips = d.createShaderModule({ code: mipCode, label: 'rain mips' }), behind = d.createShaderModule({ code: behindCode, label: 'rain behind' }); this.firstLayout = d.createBindGroupLayout({ label: 'behind the glass', entries: [{ binding: 0, visibility: C, texture: {} }, { binding: 2, visibility: C, storageTexture: { format: HDR } }, { binding: 3, visibility: C, texture: {} }] }); this.mipPipe = d.createComputePipeline({ layout: downPL, compute: { module: mips, entryPoint: 'down' } }); this.firstPipe = d.createComputePipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [this.firstLayout] }), compute: { module: behind, entryPoint: 'first' } }); this.downPipe = d.createComputePipeline({ layout: downPL, compute: { module: behind, entryPoint: 'down' } });
    for (let i = 1; i < LEVELS; i++) this.mipSteps.push(this.level(this.water, i));
    this.layout = d.createBindGroupLayout({ label: 'glass', entries: [{ binding: 0, visibility: F, buffer: { type: 'uniform' } }, { binding: 1, visibility: F, sampler: {} }, { binding: 2, visibility: F, texture: {} }, { binding: 3, visibility: F, texture: { sampleType: 'unfilterable-float' } }, { binding: 4, visibility: F, texture: {} }, { binding: 5, visibility: F, texture: {} }, { binding: 6, visibility: F, texture: {} }, { binding: 7, visibility: F, texture: { viewDimension: 'cube' } }, { binding: 8, visibility: F, texture: {} }, { binding: 9, visibility: F, texture: {} }] });
    this.dropsLayout = d.createBindGroupLayout({ label: 'glass drops', entries: [{ binding: 0, visibility: V | F, buffer: { type: 'uniform' } }, { binding: 1, visibility: F, sampler: {} }, { binding: 2, visibility: F, texture: {} }, { binding: 6, visibility: F, texture: {} }, { binding: 7, visibility: F, texture: { viewDimension: 'cube' } }] }); this.empty = d.createBindGroup({ layout: d.createBindGroupLayout({ entries: [] }), entries: [] }); this.dot = d.createTexture({ label: 'no drops', size: [1, 1], format: HDR, usage: T.TEXTURE_BINDING });
  }
  private dropsLayout: GPUBindGroupLayout; private dropsPipe!: GPURenderPipeline; private empty: GPUBindGroup; private dot: GPUTexture; private cube: GPUTextureView | null = null; private drops: { light: GPUTexture; sun: GPUTexture; views: GPUTextureView[]; group: GPUBindGroup | null; cube: GPUTextureView | null } | null = null;
  private store: Record<'H' | 'D' | 'W' | 'head' | 'idle' | 'births', GPUBuffer>; private simPL: GPUPipelineLayout; private splatPL: GPUPipelineLayout; private trackPL: GPUPipelineLayout; private downLayout: GPUBindGroupLayout; private firstLayout: GPUBindGroupLayout;
  private level(t: GPUTexture, i: number) { return this.d.createBindGroup({ layout: this.downLayout, entries: [{ binding: 0, resource: t.createView({ baseMipLevel: i - 1, mipLevelCount: 1 }) }, { binding: 1, resource: this.sampler }, { binding: 2, resource: t.createView({ baseMipLevel: i, mipLevelCount: 1 }) }] }); }

  private async compile(startup: RainStartup) {
    const d = this.d, sim = d.createShaderModule({ code: SURFACE_WGSL + simCode, label: 'rain sim' }), splat = d.createShaderModule({ code: SURFACE_WGSL + splatCode, label: 'rain splat' }), grime = d.createShaderModule({ code: SURFACE_WGSL + grimeCode, label: 'rain grime' });
    const names = ['clear_grid', 'spawn_rain', 'spawn_births', 'insert', 'touch', 'drain', 'move_drops', 'ridge'];
    const made = await startup.pipelines(names.map(entryPoint => () => d.createComputePipelineAsync({
      label: 'rain ' + entryPoint, layout: this.simPL, compute: { module: sim, entryPoint },
    })));
    startup.check();
    names.forEach((k, i) => { this.pipes[k] = made[i]; });
    const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }, lump = (entryPoint: string) => d.createRenderPipelineAsync({ label: 'rain ' + entryPoint, layout: this.splatPL, vertex: { module: splat, entryPoint }, fragment: { module: splat, entryPoint: 'lump', targets: [{ format: HDR, blend: add }] }, primitive: { topology: 'triangle-strip' } });
    const mark = (v: string, f: string, mask: number, topology: GPUPrimitiveTopology) => d.createRenderPipelineAsync({ label: 'rain ' + f, layout: this.trackPL, vertex: { module: splat, entryPoint: v }, fragment: { module: splat, entryPoint: f, targets: [{ format: 'rg32float', writeMask: mask }] }, primitive: { topology } });
    const [drop, micro, ridge, track, sector] = await startup.pipelines([
      () => lump('drop_vertex'), () => lump('micro_vertex'), () => lump('ridge_vertex'),
      () => mark('track_vertex', 'track', 1, 'triangle-strip'),
      () => mark('sector_vertex', 'sector', 3, 'triangle-list'),
    ]);
    startup.check();
    this.splat = { drop, micro, ridge, track, sector };
    const none = d.createBindGroupLayout({ entries: [] }), drops = d.createShaderModule({ code: SURFACE_WGSL + glassCode + dropsCode, label: 'glass drops' }); this.dropsPipe = await d.createRenderPipelineAsync({ label: 'glass drops', layout: d.createPipelineLayout({ bindGroupLayouts: [none, none, this.dropsLayout] }), vertex: { module: drops, entryPoint: 'drops_vertex' }, fragment: { module: drops, entryPoint: 'drops_fragment', targets: [{ format: HDR }, { format: 'r16float' }] }, primitive: { topology: 'triangle-list' } });
    startup.step();
    const g = d.createComputePipeline({ layout: 'auto', compute: { module: grime, entryPoint: 'grime' } }), e = d.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(g); p.setBindGroup(0, d.createBindGroup({ layout: g.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.grime.createView() }] })); p.dispatchWorkgroups(Math.ceil(SX / 8), Math.ceil(SY / 8)); p.end(); d.queue.submit([e.finish()]);
  }

  private panes: { vb: GPUBuffer; ib: GPUBuffer; count: number } | null = null; private sidePipes = new Map<string, { whole: GPURenderPipeline; broken: GPURenderPipeline; panes: GPUBindGroupLayout }>();
  /** State of the five panes (PaneNow in render/wgsl/cracks.wgsl), as long as one of them is broken. */
  broken: GPUBuffer | null = null; private brokenGroup: { buffer: GPUBuffer; group: GPUBindGroup } | null = null;
  private async windows(loader: Loader, startup: RainStartup) {
    const j = await loader.json<{ vertices: number[]; indices: number[] }>('rain/panes.json');
    startup.step();
    const d = this.d, up = (a: Float32Array | Uint16Array, usage: number) => { const b = d.createBuffer({ size: (a.byteLength + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST, label: 'windows' }), pad = new Uint8Array((a.byteLength + 3) & ~3); pad.set(new Uint8Array(a.buffer)); d.queue.writeBuffer(b, 0, pad); return b; };
    this.panes = { vb: up(new Float32Array(j.vertices), GPUBufferUsage.VERTEX), ib: up(new Uint16Array(j.indices), GPUBufferUsage.INDEX), count: j.indices.length };
  }
  /** Drops on the side windows and the rear window, over the panes that the car has drawn before. The pass has a depth buffer (depth32float, reversed: near / distance), it is only read; formats = its colour targets, the first one is the picture.
      Uses camera and light of view() and the picture of prepare(). Replaces the baked drops of the cabin (draw "body_drops"). */
  sides(p: GPURenderPassEncoder, formats: GPUTextureFormat[] = [HDR]) {
    const g = this.drops?.group; if (!g || !this.panes) return; const key = formats.join(); let q = this.sidePipes.get(key);
    if (!q) {
      const d = this.d, none = d.createBindGroupLayout({ entries: [] }), panes = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {} }] }), module = d.createShaderModule({ code: SURFACE_WGSL + glassCode + cracksCode + sidesCode, label: 'windows' }), blend: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
      const pipe = (entryPoint: string, bindGroupLayouts: GPUBindGroupLayout[]) => d.createRenderPipeline({ label: entryPoint, layout: d.createPipelineLayout({ bindGroupLayouts }), vertex: { module, entryPoint: 'sides_vertex', buffers: [{ arrayStride: 36, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32' }] }] }, fragment: { module, entryPoint, targets: formats.map((format, i) => i ? { format, writeMask: 0 } : { format, blend }) }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' } });
      q = { whole: pipe('sides_fragment', [none, none, this.dropsLayout]), broken: pipe('sides_broken', [none, none, this.dropsLayout, panes]), panes }; this.sidePipes.set(key, q);
    }
    const b = this.broken; if (b && this.brokenGroup?.buffer !== b) this.brokenGroup = { buffer: b, group: this.d.createBindGroup({ layout: q.panes, entries: [{ binding: 0, resource: { buffer: b } }] }) };
    p.setPipeline(b ? q.broken : q.whole); p.setBindGroup(0, this.empty); p.setBindGroup(1, this.empty); p.setBindGroup(2, g); if (b) p.setBindGroup(3, this.brokenGroup!.group); p.setVertexBuffer(0, this.panes.vb); p.setIndexBuffer(this.panes.ib, 'uint16'); p.drawIndexed(this.panes.count);
  }

  /** Dry glass, wiper parked, the same random numbers as at the first start. */
  reset(seed = 7, preRoll = true) {
    this.fresh = preRoll;
    const d = this.d, n = this.n, q = d.queue, idle = new Uint32Array(n); for (let i = 0; i < n; i++) idle[i] = n - 1 - i; q.writeBuffer(this.store.idle, 0, idle); q.writeBuffer(this.store.H, 0, new Float32Array(n * 4)); const c = new Int32Array(128); c[0] = n; q.writeBuffer(this.counters, 0, c);
    const e = d.createCommandEncoder(); e.beginRenderPass({ colorAttachments: [{ view: this.field.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, -100, 0, 0] }] }).end(); q.submit([e.finish()]);
    this.rnd = new Random(seed * 7919); this.exposure = 0; this.time = 0; this.spray = 0; this.debt = 0; this.way = 0; this.wetness = 0; this.wiper.reset(); this.lastAngle = this.wiper.angle; this.turns = [-99, -99, -99, -99];
    this.streaks = []; for (let k = 0; k < 13; k++) this.streaks.push({ r: SURFACE.wiper.r0 + (SURFACE.wiper.r1 - SURFACE.wiper.r0) * (k + .5 + .8 * (this.rnd.next() - .5)) / 13, w: .26 + 1.1 * this.rnd.next() ** 2, s: .15 + 2.2 * this.rnd.next() ** 3, at: 0, next: 2 });
  }
  private bare = false; private turns = [-99, -99, -99, -99]; private way = 0; private wetness = 0; private speed = 0;

  /** Runs the weather for some seconds at once, so that the glass is wet from the first picture on. Whoever forgets it after reset() gets it with the first update(). */
  warm(seconds: number, p: Omit<RainInput, 'dt'>) {
    this.fresh = false;
    const n = Math.ceil(seconds * 25), frame = { ...p, dt: 1 / 25, splash: 0 };
    for (let first = 0; first < n; first += WARM_BATCH) {
      const e = this.d.createCommandEncoder(), count = Math.min(WARM_BATCH, n - first);
      for (let slot = 0; slot < count; slot++) {
        this.update(e, frame, WARM_STEPS, undefined, first + slot === n - 1, slot);
      }
      this.d.queue.submit([e.finish()]);
    }
  }
  private fresh = true;

  /** Next frame. Call once per picture, before the glass is drawn. */
  update(enc: GPUCommandEncoder, p: RainInput, forced = 0, stamps?: { sim?: GPUComputePassTimestampWrites; splat?: GPURenderPassTimestampWrites; mips?: GPUComputePassTimestampWrites }, draw = true, slot = 0) {
    if (this.fresh && p.rain > .01) this.warm(9, { ...p, ax: 0, ay: 0, az: 0 });
    const d = this.d, dt = Math.min(Math.max(p.dt, 0), .1), bare = this.bare = !!p.bare, n = dt > 0 && !bare ? forced || Math.min(Math.max(1, Math.ceil(dt * 110)), SLOTS) : 0, h = n ? dt / n : 0, f = new Float32Array(this.stepData), u = new Uint32Array(this.stepData), from = this.wiper.angle, counts: number[] = [];
    this.wiper.mode = bare ? 'off' : this.wiper.choose(p.rain); if (bare) { this.wiper.step(dt, p.speed); this.time += dt; this.exposure += dt * Math.min(Math.max(p.rain / .65, .02), 1.6); } else if ((p.splash ?? 0) > .05) { this.spray = Math.min(1.6, this.spray + p.splash! * 1.3); this.spraySide = p.splashSide ?? 0; if (this.wiper.mode === 'off' || this.wiper.mode === 'interval') this.wiper.flick(); }
    for (let k = 0; k < n; k++) {
      const o = k * STEP / 4, a0 = this.wiper.angle, was = this.wiper.direction; this.wiper.step(h, p.speed); const a1 = this.wiper.angle, now = this.wiper.direction, turn = was && now !== was ? was : 0; if (turn || (!was && now)) { this.turns.pop(); this.turns.unshift(this.time); }
      this.time += h; const rate = Math.min(Math.max(p.rain / .65, .02), 1.6); this.exposure += h * rate;
      f.set([h, this.time, p.speed, rate, -p.ay * 1e3, -p.ax * 1e3, (-9.81 - p.az) * 1e3, this.exposure, a0, a1, (a1 - a0) / h, turn], o); counts[k] = this.events(k, h, p, a0, a1); u[o + 12] = counts[k]; f[o + 13] = 0; u[o + 14] = this.rnd.int(); u[o + 15] = 0; this.spray *= Math.exp(-h / .11); if (this.spray < .01) this.spray = 0;
    }
    this.speed = p.speed; this.wetness += (p.rain - this.wetness) * (1 - Math.exp(-dt / 2.5)); this.way = (this.way + dt * Math.max(0, p.speed - 8) * 11 * Math.sqrt(Math.max(p.rain, 0))) % 1e5;
    // Normal frames always start at slot zero and can use all eight steps.
    // Each pre-roll frame uses two private slots until its batch is submitted.
    const firstStep = slot * WARM_STEPS;
    if (n) {
      d.queue.writeBuffer(this.steps, firstStep * STEP, this.stepData, 0, n * STEP);
      d.queue.writeBuffer(this.falls, firstStep * RAINFALL * BIRTH, this.fallData, 0, n * RAINFALL * BIRTH);
    }
    const v = new Float32Array(16); v.set([this.exposure, this.time, (this.wiper.angle - from) / Math.max(dt, 1e-4), this.wiper.angle, from, this.wiper.angle, this.n, 0]); new Uint32Array(v.buffer).set([this.micro[0], this.micro[1]], 8); v[10] = this.micro[2]; v[11] = .9; d.queue.writeBuffer(this.P, slot * STEP, v);
    if (n) {
      const c = enc.beginComputePass({ label: 'rain sim', timestampWrites: stamps?.sim }), gw = Math.floor(SX / CELL) + 1, gh = Math.floor(SY / CELL) + 1, all = Math.ceil(this.n / 64), run = (name: string, k: number) => { c.setPipeline(this.pipes[name]); c.dispatchWorkgroups(k); };
      for (let k = 0; k < n; k++) { c.setBindGroup(0, this.simGroup, [(firstStep + k) * STEP, (firstStep + k) * RAINFALL * BIRTH]); run('clear_grid', Math.ceil(gw * gh / 256)); run('spawn_births', 16); if (counts[k]) run('spawn_rain', Math.ceil(counts[k] / 64)); run('insert', all); run('touch', all); run('drain', all); run('move_drops', all); run('ridge', 1); } c.end();
      const r = enc.beginRenderPass({ label: 'rain field', colorAttachments: [{ view: this.field.createView(), loadOp: 'load', storeOp: 'store' }] }); r.setBindGroup(0, this.trackGroup[slot]); if (this.wiper.angle !== from) { r.setPipeline(this.splat.sector); r.draw(240); } r.setPipeline(this.splat.track); r.draw(4, this.n); r.end();
    }
    if (!draw || bare) return;
    const r = enc.beginRenderPass({ label: 'rain splat', timestampWrites: stamps?.splat, colorAttachments: [{ view: this.water.createView({ mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] }); r.setBindGroup(0, this.splatGroup[slot]); r.setPipeline(this.splat.drop); r.draw(4, this.n); r.setPipeline(this.splat.micro); r.draw(4, this.micro[0] * this.micro[1]); r.setPipeline(this.splat.ridge); r.draw(4, RIDGE); r.end();
    this.levels(enc, stamps?.mips);
    if (!this.reading && this.time - this.debt > .5) { this.debt = this.time; this.reading = true; enc.copyBufferToBuffer(this.counters, 0, this.readBuf, 0, 512); d.queue.onSubmittedWorkDone().then(() => this.readBuf.mapAsync(GPUMapMode.READ)).then(() => { this.count = new Int32Array(this.readBuf.getMappedRange())[3]; this.readBuf.unmap(); this.reading = false; }).catch(() => { this.reading = false; }); }
  }

  /** Blurred levels of the water texture. */
  levels(enc: GPUCommandEncoder, stamp?: GPUComputePassTimestampWrites) { const c = enc.beginComputePass({ label: 'rain levels', timestampWrites: stamp }); c.setPipeline(this.mipPipe); this.mipSteps.forEach((g, i) => { c.setBindGroup(0, g); c.dispatchWorkgroups(Math.ceil((this.water.width >> (i + 1)) / 8), Math.ceil((this.water.height >> (i + 1)) / 8)); }); c.end(); }

  /** Drops that hit the glass in one step: rain, water from puddles, streaks of worn spots of the blade. */
  private events(slot: number, h: number, p: RainInput, a0: number, a1: number) {
    const R = this.rnd, base = slot * RAINFALL * BIRTH / 4, f = new Float32Array(this.fallData), u = new Uint32Array(this.fallData); let n = 0;
    const put = (x: number, y: number, vol: number, a: number, tx: number, ty: number, kick: number) => { if (n >= RAINFALL || x < X0 + 2 || y < Y0 + 2 || x > X1 - 2 || y > Y1 - 2 || inset(x, y) < 10.5) return; const o = base + n++ * 8; f[o] = x; f[o + 1] = y; f[o + 2] = vol; f[o + 3] = a; f[o + 4] = tx; f[o + 5] = ty; f[o + 6] = kick; u[o + 7] = R.int(); };
    const hit = (x: number, y: number, D: number, up: number) => { const a = 1.35 * D * (.85 + .35 * R.next()), s = up * (.15 + .55 * R.next() ** 2) * Math.min(1, D / 1.2), t = R.gauss() * .3; put(x, y, .5236 * D ** 3, a / Math.sqrt(1 + s), -t * a * s, -a * s * 1.4, 1); };
    // rain: fewer when the car stands, more and faster at speed
    const vn = (.72 * p.speed + 4.83) / 19.2; for (let k = R.poisson(5000 * 1.19 * h * p.rain * vn); k > 0; k--) { let D; do D = .45 - Math.log(1 - .99999 * R.next()) / 2; while (D > 3); hit(X0 + SX * R.next(), Y0 + SY * R.next(), D, p.speed * .05); }
    if (this.spray > 0) for (let k = R.poisson(this.spray * 5200 * h); k > 0; k--) { const D = Math.min(.3 - .36 * Math.log(1 - .9999 * R.next()), 2.8 + 1.4 * this.spray * R.next()); hit(X0 + SX * (.5 + .20 * this.spraySide + .16 * Math.sin(this.time * 7) + (.16 + .06 * this.spray) * R.gauss()), Y0 + SY * (.12 + (.22 + .12 * this.spray) * Math.abs(R.gauss())), D, 1.8); }
    if (a1 !== a0) { const dir = Math.sign(a1 - a0), wet = Math.min(p.rain * 1.3, 1); for (const s of this.streaks) { const arc = Math.abs(a1 - a0) * s.r; s.at += arc; while (s.at > s.next) { const back = s.at - s.next; s.at = back; s.next = 1.1 + 15 * R.next() ** 3 + 2 * R.next(); const v = wet * s.s * .10 * (.2 + R.next()); if (v < .02 || R.next() > .75) continue; const a = a1 - dir * (back + 1.2) / s.r, [x, y] = planeOfSweep(s.r + s.w * .6 * (2 * R.next() - 1), a); put(x, y, v, Math.cbrt(1.273 * v / .9), 0, 0, 0); } } }
    return n;
  }

  /** Camera and light of the pass that draws the glass. */
  view(v: GlassView) {
    const f = this.uData, x = v.envX ?? [1, 0, 0], y = v.envY ?? [0, 1, 0], z = v.envZ ?? [0, 0, 1], s = v.sunDir ?? [0, 1, 0], c = v.sunColor ?? [0, 0, 0];
    f.set([v.right[0], v.right[1], v.right[2], v.tanX, v.up[0], v.up[1], v.up[2], v.tanY, v.forward[0], v.forward[1], v.forward[2], this.exposure, x[0], x[1], x[2], this.time, y[0], y[1], y[2], this.look.haze, z[0], z[1], z[2], this.look.sun, s[0], s[1], s[2], this.look.scratches, c[0], c[1], c[2], this.look.film, ...this.turns, v.width, v.height, this.behind?.tex.mipLevelCount ?? 1, this.water.width / SX, this.way, Math.min(.25 + .9 * this.wetness, 1), this.speed, v.near ?? .04, v.pos[0], v.pos[1], v.pos[2], 0]); this.d.queue.writeBuffer(this.U, 0, f);
  }
  /** Strength of the effects on the pane. Scratches and smears of the blade are weaker than in the material of the film: its pictures show no rings against the sun, and neither should ours. */
  look = { haze: .016, scratches: .010, film: .6, sun: .10 };

  /** Blurred levels of the finished picture behind the glass: world, bonnet, wiper (rgba16float or similar). Where nothing was drawn because the cabin hides it, both its alpha and that of `open` must be 0
      (open = picture of the same size whose alpha tells where the world is, for example the world layer alone; default: `world` itself). Call before the glass pass, every frame. */
  prepare(enc: GPUCommandEncoder, world: GPUTextureView, w: number, h: number, open: GPUTextureView = world, stamp?: GPUComputePassTimestampWrites, stampDrops?: GPURenderPassTimestampWrites) {
    const d = this.d; let b = this.behind; if (!b || b.w !== w || b.h !== h) { b?.tex.destroy(); const W = Math.max(w >> 1, 1), H = Math.max(h >> 1, 1), levels = Math.floor(Math.log2(Math.min(W, H))) - 1, tex = d.createTexture({ label: 'behind the glass', size: [W, H], format: HDR, mipLevelCount: levels, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }); b = this.behind = { key: null, open: null, w, h, tex, groups: [], sizes: [] }; for (let i = 0; i < levels; i++) { b.sizes.push([Math.max(W >> i, 1), Math.max(H >> i, 1)]); if (i) b.groups[i] = this.level(tex, i); } this.bound = new WeakMap();
      this.drops?.light.destroy(); this.drops?.sun.destroy(); const k = Math.min(1, lightSide / (mobile ? Math.max(w, h) : w)), at = (format: GPUTextureFormat, label: string) => d.createTexture({ label, size: [Math.round(w * k), Math.round(h * k)], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }), light = at(HDR, 'light in the drops'), sun = at('r16float', 'sun in the drops'); this.drops = { light, sun, views: [light.createView(), sun.createView()], group: null, cube: null }; }
    if (b.key !== world || b.open !== open) { b.key = world; b.open = open; b.groups[0] = d.createBindGroup({ layout: this.firstLayout, entries: [{ binding: 0, resource: world }, { binding: 2, resource: b.tex.createView({ mipLevelCount: 1 }) }, { binding: 3, resource: open }] }); }
    const c = enc.beginComputePass({ label: 'behind the glass', timestampWrites: stamp }); b.groups.forEach((g, i) => { c.setPipeline(i ? this.downPipe : this.firstPipe); c.setBindGroup(0, g); c.dispatchWorkgroups(Math.ceil(b!.sizes[i][0] / 8), Math.ceil(b!.sizes[i][1] / 8)); }); c.end();
    // the light in the drops; the surroundings are those of the last bind(), so the very first picture has none
    const q = this.drops!; if (this.cube && q.cube !== this.cube) { q.cube = this.cube; q.group = d.createBindGroup({ label: 'glass drops', layout: this.dropsLayout, entries: [{ binding: 0, resource: { buffer: this.U } }, { binding: 1, resource: this.sampler }, { binding: 2, resource: this.water.createView() }, { binding: 6, resource: b.tex.createView() }, { binding: 7, resource: this.cube }] }); }
    const r = enc.beginRenderPass({ label: 'glass drops', timestampWrites: stampDrops, colorAttachments: q.views.map(view => ({ view, loadOp: 'clear' as const, storeOp: 'store' as const, clearValue: [0, 0, 0, 0] })) }); if (q.group && !this.bare) { r.setPipeline(this.dropsPipe); r.setBindGroup(0, this.empty); r.setBindGroup(1, this.empty); r.setBindGroup(2, q.group); r.draw(48 * 24 * 6); } r.end();
  }
  /** Bind group for @group(2). Call prepare() with the same picture first. */
  bind(world: GPUTextureView, env: GPUTextureView): GPUBindGroup {
    this.cube = env; const none = this.dot.createView.bind(this.dot);
    let m = this.bound.get(world); if (!m) this.bound.set(world, m = new WeakMap()); let g = m.get(env); if (!g) { g = this.d.createBindGroup({ label: 'glass', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.U } }, { binding: 1, resource: this.sampler }, { binding: 2, resource: this.water.createView() }, { binding: 3, resource: this.field.createView() }, { binding: 4, resource: this.grime.createView() }, { binding: 5, resource: world }, { binding: 6, resource: this.behind?.tex.createView() ?? none() }, { binding: 7, resource: env }, { binding: 8, resource: this.drops?.views[0] ?? none() }, { binding: 9, resource: this.drops?.views[1] ?? none() }] }); m.set(env, g); } return g;
  }
}
