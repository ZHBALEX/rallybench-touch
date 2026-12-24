/** Pictures of the surroundings: the wood mirrored in the wet road, a live cube around the car for everything that shines, the light that falls into the cabin out of 24 directions, the cabin itself for the reflections inside. See docs/probes.md.
 *
 *    const P = new Probes(R); await P.load(loader);      // registers itself in R.before, sets R.main.around and the light of the car
 *    FrameInput: road = plane of the road in front of the camera (normal up), cut = true after a jump                                                 */
import type { Loader } from '../core/loader';
import { shader, target } from '../core/gpu';
import { halton, mat4, transformPoint, type Mat4 } from '../core/math';
import { DEPTH, HDR, VIEW_BYTES, entry, layoutOf } from './layouts';
import type { FrameInput, WorldView } from './parts';
import type { Renderer } from './renderer';
import { SHARED } from './shared';
import type { Track } from '../world/track';
import mirrorCode from './wgsl/probe_mirror.wgsl?raw';
import groundCode from './wgsl/road_common.wgsl?raw';
import cubeCode from './wgsl/probe_cube.wgsl?raw';
import lightCode from './wgsl/probe_light.wgsl?raw';

/** The mirrored picture is wider than the screen by this factor and as high as this many screens; its upper border follows the horizon, because nothing above it is ever looked up. Needs a ground shader that asks mirror_uv() for the place, else the picture covers just the screen. */
const WIDE = 1.16, HIGH = 1.12, FREE = groundCode.includes('mirror_uv(');
import { mobileRender } from '../core/texture-budget';
// Quarter the texel count for rough environment reflections. The wet road
// keeps its separate moving planar reflection at the player's chosen setting.
const CUBE = mobileRender() ? 64 : 128, LEVELS = 7, PANO_W = 2 * CUBE, PANO_H = CUBE, PANO_LEVELS = 8, TAPS = 24, NEAR = .5;
/** Middle of the cube in car space: top of the windscreen. */
const CENTRE = [0, .3, 1.35];
/** One face is drawn per frame, the one that has waited longest; up and down change slowly and come less often. */
const HURRY = [1, 1, 1, 1, .5, .25];
/** Plants that can be seen in the small pictures; moss, leaves and stones on the ground only cost time there. */
const PLANTS = (name: string) => !/^(moss|stick|stone|leaf|litter)/.test(name);
/** right, up, forward of the faces in the order of WebGPU: +X -X +Y -Y +Z -Z. The pictures are mirrored. */
const FACES = [[[0, 0, -1], [0, 1, 0], [1, 0, 0]], [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]];
/** Where the sun is tested for its bounced light, car space: windscreen, side windows, rear window, seats. */
const EYES = [[-.35, .5, 1.15], [.35, .5, 1.15], [0, .3, 1.3], [-.72, .1, 1.15], [.72, .1, 1.15], [-.66, -.9, 1.15], [.66, -.9, 1.15], [0, -1.4, 1.15]];

const stoTex = (binding: number, viewDimension: GPUTextureViewDimension): GPUBindGroupLayoutEntry => ({ binding, visibility: 4, storageTexture: { access: 'write-only', format: HDR, viewDimension } });
const level = (t: GPUTexture, m: number, dimension: GPUTextureViewDimension = '2d') => t.createView({ dimension, baseMipLevel: m, mipLevelCount: 1 });

/** Directions around the normal for a surface of a certain roughness seen from straight above: x, y, weight, level of the blurred source. texel = solid angle of a texel of its level 0. */
export function lobeTaps(rough: number, texel: number, bias = .5): Float32Array {
  const a = rough * rough, a2 = a * a, o = new Float32Array(TAPS * 4);
  for (let i = 0; i < TAPS; i++) {
    let r = 0, f = .5; for (let k = i; k; k >>= 1) { r += f * (k & 1); f /= 2; } const u = (i + .5) / TAPS, c2 = (1 - u) / (1 + (a2 - 1) * u), c = Math.sqrt(c2), s = Math.sqrt(1 - c2), p = 2 * Math.PI * (r + .5 / TAPS), z = 2 * c2 - 1; if (z <= 0) continue;
    const q = c2 * (a2 - 1) + 1, pdf = a2 / (Math.PI * q * q) / 4, m = Math.max(0, .5 * Math.log2(1 / (TAPS * pdf * texel)) + bias); o.set([2 * c * s * Math.cos(p), 2 * c * s * Math.sin(p), z, m], i * 4);
  }
  return o;
}

