/** Draws the wiper of rain/glass.pack. Through the glass: prepare() draws it into a small layer with smooth edges, draw() puts that layer over the picture, smeared along the way of the blade like the shutter of a film camera does it.
    From outside: solid() draws the parts like any other mesh. */
import { mat4, norm, type Mat4 } from '../core/math';
import { Loader } from '../core/loader';
import type { Textures } from '../core/textures';
import { RainStartup } from './startup';
import { SURFACE } from './surface';
import { wiperFrames, type Wiper } from './wiper';
import type { GlassView } from './rain';
import code from './wiper.wgsl?raw';
import mipCode from './mips.wgsl?raw';

interface PartMeta { name: string; lo: number[]; size: number[]; pivot: number[]; axes: number[][]; draws: { kind: string; first: number; count: number; name: string }[] }
interface GlassMeta { nodes: PartMeta[]; shapes: { scale: [number, number]; first: number; count: number } }
const HDR: GPUTextureFormat = 'rgba16float', PARTS = ['WIPER_BASE', 'WIPER_ARM', 'WIPER_HINGE', 'WIPER_BLADE'], W = SURFACE.wiper;
const BUFFERS: GPUVertexBufferLayout[] = [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm16x2' }, { shaderLocation: 2, offset: 12, format: 'snorm8x4' }, { shaderLocation: 3, offset: 16, format: 'unorm16x2' }] }];

export class WiperView {
  /** Mesh of the pane and the wiper as in the car sets; `pane` = the draw of WS_GLASS, positions = lo + size * xyz, uv for glass_shade(). */
  pane!: { first: number; count: number; lo: number[]; size: number[] }; vb!: GPUBuffer; ib!: GPUBuffer;
  private meta!: GlassMeta; private parts: PartMeta[] = []; private inv: Mat4[] = []; private u: GPUBuffer; private data = new Float32Array(160); private ints = new Uint32Array(this.data.buffer); private module: GPUShaderModule; private layout: GPUBindGroupLayout; private layerPipe!: GPURenderPipeline; private solidPipes = new Map<string, GPURenderPipeline>(); private overPipes = new Map<string, GPURenderPipeline>(); private tex: GPUTexture[] = []; private shapes!: GPUBuffer; private smp: GPUSampler;
  private color: GPUTexture | null = null; private depth!: GPUTexture; private layer!: GPUTexture; private groups = new WeakMap<GPUTextureView, [GPUBindGroup, GPUBindGroup]>(); private none: GPUTexture; private last: [GPUBindGroup, GPUBindGroup] | null = null; private seen = false; private downPipe!: GPUComputePipeline; private downs: GPUBindGroup[] = [];

  static async create(device: GPUDevice, assets: Loader | string = 'assets/', startup = new RainStartup(), textures?: Textures): Promise<WiperView> {
    const loader = typeof assets === 'string' ? new Loader(assets.replace(/\/?$/, '/')) : assets;
    const w = new WiperView(device);
    startup.onCancel(() => {
      w.u.destroy(); w.none.destroy();
      w.vb?.destroy(); w.ib?.destroy(); w.shapes?.destroy();
      w.color?.destroy(); w.depth?.destroy(); w.layer?.destroy();
    });
    await w.load(loader, startup, textures);
    return w;
  }
  private constructor(private d: GPUDevice) {
    const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT; this.module = d.createShaderModule({ code, label: 'wiper' }); this.u = d.createBuffer({ size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'wiper' }); this.smp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
    this.layout = d.createBindGroupLayout({ label: 'wiper', entries: [{ binding: 0, visibility: V | F, buffer: {} }, { binding: 1, visibility: F, sampler: {} }, { binding: 2, visibility: F, texture: { viewDimension: 'cube' } }, ...[3, 4, 5].map(binding => ({ binding, visibility: F, texture: {} })), { binding: 6, visibility: V, buffer: { type: 'read-only-storage' } }, { binding: 7, visibility: F, texture: {} }] }); this.none = d.createTexture({ size: [1, 1], format: HDR, usage: GPUTextureUsage.TEXTURE_BINDING });
  }
  private async load(loader: Loader, startup: RainStartup, textures?: Textures) {
    const d = this.d, U = GPUBufferUsage;
    const up = (b: Uint8Array, usage: number, label: string) => {
      const g = d.createBuffer({ size: (b.byteLength + 3) & ~3, usage: usage | U.COPY_DST, label });
      d.queue.writeBuffer(g, 0, b as BufferSource);
      return g;
    };
    const geometry = async () => {
      const pack = await loader.pack<GlassMeta>('rain/glass.pack');
      startup.check();
      const [vb, ib, sh] = await Promise.all([pack.bytes('vb'), pack.bytes('ib'), pack.bytes('shapes')]);
      startup.step();
      return { pack, vb, ib, sh };
    };
    const picture = async (n: string, srgb: boolean) => {
      const bytes = await loader.bytes(`rain/wiper_${n}.avif`);
      startup.check();
      const options = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;
      const b = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/avif' }), options);
      try {
        startup.check();
        // The app already has GPU mip shaders. One AVIF decode per map
        // avoids 15 extra asynchronous bitmap resizes on the startup path.
        if (textures) {
          const t = textures.source(b, { label: 'wiper ' + n, kind: srgb ? 'color' : 'data', compress: false });
          startup.onCancel(() => t.destroy());
          startup.step();
          return t;
        }
        // Standalone rain preview without a Renderer.
        const levels = 6;
        const t = d.createTexture({
          label: 'wiper ' + n, size: [b.width, b.height], mipLevelCount: levels,
          format: srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        startup.onCancel(() => t.destroy());
        d.queue.copyExternalImageToTexture({ source: b }, { texture: t }, [b.width, b.height]);
        for (let l = 1; l < levels; l++) {
          const w = b.width >> l, h = b.height >> l;
          const mip = await createImageBitmap(b, { ...options, resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
          try { startup.check(); d.queue.copyExternalImageToTexture({ source: mip }, { texture: t, mipLevel: l }, [w, h]); }
          finally { mip.close(); }
        }
        startup.step();
        return t;
      } finally { b.close(); }
    };
    const [{ pack: p, vb, ib, sh }, ...tex] = await Promise.all([
      geometry(), picture('base', true), picture('nrm', false), picture('orm', false),
    ]);
    startup.check();
    this.vb = up(vb, U.VERTEX, 'glass and wiper');
    this.ib = up(ib, U.INDEX, 'glass and wiper');
    this.shapes = up(sh, U.STORAGE, 'blade shapes');
    this.tex = tex;
    this.meta = p.meta;
    const g = p.meta.nodes.find(n => n.name === 'WS_GLASS')!; this.pane = { first: g.draws[0].first, count: g.draws[0].count, lo: g.lo, size: g.size }; this.parts = PARTS.map(k => p.meta.nodes.find(n => n.name === k)!); this.inv = this.parts.map(n => { const m = mat4.create(); for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) m[k * 4 + i] = n.axes[k][i]; for (let i = 0; i < 3; i++) m[12 + i] = n.pivot[i]; return mat4.invert(mat4.create(), m); });
    this.downPipe = await d.createComputePipelineAsync({ label: 'wiper levels', layout: 'auto', compute: { module: d.createShaderModule({ code: mipCode, label: 'wiper levels' }), entryPoint: 'down' } });
    startup.step();
    this.layerPipe = await d.createRenderPipelineAsync({ label: 'wiper layer', layout: d.createPipelineLayout({ bindGroupLayouts: [this.layout] }), vertex: { module: this.module, entryPoint: 'part_layer', buffers: BUFFERS }, fragment: { module: this.module, entryPoint: 'paint', targets: [{ format: HDR }] }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' }, multisample: { count: 4 } });
    startup.step();
  }

  /** Camera, light and pose of this picture; shutter = exposure time in seconds. inside: also draw the layer for draw(). Call outside of render passes. */
  prepare(enc: GPUCommandEncoder, w: Wiper, v: GlassView, env: GPUTextureView, shutter = 1 / 60, inside = true, stamp?: GPURenderPassTimestampWrites) {
    const f = this.data, pose = w.pose(), m = wiperFrames(pose), local = [mat4.create(), mat4.mul(mat4.create(), m.arm, this.inv[1]), mat4.mul(mat4.create(), m.hinge, this.inv[2]), mat4.mul(mat4.create(), m.blade, this.inv[3])], sway = Math.max(-1.2, Math.min(1.2, w.speed * shutter));
    // camera
    const back = mat4.create(), r = v.right, u = v.up, a = v.forward, e = v.pos; back.set([r[0], u[0], -a[0], 0, r[1], u[1], -a[1], 0, r[2], u[2], -a[2], 0, -(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]), -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]), a[0] * e[0] + a[1] * e[1] + a[2] * e[2], 1]); const full = v.clip ? mat4.copy(mat4.create(), v.clip) : mat4.mul(mat4.create(), mat4.perspective(mat4.create(), v.tanX, v.tanY, .05), back);
    // part of the picture that the wiper can reach
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const half = Math.abs(sway) / 2, put = (rr: number, q: number, h: number) => { const c = Math.cos(q), s = Math.sin(q), p = [0, 1, 2].map(k => W.pivot[k] + W.up[k] * rr * c + W.right[k] * rr * s + W.axis[k] * h), cw = full[3] * p[0] + full[7] * p[1] + full[11] * p[2] + full[15]; if (cw < .02) { x0 = y0 = 0; x1 = v.width; y1 = v.height; return; } const X = ((full[0] * p[0] + full[4] * p[1] + full[8] * p[2] + full[12]) / cw * .5 + .5) * v.width, Y = (.5 - (full[1] * p[0] + full[5] * p[1] + full[9] * p[2] + full[13]) / cw * .5) * v.height; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); };
    for (const h of [-.004, .046]) for (const q of [-half, 0, half]) { for (const s of [-.05, .05]) { put(Math.hypot(.72, s), pose.angle + q + Math.atan2(s, .72), h); put(.05, pose.angle + q + Math.PI + Math.atan2(s, .03), h); put(.06, pose.angle + q + Math.atan2(s, .03), h); } } x0 = Math.max(0, Math.floor(x0) - 2); y0 = Math.max(0, Math.floor(y0) - 2); x1 = Math.min(v.width, Math.ceil(x1) + 2); y1 = Math.min(v.height, Math.ceil(y1) + 2); this.seen = inside && x1 > x0 && y1 > y0;
    const TW = Math.min(Math.ceil(v.width * .56 / 32) * 32, 1920), TH = Math.min(Math.ceil(v.height * .56 / 32) * 32, 1088); if (inside && (!this.color || this.color.width !== TW || this.color.height !== TH)) { for (const t of [this.color, this.depth, this.layer]) t?.destroy(); const T = GPUTextureUsage, make = (format: GPUTextureFormat, sampleCount: number, usage: number, label: string, mipLevelCount = 1) => this.d.createTexture({ size: [TW, TH], format, sampleCount, usage, label, mipLevelCount }); this.color = make(HDR, 4, T.RENDER_ATTACHMENT, 'wiper 4x'); this.depth = make('depth32float', 4, T.RENDER_ATTACHMENT, 'wiper depth'); this.layer = make(HDR, 1, T.RENDER_ATTACHMENT | T.TEXTURE_BINDING | T.STORAGE_BINDING, 'wiper', 4); this.groups = new WeakMap(); const at = (l: number) => this.layer.createView({ baseMipLevel: l, mipLevelCount: 1 }); this.downs = [1, 2, 3].map(l => this.d.createBindGroup({ layout: this.downPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: at(l - 1) }, { binding: 1, resource: this.smp }, { binding: 2, resource: at(l) }] })); }
    const k = Math.max(1, (x1 - x0) / TW, (y1 - y0) / TH), sw = TW * k, sh = TH * k, cut = mat4.create(); cut[0] = v.width / sw; cut[5] = v.height / sh; cut[12] = (v.width - 2 * x0 - sw) / sw; cut[13] = -(v.height - 2 * y0 - sh) / sh; const lay = mat4.mul(mat4.create(), cut, full);
    const X = v.envX ?? [1, 0, 0], Y = v.envY ?? [0, 1, 0], Z = v.envZ ?? [0, 0, 1], sd = v.sunDir ?? [0, 1, 0], sc = v.sunColor ?? [0, 0, 0], S = this.meta.shapes, t3 = (q: ArrayLike<number>) => [q[0], q[1], q[2]];
    f.set(lay, 0); f.set(full, 16); f.set([...t3(e), pose.bend, ...t3(X), pose.lip, ...t3(Y), 0, ...t3(Z), 0, ...norm(sd), sway, ...t3(sc), 1 / k, ...W.pivot, 0, ...W.up, 0, ...W.right, 0, ...W.axis, 0, Math.cos(pose.angle), Math.sin(pose.angle), S.scale[0], S.scale[1]], 32); this.ints[43] = S.first; this.ints[47] = S.count;
    this.parts.forEach((n, i) => { const q = local[i]; f.set([q[0], q[4], q[8], q[12], q[1], q[5], q[9], q[13], q[2], q[6], q[10], q[14], ...n.lo, 0, ...n.size, 0], 76 + i * 20); }); this.d.queue.writeBuffer(this.u, 0, f);
    let g = this.groups.get(env); if (!g) { const mk = (l: GPUTexture) => this.d.createBindGroup({ layout: this.layout, label: 'wiper', entries: [{ binding: 0, resource: { buffer: this.u } }, { binding: 1, resource: this.smp }, { binding: 2, resource: env }, ...this.tex.map((t, i) => ({ binding: 3 + i, resource: t.createView() })), { binding: 6, resource: { buffer: this.shapes } }, { binding: 7, resource: l.createView() }] }); g = [mk(this.none), mk(this.layer ?? this.none)]; this.groups.set(env, g); } this.last = g;
    if (!this.seen) return; const p = enc.beginRenderPass({ label: 'wiper', colorAttachments: [{ view: this.color!.createView(), resolveTarget: this.layer.createView({ mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }], depthStencilAttachment: { view: this.depth.createView(), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'discard' }, timestampWrites: stamp }); p.setPipeline(this.layerPipe); p.setBindGroup(0, g[0]); this.mesh(p, false); p.end();
    if (Math.abs(sway) * .73 * v.width / (2 * v.tanX) > 16) { const c = enc.beginComputePass({ label: 'wiper levels' }); c.setPipeline(this.downPipe); this.downs.forEach((b, i) => { c.setBindGroup(0, b); c.dispatchWorkgroups(Math.ceil((TW >> (i + 1)) / 8), Math.ceil((TH >> (i + 1)) / 8)); }); c.end(); }   // a fast blade: blurred levels for smear()
  }
  private mesh(p: GPURenderPassEncoder, beads: boolean) { p.setVertexBuffer(0, this.vb); p.setIndexBuffer(this.ib, 'uint32'); this.parts.forEach((n, i) => { for (const x of n.draws) if (beads || x.name === n.name) p.drawIndexed(x.count, 1, x.first, 0, i); }); }

  /** The wiper over the picture behind the glass. The pass may have a depth buffer of the given format; it is neither read nor written. */
  draw(p: GPURenderPassEncoder, format: GPUTextureFormat = HDR, depth: GPUTextureFormat | null = 'depth32float') {
    if (!this.seen || !this.last) return; const key = `${format} ${depth}`; let q = this.overPipes.get(key); if (!q) { const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }; q = this.d.createRenderPipeline({ label: 'wiper over the picture', layout: this.d.createPipelineLayout({ bindGroupLayouts: [this.layout] }), vertex: { module: this.module, entryPoint: 'fan' }, fragment: { module: this.module, entryPoint: 'smear', targets: [{ format, blend: { color: over, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] }, primitive: { topology: 'triangle-strip' }, ...(depth ? { depthStencil: { format: depth, depthWriteEnabled: false, depthCompare: 'always' as const } } : {}) }); this.overPipes.set(key, q); }
    p.setPipeline(q); p.setBindGroup(0, this.last[1]); p.draw(4);
  }
  /** The parts as solid meshes into a pass with depth32float (reversed), for cameras outside of the car. prepare() first. */
  solid(p: GPURenderPassEncoder, format: GPUTextureFormat = HDR) {
    if (!this.last) return; let q = this.solidPipes.get(format); if (!q) { q = this.d.createRenderPipeline({ label: 'wiper solid', layout: this.d.createPipelineLayout({ bindGroupLayouts: [this.layout] }), vertex: { module: this.module, entryPoint: 'part_full', buffers: BUFFERS }, fragment: { module: this.module, entryPoint: 'paint', targets: [{ format, writeMask: 7 }] }, primitive: { cullMode: 'back' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' } }); this.solidPipes.set(format, q); }
    p.setPipeline(q); p.setBindGroup(0, this.last[0]); this.mesh(p, true);
  }
}
