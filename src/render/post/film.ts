/** Lens and film, the last step of the picture: the grade of the film (its post.py) in real time. What it does and how close it is: docs/film.md.
 *
 *    const film = await FilmPost.create(device, 'assets', format);
 *    film.resize(w, h, outW, outH);                                      // size of the HDR picture, size of the canvas
 *    film.render(encoder, hdrView, canvasView, { ...HERO, time, frame, dt });
 */
import { mobileRender } from '../../core/texture-budget';
import { Loader } from '../../core/loader';
import common from './common.wgsl?raw';
import light from './light.wgsl?raw';
import flare from './flare.wgsl?raw';
import picture from './picture.wgsl?raw';
import { type FilmLook, type FilmParams, whiteBalance } from './looks';

export { HERO, OUTSIDE, FINAL, mixLooks, whiteBalance, type FilmLook, type FilmParams } from './looks';

interface Pyramid { rows: number; levels: number; sigmas: number[]; core: number[]; coreFar: number[]; veil: number[]; veilFar: number[]; halo: number[] }
export interface FilmMeta {
  lut: { size: number; a: number; b: number; zero: number; below: number; above: number; layers: number[][]; weights: number[]; couple: number[]; fade: number[]; contrast: number; error: Record<string, number[]> };
  pyramid: { full: Pyramid; half: Pyramid };
  flare: { gain: number; ghostGain: number };
  grain: { tile: number; own: number[]; common: number; widths: number[]; scale: number[] };
  windows: number[][][]; windowFov: number;
  looks: Record<string, FilmLook>;
  exposure?: { first: number; fps: number; ev: number[] };
}

/** 1 = everything, 0 = for weak graphics cards: half the pyramid, no local contrast, no lateral colour, no sharpening, one pass at full size. */
export type FilmQuality = 0 | 1;
export interface FilmOptions { quality?: FilmQuality; /** measure the passes, needs the feature "timestamp-query" */ timestamps?: boolean }

const ROWS = 180, UNIFORM = 28 * 16, HDR: GPUTextureFormat = 'rgba16float', PASSES = ['small', 'flare', 'negative', 'print'] as const;
const { STORAGE, UNIFORM: UBO, COPY_DST, COPY_SRC, INDIRECT, MAP_READ, QUERY_RESOLVE } = GPUBufferUsage, { TEXTURE_BINDING, STORAGE_BINDING, RENDER_ATTACHMENT, COPY_DST: TEX_DST } = GPUTextureUsage;

type Step = { pipe: GPUComputePipeline; group: GPUBindGroup; x: number; y: number };

export class FilmPost {
  /** milliseconds of the last measured picture, only with `timestamps`. The passes overlap on some graphics cards: total = from the start of the first to the end of the last one, less than their sum */
  timings: Partial<Record<typeof PASSES[number] | 'total', number>> = {};
  /** exposure in stops and metered level a few pictures ago */
  ev = 0; level = 0;

  private u = new Float32Array(UNIFORM / 4); private ui = new Uint32Array(this.u.buffer);
  private ubo: GPUBuffer; private iris: GPUBuffer; private list: GPUBuffer; private todo: GPUBuffer; private lin: GPUSampler; private none: GPUTexture;
  private table!: GPUTexture; private spark!: GPUTexture; private window!: GPUTexture; private pattern: GPUTexture | null = null; private patternWidth = 0;
  private pipes!: Record<string, GPUComputePipeline>; private sprite!: GPURenderPipeline; private negative!: GPURenderPipeline; private printer!: GPURenderPipeline; private quick!: GPURenderPipeline; private module!: GPUShaderModule;
  private size = { w: 0, h: 0, W: 0, H: 0 }; private owned: { destroy(): void }[] = []; private grid = { w: 0, h: 0, bx: 0, by: 0, gw: 0, gh: 0, W: 0, H: 0 };
  private pre: Step[] = []; private guide: Step[] = []; private post: Step[] = []; private hot: Step[] = []; private reduceTo!: GPUTexture; private glare!: GPUTextureView; private guideMap!: GPUTexture; private layers: GPUTextureView | null = null;
  private weights: GPUBuffer[] = []; private weightKey = ''; private spriteGroup!: GPUBindGroup; private printGroup: GPUBindGroup | null = null; private perView = new WeakMap<GPUTextureView, { reduce: Step; full: GPUBindGroup }>();
  private jump = true; private back: { buf: GPUBuffer; busy: boolean } | null = null; private query: { set: GPUQuerySet; resolve: GPUBuffer } | null = null;

