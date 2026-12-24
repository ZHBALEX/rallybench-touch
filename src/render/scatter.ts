/** Plants, trees and stones: a few hundred shapes, half a million instances, chosen and drawn by the graphics card. */
import type { Gpu } from '../core/gpu';
import { bufferOf, shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { ForestWindow, type ForestClass, type ForestLayout } from './forest-window';
import { DEPTH, HDR, depthState, entry, layoutOf } from './layouts';
import type { Textures } from '../core/textures';
import { isPhone, compactAssets } from '../core/texture-budget';
import cullCode from './wgsl/scatter_cull.wgsl?raw';
import vegCode from './wgsl/scatter.wgsl?raw';
import shadeCode from './wgsl/scatter_shade.wgsl?raw';

type Mat = 'leaf' | 'bark' | 'rock' | 'wood' | 'impostor';
interface PartMeta { mat: Mat; zlo: number; zhi: number; first: number; count: number; tex?: number; tex2?: number }
interface VariantMeta { kind: string; height: number; radius: number; lo: number[]; size: number[]; lods: { tris: number; until: number; parts: PartMeta[] }[]; impostor: number | null; /** metres at which it is two pixels high */ far?: number; /** from here on only the share thin / distance is drawn */ thin?: number; vary?: { tint0: number[]; tint1: number[]; bright: number[] } }
interface VegMeta { variants: Record<string, VariantMeta>; impostors?: any[]; bark?: { name: string; uvTile: number }[] }
interface ScatterMeta extends Partial<ForestLayout> { variants: string[]; tilt?: number[]; classes: { name: string; first: number; count: number; cell: number[] }[]; big: string[] }

export interface ViewOptions { name: string; lodMin: number; lodMax: number; maxDist: number; /** smaller things (radius / distance) are left out */ minSize: number; /** finest level for plants without an impostor (4 = the fifth, a handful of triangles) */ small?: number; mask?: boolean; classes?: (name: string) => boolean; formats: GPUTextureFormat[]; frontFace?: GPUFrontFace; depthOnly?: boolean }

interface Bucket { variant: number; /** levels of detail that use it: the coarsest one also stands in for missing ones */ lods: number[]; part: PartMeta; base: number; cap: number }
const RANGE = 256, STRIDE = 36, VARY = { tint0: [1.11, 1.01, .94], tint1: [.89, .99, 1.06], bright: [.82, 1.18] };

// Reuse the normal distance fade and stable instance thinning in the plant
// shaders. Keep the entire tree line and roadside obstacles at every tier.
function plantRange(name: string, phone: boolean): number {
  if (name.startsWith('litter_') || /^(stick|stone|leaf)$/.test(name)) return phone ? 28 : 40;
  if (name === 'moss' || name === 'grass_short') return phone ? 40 : 60;
  return phone ? 72 : 96;
}

export class ScatterView {
  args!: GPUBuffer; list!: GPUBuffer; draw!: GPUBindGroup; cull: GPUBindGroup | null = null; maskTexture: GPUTexture | null = null; bundle: GPURenderBundle | null = null; ranges!: GPUBuffer; readonly rangeData = new ArrayBuffer(RANGE * 256); count = 0;
  constructor(readonly o: ViewOptions) {}
}

export class Scatter {
  private readonly compact = compactAssets();
  private readonly phone = this.compact && isPhone();
  private vb!: GPUBuffer; private ib!: GPUBuffer; private inst!: GPUBuffer; private sd!: GPUBuffer; private variantBuf!: GPUBuffer; private partBuf!: GPUBuffer; private buckets: Bucket[] = []; private listSize = 0; private argsInit!: Uint32Array; private zero!: GPUBuffer;
  private cullLayout: GPUBindGroupLayout; private drawLayout: GPUBindGroupLayout; private matLayout: GPUBindGroupLayout; private cullPipe!: GPUComputePipeline; private finishPipe!: GPUComputePipeline; private material!: GPUBindGroup; private white: GPUTexture;
  private placement = '';
  private classes: ForestClass[] = []; readonly views: ScatterView[] = []; instances = 0; private pipes = new Map<string, GPURenderPipeline>();
  maxDist: Record<string, number> = {}; /** shapes in the order of the variants, for the tools */ names: string[] = [];

  constructor(private gpu: Gpu, private frameLayout: GPUBindGroupLayout, private shared: string) {
    const { sto, rw, uni, tex } = entry; const C = 4;
    this.cullLayout = layoutOf(gpu, 'scatter cull', [sto(0, C), sto(1, C), sto(2, C), rw(3), rw(4), uni(5, true, C), tex(6, 'float', '2d', C)]);
    this.drawLayout = layoutOf(gpu, 'scatter draw', [sto(0), sto(1), sto(2), sto(3)]);
    this.matLayout = layoutOf(gpu, 'scatter material', [tex(0, 'float', '2d-array', 2), tex(1, 'float', '2d-array', 2), tex(2, 'float', '2d-array', 2), tex(3, 'float', '2d-array', 2), tex(4, 'float', '2d-array', 2), sto(5)]);
    this.white = gpu.device.createTexture({ size: [1, 1], format: 'r8unorm', usage: 6 }); gpu.queue.writeTexture({ texture: this.white }, new Uint8Array([255, 0, 0, 0]), { bytesPerRow: 256 }, [1, 1]);
  }

  async load(loader: Loader, textures: Textures) {
    const d = this.gpu.device, V = GPUBufferUsage;
    const loadScatter = async () => {
      if (loader.route) {
        try { return await loader.pack<ScatterMeta>('stage/stream/forest-base.pack'); }
        catch (error) { console.warn('Forest base unavailable, loading full placements', error); }
      }
      return loader.pack<ScatterMeta>('stage/scatter.pack');
    };
    const [veg, sc] = await Promise.all([loader.pack<VegMeta>('veg/veg.pack').catch(() => { console.warn('no plants yet'); return null; }), loadScatter()]);
    const route = sc.has('cells') && sc.meta.span ? loader.route : undefined;
    // The extra word in streamed placements stores the original ID, so slot
    // reuse cannot change colours, thinning or the time of LOD transitions.
    this.placement = route
      ? 'struct Inst { x: f32, y: f32, z: f32, w: u32, seed: u32 } fn plantId(i: Inst, index: u32) -> u32 { return i.seed; }\n'
      : 'struct Inst { x: f32, y: f32, z: f32, w: u32 } fn plantId(i: Inst, index: u32) -> u32 { return index; }\n';
    const litter = await loader.pack<VegMeta>('stage/litter.pack').catch(() => null), shapes: Record<string, VariantMeta> = { ...veg?.meta.variants };
    let [vb, ib, inst, sd, bounds] = await Promise.all([veg?.bytes('vb') ?? new Uint8Array(0), veg?.bytes('ib') ?? new Uint8Array(0), sc.bytes('inst'), sc.has('sd') ? sc.bytes('sd') : Promise.resolve(new Uint8Array(sc.shape('inst')[0] * 4)), route ? sc.bytes('cells') : null]);
    if (litter) {                                                            // leaves, stones and twigs on the road: a second file of the same kind behind the first
      const [vb2, ib2] = await Promise.all([litter.bytes('vb'), litter.bytes('ib')]), nv = vb.byteLength / 20, ni = ib.byteLength / 4, V2 = new Uint8Array(vb.byteLength + vb2.byteLength), I2 = new Uint32Array(ni + ib2.byteLength / 4); V2.set(vb); V2.set(vb2, vb.byteLength); I2.set(new Uint32Array(ib.buffer, ib.byteOffset, ni)); new Uint32Array(ib2.buffer, ib2.byteOffset, ib2.byteLength / 4).forEach((x, i) => { I2[ni + i] = x + nv; });
      vb = V2; ib = new Uint8Array(I2.buffer); for (const [k, m] of Object.entries(litter.meta.variants)) shapes[k] = { ...m, lods: m.lods.map(l => ({ ...l, parts: l.parts.map(p => ({ ...p, first: p.first + ni })) })) };
    }
    this.instances = sc.meta.total ?? sc.shape('inst')[0];
    const word = new Uint32Array(inst.buffer, inst.byteOffset, inst.byteLength / 4);
    // the slowest changing thing first: which shapes exist
    const names = this.names = sc.meta.variants, vf = new Float32Array(names.length * STRIDE), vu = new Uint32Array(vf.buffer), metas = names.map(k => shapes[k] ?? null), cls = new Int32Array(names.length).fill(0);
    const near = sc.meta.near ?? names.map(() => 0);
    if (route) cls.set(sc.meta.group!);
    else {
      sc.meta.classes.forEach((c, ci) => { for (let i = c.first; i < c.first + c.count; i++) cls[word[i * 4 + 3] >>> 24] = ci; });
      // the largest number of instances of a shape that can be near the camera at the same time
      const RAD = 27; for (const c of sc.meta.classes) { const cells = c.cell.length - 1, per = names.map(() => new Uint32Array(cells)); for (let k = 0; k < cells; k++) for (let i = c.cell[k]; i < c.cell[k + 1]; i++) per[word[i * 4 + 3] >>> 24][k]++; per.forEach((p, v) => { let m = 0; for (let k = 0; k < cells; k++) { let s = 0; for (let q = Math.max(0, k - RAD); q <= Math.min(cells - 1, k + RAD); q++) s += p[q]; m = Math.max(m, s); } near[v] = Math.max(near[v], m); }); }
    }
    let base = 0, missing = 0; names.forEach((name, v) => {
      const m = metas[v], o = v * STRIDE; if (!m) { missing++; vf[o + 21] = 0; return; }
      const u = m.lods.map(l => l.until), last = m.lods.length - 1, tree = m.impostor != null, tone = m.vary ?? VARY;
      const group = sc.meta.classes[cls[v]].name;
      let far = this.maxDist[group] ?? m.far ?? u[last] ?? 100, thin = m.thin ?? 0;
      if (this.compact) {
        // Switch directly from the middle tree mesh to the eight-angle atlas.
        // The crude shadow-only LOD stays out of the main view.
        const factor = tree ? (this.phone ? .85 : .94) : (this.phone ? .76 : .9);
        for (let i = 0; i < u.length; i++) u[i] *= factor;
        if (thin > 0 || group.startsWith('litter_')) {
          far = Math.min(far, plantRange(group, this.phone));
          thin = Math.min(thin, this.phone ? 26 : 40);
        }
      }
      vf.set([...m.lo, m.radius, ...m.size, m.height, last > 0 ? u[0] : 1e9, last > 1 ? u[1] : 1e9, tree || last > 2 ? u[2] : 1e9, !tree && last > 3 ? u[3] : 1e9], o); vf.set([cls[v], tree ? Math.max(far, 1e3) : far, m.impostor ?? -1, sc.meta.tilt?.[v] ?? .04, ...tone.tint0, thin, ...tone.tint1, 0, ...tone.bright, 0, 0], o + 20);
      for (let l = 0; l < 4; l++) {
        if (l < 3 && l > last) { vu[o + 12 + l] = vu[o + 12 + last]; vu[o + 16 + l] = vu[o + 16 + last]; for (let k = 0; k < vu[o + 16 + last]; k++) this.buckets[vu[o + 12 + last] + k].lods.push(l); continue; }
        const parts = l < 3 ? m.lods[l].parts : tree ? [{ mat: 'impostor' as Mat, zlo: 0, zhi: m.height, first: 0, count: 6 }] : m.lods[3]?.parts ?? []; vu[o + 12 + l] = this.buckets.length; vu[o + 16 + l] = parts.length;
        for (const part of parts) { const cap = near[v] + 8; this.buckets.push({ variant: v, lods: [l], part, base, cap }); base += cap; }
      }
      if (!tree && last > 3) { vu[o + 34] = this.buckets.length; vu[o + 35] = m.lods[4].parts.length; for (const part of m.lods[4].parts) { const cap = near[v] + 8; this.buckets.push({ variant: v, lods: [4], part, base, cap }); base += cap; } }    // far away a handful of triangles is enough
    });
    if (missing) console.warn(missing, 'plants without a shape'); this.listSize = base; const B = this.buckets.length, pf = new Float32Array(B * 4), pu = new Uint32Array(pf.buffer), a = this.argsInit = new Uint32Array(B * 5); this.buckets.forEach((b, i) => { pf[i * 4] = b.part.zlo; pf[i * 4 + 1] = b.part.zhi; pu[i * 4 + 2] = b.base; pu[i * 4 + 3] = b.cap; a.set(b.part.mat === 'impostor' ? [6, 0, 0, b.base, b.base] : [b.part.count, 0, b.part.first, 0, b.base], i * 5); });
    // the vertices of bark and stone carry the number of their texture where leaves have their translucency
    const iu = new Uint32Array(ib.buffer, ib.byteOffset, ib.byteLength / 4); for (const m of Object.values(shapes)) for (const l of m.lods) for (const p of l.parts) if (p.mat !== 'leaf' && p.tex2 === undefined) for (let i = p.first; i < p.first + p.count; i++) vb[iu[i] * 20 + 11] = p.tex ?? 255;
    this.vb = bufferOf(d, vb, V.VERTEX, 'veg vertices'); this.ib = bufferOf(d, ib, V.INDEX, 'veg indices'); this.variantBuf = bufferOf(d, vf, V.STORAGE); this.partBuf = bufferOf(d, pf, V.STORAGE); this.zero = bufferOf(d, a, V.COPY_SRC);
    // cells of 10 m with a circle around them
    const fields = sc.meta.classes.map(c => {
      let md = 0;
      names.forEach((_, v) => { if (metas[v] && near[v] && sc.meta.classes[cls[v]] === c) md = Math.max(md, vf[v * STRIDE + 21]); });
      return { name: c.name, maxDist: md, cells: [] };
    });
    if (route && bounds) {
      const window = new ForestWindow(route, d, sc.meta as ForestLayout, fields, { inst, sd, cells: bounds }, this.compact);
      this.inst = window.inst; this.sd = window.sd; this.classes = window.classes;
    } else {
      this.inst = bufferOf(d, inst, V.STORAGE, 'instances');
      this.sd = bufferOf(d, sd, V.STORAGE, 'instance s, d');
      const pos = new Float32Array(inst.buffer, inst.byteOffset, word.length);
      this.classes = sc.meta.classes.map((c, ci) => ({ ...fields[ci], cells: c.cell.slice(0, -1).map((first, k) => {
        const end = c.cell[k + 1]; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = first; i < end; i++) { const x = pos[i * 4], y = pos[i * 4 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return { first, count: end - first, x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: end > first ? Math.hypot(x1 - x0, y1 - y0) / 2 + 3 : 0 };
      }) }));
    }
    await this.materials(loader, textures, veg?.meta);
    const cm = shader(d, this.shared + this.placement + cullCode, 'scatter cull'), pl = d.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.cullLayout] }); this.cullPipe = d.createComputePipeline({ layout: pl, compute: { module: cm, entryPoint: 'cull' } }); this.finishPipe = d.createComputePipeline({ layout: pl, compute: { module: cm, entryPoint: 'finish' } });
    for (const v of this.views) this.setup(v);
  }

  private async materials(loader: Loader, textures: Textures, meta: VegMeta | undefined) {
    const d = this.gpu.device, one = (c: number[], srgb = false) => { const t = d.createTexture({ size: [4, 4, 1], format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', usage: 6 }); d.queue.writeTexture({ texture: t }, new Uint8Array(Array(16).fill(c).flat()), { bytesPerRow: 16 }, [4, 4]); return t; };
    const nb = Math.max(1, meta?.bark?.length ?? 1), pages = Math.max(1, (meta as any)?.impostorPages ?? 1), get = async (f: string, kind: 'color' | 'data' | 'normal', layers: number, fallback: GPUTexture) => { try { return await textures.image(await loader.bytes('veg/' + f), { kind, label: f, layers }); } catch (e) { console.warn('missing', f, String(e)); return fallback; } };
    const [bb, bn, ib, inr, ia] = await Promise.all([get('bark_base.avif', 'color', nb, one([110, 95, 80, 255], true)), get('bark_nrm.avif', 'data', nb, one([128, 128, 255, 255])), get('imp_base.avif', 'color', pages, one([40, 60, 30, 255], true)), get('imp_nrm.avif', 'data', pages, one([128, 128, 255, 128])), get('imp_ao.avif', 'data', pages, one([160, 60, 160, 255]))]);
    const imps = meta?.impostors ?? [], f = new Float32Array(Math.max(1, imps.length) * 16); imps.forEach((m: any, i: number) => f.set([m.x, m.y, m.w, m.h, m.lo[0], m.lo[1], m.lo[2], m.page, m.size[0], m.size[1], m.size[2], m.azimuth0 ?? 0, m.center[0], m.center[1], m.center[2], m.radius], i * 16));
    const arr = (t: GPUTexture) => t.createView({ dimension: '2d-array' });
    this.material = d.createBindGroup({ layout: this.matLayout, entries: [{ binding: 0, resource: arr(bb) }, { binding: 1, resource: arr(bn) }, { binding: 2, resource: arr(ib) }, { binding: 3, resource: arr(inr) }, { binding: 4, resource: arr(ia) }, { binding: 5, resource: { buffer: bufferOf(d, f, GPUBufferUsage.STORAGE) } }] });
  }

  addView(o: ViewOptions): ScatterView {
    if (this.compact) {
      // The mobile pack omits the closest geometry. Apply the same floor
      // to the development server's full pack and to indirect draw bundles.
      o.lodMin = Math.max(o.lodMin, 1);
      o.minSize = Math.max(o.minSize, this.phone ? .0019 : .0015);
      if (o.name === 'cube' || o.name === 'mirror') {
        const accepts = o.classes;
        o.classes = name => (!accepts || accepts(name)) && !/^(fern|bracken|berry|heather|grass_.*|sedge)$/.test(name);
        o.lodMin = 2;
        o.small = 4;
      }
    }
    const v = new ScatterView(o); this.views.push(v); if (this.vb) this.setup(v); return v;
  }

  private setup(v: ScatterView) {
    const d = this.gpu.device, U = GPUBufferUsage; v.args = d.createBuffer({ size: this.argsInit.byteLength, usage: U.STORAGE | U.INDIRECT | U.COPY_DST | U.COPY_SRC, label: v.o.name + ' args' }); v.list = d.createBuffer({ size: Math.max(16, this.listSize * 4), usage: U.STORAGE, label: v.o.name + ' list' }); v.ranges = d.createBuffer({ size: v.rangeData.byteLength, usage: U.UNIFORM | U.COPY_DST });
    v.draw = d.createBindGroup({ layout: this.drawLayout, entries: [this.inst, v.list, this.variantBuf, this.sd].map((buffer, binding) => ({ binding, resource: { buffer } })) }); this.setMask(v, null);
  }
  /** Picture of the windows for the cockpit: 1 = open. */
  setMask(v: ScatterView, t: GPUTexture | null) {
    v.maskTexture = t; if (!this.vb) return; v.cull = this.gpu.device.createBindGroup({ layout: this.cullLayout, entries: [this.inst, this.variantBuf, this.partBuf, v.args, v.list].map((buffer, binding) => ({ binding, resource: { buffer } }) as GPUBindGroupEntry).concat([{ binding: 5, resource: { buffer: v.ranges, size: 48 } }, { binding: 6, resource: (t ?? this.white).createView() }]) });
  }

  /** Copy the empty draw arguments; must run outside of a pass. */
  reset(enc: GPUCommandEncoder, v: ScatterView) { enc.copyBufferToBuffer(this.zero, 0, v.args, 0, this.argsInit.byteLength); }

  /** Choose the instances for a view. cam: position; dirs: 2D view cone (unit vector and cosine), or null for all around. */
  cull(pass: GPUComputePassEncoder, v: ScatterView, frame: GPUBindGroup, offsets: number[], cam: ArrayLike<number>, cone: { x: number; y: number; cos: number; sin: number } | null, useMask: boolean) {
    const dv = new DataView(v.rangeData), now = performance.now(); let k = 0; const o = v.o;
    for (const c of this.classes) {
      if (o.classes && !o.classes(c.name)) continue; const far = Math.min(c.maxDist, o.maxDist); let first = -1, end = -1;
      const fade = c.since ? Math.min(1, (now - c.since) / 550) : 1;
      if (c.since && fade >= 1) c.since = 0;
      const flush = () => { if (first < 0 || k >= 255) return; const at = k++ * RANGE; dv.setUint32(at, first, true); dv.setUint32(at + 4, end - first, true); dv.setUint32(at + 8, o.lodMin, true); dv.setUint32(at + 12, o.lodMax, true); dv.setFloat32(at + 16, o.maxDist, true); dv.setFloat32(at + 20, o.minSize, true); dv.setFloat32(at + 24, useMask ? 1 : 0, true); dv.setUint32(at + 28, o.small ?? 0, true); dv.setFloat32(at + 32, fade, true); first = -1; };
      for (const q of c.cells) {                                             // no Math.hypot here, it makes garbage
        const dx = q.x - cam[0], dy = q.y - cam[1], dist = Math.sqrt(dx * dx + dy * dy); let see = q.count > 0 && dist - q.r < far;
        if (see && cone && dist > q.r) { const a = (dx * cone.x + dy * cone.y) / dist, b = Math.sqrt(Math.max(0, 1 - a * a)), sr = q.r / dist, cr = Math.sqrt(1 - sr * sr); /* angle to the axis - angle of the circle > half cone ? */ const ca = a * cr + b * sr; see = ca >= cone.cos || a >= cr; }
        if (see) { if (first < 0) first = q.first; end = q.first + q.count; } else if (q.count) flush();
      }
      flush();
    }
    this.gpu.queue.writeBuffer(v.ranges, 0, v.rangeData, 0, Math.max(1, k) * RANGE); v.count = 0; pass.setBindGroup(0, frame, offsets); pass.setPipeline(this.cullPipe);
    for (let i = 0; i < k; i++) { const n = dv.getUint32(i * RANGE + 4, true); v.count += n; pass.setBindGroup(1, v.cull!, [i * RANGE]); pass.dispatchWorkgroups(Math.ceil(n / 64)); }
    pass.setBindGroup(1, v.cull!, [0]); pass.setPipeline(this.finishPipe); pass.dispatchWorkgroups(Math.ceil(this.buckets.length / 64));
  }

  private pipe(kind: 'leaf' | 'solid' | 'impostor', o: ViewOptions): GPURenderPipeline {
    const key = `${kind} ${o.formats} ${o.frontFace} ${o.depthOnly}`; let p = this.pipes.get(key); if (p) return p; const d = this.gpu.device;
    this.module ??= shader(d, this.shared + this.placement + vegCode + shadeCode, 'scatter'); const targets = o.formats.map(format => ({ format }));
    const buffers: GPUVertexBufferLayout[] = [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm8x2' }, { shaderLocation: 2, offset: 10, format: 'unorm8x2' }, { shaderLocation: 3, offset: 12, format: 'unorm8x4' }, { shaderLocation: 4, offset: 16, format: 'float16x2' }] }];
    const vs = kind === 'impostor' ? 'imp_vertex' : kind === 'leaf' ? 'leaf_vertex' : 'solid_vertex', fs = o.depthOnly ? (kind === 'impostor' ? 'imp_depth' : '') : kind === 'impostor' ? 'imp_fragment' : kind === 'leaf' ? 'leaf_fragment' : 'solid_fragment';
    p = d.createRenderPipeline({ label: key, layout: d.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.drawLayout, this.matLayout] }), vertex: { module: this.module, entryPoint: vs, buffers: kind === 'impostor' ? [] : buffers }, ...(fs ? { fragment: { module: this.module, entryPoint: fs, targets: o.depthOnly ? [] : targets } } : {}), primitive: { topology: 'triangle-list', cullMode: kind === 'solid' ? 'back' : 'none', frontFace: o.frontFace ?? 'ccw' }, depthStencil: depthState() });
    this.pipes.set(key, p); return p;
  }
  private module?: GPUShaderModule;

  /** Record the draws of a view once; the numbers of instances come from the graphics card. */
  bundle(v: ScatterView, frame: GPUBindGroup, offsets: number[]): GPURenderBundle {
    const o = v.o, e = this.gpu.device.createRenderBundleEncoder({ colorFormats: o.formats, depthStencilFormat: DEPTH, label: o.name }); e.setBindGroup(0, frame, offsets); e.setBindGroup(1, v.draw); e.setBindGroup(2, this.material); e.setVertexBuffer(0, this.vb); e.setIndexBuffer(this.ib, 'uint32');
    const kindOf = (m: Mat) => m === 'leaf' ? 'leaf' : m === 'impostor' ? 'impostor' : 'solid';
    for (const kind of ['solid', 'leaf', 'impostor'] as const) { let set = false; this.buckets.forEach((b, i) => {
      if (kindOf(b.part.mat) !== kind || !b.lods.some(l => l >= Math.min(o.lodMin, 2) && Math.min(l, 3) <= o.lodMax)) return; if (!set) { e.setPipeline(this.pipe(kind, o)); set = true; }
      if (kind === 'impostor') e.drawIndirect(v.args, i * 20); else e.drawIndexedIndirect(v.args, i * 20);
    }); }
    return e.finish();
  }
  get bucketCount() { return this.buckets.length; }
}