export class Probes {
  /** the world around the car, world axes, level = roughness * 6, alpha = 1 / distance */ readonly cube: GPUTexture;
  /** 24 x radiance + brightness, 24 x direction, 24 x sun, 24 x radiance again, where the lowest eight see only what lies above the horizon; car space */ readonly lobes: GPUBuffer;
  /** the cabin seen from its middle, level = roughness * 7.5 - .6, alpha = window */ readonly pano: GPUTexture;
  /** the world mirrored at the plane of the road, half size, alpha = 1 / distance */ mirror!: GPUTexture;
  /** 0 = no mirror (weak graphics cards) */ readonly options = { mirror: true, cube: true, pano: true, mirrorScale: .5, free: FREE, /** plants get simpler this many times nearer than in the main picture */ lodMirror: 4, lodCube: mobileRender() ? 3 : 2 };

  private faces: [WorldView, WorldView]; private view: WorldView; private raw: GPUTexture; private chain: GPUTexture; private faceColor: GPUTexture; private faceDepth: GPUTexture; private mirrorColor: GPUTexture | null = null; private mirrorDepth!: GPUTexture; private tiny: GPUTexture;
  private pipes: Record<string, GPUComputePipeline> = {}; private facePipe: GPURenderPipeline; private mirrorPipe: GPURenderPipeline; private finishLayout: GPUBindGroupLayout; private cubeLayout: GPUBindGroupLayout; private lobeLayout: GPUBindGroupLayout; private panoLayout: GPUBindGroupLayout; private blurLayout: GPUBindGroupLayout;
  private cubeUni: GPUBuffer[]; private lobeUni: GPUBuffer; private panoUni: GPUBuffer[]; private faceGroup: GPUBindGroup; private cubeGroups: GPUBindGroup[] = []; private lobeGroup: GPUBindGroup; private panoGroups: GPUBindGroup[] = []; private mirrorGroup!: GPUBindGroup; private blurGroups: GPUBindGroup[] = [];
  private around!: GPUBindGroup; private aroundCube: GPUBindGroup; private shot: number[][] = FACES.map(() => [0, 0, 0, 0]); private centre = [0, 0, 0]; private before: number[] | null = null; private wait = [0, 0, 0, 0, 0, 0]; private drawn: number[] = []; private count = 0; private cubeData = new Float32Array(28); private lobeData = new Float32Array(36); private mirrored = false;