  private constructor(readonly device: GPUDevice, readonly outFormat: GPUTextureFormat, readonly meta: FilmMeta, private arrays: Record<string, Uint8Array>, readonly quality: FilmQuality, timestamps: boolean) {
    const b = (size: number, usage: number, label: string) => device.createBuffer({ size, usage, label: `film ${label}` });
    this.ubo = b(UNIFORM, UBO | COPY_DST, 'numbers'); this.iris = b(32, STORAGE | COPY_SRC | COPY_DST, 'iris'); this.list = b((6 * 256 + 8) * 32, STORAGE, 'sparks'); this.todo = b(64, STORAGE | INDIRECT | COPY_DST, 'draw');
    this.lin = device.createSampler({ minFilter: 'linear', magFilter: 'linear' }); this.none = this.texture(1, 1, 'rgba8unorm', TEXTURE_BINDING | TEX_DST, 'no guide'); device.queue.writeTexture({ texture: this.none }, new Uint8Array([255, 0, 0, 0]), { bytesPerRow: 4 }, [1, 1]);          // the brightness of the pixel itself
    if (timestamps && device.features.has('timestamp-query')) this.query = { set: device.createQuerySet({ type: 'timestamp', count: 2 * PASSES.length }), resolve: b(16 * PASSES.length, QUERY_RESOLVE | COPY_SRC, 'times') };
    // Exposure lives in the GPU iris buffer. Copy it back only for diagnostics on a handheld.
    if (timestamps || !mobileRender()) this.back = { buf: b(32 + 16 * PASSES.length, MAP_READ | COPY_DST, 'read back'), busy: false };
  }

  /** The app supplies its prefetch queue. Standalone test pages can pass an asset folder. */
  static async create(device: GPUDevice, assets: Loader | string, outFormat: GPUTextureFormat, options: FilmOptions = {}): Promise<FilmPost> {
    const loader = typeof assets === 'string' ? new Loader(assets.replace(/\/?$/, '/')) : assets;
    const pack = await loader.pack<FilmMeta>('grade/film.pack');
    const names = ['lut', 'spark', 'window', ...pack.meta.grain.widths.map(w => `grain_${w}`)], arrays: Record<string, Uint8Array> = {};
    await Promise.all(names.map(async n => { arrays[n] = await pack.bytes(n); }));
    const film = new FilmPost(device, outFormat, pack.meta, arrays, options.quality ?? 1, options.timestamps ?? false); await film.build(); return film;
  }

  /** The next picture starts with the right exposure at once: call it at every cut to another camera or place. */
  cut() { this.jump = true; }

  destroy() { for (const x of [...this.owned, ...this.weights, this.ubo, this.iris, this.list, this.todo, this.none, this.table, this.spark, this.window, this.pattern, this.back?.buf, this.query?.set, this.query?.resolve]) x?.destroy(); }

  // ---------------------------------------------------------------- made once
  private texture(w: number, h: number, format: GPUTextureFormat, usage: number, label: string) { return this.device.createTexture({ size: [w, h], format, usage, label: `film ${label}` }); }

