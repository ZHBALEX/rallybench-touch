/** Pictures to GPU textures: decode, mip-maps and block compression (BC7, BC5, BC4) in compute shaders at load time. */
import type { Gpu } from './gpu';
import { shader } from './gpu';
import { firstMip, mobileSide, compactAssets } from './texture-budget';

/** What the picture means:  'color' sRGB, 'data' linear RGBA, 'normal' xy in RG (z is rebuilt), 'gray' one channel (red). */
export type Kind = 'color' | 'data' | 'normal' | 'gray';

const MIP = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>; @group(0) @binding(1) var dst: texture_storage_2d<rgba8unorm, write>; @group(0) @binding(2) var<uniform> mode: vec4u;
fn lin(c: vec3f) -> vec3f { return select(pow((c + .055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(.04045)); }
fn enc(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1 / 2.4)) - .055, c * 12.92, c <= vec3f(.0031308)); }
@compute @workgroup_size(8, 8) fn mip(@builtin(global_invocation_id) id: vec3u) {
  let d = textureDimensions(dst); if (any(id.xy >= d)) { return; } let m = textureDimensions(src) - 1u; let p = id.xy * 2u; var s = vec4f(0);
  for (var i = 0u; i < 4u; i++) { var c = textureLoad(src, min(p + vec2u(i & 1u, i >> 1u), m), 0); if (mode.x == 1u) { c = vec4f(lin(c.rgb), c.a); } if (mode.x == 2u) { c = vec4f(c.rg * 2 - 1, c.ba); } s += c * .25; }
  if (mode.x == 1u) { s = vec4f(enc(s.rgb), s.a); } if (mode.x == 2u) { s = vec4f(s.rg * .5 + .5, s.ba); }
  textureStore(dst, id.xy, s);
}`;

const BC = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>; @group(0) @binding(1) var<storage, read_write> out: array<vec4u>; @group(0) @binding(2) var<uniform> P: vec4u; // blocks per row (padded), kind, block rows of this picture, blocks per row
fn texel(b: vec2u, i: u32) -> vec4f { let m = textureDimensions(src) - 1u; return textureLoad(src, min(b * 4u + vec2u(i & 3u, i >> 2u), m), 0) * 255.0; }
const W = array<f32, 16>(0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64);
var<private> px: array<vec4f, 16>; var<private> idx: array<u32, 16>;

fn put(v: ptr<function, vec4u>, at: u32, n: u32, x: u32) { let w = at >> 5u; let s = at & 31u; (*v)[w] |= x << s; if (s + n > 32u) { (*v)[w + 1u] |= x >> (32u - s); } }
fn weight(i: u32) -> f32 { var w = W; return w[i]; }

struct End { v: vec4u, p: u32 }
/** Endpoints with 7 bits + a shared low bit; tries both low bits. */
fn quant(e: vec4f, opaque_: bool) -> End {
  var best = vec4u(0); var bp = 0u; var be = 1e9;
  for (var p = select(0u, 1u, opaque_); p < 2u; p++) { let q = vec4u(clamp(round((e - f32(p)) * .5), vec4f(0), vec4f(127))); let r = vec4f(q * 2u + p) - e; let d = dot(r, r); if (d < be) { be = d; best = q; bp = p; } }
  return End(best, bp);
}
fn assign(a: vec4f, b: vec4f) -> f32 {
  let d = b - a; let l = dot(d, d); var err = 0.0;
  for (var i = 0u; i < 16u; i++) {
    var k = 0u; if (l > 0) { k = u32(clamp(round(dot(px[i] - a, d) / l * 15), 0, 15)); }
    idx[i] = k; let c = floor((a * (64 - weight(k)) + b * weight(k) + 32) / 64); let r = c - px[i]; err += dot(r, r);
  }
  return err;
}
fn bc7(b: vec2u) -> vec4u {
  var mean = vec4f(0); var lo = vec4f(255); var hi = vec4f(0); for (var i = 0u; i < 16u; i++) { px[i] = texel(b, i); mean += px[i]; lo = min(lo, px[i]); hi = max(hi, px[i]); } mean /= 16;
  let opaque_ = lo.a > 254.5; var ax = hi - lo; var c0 = vec4f(0); var c1 = vec4f(0); var c2 = vec4f(0); var c3 = vec4f(0);
  for (var i = 0u; i < 16u; i++) { let d = px[i] - mean; c0 += d * d.x; c1 += d * d.y; c2 += d * d.z; c3 += d * d.w; }
  // sign of the start vector from the covariance with its largest component
  let v = vec4f(c0.x, c1.y, c2.z, c3.w); if (v.y >= v.x && v.y >= v.z && v.y >= v.w) { ax = c1; } else if (v.x >= v.z && v.x >= v.w) { ax = c0; } else if (v.z >= v.w) { ax = c2; } else { ax = c3; }
  for (var k = 0; k < 6; k++) { let n = vec4f(dot(c0, ax), dot(c1, ax), dot(c2, ax), dot(c3, ax)); let m = max(max(abs(n.x), abs(n.y)), max(abs(n.z), abs(n.w))); if (m < 1e-6) { break; } ax = n / m; }
  let l = length(ax); var t0 = 0.0; var t1 = 0.0; if (l > 1e-6) { ax /= l; for (var i = 0u; i < 16u; i++) { let t = dot(px[i] - mean, ax); t0 = min(t0, t); t1 = max(t1, t); } } else { ax = vec4f(0); }
  var ea = clamp(mean + ax * t0, vec4f(0), vec4f(255)); var eb = clamp(mean + ax * t1, vec4f(0), vec4f(255));
  var bestErr = 1e12; var ba = vec4u(0); var bb = vec4u(0); var pa = 0u; var pb = 0u; var bi: array<u32, 16>;
  for (var k = 0; k < 3; k++) {
    let qa = quant(ea, opaque_); let qb = quant(eb, opaque_); let a = vec4f(qa.v * 2u + qa.p); let bq = vec4f(qb.v * 2u + qb.p); let err = assign(a, bq);
    if (err < bestErr) { bestErr = err; ba = qa.v; bb = qb.v; pa = qa.p; pb = qb.p; bi = idx; } else { break; }
    // least squares for the endpoints with these indices
    var aa = 0.0; var ab = 0.0; var b2 = 0.0; var xa = vec4f(0); var xb = vec4f(0);
    for (var i = 0u; i < 16u; i++) { let w = weight(idx[i]) / 64; let u = 1 - w; aa += u * u; ab += u * w; b2 += w * w; xa += px[i] * u; xb += px[i] * w; }
    let det = aa * b2 - ab * ab; if (abs(det) < 1e-5) { break; } ea = clamp((xa * b2 - xb * ab) / det, vec4f(0), vec4f(255)); eb = clamp((xb * aa - xa * ab) / det, vec4f(0), vec4f(255));
  }
  if (bi[0] >= 8u) { let t = ba; ba = bb; bb = t; let p = pa; pa = pb; pb = p; for (var i = 0u; i < 16u; i++) { bi[i] = 15u - bi[i]; } }
  var o = vec4u(0); put(&o, 6u, 1u, 1u); var at = 7u; for (var c = 0u; c < 4u; c++) { put(&o, at, 7u, ba[c]); put(&o, at + 7u, 7u, bb[c]); at += 14u; } put(&o, 63u, 1u, pa); put(&o, 64u, 1u, pb);
  put(&o, 65u, 3u, bi[0]); at = 68u; for (var i = 1u; i < 16u; i++) { put(&o, at, 4u, bi[i]); at += 4u; } return o;
}
/** One BC4 block (8 bytes) of channel c. */
fn bc4(c: u32) -> vec2u {
  var lo = 255.0; var hi = 0.0; for (var i = 0u; i < 16u; i++) { lo = min(lo, px[i][c]); hi = max(hi, px[i][c]); }
  var a = hi; var b = lo; var best = vec2u(0); var be = 1e12;
  for (var k = 0; k < 2; k++) {
    let r0 = u32(round(a)); let r1 = u32(round(b)); if (r0 <= r1) { if (k == 0) { return vec2u(r0 | (r1 << 8u), 0); } break; }
    var bits = vec4u(0); var err = 0.0; var aa = 0.0; var ab = 0.0; var bb = 0.0; var xa = 0.0; var xb = 0.0; let d = f32(r0) - f32(r1);
    for (var i = 0u; i < 16u; i++) {
      let t = u32(clamp(round((f32(r0) - px[i][c]) / d * 7), 0, 7)); let w = f32(t) / 7; let r = mix(f32(r0), f32(r1), w) - px[i][c]; err += r * r; aa += (1 - w) * (1 - w); ab += (1 - w) * w; bb += w * w; xa += px[i][c] * (1 - w); xb += px[i][c] * w;
      var code = t + 1u; if (t == 0u) { code = 0u; } else if (t == 7u) { code = 1u; } put(&bits, 16u + i * 3u, 3u, code);
    }
    if (err < be) { be = err; best = vec2u(bits.x | r0 | (r1 << 8u), bits.y); } else { break; }
    let det = aa * bb - ab * ab; if (abs(det) < 1e-5) { break; } a = clamp((xa * bb - xb * ab) / det, 0, 255); b = clamp((xb * aa - xa * ab) / det, 0, 255);
  }
  return best;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= P.w || id.y >= P.z) { return; }
  let at = id.y * P.x + id.x;
  if (P.y == 0u) { out[at] = bc7(id.xy); return; }
  for (var i = 0u; i < 16u; i++) { px[i] = texel(id.xy, i); }
  out[at] = vec4u(bc4(0u), bc4(1u));
}`;