  constructor(private R: Renderer) {
    const d = R.gpu.device, U = GPUTextureUsage, { tex, uni, sto, rw } = entry, storage = U.TEXTURE_BINDING | U.STORAGE_BINDING | U.COPY_SRC | U.COPY_DST, C = 4, cubeTex = (label: string, mips: number, usage: number) => target(d, { w: CUBE, h: CUBE, layers: 6, mips, format: HDR, usage, label });
    this.cube = cubeTex('cube', LEVELS, storage); this.chain = cubeTex('cube, plain levels', LEVELS, storage); this.raw = cubeTex('cube faces', 1, U.RENDER_ATTACHMENT | U.TEXTURE_BINDING); this.faceColor = target(d, { w: CUBE, h: CUBE, format: HDR, label: 'face' }); this.faceDepth = target(d, { w: CUBE, h: CUBE, format: DEPTH, label: 'face depth' });
    this.pano = target(d, { w: PANO_W, h: PANO_H, mips: PANO_LEVELS, format: HDR, usage: storage, label: 'cabin panorama' }); this.tiny = target(d, { w: 1, h: 1, format: HDR }); this.lobes = d.createBuffer({ size: 96 * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, label: 'lobes' });
    const face = () => R.addView({ name: 'cube', target: 'cube', mirrored: true, far: 160, scatter: { lodMin: 2, lodMax: 3, small: 4, maxDist: 120, minSize: .03, classes: PLANTS } }); this.faces = [face(), face()]; this.view = R.addView({ name: 'mirror', target: 'mirror', mirrored: true, far: 400, scatter: { lodMin: 1, lodMax: 3, maxDist: 200, minSize: .025, classes: PLANTS } });
    // ---- cube: fog on the faces, all six put together, blurred levels
    const pl = (l: GPUBindGroupLayout) => d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, l] }), F2 = 2; this.finishLayout = layoutOf(R.gpu, 'finish', [tex(0, 'float', '2d', F2), tex(1, 'depth', '2d', F2)]);
    const cm = shader(d, SHARED + cubeCode, 'probe cube'), mm = shader(d, SHARED + mirrorCode, 'probe mirror'), lm = shader(d, SHARED + lightCode, 'probe light'), full = (label: string, module: GPUShaderModule, entryPoint: string) => d.createRenderPipeline({ label, layout: pl(this.finishLayout), vertex: { module, entryPoint: 'full_vertex' }, fragment: { module, entryPoint, targets: [{ format: HDR }] } });
    this.facePipe = full('face', cm, 'face_finish'); this.mirrorPipe = full('mirror', mm, 'mirror_finish'); this.faceGroup = d.createBindGroup({ layout: this.finishLayout, entries: [{ binding: 0, resource: this.faceColor.createView() }, { binding: 1, resource: this.faceDepth.createView() }] });
    this.cubeLayout = layoutOf(R.gpu, 'probe cube', [uni(0, false, C), tex(1, 'float', 'cube', C), tex(2, 'float', 'cube', C), stoTex(3, '2d-array'), tex(4, 'float', '2d-array', C)]); const comp = (name: string, module: GPUShaderModule, l: GPUBindGroupLayout) => this.pipes[name] = d.createComputePipeline({ label: name, layout: pl(l), compute: { module, entryPoint: name } });
    for (const n of ['resolve', 'shrink', 'prefilter']) comp(n, cm, this.cubeLayout); this.cubeUni = Array.from({ length: LEVELS }, () => d.createBuffer({ size: 28 * 4 + TAPS * 16, usage: 72 })); const texel = 4 * Math.PI / (6 * CUBE * CUBE); for (let m = 1; m < LEVELS; m++) d.queue.writeBuffer(this.cubeUni[m], 28 * 4, lobeTaps(m / 6, texel));
    const group = (u: number, a: GPUTextureView, b: GPUTextureView, out: GPUTextureView, src: GPUTextureView) => d.createBindGroup({ layout: this.cubeLayout, entries: [{ binding: 0, resource: { buffer: this.cubeUni[u] } }, { binding: 1, resource: a }, { binding: 2, resource: b }, { binding: 3, resource: out }, { binding: 4, resource: src }] });
    const rawCube = this.raw.createView({ dimension: 'cube' }), chainCube = this.chain.createView({ dimension: 'cube' }), rawArray = level(this.raw, 0, '2d-array');
    this.cubeGroups.push(group(0, rawCube, level(this.cube, 0, 'cube'), level(this.chain, 0, '2d-array'), rawArray)); for (let m = 1; m < LEVELS; m++) this.cubeGroups.push(group(0, rawCube, rawCube, level(this.chain, m, '2d-array'), level(this.chain, m - 1, '2d-array'))); for (let m = 1; m < LEVELS; m++) this.cubeGroups.push(group(m, chainCube, rawCube, level(this.cube, m, '2d-array'), rawArray));
    // ---- light for the cabin
    this.lobeLayout = layoutOf(R.gpu, 'lobes', [uni(0, false, C), tex(1, 'float', '2d-array', C), rw(2)]); comp('gather', lm, this.lobeLayout); this.lobeUni = d.createBuffer({ size: this.lobeData.byteLength, usage: 72 }); this.lobeGroup = d.createBindGroup({ layout: this.lobeLayout, entries: [{ binding: 0, resource: { buffer: this.lobeUni } }, { binding: 1, resource: this.chain.createView({ dimension: '2d-array', baseMipLevel: 1, mipLevelCount: 3 }) }, { binding: 2, resource: { buffer: this.lobes } }] });
    this.lobeData.set([1, 0, EYES.length, 0]); EYES.forEach((e, k) => this.lobeData.set([...e, 0], 4 + k * 4));
    this.panoLayout = layoutOf(R.gpu, 'pano', [uni(3, false, C), tex(4, 'float', '2d-array', C), tex(5, 'float', '2d', C), sto(6, C), tex(7, 'float', 'cube', C), tex(8, 'float', '2d', C), stoTex(9, '2d')]); for (const n of ['relight', 'pano_shrink', 'pano_blur']) comp(n, lm, this.panoLayout); this.panoUni = Array.from({ length: PANO_LEVELS }, () => d.createBuffer({ size: 24 * 4 + TAPS * 16, usage: 72 }));
    const pt = 2 * Math.PI / PANO_W * Math.PI / PANO_H; for (let m = 1; m < PANO_LEVELS; m++) d.queue.writeBuffer(this.panoUni[m], 24 * 4, lobeTaps(Math.min(1, (m + .6) / 7.5), pt)); this.standIn();
    // ---- mirror
    this.blurLayout = layoutOf(R.gpu, 'mirror blur', [tex(2, 'float', '2d', C), stoTex(3, '2d')]); comp('mirror_blur', mm, this.blurLayout);
    this.aroundCube = R.aroundGroup(this.tiny, this.cube); this.view.around = this.faces[0].around = this.faces[1].around = this.aroundCube; R.main.around = this.aroundCube;
    R.before.push((enc, i) => { this.prepare(i); this.encode(enc, i); });
  }

  // ---------------------------------------------------------------- cabin panorama
  private panoChain!: GPUTexture;
  private panoBind(T: GPUTexture, tint: GPUTexture, scale: ArrayLike<number>) {
    const d = this.R.gpu.device, U = GPUTextureUsage; this.panoChain ??= target(d, { w: PANO_W, h: PANO_H, mips: PANO_LEVELS, format: HDR, usage: U.TEXTURE_BINDING | U.STORAGE_BINDING | U.COPY_SRC, label: 'cabin panorama, plain levels' }); d.queue.writeBuffer(this.panoUni[0], 0, new Float32Array(scale));
    const g = (u: number, src: GPUTextureView, out: GPUTextureView) => d.createBindGroup({ layout: this.panoLayout, entries: [{ binding: 3, resource: { buffer: this.panoUni[u] } }, { binding: 4, resource: T.createView({ dimension: '2d-array' }) }, { binding: 5, resource: tint.createView() }, { binding: 6, resource: { buffer: this.lobes } }, { binding: 7, resource: this.cube.createView({ dimension: 'cube' }) }, { binding: 8, resource: src }, { binding: 9, resource: out }] });
    const c = this.panoChain, whole = c.createView(), tiny = this.tiny.createView(); this.panoGroups = [g(0, tiny, level(c, 0))]; for (let m = 1; m < PANO_LEVELS; m++) this.panoGroups.push(g(0, level(c, m - 1), level(c, m))); for (let m = 1; m < PANO_LEVELS; m++) this.panoGroups.push(g(m, whole, level(this.pano, m)));
  }
  /** A dark cabin with simple windows, as long as the baked one is missing. */
  private standIn() {
    const d = this.R.gpu.device, w = 64, h = 32, T = d.createTexture({ size: [w, h, 6], format: 'rgba8unorm', usage: 6 }), tint = d.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 6 }), t = new Uint8Array(w * h * 4 * 6).fill(120), c = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const az = Math.abs(((x + .5) / w - .5) * 360), el = 90 - (y + .5) / h * 180, open = (az < 42 && el > -14 && el < 24) || (az > 55 && az < 105 && el > -14 && el < 24) || (az > 162 && el > -6 && el < 13); c.set([70, 70, 74, open ? 255 : 0], (y * w + x) * 4); }
    d.queue.writeTexture({ texture: T }, t, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, 6]); d.queue.writeTexture({ texture: tint }, c, { bytesPerRow: w * 4 }, [w, h]); this.panoBind(T, tint, new Float32Array(24).fill(.12));
  }

  async load(loader: Loader) {
    const R = this.R, d = R.gpu.device; (R as { car?: { setLight?(c: GPUTexture, l: GPUBuffer, p: GPUTexture): void } }).car?.setLight?.(this.cube, this.lobes, this.pano);
    const p = await loader.pack('car/pano.pack').catch(() => null); if (!p) { console.warn('no picture of the cabin yet, reflections inside use a stand-in'); return; }
    const [n, h, w] = p.shape('lobes'), a = await p.get<Uint8Array>('lobes'), mask = await p.get<Uint8Array>('mask'), tint = await p.get<Uint8Array>('tint'), t = new Uint8Array(w * h * 24), c = new Uint8Array(w * h * 4), k = w * h;
    for (let i = 0; i < n; i++) { const o = (i >> 2) * k * 4 + (i & 3), s = i * k; for (let q = 0; q < k; q++) t[o + q * 4] = a[s + q]; } for (let q = 0; q < k; q++) { c[q * 4] = tint[q * 3]; c[q * 4 + 1] = tint[q * 3 + 1]; c[q * 4 + 2] = tint[q * 3 + 2]; c[q * 4 + 3] = mask[q]; }
    const T = d.createTexture({ size: [w, h, 6], format: 'rgba8unorm', usage: 6, label: 'light in the cabin panorama' }), C = d.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 6, label: 'colour of the cabin panorama' }); d.queue.writeTexture({ texture: T }, t, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, 6]); d.queue.writeTexture({ texture: C }, c, { bytesPerRow: w * 4 }, [w, h]); this.panoBind(T, C, p.meta.scale ?? new Float32Array(24).fill(1));
  }

  // ---------------------------------------------------------------- every frame
  prepare(i: FrameInput) {
    const R = this.R, q = R.gpu.queue, now = transformPoint(i.car, CENTRE), was = this.before, jump = !was || !!(i as { cut?: boolean }).cut || Math.hypot(now[0] - was[0], now[1] - was[1], now[2] - was[2]) > 8; if (jump) { for (const s of this.shot) s[3] = 0; this.wait = [4, 3, 6, 5, 2, 1]; }
    this.centre = now; const best = () => { const f = this.wait.indexOf(Math.max(...this.wait)); this.wait[f] = 0; return f; }; this.drawn = []; if (this.options.cube) { if (!jump) HURRY.forEach((h, f) => this.wait[f] += h); this.drawn.push(best()); if (this.shot.some(s => !s[3])) this.drawn.push(best()); }
    this.drawn.forEach((f, k) => { this.shot[f] = [...now, 1]; const [r, u, w] = FACES[f], v = this.faces[k]; v.data.reset(); v.data.set([...r, 0, ...u, 0, -w[0], -w[1], -w[2], 0, ...now, 1], { tanX: 1, tanY: 1, near: NEAR }, CUBE, CUBE, 0, 0, 2, i.lodScale * this.options.lodCube); R.writeView(v.slot); });
    const f = this.cubeData, share = jump ? 1 : 1 - Math.exp(-Math.max(i.dt, 1 / 240) / .035); this.shot.forEach((s, k) => f.set([now[0] - s[0], now[1] - s[1], now[2] - s[2], s[3]], k * 4)); f.set(was && !jump ? [now[0] - was[0], now[1] - was[1], now[2] - was[2], share] : [0, 0, 0, 1], 24); q.writeBuffer(this.cubeUni[0], 0, f); this.before = [...now];
    this.lobeData[0] = jump ? 1 : 1 - Math.exp(-Math.max(i.dt, 1 / 240) / .03); q.writeBuffer(this.lobeUni, 0, this.lobeData); this.resize(); this.mirrored = this.options.mirror && this.reflect(i); R.main.around = this.mirrored ? this.around : this.aroundCube;
  }

  private resize() {
    const R = this.R, o = this.options, w = Math.max(16, o.free ? Math.ceil(R.rw * o.mirrorScale * WIDE / 16) * 16 : Math.round(R.rw * o.mirrorScale)), h = Math.max(16, o.free ? Math.ceil(R.rh * o.mirrorScale * HIGH / 16) * 16 : Math.round(R.rh * o.mirrorScale)); if (this.mirrorColor && this.mirrorColor.width === w && this.mirrorColor.height === h) return; const d = R.gpu.device, U = GPUTextureUsage;
    this.mirrorColor?.destroy(); this.mirrorDepth?.destroy(); this.mirror?.destroy(); this.mirrorColor = target(d, { w, h, format: HDR, label: 'mirror raw' }); this.mirrorDepth = target(d, { w, h, format: DEPTH, label: 'mirror depth' }); const mips = Math.min(7, Math.floor(Math.log2(Math.min(w, h)))); this.mirror = target(d, { w, h, mips, format: HDR, usage: U.RENDER_ATTACHMENT | U.TEXTURE_BINDING | U.STORAGE_BINDING, label: 'mirror' });
    this.mirrorGroup = d.createBindGroup({ layout: this.finishLayout, entries: [{ binding: 0, resource: this.mirrorColor.createView() }, { binding: 1, resource: this.mirrorDepth.createView() }] }); this.blurGroups = []; for (let m = 1; m < mips; m++) this.blurGroups.push(d.createBindGroup({ layout: this.blurLayout, entries: [{ binding: 2, resource: level(this.mirror, m - 1) }, { binding: 3, resource: level(this.mirror, m) }] })); this.around = R.aroundGroup(this.mirror, this.cube);
  }

  /** The camera behind the mirror. Its lens is shifted to the part below the horizon, its near plane is the road itself, so that nothing below the road is drawn. */
  private reflect(i: FrameInput): boolean {
    const R = this.R, [a, b, c, e] = i.road, n = [a, b, c], cam = i.camera, h = a * cam[12] + b * cam[13] + c * cam[14] + e; if (!(h > .05 && h < 60)) return false;
    const m = mat4.create(); for (let k = 0; k < 12; k += 4) { const s = 2 * (cam[k] * a + cam[k + 1] * b + cam[k + 2] * c); for (let j = 0; j < 3; j++) m[k + j] = cam[k + j] - s * n[j]; } for (let j = 0; j < 3; j++) m[12 + j] = cam[12 + j] - 2 * h * n[j]; m[15] = 1;
    // height of a ray above the plane: f + r x + u y, x and y = -1 .. 1 on the screen (y upwards)
    const at = (k: number) => a * m[k] + b * m[k + 1] + c * m[k + 2], f = -at(8), r = at(0) * i.tanX, u = at(4) * i.tanY, w = this.mirror.width, hh = this.mirror.height, free = this.options.free, sx = free ? w / (R.rw * this.options.mirrorScale) : 1, sy = free ? hh / (R.rh * this.options.mirrorScale) : 1, x0 = (1 - sx) / 2, horizon = u < -1e-3 ? .5 + (f + Math.abs(r) * sx) / u / 2 : -9, y0 = free ? Math.min(.9, Math.max(horizon - .02, (1 - sy) / 2)) : 0;
    const cx = 2 * x0 + sx - 1, cy = 1 - 2 * y0 - sy, top = f + r * cx + u * cy + Math.abs(r) * sx + Math.abs(u) * sy; if (top <= .01) return false;                              // the picture shows nothing of the plane
    const q = this.count++ % 16 + 1, jx = free ? (halton(q, 2) - .5) / w : R.main.data.f[88], jy = free ? (halton(q, 3) - .5) / hh : R.main.data.f[89], rot = mat4.copy(mat4.create(), m); rot[12] = rot[13] = rot[14] = 0; const near = i.near ?? .08, back = mat4.invert(mat4.create(), rot), custom = mat4.mul(mat4.create(), mat4.perspective(mat4.create(), i.tanX, i.tanY, near), back), k = .999 / top, low = -h - .02;
    for (let j = 0; j < 4; j++) { const g = custom[3 + j * 4]; custom[j * 4] = (custom[j * 4] - cx * g) / sx + 2 * jx * g; custom[1 + j * 4] = (custom[1 + j * 4] - cy * g) / sy - 2 * jy * g; custom[2 + j * 4] = g - k * (j < 3 ? n[j] : low); }
    const v = this.view, d = v.data, tanX = i.tanX * sx, tanY = i.tanY * sy, fwd = [0, 1, 2].map(j => -m[8 + j] + m[j] * i.tanX * cx + m[4 + j] * i.tanY * cy); d.set(m, { tanX, tanY, near }, w, hh, 0, 0, 1, i.lodScale * this.options.lodMirror, [a, b, c, e], custom);
    d.f.set(fwd, 80); d.f[88] = jx; d.f[89] = jy; d.f.set([a, b, c, -h], 92 + 16); d.lens = { tanX, tanY: Math.max(tanY, i.tanY * (Math.abs(cy) + sy)), near }; R.writeView(v.slot);
    // the way from the screen to this picture, for around.wgsl
    R.main.data.f.set([1 / sx, jx - x0 / sx, 1 / sy, jy - y0 / sy], 116); R.writeView(R.main.slot); return true;
  }

  encode(enc: GPUCommandEncoder, i: FrameInput) {
    const R = this.R, off = [R.main.slot * VIEW_BYTES];
    this.drawn.forEach((f, k) => { const v = this.faces[k]; R.encodeView(enc, v, this.faceColor.createView(), this.faceDepth.createView()); this.finish(enc, this.facePipe, this.faceGroup, this.raw.createView({ dimension: '2d', baseArrayLayer: f, arrayLayerCount: 1 }), v, 'cube fog'); });
    const split = !!(this.options as any).split; let c = enc.beginComputePass({ label: 'cube light', timestampWrites: R.timer.pass('cube light') }), last = ''; const run = (name: string, g: GPUBindGroup, x: number, y: number, z = 1) => { if (split && name !== last) { c.end(); c = enc.beginComputePass({ timestampWrites: R.timer.pass(last = name) }); c.setBindGroup(0, R.group, off); } c.setPipeline(this.pipes[name]); c.setBindGroup(1, g); c.dispatchWorkgroups(x, y, z); }; c.setBindGroup(0, R.group, off); const s = (m: number) => Math.max(1, (CUBE >> m) >> 3);
    if (this.options.cube) { run('resolve', this.cubeGroups[0], s(0), s(0), 6); for (let m = 1; m < LEVELS; m++) run('shrink', this.cubeGroups[m], s(m), s(m), 6); for (let m = 1; m < LEVELS; m++) run('prefilter', this.cubeGroups[LEVELS - 1 + m], s(m), s(m), 6); }
    run('gather', this.lobeGroup, 32, 1); c.end(); if (this.options.cube) enc.copyTextureToTexture({ texture: this.chain }, { texture: this.cube }, [CUBE, CUBE, 6]);
    if (this.options.pano && i.cockpit) {
      const p = enc.beginComputePass({ label: 'cabin panorama', timestampWrites: R.timer.pass('cabin panorama') }), go = (name: string, g: GPUBindGroup, m: number) => { p.setPipeline(this.pipes[name]); p.setBindGroup(1, g); p.dispatchWorkgroups(Math.max(1, (PANO_W >> m) >> 3), Math.max(1, (PANO_H >> m) >> 3)); }; p.setBindGroup(0, R.group, off);
      go('relight', this.panoGroups[0], 0); for (let m = 1; m < PANO_LEVELS; m++) go('pano_shrink', this.panoGroups[m], m); for (let m = 1; m < PANO_LEVELS; m++) go('pano_blur', this.panoGroups[PANO_LEVELS - 1 + m], m); p.end(); enc.copyTextureToTexture({ texture: this.panoChain }, { texture: this.pano }, [PANO_W, PANO_H]);
    }
    if (this.mirrored) {
      R.encodeView(enc, this.view, this.mirrorColor!.createView(), this.mirrorDepth.createView()); this.finish(enc, this.mirrorPipe, this.mirrorGroup, level(this.mirror, 0), this.view, 'mirror fog');
      const p = enc.beginComputePass({ label: 'mirror blur', timestampWrites: R.timer.pass('mirror blur') }); p.setPipeline(this.pipes.mirror_blur); p.setBindGroup(0, R.group, [this.view.slot * VIEW_BYTES]); this.blurGroups.forEach((g, k) => { p.setBindGroup(1, g); p.dispatchWorkgroups(Math.ceil(Math.max(1, this.mirror.width >> (k + 1)) / 8), Math.ceil(Math.max(1, this.mirror.height >> (k + 1)) / 8)); }); p.end();
    }
  }
  /** For tests: the lobes (brightness, both sets) of a world with the radiance f(direction in the world), through the same shader. */
  async testWorld(f: (d: number[]) => number, i: FrameInput): Promise<number[]> {
    const R = this.R, d = R.gpu.device, t = d.createTexture({ size: [CUBE >> 1, CUBE >> 1, 6], mipLevelCount: 3, format: 'rgba32float', usage: 6 }); for (const m of [0, 1, 2]) { const n = CUBE >> 1 + m, a = new Float32Array(n * n * 24); for (let k = 0; k < 6; k++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x + .5) / n * 2 - 1, v = (y + .5) / n * 2 - 1, [r, up, w] = FACES[k], q = [0, 1, 2].map(j => w[j] + r[j] * u - up[j] * v), l = Math.hypot(...q), e = f(q.map(c => c / l)); a.set([e, e, e, 1], (k * n * n + y * n + x) * 4); }
    d.queue.writeTexture({ texture: t, mipLevel: m }, a, { bytesPerRow: n * 16, rowsPerImage: n }, [n, n, 6]); } const l = layoutOf(R.gpu, 'lobe test', [entry.uni(0, false, 4), entry.tex(1, 'unfilterable-float', '2d-array', 4), entry.rw(2)]), pipe = d.createComputePipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, l] }), compute: { module: shader(d, SHARED + lightCode, 'lobe test'), entryPoint: 'gather' } });
    R.prepare(i); const out = d.createBuffer({ size: 96 * 16, usage: 128 | 4 }), rb = d.createBuffer({ size: 96 * 16, usage: 1 | 8 }), data = new Float32Array(this.lobeData); data[0] = 1; const u = d.createBuffer({ size: data.byteLength, usage: 72 }); d.queue.writeBuffer(u, 0, data); const enc = d.createCommandEncoder(), c = enc.beginComputePass(); c.setPipeline(pipe); c.setBindGroup(0, R.group, [R.main.slot * VIEW_BYTES]); c.setBindGroup(1, d.createBindGroup({ layout: l, entries: [{ binding: 0, resource: { buffer: u } }, { binding: 1, resource: t.createView({ dimension: '2d-array' }) }, { binding: 2, resource: { buffer: out } }] })); c.dispatchWorkgroups(32); c.end(); enc.copyBufferToBuffer(out, 0, rb, 0, 96 * 16); d.queue.submit([enc.finish()]);
    await rb.mapAsync(1); const g = new Float32Array(rb.getMappedRange().slice(0)); return Array.from({ length: 48 }, (_, k) => g[(k < 24 ? k : k + 48) * 4 + 3]);
  }
  private finish(enc: GPUCommandEncoder, pipe: GPURenderPipeline, group: GPUBindGroup, out: GPUTextureView, v: WorldView, label: string) { const p = enc.beginRenderPass({ label, colorAttachments: [{ view: out, loadOp: 'clear', storeOp: 'store' }], timestampWrites: this.R.timer.pass(label) }); p.setPipeline(pipe); p.setBindGroup(0, this.R.group, [v.slot * VIEW_BYTES]); p.setBindGroup(1, group); p.draw(3); p.end(); }
}