  private async build() {
    const d = this.device, m = (code: string, label: string) => d.createShaderModule({ code: common + code, label: `film ${label}` }), L = m(light, 'light'), S = m(flare, 'flare'), P = this.module = m(picture, 'picture');
    const compute = (module: GPUShaderModule, entryPoint: string) => d.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint }, label: `film ${entryPoint}` });
    const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, names: [GPUShaderModule, string][] = [...['reduce', 'see', 'turn', ...(this.quality ? ['guide_1', 'guide_2', 'guide_3', 'guide_4'] : []), 'expose', 'down', 'far', 'up'].map(n => [L, n] as [GPUShaderModule, string]), [S, 'gather'], [S, 'choose']];
    const [list, sprite] = await Promise.all([Promise.all(names.map(([x, n]) => compute(x, n))), d.createRenderPipelineAsync({ layout: 'auto', label: 'film sprites', vertex: { module: S, entryPoint: 'throw_sprite' }, fragment: { module: S, entryPoint: 'spark_light', targets: [{ format: HDR, blend: { color: add, alpha: add } }] } })]);
    this.pipes = Object.fromEntries(names.map(([, n], i) => [n, list[i]])); this.sprite = sprite; await this.full(true);
    const n = this.meta.lut.size; this.table = d.createTexture({ size: [n, n, n], dimension: '3d', format: HDR, usage: TEXTURE_BINDING | TEX_DST, label: 'film table' }); d.queue.writeTexture({ texture: this.table }, this.arrays.lut as BufferSource, { bytesPerRow: n * 8, rowsPerImage: n }, [n, n, n]);
    this.spark = d.createTexture({ size: [256, 256, 5], format: 'rg16float', usage: TEXTURE_BINDING | TEX_DST, label: 'film spark' }); d.queue.writeTexture({ texture: this.spark }, this.arrays.spark as BufferSource, { bytesPerRow: 256 * 4, rowsPerImage: 256 }, [256, 256, 5]);
    this.window = this.texture(320, 180, 'r8unorm', TEXTURE_BINDING | TEX_DST, 'window'); d.queue.writeTexture({ texture: this.window }, this.arrays.window as BufferSource, { bytesPerRow: 320 }, [320, 180]);
  }

  private same = true;
  /** The passes at full size; `same`: the HDR picture has the size of the canvas. */
  private async full(same: boolean) {
    const m = this.module, srgb = this.outFormat.endsWith('-srgb'), make = (entryPoint: string, format: GPUTextureFormat, constants: Record<string, number> = {}): GPURenderPipelineDescriptor => ({ layout: 'auto', label: `film ${entryPoint}`, vertex: { module: m, entryPoint: 'full' }, fragment: { module: m, entryPoint, constants, targets: [{ format }] } });
    this.same = same; const c = { ENCODED: srgb ? 0 : 1 };
    if (this.quality) { this.negative = this.device.createRenderPipeline(make('negative', HDR, { SAME_SIZE: same ? 1 : 0 })); this.printer ??= this.device.createRenderPipeline(make('print', this.outFormat, c)); } else this.quick ??= this.device.createRenderPipeline(make('quick', this.outFormat, c));
  }

  // ---------------------------------------------------------------- made for a size
  /** w, h: HDR picture; outW, outH: finished picture. */
  resize(w: number, h: number, outW = w, outH = h) {
    const s = this.size; if (s.w === w && s.h === h && s.W === outW && s.H === outH) return; this.size = { w, h, W: outW, H: outH }; for (const x of this.owned) x.destroy(); this.owned = []; this.perView = new WeakMap();
    if (this.quality && this.same !== (w === outW && h === outH)) void this.full(w === outW && h === outH);
    const own = <T extends { destroy(): void }>(x: T) => { this.owned.push(x); return x; }, P = this.quality ? this.meta.pyramid.full : this.meta.pyramid.half, n = P.levels, cell = 1 << n, fw = Math.max(8, Math.round(P.rows * outW / outH)), fh = P.rows, W = Math.ceil(fw / cell) * cell, H = Math.ceil(fh / cell) * cell, gw = Math.max(2, Math.round(ROWS * outW / outH)), gh = ROWS;
    this.grid = { w: fw, h: fh, bx: (W - fw) >> 1, by: (H - fh) >> 1, gw, gh, W, H };
    const use = TEXTURE_BINDING | STORAGE_BINDING, tex = (x: number, y: number, label: string, extra = 0) => own(this.texture(x, y, HDR, use | extra, label)), view = (t: GPUTexture) => t.createView(), buf = (buffer: GPUBuffer) => ({ buffer });
    const step = (name: string, x: number, y: number, bind: Record<number, GPUBindingResource>): Step => { const pipe = this.pipes[name]; return { pipe, group: this.device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: Object.entries(bind).map(([k, resource]) => ({ binding: +k, resource })) }), x, y }; }, groups = (x: number, k: number) => Math.ceil(x / k), F = buf(this.ubo), I = buf(this.iris), lin = this.lin;

    this.reduceTo = tex(W, H, 'small picture'); const small = view(this.reduceTo), nx = groups(fw / 4, 8), ny = groups(fh / 4, 8), sums = own(this.device.createBuffer({ size: nx * ny * 8, usage: STORAGE, label: 'film meter' }));
    this.pre = [step('see', nx, ny, { 0: F, 2: small, 5: lin, 7: buf(sums) }), step('turn', 1, 1, { 0: F, 1: I, 7: buf(sums) })];
    if (this.quality) {
      const [g1, g2, g3] = [1, 2, 3].map(i => view(tex(gw, gh, `guide ${i}`))); this.guideMap = tex(gw, gh, 'guide'); const x = groups(gw, 16), y = groups(gh, 4), x2 = groups(gw, 4), y2 = groups(gh, 16);
      this.guide = [step('guide_1', x, y, { 0: F, 2: small, 5: lin, 6: g1 }), step('guide_2', x2, y2, { 0: F, 2: g1, 6: g2 }), step('guide_3', x, y, { 0: F, 2: g2, 6: g3 }), step('guide_4', x2, y2, { 0: F, 2: g3, 6: view(this.guideMap) })];
    } else this.guide = [];

    // pyramid: D0 … Dn, then the far field, then U(n-1) … U0 = glare
    const D = Array.from({ length: n + 1 }, (_, k) => tex(W >> k, H >> k, `down ${k}`)), U = Array.from({ length: n + 1 }, (_, k) => tex(W >> k, H >> k, `up ${k}`, k ? 0 : RENDER_ATTACHMENT)), at = (k: number) => [groups(W >> k, 8), groups(H >> k, 8)] as const; this.glare = view(U[0]);
    while (this.weights.length <= n) this.weights.push(this.device.createBuffer({ size: 16, usage: UBO | COPY_DST, label: 'film weights' })); this.weightKey = '';
    const far = own(this.device.createBuffer({ size: ((W >> n) * (H >> n)) ** 2 * 8, usage: STORAGE | COPY_DST, label: 'film far field' })); this.device.queue.writeBuffer(far, 0, farField(P, W >> n, H >> n) as BufferSource);
    this.post = [step('expose', ...at(0), { 0: F, 1: I, 2: small, 3: view(this.quality ? this.guideMap : this.none), 4: view(this.window), 5: lin, 6: view(D[0]) })];
    for (let k = 0; k < n; k++) this.post.push(step('down', ...at(k + 1), { 2: view(D[k]), 5: lin, 6: view(D[k + 1]) }));
    this.post.push(step('far', groups(W >> n, 4), groups(H >> n, 4), { 2: view(D[n]), 6: view(U[n]), 8: buf(this.weights[n]), 9: buf(far) }));
    for (let k = n - 1; k >= 0; k--) this.post.push(step('up', ...at(k), { 2: view(D[k]), 3: view(U[k + 1]), 5: lin, 6: view(U[k]), 8: buf(this.weights[k]) }));
    this.hot = [step('gather', groups(W, 32), groups(H, 32), { 0: F, 2: view(D[0]), 3: buf(this.list), 4: buf(this.todo) }), step('choose', 1, 1, { 0: F, 1: I, 3: buf(this.list), 4: buf(this.todo) })];
    this.spriteGroup = this.device.createBindGroup({ layout: this.sprite.getBindGroupLayout(0), entries: [{ binding: 0, resource: F }, { binding: 3, resource: buf(this.list) }, { binding: 4, resource: buf(this.todo) }, { binding: 5, resource: lin }, { binding: 6, resource: this.spark.createView({ dimension: '2d-array' }) }] });
    this.layers = this.quality ? view(own(this.texture(outW, outH, HDR, TEXTURE_BINDING | RENDER_ATTACHMENT, 'layers'))) : null; this.printGroup = null;

    // grain: the sheet that fits the height best
    const G = this.meta.grain, w16 = outH * 16 / 9, width = G.widths.reduce((p, q) => Math.abs(Math.log(q / w16)) < Math.abs(Math.log(p / w16)) ? q : p);
    if (width !== this.patternWidth) { this.pattern?.destroy(); this.patternWidth = width; this.pattern = this.texture(G.tile, G.tile, 'r8snorm', TEXTURE_BINDING | TEX_DST, 'grain'); this.device.queue.writeTexture({ texture: this.pattern }, this.arrays[`grain_${width}`] as BufferSource, { bytesPerRow: G.tile }, [G.tile, G.tile]); }
  }

  private forView(hdr: GPUTextureView) {
    let v = this.perView.get(hdr); if (v) return v;
    const d = this.device, r = this.pipes.reduce, F = { buffer: this.ubo }, full = this.quality ? this.negative : this.quick, e: GPUBindGroupEntry[] = [{ binding: 0, resource: F }, { binding: 1, resource: { buffer: this.iris } }, { binding: 2, resource: hdr }, { binding: 4, resource: this.window.createView() }, { binding: 5, resource: this.glare }, { binding: 6, resource: this.lin }];
    if (this.quality) e.push({ binding: 3, resource: this.guideMap.createView() }); else e.push({ binding: 7, resource: this.table.createView() }, { binding: 8, resource: this.pattern!.createView() });
    v = { reduce: { pipe: r, group: d.createBindGroup({ layout: r.getBindGroupLayout(0), entries: [{ binding: 0, resource: F }, { binding: 2, resource: hdr }, { binding: 5, resource: this.lin }, { binding: 6, resource: this.reduceTo.createView() }] }), x: Math.ceil(this.grid.W / 8), y: Math.ceil(this.grid.H / 8) }, full: d.createBindGroup({ layout: full.getBindGroupLayout(0), entries: e }) };
    this.perView.set(hdr, v); return v;
  }

  // ---------------------------------------------------------------- every picture
  private fill(p: FilmParams) {
    const u = this.u, i = this.ui, M = this.meta, T = M.lut, { w, h, W, H } = this.size, g = this.grid, P = this.quality ? M.pyramid.full : M.pyramid.half, q = this.quality, white = whiteBalance(p.temp, p.tint), w16 = H * 16 / 9; let o = 0; const put = (...v: number[]) => { for (let k = 0; k < 4; k++) u[o++] = v[k] ?? 0; };
    for (const r of white) put(...r); for (const r of T.layers) put(...r);
    put(...[0, 1, 2].map(k => white[0][k] * .2126 + white[1][k] * .7152 + white[2][k] * .0722), 2e-5 * 2 ** -p.ev); put(w, h, W, H); put(g.w, g.h, g.bx, g.by); put(g.W, g.H, g.gw, g.gh); put(g.w / g.W, g.h / g.H, g.bx / g.W, g.by / g.H);
    put(p.open, p.openFrom, p.openMax, q ? p.clarity : 0); put(1 - p.bloom - p.veil, p.halo, p.flare * M.flare.gain, p.flare > 0 ? p.ghost * M.flare.ghostGain : 0); put(p.flareFrom, P.rows / 360, p.window * .72);
    const s = p.sunScreen, r = (p.sunRadius ?? .0075) * g.h; put(...(s ? [g.bx + s[0] * g.w, g.by + s[1] * g.h, s[2], r] : [0, 0, 0, r])); put(...(p.sunColor ? [p.sunColor[0], p.sunColor[1], p.sunColor[2]] : [120, 86, 53]));
    put(p.vignette, p.corner, p.sharpen, p.ca / 1280);
    const sg = Math.max(.45, .95 * w16 / 2560), k1 = Math.exp(-.5 / sg ** 2), k2 = Math.exp(-2 / sg ** 2), n = 1 + 2 * (k1 + k2), fx = k2 / (k1 + k2), fy = k1 / (1 + k1); put(k1 / (n * n * (1 - fx) * (1 - fy)), 1 + fx, fy, w16);
    put(T.zero, T.below, T.above, T.size); const c = 1 + (p.contrast - 1) * T.contrast; put(1 / T.a, 1 / T.b, c, T.couple[0] + T.couple[1] * (p.sat - 1)); put(T.fade[0], 1 / T.fade[1], T.weights[0], T.weights[1]);
    // grain: a new place in the pattern and sometimes the negative of it, 30 times a second like in the film
    const G = M.grain, scale = G.scale[G.widths.indexOf(this.patternWidth)], f = Math.floor(p.time * (p.grainRate ?? 30) + 1e-4), hash = (a: number, b: number) => { let x = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x27D4EB2F, 0xC2B2AE35); x = Math.imul(x ^ (x >>> 15), 0x2C1B3C6D); x = Math.imul(x ^ (x >>> 12), 0x297A2D39); return (x ^ (x >>> 15)) >>> 0; };
    put(p.grain * scale * (hash(f, 9) & 1 ? 1 : -1), G.common / 3, 0, (p.dither ?? 1) * .4 / 255 * scale); put(...G.own); for (let k = 0; k < 8; k++) i[o++] = hash(k < 6 ? f : p.frame, k) & 511;
    put(p.ev, p.key, p.auto * (p.autoExposure ?? 1), p.close); const dt = p.dt ?? 1 / 60, z = Math.tan((p.fov ?? M.windowFov) * Math.PI / 360) / Math.tan(M.windowFov * Math.PI / 360); put(p.tau, dt > 0 ? Math.min(dt, .1) : 0, this.jump ? 1 : 0, p.exposureRange ?? 1.5); put(z * W / w16, z); this.device.queue.writeBuffer(this.ubo, 0, u.buffer);
    const key = `${p.bloom} ${p.veil}`; if (key !== this.weightKey) { this.weightKey = key; for (let k = 0; k < P.levels; k++) { const x = p.bloom * P.core[k] + p.veil * P.veil[k]; this.device.queue.writeBuffer(this.weights[k], 0, new Float32Array([x, x, x, P.halo[k]])); } this.device.queue.writeBuffer(this.weights[P.levels], 0, new Float32Array([p.bloom, p.veil, 0, 0])); }
  }

  /** Records all passes. hdr: rgba16float, linear Rec.709 in the units of the film, already anti-aliased. */
  render(enc: GPUCommandEncoder, hdr: GPUTextureView, out: GPUTextureView, p: FilmParams) {
    if (!this.size.w) throw new Error('FilmPost: call resize() first');
    this.collect(); this.fill(p); const v = this.forView(hdr), q = this.query, time = (i: number) => q ? { timestampWrites: { querySet: q.set, beginningOfPassWriteIndex: 2 * i, endOfPassWriteIndex: 2 * i + 1 } } : {}, flares = p.flare > 0, local = this.quality && (p.open > 0 || p.clarity > 0);
    const c = enc.beginComputePass({ label: 'film small', ...time(0) }), run = (s: Step) => { c.setPipeline(s.pipe); c.setBindGroup(0, s.group); c.dispatchWorkgroups(s.x, s.y); };
    run(v.reduce); this.pre.forEach(run); if (local) this.guide.forEach(run); run(this.post[0]); if (flares) this.hot.forEach(run); for (let k = 1; k < this.post.length; k++) run(this.post[k]); c.end();
    const draw = (label: string, view: GPUTextureView, loadOp: GPULoadOp, i: number, pipe: GPURenderPipeline, group: GPUBindGroup, indirect = false) => { const r = enc.beginRenderPass({ label: `film ${label}`, colorAttachments: [{ view, loadOp, storeOp: 'store' }], ...time(i) }); r.setPipeline(pipe); r.setBindGroup(0, group); if (indirect) r.drawIndirect(this.todo, 0); else r.draw(3); r.end(); };
    if (flares || q) draw('flare', this.glare, 'load', 1, this.sprite, this.spriteGroup, true);
    if (this.layers) {
      this.printGroup ??= this.device.createBindGroup({ layout: this.printer.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.ubo } }, { binding: 2, resource: this.layers }, { binding: 6, resource: this.lin }, { binding: 7, resource: this.table.createView() }, { binding: 8, resource: this.pattern!.createView() }] });
      draw('negative', this.layers, 'clear', 2, this.negative, v.full); draw('print', out, 'clear', 3, this.printer, this.printGroup);
    } else draw('quick', out, 'clear', 3, this.quick, v.full);
    this.jump = false;
  }

  /** Exposure and times of the last submitted picture come back a little later, without waiting for them. This has its own small command buffer: in the one of the caller it could still be pending when the result is mapped, and the whole picture would be lost. */
  private collect() {
    const b = this.back, d = this.device, q = this.query; if (!b || b.busy) return; b.busy = true;
    const e = d.createCommandEncoder({ label: 'film read back' }); e.copyBufferToBuffer(this.iris, 0, b.buf, 0, 32); if (q) { e.resolveQuerySet(q.set, 0, 2 * PASSES.length, q.resolve, 0); e.copyBufferToBuffer(q.resolve, 0, b.buf, 32, 16 * PASSES.length); } d.queue.submit([e.finish()]);
    b.buf.mapAsync(GPUMapMode.READ).then(() => {
      const m = b.buf.getMappedRange(), s = new Float32Array(m, 0, 8); if (s[6]) { this.ev = s[1]; this.level = s[2]; }
      if (q) { const t = new BigUint64Array(m, 32), ms = (a: number, b: number) => Number(t[b] - t[a]) / 1e6; if (t[2 * PASSES.length - 1] > t[0]) { PASSES.forEach((k, i) => { if (this.quality || i !== 2) this.timings[k] = ms(2 * i, 2 * i + 1); }); this.timings.total = ms(0, 2 * PASSES.length - 1); } }
      b.buf.unmap(); b.busy = false;
    }, () => { this.back = null; });
  }
}

/** The smallest level is convolved with a free kernel (sum of bell curves, edges of the picture repeated), written out as a matrix: [to · n + from] = (bloom, veil). */
function farField(P: Pyramid, w: number, h: number): Float32Array {
  const n = w * h, out = new Float32Array(n * n * 2), one = (size: number, s: number) => { const m = Math.ceil(4 * s), g = Array.from({ length: 2 * m + 1 }, (_, i) => Math.exp(-((i - m) ** 2) / (2 * s * s))), sum = g.reduce((a, b) => a + b), M = new Float64Array(size * size); for (let d = 0; d < size; d++) for (let j = -m; j <= m; j++) M[d * size + Math.min(size - 1, Math.max(0, d + j))] += g[j + m] / sum; return M; };
  P.sigmas.forEach((s, i) => { const c = P.coreFar[i], v = P.veilFar[i]; if (!c && !v) return; const X = one(w, s), Y = one(h, s); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let b = 0; b < h; b++) { const ky = Y[y * h + b]; if (ky) for (let a = 0; a < w; a++) { const k = ky * X[x * w + a], o = ((y * w + x) * n + b * w + a) * 2; out[o] += c * k; out[o + 1] += v * k; } } });
  return out;
}
