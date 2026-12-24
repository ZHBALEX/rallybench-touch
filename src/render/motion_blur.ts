/** Motion blur of a film camera (wgsl/motion_blur.wgsl), for the world and for the moving parts of the cabin. */
import { FULLSCREEN, shader, target } from '../core/gpu';
import { HDR, VIEW_BYTES, entry, layoutOf } from './layouts';
import type { FrameInput } from './parts';
import type { Renderer } from './renderer';
import { SHARED } from './shared';
import code from './wgsl/motion_blur.wgsl?raw';

/** Where the way of a pixel and its 1 / distance come from. */
const WHAT = {
  world: 'fn what(p: vec2i) -> vec3f { let m = textureLoad(motion, p, 0); return vec3f(limit(m.xy * P.k.xy), m.z); }',
  cabin: '@group(1) @binding(4) var depth: texture_depth_2d;\nfn what(p: vec2i) -> vec3f { let q = clamp(vec2i(vec2f(p) + .5 + V.jitter.xy * P.size.xy), vec2i(0), vec2i(P.size.xy) - 1); return vec3f(limit(textureLoad(motion, q, 0).xy * P.k.xy), textureLoad(depth, q, 0)); }',
};
export const BLUR = { wide: 9, fine: 5, jitter: 0, most: .12, tol: 1.5 };
if (typeof location !== 'undefined') for (const [k, v] of new URLSearchParams(location.search)) if (k in BLUR) (BLUR as any)[k] = +v;

export class MotionBlur {
  private layout: GPUBindGroupLayout; private pipes: Record<string, GPURenderPipeline> = {}; private bufs: GPUBuffer[]; private raw!: GPUTexture; private tiles!: GPUTexture; private half!: GPUTexture; private W = 0; private H = 0; readonly tile = 16; private groups = new Map<string, GPUBindGroup>(); private names = new WeakMap<object, number>(); private count = 0;
  constructor(private R: Renderer, private kind: keyof typeof WHAT) {
    const d = R.gpu.device, { tex, uni } = entry, F2 = 2; this.layout = layoutOf(R.gpu, 'motion blur', [tex(0, 'float', '2d', F2), tex(1, 'float', '2d', F2), uni(2, false, F2), tex(3, 'float', '2d', F2), ...(kind === 'cabin' ? [tex(4, 'depth', '2d', F2)] : [])]); this.bufs = [0, 1].map(k => d.createBuffer({ size: 64, usage: 72, label: 'motion blur ' + k })); this.build();
  }
  build() {
    const d = this.R.gpu.device, m = shader(d, `const JITTER = ${BLUR.jitter.toFixed(3)};\n${SHARED}\n${FULLSCREEN}\n${code}\n${WHAT[this.kind]}`, 'motion blur ' + this.kind); for (const n of ['tile_max', 'tile_reach', 'blur_wide', 'blur_fine']) this.pipes[n] = d.createRenderPipeline({ label: `${n} ${this.kind}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.layout] }), vertex: { module: m, entryPoint: 'fs_vertex' }, fragment: { module: m, entryPoint: n, targets: [{ format: HDR }] } });
  }
  resize(W: number, H: number) { if (W === this.W && H === this.H) return; this.W = W; this.H = H; const d = this.R.gpu.device, w = Math.ceil(W / this.tile), h = Math.ceil(H / this.tile); for (const t of [this.raw, this.tiles, this.half]) t?.destroy(); this.raw = target(d, { w, h, format: HDR, label: 'ways' }); this.tiles = target(d, { w, h, format: HDR, label: 'ways that reach' }); this.half = target(d, { w: this.kind === 'cabin' ? W : 1, h: this.kind === 'cabin' ? H : 1, format: HDR, label: 'half blurred' }); this.groups.clear(); }
  private id(o: object) { let n = this.names.get(o); if (n === undefined) this.names.set(o, n = this.count++); return n; }

  /** Part of the time between two pictures during which the shutter is open. */
  static open(i: FrameInput) { return i.dt > 0 ? i.shutter / Math.max(i.dt, 1 / 240) : 0; }
  /** color, motion (uv now - uv one picture ago), depth (cabin only) -> out. open: see above; slot = view whose shift moves `motion` and `depth` (cabin only); half = place for the picture between the two passes, if somebody else needs it. Returns the picture to go on with. */
  encode(enc: GPUCommandEncoder, color: GPUTexture, motion: GPUTexture, depth: GPUTexture | null, out: GPUTexture, open: number, slot = this.R.main.slot, half?: GPUTexture): GPUTexture {
    const R = this.R, d = R.gpu.device, W = color.width, H = color.height, q = d.queue, B = BLUR, most = B.most * H, off = [slot * VIEW_BYTES]; this.resize(W, H); const mid = half ?? this.half, reach = Math.ceil(most / 2 / this.tile);
    q.writeBuffer(this.bufs[0], 0, new Float32Array([W, H, 1 / W, 1 / H, W * open, H * open, most, B.wide, this.tile, reach, B.tol, 1 / B.wide, 0, 0, 0, 0])); q.writeBuffer(this.bufs[1], 0, new Float32Array([W, H, 1 / W, 1 / H, W * open, H * open, most, B.fine, this.tile, reach, B.tol, 1 / B.wide, 0, 0, 0, 0]));
    const run = (name: string, src: GPUTexture, to: GPUTexture, buf: number, tiles: GPUTexture, label: string) => {
      const key = `${name} ${this.id(src)} ${this.id(motion)} ${depth ? this.id(depth) : ''}`; let g = this.groups.get(key); const one = (t: GPUTexture) => t.createView({ baseMipLevel: 0, mipLevelCount: 1 }); if (!g) { if (this.groups.size > 24) this.groups.clear(); this.groups.set(key, g = d.createBindGroup({ layout: this.layout, label: key, entries: [{ binding: 0, resource: one(src) }, { binding: 1, resource: one(motion) }, { binding: 2, resource: { buffer: this.bufs[buf] } }, { binding: 3, resource: one(tiles) }, ...(depth ? [{ binding: 4, resource: one(depth) }] : [])] })); }
      const p = enc.beginRenderPass({ label, colorAttachments: [{ view: one(to), loadOp: 'clear', storeOp: 'store' }], timestampWrites: R.timer.pass(label) }); p.setPipeline(this.pipes[name]); p.setBindGroup(0, R.group, off); p.setBindGroup(1, g); p.draw(3); p.end();
    }, L = this.kind === 'cabin' ? 'cabin blur' : 'blur';
    run('tile_max', color, this.raw, 0, R.white, L + ' tiles'); run('tile_reach', this.raw, this.tiles, 0, R.white, L + ' tiles'); run('blur_wide', color, mid, 0, this.tiles, L + ' wide'); run('blur_fine', mid, out, 1, this.tiles, L + ' fine'); return out;
  }
}