/** Plane of the road for test pages without the app (the game itself uses the one of app/frame.ts): least squares through the surface in front of the car, smoothed over time. */
export class RoadPlane {
  private p: [number, number, number, number] | null = null; private w = { x: 0, y: 0, z: 0 };
  constructor(private track: Track, private from = 3, private to = 26) {}
  /** s, d of the car or camera; dt = 0 jumps to the new plane at once. */
  at(s: number, d: number, dt = 0): [number, number, number, number] {
    let n = 0, X = 0, Y = 0, Z = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0; const w = this.w, T = this.track, c = T.toWorld(s + this.from, 0), x0 = c.x, y0 = c.y;
    for (let a = this.from; a <= this.to; a += 1.5) for (let e = -1.8; e <= 1.9; e += .9) { T.toWorld(Math.min(s + a, T.length), e, w); const g = 1 / (a + 4), x = w.x - x0, y = w.y - y0; n += g; X += g * x; Y += g * y; Z += g * w.z; xx += g * x * x; xy += g * x * y; yy += g * y * y; xz += g * x * w.z; yz += g * y * w.z; }
    X /= n; Y /= n; Z /= n; xx = xx / n - X * X; xy = xy / n - X * Y; yy = yy / n - Y * Y; xz = xz / n - X * Z; yz = yz / n - Y * Z; const D = xx * yy - xy * xy || 1, gx = (xz * yy - yz * xy) / D, gy = (yz * xx - xz * xy) / D, l = 1 / Math.hypot(gx, gy, 1), q: [number, number, number, number] = [-gx * l, -gy * l, l, 0]; q[3] = -(q[0] * (X + x0) + q[1] * (Y + y0) + q[2] * Z);
    const o = this.p; if (!o || dt <= 0) return this.p = q; const k = 1 - Math.exp(-dt / .12), r: [number, number, number, number] = [o[0] + (q[0] - o[0]) * k, o[1] + (q[1] - o[1]) * k, 0, 0]; r[2] = Math.sqrt(Math.max(1 - r[0] * r[0] - r[1] * r[1], .01));
    // the height is smoothed at the place in front of the car, not at the origin of the world
    const at = (v: number[]) => -(v[0] * x0 + v[1] * y0 + v[3]) / v[2], z = at(o) + (at(q) - at(o)) * k; r[3] = -(r[0] * x0 + r[1] * y0 + r[2] * z); return this.p = r;
  }
}