export interface TextureOptions { kind: Kind; /** false = one level only */ mips?: boolean; /** false = keep 8 bit RGBA */ compress?: boolean; label?: string; /** several pictures stacked vertically become the layers of an array */ layers?: number }

export class Textures {
  private mipPipe: GPUComputePipeline; private bcPipe: GPUComputePipeline; private modes: Record<string, GPUBuffer> = {}; bytes = 0;
  private readonly compact = compactAssets();
  constructor(private gpu: Gpu) {
    const d = gpu.device; this.mipPipe = d.createComputePipeline({ layout: 'auto', compute: { module: shader(d, MIP, 'mip') }, label: 'mip' }); this.bcPipe = d.createComputePipeline({ layout: 'auto', compute: { module: shader(d, BC, 'bc') }, label: 'bc' });
    for (const [k, v] of [['data', 0], ['gray', 0], ['color', 1], ['normal', 2]] as const) { const b = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(b, 0, new Uint32Array([v, 0, 0, 0])); this.modes[k] = b; }
  }

  private async bitmap(bytes: Uint8Array, o: TextureOptions) {
    const blob = new Blob([bytes as BlobPart]);
    const opts: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'none' };
    // Never filter across layer seams. source() downsamples each layer on
    // the GPU, and handles browsers that ignore the optional resize hints.
    const side = this.compact && (o.layers ?? 1) === 1 ? mobileSide(o.label, this.gpu.bc) : 0;
    if (side) {
      try {
        return await createImageBitmap(blob, { ...opts, resizeWidth: side, resizeQuality: 'high' });
      } catch {
        // Some decoders accept only the basic bitmap options.
      }
    }
    return createImageBitmap(blob, opts);
  }

  /** File bytes (AVIF, WebP, PNG, JPEG) to a texture. */
  async image(bytes: Uint8Array, o: TextureOptions): Promise<GPUTexture> {
    const bmp = await this.bitmap(bytes, o);
    try { return this.source(bmp, o); }
    finally { bmp.close(); }
  }

  /** Several files of the same size become the layers of one array texture. */
  async array(files: Uint8Array[], o: TextureOptions): Promise<GPUTexture> {
    const b: ImageBitmap[] = [];
    try {
      // A single lighting array can contain eight separate 2048² images.
      if (this.compact) {
        for (const f of files) b.push(await this.bitmap(f, o));
      } else {
        const results = await Promise.allSettled(files.map(f => this.bitmap(f, o)));
        for (const r of results) if (r.status === 'fulfilled') b.push(r.value);
        const failed = results.find(r => r.status === 'rejected');
        if (failed) throw failed.reason;
      }
      return this.source(b, { ...o, layers: b.length });
    } finally { b.forEach(x => x.close()); }
  }

  /** Picture or raw RGBA8 pixels to a texture with mip-maps, block compressed when the device can do it. */
  source(src: ImageBitmap | ImageBitmap[] | { width: number; height: number; data: Uint8Array | Uint8ClampedArray }, o: TextureOptions): GPUTexture {
    const list = Array.isArray(src) ? src : null, img = list ? list[0] : src as ImageBitmap | { width: number; height: number; data: Uint8Array }, d = this.gpu.device, w = img.width, layers = o.layers ?? 1, h = list ? img.height : img.height / layers, big = Math.max(w, h), mips = o.mips === false ? 1 : Math.max(1, Math.floor(Math.log2(big)) + 1), U = GPUTextureUsage;
    if (h !== Math.floor(h)) throw new Error(`${o.label}: height ${img.height} is not divisible by ${layers}`);
    const first = this.compact && mips > 1 ? firstMip(w, h, mobileSide(o.label, this.gpu.bc)) : 0;
    const outW = Math.max(1, w >> first), outH = Math.max(1, h >> first);
    const comp = o.compress !== false && this.gpu.bc && outW % 4 === 0 && outH % 4 === 0, srgb = o.kind === 'color';
    const raw: GPUTextureFormat = srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', fmt: GPUTextureFormat = !comp ? raw : o.kind === 'normal' ? 'bc5-rg-unorm' : o.kind === 'gray' ? 'bc4-r-unorm' : srgb ? 'bc7-rgba-unorm-srgb' : 'bc7-rgba-unorm';
    // block compressed levels must be made of whole blocks at level 0 only; smaller levels are padded
    const out = d.createTexture({ size: [outW, outH, layers], format: fmt, mipLevelCount: mips - first, usage: U.TEXTURE_BINDING | U.COPY_DST, label: o.label });
    const tmp = d.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount: mips, usage: U.TEXTURE_BINDING | U.STORAGE_BINDING | U.COPY_DST | U.COPY_SRC | U.RENDER_ATTACHMENT, label: 'staging' });
    // Each layer uses the same staging texture and the same mip dimensions.
    // Make one set of views, bind groups and compressor parameters per mip.
    // Each dispatch is copied before the next, so even an eight-layer array
    // needs just one scratch buffer the size of its largest compressed level.
    const unit = o.kind === 'gray' ? 8 : 16, trash: GPUBuffer[] = [];
    const views = Array.from({ length: mips }, (_, m) => tmp.createView({ baseMipLevel: m, mipLevelCount: 1 }));
    const chain = views.slice(1).map((view, m) => d.createBindGroup({
      layout: this.mipPipe.getBindGroupLayout(0), entries: [
        { binding: 0, resource: views[m] }, { binding: 1, resource: view },
        { binding: 2, resource: { buffer: this.modes[o.kind] } },
      ],
    }));
    const blocks = comp ? d.createBuffer({
      size: Math.ceil(outW / 64) * 16 * Math.ceil(outH / 4) * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    }) : null;
    if (blocks) trash.push(blocks);
    const levels = views.slice(first).map((view, level) => {
      const m = level + first, mw = Math.max(1, w >> m), mh = Math.max(1, h >> m);
      const bw = Math.ceil(mw / 4), bh = Math.ceil(mh / 4), row = Math.ceil(bw / 16) * 16;
      let group: GPUBindGroup | null = null;
      if (blocks) {
        const u = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        trash.push(u);
        d.queue.writeBuffer(u, 0, new Uint32Array([row, unit === 8 || o.kind === 'normal' ? 1 : 0, bh, bw]));
        group = d.createBindGroup({ layout: this.bcPipe.getBindGroupLayout(0), entries: [
          { binding: 0, resource: view }, { binding: 1, resource: { buffer: blocks } },
          { binding: 2, resource: { buffer: u } },
        ] });
      }
      return { m, level, mw, mh, bw, bh, row, group };
    });
    for (let layer = 0; layer < layers; layer++) {
      if ('data' in img) d.queue.writeTexture({ texture: tmp }, img.data as BufferSource, { offset: layer * h * w * 4, bytesPerRow: w * 4, rowsPerImage: h }, [w, h]);
      else d.queue.copyExternalImageToTexture({ source: list ? list[layer] : img, origin: [0, list ? 0 : layer * h] }, { texture: tmp, premultipliedAlpha: false }, [w, h]);
      const enc = d.createCommandEncoder();
      for (let m = 1; m < mips; m++) {
        const p = enc.beginComputePass();
        p.setPipeline(this.mipPipe); p.setBindGroup(0, chain[m - 1]);
        p.dispatchWorkgroups(Math.ceil(Math.max(1, w >> m) / 8), Math.ceil(Math.max(1, h >> m) / 8)); p.end();
      }
      for (const { m, level, mw, mh, bw, bh, row, group } of levels) {
        if (!blocks || !group) {
          enc.copyTextureToTexture({ texture: tmp, mipLevel: m }, { texture: out, mipLevel: level, origin: [0, 0, layer] }, [mw, mh]);
          this.bytes += mw * mh * 4;
          continue;
        }
        const p = enc.beginComputePass();
        p.setPipeline(this.bcPipe); p.setBindGroup(0, group);
        p.dispatchWorkgroups(Math.ceil(bw / 8), Math.ceil(bh / 8)); p.end();
        if (unit === 16) enc.copyBufferToTexture({ buffer: blocks, bytesPerRow: row * 16, rowsPerImage: bh }, { texture: out, mipLevel: level, origin: [0, 0, layer] }, [bw * 4, bh * 4]);
        else this.copyHalf(enc, blocks, out, level, layer, row, bw, bh, trash);
        this.bytes += bw * bh * unit;
      }
      d.queue.submit([enc.finish()]);
    }
    // After submission destruction is safe, including with queued GPU work.
    tmp.destroy();
    for (const buffer of trash) buffer.destroy();
    return out;
  }

  /** BC4 uses 8 byte blocks, the compressor writes 16: keep the first half. */
  private copyHalf(enc: GPUCommandEncoder, st: GPUBuffer, out: GPUTexture, m: number, layer: number, row: number, bw: number, bh: number, trash: GPUBuffer[]) {
    const d = this.gpu.device; this.halfPipe ??= d.createComputePipeline({ layout: 'auto', compute: { module: shader(d, `@group(0) @binding(0) var<storage, read> a: array<vec4u>; @group(0) @binding(1) var<storage, read_write> b: array<vec2u>; @group(0) @binding(2) var<uniform> P: vec4u; @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) { let y = id.x / P.y; let x = id.x % P.y; if (y < P.z) { b[y * P.x + x] = a[id.x].xy; } }`, 'half') } });
    const r8 = Math.ceil(bw / 32) * 32, b = d.createBuffer({ size: r8 * bh * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), u = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); trash.push(b, u); d.queue.writeBuffer(u, 0, new Uint32Array([r8, row, bh, 0]));
    const p = enc.beginComputePass(); p.setPipeline(this.halfPipe); p.setBindGroup(0, d.createBindGroup({ layout: this.halfPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: st } }, { binding: 1, resource: { buffer: b } }, { binding: 2, resource: { buffer: u } }] })); const n = Math.ceil(row * bh / 64); p.dispatchWorkgroups(Math.min(n, 65535)); p.end();
    enc.copyBufferToTexture({ buffer: b, bytesPerRow: r8 * 8, rowsPerImage: bh }, { texture: out, mipLevel: m, origin: [0, 0, layer] }, [bw * 4, bh * 4]);
  }
  private halfPipe?: GPUComputePipeline;
}
