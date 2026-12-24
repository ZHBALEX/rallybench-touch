/** Rain on the windscreen and the wiper in the picture: connects the simulation in src/rain with the layer of the car (cabin.ts). When the glass is cracked: the same pane from shaders of its own, and the cracks over it; in the end only its rim is left. */
import { shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import type { Vec3 } from '../core/math';
import { grown, press } from '../damage/field';
import { ID, type DamageNow, type Star } from '../damage/types';
import { PIECE, STARS, TILES, Web, WHOLE } from '../rain/cracks';
import { GLASS_WGSL } from '../rain/glass';
import { carOfPlane, normalOfPlane, planeOfCar } from '../rain/surface';
import { Rain, type GlassView, type RainInput } from '../rain/rain';
import { WiperView } from '../rain/wiper_view';
import { RainStartup } from '../rain/startup';
import { HDR, MOVE, depthState } from './layouts';
import type { FrameInput } from './parts';
import type { Renderer } from './renderer';
import { SHARED } from './shared';
import common from './wgsl/car_common.wgsl?raw';
import cracksCode from './wgsl/cracks.wgsl?raw';
import code from './wgsl/windscreen.wgsl?raw';

const list = (v: number[]) => v.map(x => x.toFixed(7)).join(', ');
/** Pieces of cracks at most; numbers of the glass before the bends of the frame begin: one place for every star and one for the whole pane, then eight more. */
const PIECES = 18000, HEAD = (STARS + 1) * 4 + 8;
/** Crumbs that the pane leaves on the dashboard and in front of the glass; the first ones also when it is only cracked (EARLY in windscreen.wgsl). */
const CRUMBS = 1080, EARLY = 200;
/** Places of the unrolled pane, mm, where it is worked out how far the frame has given way: columns, rows, first one, steps between them. */
const BEND = [13, 7, -720, -6, 120, 137] as const, REST = Array.from({ length: BEND[0] * BEND[1] }, (_, k) => carOfPlane(BEND[2] + k % BEND[0] * BEND[4], BEND[3] + (k / BEND[0] | 0) * BEND[5]));
/** The panes that can fall out, in the order of pane_of() in cracks.wgsl. */
const PANES = [ID.doorL, ID.doorR, ID.quarterL, ID.quarterR, ID.rear];
type Side = 'pane' | 'shell'; type Pipes = Record<Side | `${Side}_broken` | `${Side}_crack` | `${Side}_crumb`, GPURenderPipeline>;

export class Windscreen {
  rain!: Rain; wiper!: WiperView; private pipes!: Pipes; private view: GlassView & { sunColor: Vec3 } = { pos: [0, 0, 0], right: [1, 0, 0], up: [0, 0, 1], forward: [0, 1, 0], tanX: 1, tanY: 1, width: 1, height: 1, envX: [1, 0, 0], envY: [0, 1, 0], envZ: [0, 0, 1], sunDir: [0, 1, 0], sunColor: [0, 0, 0] };
  private step: RainInput = { dt: 0, rain: 0, speed: 0, ax: 0, ay: 0, az: 0, splash: 0, splashSide: 0 };
  private web = new Web(); private known: Star[] = []; /** the star with which the whole pane went, −1 = none; the older star from which it went later */ private whole = -1; private later = -1; private pieces!: GPUBuffer; private tiles!: GPUTexture; private stars!: GPUBuffer; private group!: GPUBindGroup; private starData = new Float32Array(HEAD + REST.length * 4); private bends = this.starData.subarray(HEAD); private bentBy = 0; private bent = false; /** how far the upper edge of the frame has folded, m */ private fold = 0; private count = 0; /** seconds since the windscreen fell out, < 0 = it is there */ private out = -1; /** … since its cracks go from edge to edge */ 
  private paneData = new Float32Array(PANES.length * 8); private panes!: GPUBuffer;
  /** Every other one of the first pictures behind the loading screen is drawn as if the glass were broken, without a crack in it: so the shaders for it are tried out and ready. */
  private trial = 4; private practice = false; private broken = false;
  constructor(private R: Renderer) {}

  async load(loader: Loader, startup = new RainStartup()) {
    const R = this.R, d = R.gpu.device, U = GPUBufferUsage;
    [this.rain, this.wiper] = await Promise.all([
      Rain.create(d, loader, {}, startup), WiperView.create(d, loader, startup, R.textures),
    ]);
    startup.check();
    const pane = this.wiper.pane;
    const m = shader(d, `${SHARED}\n${common}\nconst BEND_LO = vec2f(${list([BEND[2], BEND[3]])}); const BEND_STEP = vec2f(${list([BEND[4], BEND[5]])}); const PANE_LO = vec3f(${list(pane.lo)}); const PANE_SIZE = vec3f(${list(pane.size)});\n${GLASS_WGSL}\n${cracksCode}\n${code}`, 'windscreen'), cracks = d.createBindGroupLayout({ label: 'cracks', entries: [{ binding: 0, visibility: 3, buffer: {} }, { binding: 1, visibility: 2, texture: { viewDimension: '2d-array' } }] });
    const whole = [R.frameLayout, R.car.car.layout, this.rain.layout], over: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }, mesh: GPUVertexBufferLayout = { arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 3, offset: 16, format: 'unorm16x2' }] }, strip: GPUVertexBufferLayout = { arrayStride: PIECE * 4, stepMode: 'instance', attributes: [0, 1, 2].map(k => ({ shaderLocation: k, offset: k * 16, format: 'float32x4' })) };
    const pipe = (vertex: string, fragment: string, side: Side, broken: boolean, line = false) => d.createRenderPipelineAsync({ label: `windscreen ${fragment}`, layout: d.createPipelineLayout({ bindGroupLayouts: broken ? [...whole, cracks] : whole }), vertex: { module: m, entryPoint: vertex, buffers: [line ? strip : mesh] }, fragment: { module: m, entryPoint: fragment, targets: side === 'shell' ? [{ format: HDR, blend: over }] : [{ format: HDR, ...(line ? { blend: over } : {}) }, { format: MOVE, writeMask: 0 }] }, primitive: { cullMode: 'none', topology: line ? 'triangle-strip' : 'triangle-list' }, depthStencil: depthState(false) });
    const crumbs = (side: Side) => d.createRenderPipelineAsync({ label: `windscreen crumbs ${side}`, layout: d.createPipelineLayout({ bindGroupLayouts: [...whole, cracks] }), vertex: { module: m, entryPoint: 'crumb_vertex' }, fragment: { module: m, entryPoint: side === 'pane' ? 'crumb_fragment' : 'crumb_shell_fragment', targets: side === 'pane' ? [{ format: HDR }, { format: MOVE }] : [{ format: HDR }] }, primitive: { cullMode: 'none' }, depthStencil: depthState() });
    const [a, b, c, e, f, g, h, k] = await startup.pipelines([
      () => pipe('pane_vertex', 'pane_fragment', 'pane', false),
      () => pipe('shell_vertex', 'shell_fragment', 'shell', false),
      () => pipe('pane_broken_vertex', 'pane_broken', 'pane', true),
      () => pipe('shell_broken_vertex', 'shell_broken', 'shell', true),
      () => pipe('crack_vertex', 'crack_fragment', 'pane', true, true),
      () => pipe('crack_shell_vertex', 'crack_shell_fragment', 'shell', true, true),
      () => crumbs('pane'), () => crumbs('shell'),
    ]);
    startup.check();
    this.pipes = { pane: a, shell: b, pane_broken: c, shell_broken: e, pane_crack: f, shell_crack: g, pane_crumb: h, shell_crumb: k };
    startup.onCancel(() => {
      this.pieces?.destroy(); this.panes?.destroy(); this.stars?.destroy(); this.tiles?.destroy();
    });
    this.pieces = d.createBuffer({ label: 'cracks', size: PIECES * PIECE * 4, usage: U.VERTEX | U.COPY_DST }); this.panes = d.createBuffer({ label: 'panes', size: this.paneData.byteLength, usage: U.UNIFORM | U.COPY_DST }); this.stars = d.createBuffer({ label: 'stars', size: this.starData.byteLength, usage: U.UNIFORM | U.COPY_DST }); this.tiles = d.createTexture({ label: 'tiles between the cracks', size: [TILES, TILES, STARS], format: 'rgba8snorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.group = d.createBindGroup({ label: 'cracks', layout: cracks, entries: [{ binding: 0, resource: { buffer: this.stars } }, { binding: 1, resource: this.tiles.createView({ dimension: '2d-array' }) }] });
    const dry = new Web(); for (const seed of [.2, .7]) { dry.add({ x: 0, y: 0, z: 1.1, force: 1, seed }, seed < .5); dry.tiles(dry.stars.length - 1); }       // practice behind the loading screen: so the first crack of a run does not hold up the picture
    R.before.push((enc, i) => this.update(enc, i)); R.car.wet = this;
  }

  /** New run: the glass is wet as if the car had stood or driven in this rain for a while. */
  restart(rain: number, speed = 0, warm = true) { this.rain.reset(7, warm); if (warm && rain > .01) this.rain.warm(7, { rain, speed, ax: 0, ay: 0, az: 0 }); }
  /** 0 … 1, see src/rain/wiper.ts: for the sound */
  get wiperPhase() { return this.rain.wiper.phase; }

  /** Once per picture, before anything is drawn. Seen from outside the glass is not visible, so its water rests. */
  private update(enc: GPUCommandEncoder, i: FrameInput) {
    const trial = this.trial > 0 && this.trial-- % 2 === 1; this.bend(i.damage, i.cockpit); this.crack(i.damage, trial); this.burst(i.damage, trial); if (!i.cockpit) return; const s = i.state, q = this.step; q.dt = i.dt; q.rain = i.rain; q.speed = i.speed; q.ax = s?.ax ?? 0; q.ay = s?.ay ?? 0; q.az = s?.az ?? 0; q.splash = q.splashSide = 0; q.bare = this.out > .2;
    for (const e of i.events ?? []) if (e.type === 'splash' && e.strength > q.splash!) { q.splash = e.strength; q.splashSide = e.side; }
    const t = this.R.timer; this.rain.update(enc, q, 0, { sim: t.pass('rain sim') as GPUComputePassTimestampWrites | undefined, splat: t.pass('rain drops'), mips: t.pass('rain levels') as GPUComputePassTimestampWrites | undefined });
  }
  /** The glass goes with its frame: the same dents as displace() in damage/field.ts, but it ends where the metal beside the glass does, see cage() in pipeline/car/hurt.py: firm at the bottom, a foot at the roof, and seen from the seat nearly nothing. Works only when a dent has changed. */
  private bend(now: DamageNow | null | undefined, seat: boolean) {
    const dents = now?.state.dents.filter(D => D.t0 <= now.t) ?? [], by = dents.reduce((s, D, k) => s + D.depth * grown(D, now!.t) * (k + 1.37), dents.length ? seat ? 1 : 2 : 0); if (by === this.bentBy) return; this.bentBy = by; this.bent = false; this.fold = 0;
    REST.forEach(([x, y, z], k) => {
      let a = 0, b = 0, c = 0; for (const D of dents) { const more = press(D, D.depth * grown(D, now!.t), x, y, z) - Math.max(0, a * D.nx + b * D.ny + c * D.nz); if (more > 0) { a += D.nx * more; b += D.ny * more; c += D.nz * more; } }
      const h = Math.min(Math.max((z - .95) / .30, 0), 1), give = .012 + (seat ? 0 : .288 * h * h * (3 - 2 * h)), l = Math.hypot(a, b, c), less = (1 + (l / give) ** 4) ** -.25; if (z > 1.4) this.fold = Math.max(this.fold, Math.min(l, .3)); this.bent ||= l * less > .004; this.bends.set([a * less, b * less, c * less], k * 4);
    });
  }
  /** A star makes its web once, when it is new; after that only the time counts. A pane cracks in a thousandth of a second: from one picture to the next it is all there. */
  private crack(now: DamageNow | null | undefined, trial: boolean) {
    const list = now?.state.stars ?? [], q = this.R.gpu.queue, K = this.known, F = now?.state.fate[ID.windscreen], loose = F?.loose ?? Infinity, by = loose < Infinity ? list.findIndex(s => s.x === F!.x && s.z === F!.z) : -1, whole = by >= 0 && by < STARS && loose - list[by].t < .2 ? by : -1, later = whole < 0 ? Math.min(by, STARS - 1) : -1;
    if (K.length > list.length || this.whole !== whole && whole < K.length || this.later >= 0 && this.later !== later || K.some((s, k) => s !== list[k])) { this.web = new Web(); K.length = this.count = 0; this.later = -1; } this.whole = whole;
    const W = this.web, send = () => { const from = this.count; this.count = Math.min(W.pieces.length / PIECE, PIECES); if (this.count > from) q.writeBuffer(this.pieces, from * PIECE * 4, new Float32Array(W.pieces.slice(from * PIECE, this.count * PIECE))); };
    while (K.length < Math.min(list.length, STARS)) { const k = K.length; W.add(list[k], k === whole); K.push(list[k]); send(); q.writeTexture({ texture: this.tiles, origin: [0, 0, k] }, W.tiles(k), { bytesPerRow: TILES * 4 }, [TILES, TILES]); } if (later >= 0 && this.later < 0) { W.craze(later); this.later = later; send(); }
    const f = this.starData, since = (t = Infinity) => now && t <= now.t ? now.t - t : -1, crazed = since(loose), D = (STARS + 1) * 4; this.broken = this.bent; f.fill(0, 0, HEAD); for (let k = 2; k < D; k += 4) f[k] = -1; K.forEach((s, k) => { if (now!.t < s.t) return; this.broken = true; const S = W.stars[k]; f.set([S.x, S.y, now!.t - s.t, S.core], k * 4); }); if (later >= 0 && crazed >= 0) { const S = W.stars[later]; f.set([S.x, S.y, crazed, S.core], WHOLE * 4); }
    this.out = since(F?.gone); f.set([K.length, crazed, this.out, ((F?.seed ?? 0) + Math.abs(F?.x ?? 0) * 7.7) % 1, ...(crazed < 0 ? [0, 0] : planeOfCar(F!.x, F!.z)), crazed < 0 ? 0 : .030 * (1 - Math.exp(-crazed / .02)), this.fold], D); this.broken ||= trial; this.practice = trial; if (this.broken) q.writeBuffer(this.stars, 0, f);
  }
  /** Side windows and rear window seen from inside: when and where each of them has been hit (PaneNow in cracks.wgsl). From outside hurt.ts draws them. */
  private burst(now: DamageNow | null | undefined, trial: boolean) {
    const f = this.paneData; let any = trial; PANES.forEach((id, k) => { const s = now?.state.fate[id], since = (t: number) => now && now.t >= t ? now.t - t : -1; f.set(s ? [s.x, s.y, s.z, since(Math.min(s.loose, s.gone)), since(s.gone), s.seed, 0, 0] : [0, 0, 0, -1, -1, 0, 0, 0], k * 8); any ||= f[k * 8 + 3] >= 0; });
    if (any) this.R.gpu.queue.writeBuffer(this.panes, 0, f); this.rain.broken = any ? this.panes : null;
  }
  /** Camera and light in car space; the wiper into its small layer. Outside of passes. */
  prepare(enc: GPUCommandEncoder, i: FrameInput, width: number, height: number, cube: GPUTextureView) {
    const m = i.car, c = i.camera, v = this.view, turn = (x: number, y: number, z: number): Vec3 => [x * m[0] + y * m[1] + z * m[2], x * m[4] + y * m[5] + z * m[6], x * m[8] + y * m[9] + z * m[10]];
    v.pos = this.R.car.eye; v.right = turn(c[0], c[1], c[2]); v.up = turn(c[4], c[5], c[6]); v.forward = turn(-c[8], -c[9], -c[10]); v.tanX = i.tanX; v.tanY = i.tanY; v.width = width; v.height = height; v.envX = [m[0], m[1], m[2]]; v.envY = [m[4], m[5], m[6]]; v.envZ = [m[8], m[9], m[10]];
    v.sunDir = turn(i.sunDir[0], i.sunDir[1], i.sunDir[2]); for (let k = 0; k < 3; k++) v.sunColor[k] = i.sunColor[k] * i.sun; this.rain.view(v); this.wiper.prepare(enc, this.rain.wiper, v, cube, i.shutter, true, this.R.timer.pass('wiper'));
  }
  /** Is this place (car space) on the outer side of the glass? */
  inFront(eye: ArrayLike<number>) { const a = carOfPlane(0, 400), n = normalOfPlane(0, 400); return n.reduce((s, x, k) => s + x * (eye[k] - a[k]), 0) > 0; }
  /** Into the picture behind the glass. */
  outside(p: GPURenderPassEncoder) { this.wiper.draw(p); }
  /** Blurred levels of what lies behind the glass, for the light in the drops. */
  behind(enc: GPUCommandEncoder, picture: GPUTextureView, world: GPUTextureView, width: number, height: number) { this.rain.prepare(enc, picture, width, height, world, this.R.timer.pass('behind') as GPUComputePassTimestampWrites | undefined); }
  /** From outside: what the glass mirrors, over the cabin behind it. */
  shell(p: GPURenderPassEncoder | GPURenderBundleEncoder, offsets: number[], car: GPUBindGroup, picture: GPUTextureView, cube: GPUTextureView) { this.pane(p, 'shell', offsets, car, picture, cube); }
  /** From inside: over the picture, before the cabin panes. */
  glass(p: GPURenderPassEncoder, offsets: number[], car: GPUBindGroup, picture: GPUTextureView, cube: GPUTextureView) { this.pane(p, 'pane', offsets, car, picture, cube); }
  private pane(p: GPURenderPassEncoder | GPURenderBundleEncoder, side: Side, offsets: number[], car: GPUBindGroup, picture: GPUTextureView, cube: GPUTextureView) {
    p.setPipeline(this.pipes[this.broken ? `${side}_broken` as const : side]); p.setBindGroup(0, this.R.group, offsets); p.setBindGroup(1, car); p.setBindGroup(2, this.rain.bind(picture, cube)); if (this.broken) p.setBindGroup(3, this.group); p.setVertexBuffer(0, this.wiper.vb); p.setIndexBuffer(this.wiper.ib, 'uint32'); p.drawIndexed(this.wiper.pane.count, 1, this.wiper.pane.first);
    if (this.broken && this.out < .3) { p.setPipeline(this.pipes[`${side}_crack` as const]); p.setVertexBuffer(0, this.pieces); p.draw(4, Math.max(1, this.count)); }
    if (this.broken) { p.setPipeline(this.pipes[`${side}_crumb` as const]); p.draw(36, this.out >= 0 || this.practice ? CRUMBS : EARLY); }
  }
}
