/** The damaged car: its bodywork bent by the dents of the damage model (wgsl/dent.wgsl), sorted by parts that can hang loose, fly off and lie on the road, with scratches and broken lamps and panes (wgsl/car_hurt.wgsl). Loaded after the game has started; as long as the car is whole it is drawn as ever and none of this costs anything. */
import type { Gpu } from '../core/gpu';
import { bufferOf, shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { mat4, transformPoint, type Mat4 } from '../core/math';
import type { Textures } from '../core/textures';
import { Fall, StageFloor, middleOf, outermost, spread } from '../damage/fall';
import { grown } from '../damage/field';
import { around, bend, hang } from '../damage/pose';
import { SITS_ON, centreOf } from '../damage/parts';
import { COUNT, FIRST_LAMP, FIRST_PANE, ID, type DamageNow, type DamageState, type Dent, type Fate } from '../damage/types';
import { Track } from '../world/track';
import { HURT_NODES, type Car, type CarView, type Draw, type DrawKind } from './car';
import { HDR, MOVE, depthState, entry, layoutOf } from './layouts';
import { Lying, cut, type Boxes } from './lying';
import type { FrameInput } from './parts';
import noiseCode from './wgsl/noise3.wgsl?raw';
import dentCode from './wgsl/dent.wgsl?raw';
import hurtCode from './wgsl/car_hurt.wgsl?raw';
import cracksCode from './wgsl/cracks.wgsl?raw';
import panesCode from './wgsl/panes.wgsl?raw';
import lampCode from './wgsl/lamp_inside.wgsl?raw';

/** Nodes of the parts: those of the bodywork, those of what lies behind it. */
const SKIN = HURT_NODES, INNER = SKIN + COUNT + 1, ROW = 32;
/** Dents that the graphics card gets, the deepest ones; bytes of one. */
const MOST = 64, DENT = 16, /** bytes of a bent vertex */ BENT = 24;
/** Drawn only as long as nothing is open in front: simple boxes instead of an engine. */
const WHOLE = COUNT;
/** From the seat only what lies ahead can come to light. The rest is bent as far as the outside, not only as far as the cabin: the hole under the scoop would hang in the driver's view. */
const AHEAD = ['bumperF', 'pod', 'bonnet'];
const FLAPS = [ID.flapFL, ID.flapFR, ID.flapRL, ID.flapRR], FLAP_NODE: Record<number, string> = { [ID.flapFL]: 'flap_fl', [ID.flapFR]: 'flap_fr', [ID.flapRL]: 'flap_rl', [ID.flapRR]: 'flap_rr' };
/** Instance number: node, group of the lamp or kind of the glass, part, in the world, broken. */
const FREE = 1 << 22, BROKEN = 1 << 23;

interface HurtMeta { base: number; added: number; draws: { name: string; first: number; count: number; parts: [number, number, number][] }[]; /** finer walls of the cabin: draw, first, count */ cabin: [string, number, number][] }
interface Piece { kind: DrawKind; lod: number; part: number; first: number; count: number; index: number; name: string; /** glass that the driver sees from inside */ hero: boolean; /** what does not come along: the dark strips in the gaps round a part, the wiper of the rear window */ tight: boolean }
interface UnderDraw extends Draw { part?: string; behind?: string[] }
interface Job { /** with the room seen from outside, from the seat */ groups: GPUBindGroup[]; uniform: GPUBuffer; count: number; lo: number[]; size: number[]; pipe: GPUComputePipeline }
/** Places of a part on which it can come to lie: numbers of the vertices (none for the mud flaps), where they are at rest. */
interface Points { /** the outermost ones, on which it can come to lie */ at: number[][]; /** numbers of some vertices all over it, and where they are on the whole car: the graphics card is asked for these */ who: number[]; rest: Float32Array }
/** A part that is off: its way, the loss that it belongs to, when its metal is bent for good, whether the bent points are here. */
interface Gone { fall: Fall; /** for its shade */ boxes: Boxes; of: Fate; t: number; ripe: number; asked: boolean; make: (shape: ArrayLike<number>[], middle: number[], ways?: Fall['ways']) => Fall }

const oct = (x: number, y: number, z: number): [number, number] => { const l = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z) || 1); x *= l; y *= l; return z >= 0 ? [x, y] : [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)]; };
const unoct = (x: number, y: number): [number, number, number] => { const z = 1 - Math.abs(x) - Math.abs(y), t = Math.max(-z, 0); x += x >= 0 ? -t : t; y += y >= 0 ? -t : t; const l = 1 / Math.hypot(x, y, z); return [x * l, y * l, z * l]; };
/** The vertices of a set and behind them the middles of the edges that were cut; the 4th value of the tangent = the part, when there are parts. */
function refine(vb: Uint8Array, mid: Uint32Array, part?: Uint8Array): Uint8Array {
  const n0 = vb.length / 20, n = n0 + mid.length / 2, out = new Uint8Array(n * 20), U = new Uint16Array(out.buffer), S = new Int16Array(out.buffer), B = new Int8Array(out.buffer); out.set(vb);
  for (let i = n0; i < n; i++) {
    const a = mid[(i - n0) * 2], b = mid[(i - n0) * 2 + 1], o = i * 10, p = a * 10, q = b * 10; for (const k of [0, 1, 2, 3, 8, 9]) U[o + k] = (U[p + k] + U[q + k] + 1) >> 1;
    const g = unoct(S[p + 4] / 32767, S[p + 5] / 32767), h = unoct(S[q + 4] / 32767, S[q + 5] / 32767), m = oct(g[0] + h[0], g[1] + h[1], g[2] + h[2]); S[o + 4] = Math.round(m[0] * 32767); S[o + 5] = Math.round(m[1] * 32767);
    const c = p * 2 + 12, d = q * 2 + 12, e = o * 2 + 12, v = unoct(B[c] / 127, B[c + 1] / 127), w = unoct(B[d] / 127, B[d + 1] / 127), r = oct(v[0] + w[0], v[1] + w[1], v[2] + w[2]); B[e] = Math.round(r[0] * 127); B[e + 1] = Math.round(r[1] * 127); B[e + 2] = B[c + 2]; B[e + 3] = B[c + 3];
  }
  if (part) for (let i = 0; i < n; i++) B[i * 20 + 15] = part[i]; return out;
}

export class Hurt {
  /** everything is there; the car shows damage at the present moment */ ready = false; on = false; /** the vertices of the cabin, bent; its triangles with finer walls, and where those begin: draw → first, count */ cabin: { vb: GPUBuffer; ib: GPUBuffer; more: Map<string, [number, number]> } | null = null; /** parts of the car that Car.draw must leave out */ readonly lost = new Set<string>();
  private pieces: Piece[] = []; /** those of glass, the farthest first: burst panes hide what is behind them */ private panes: Piece[] = []; private rest!: GPUBuffer; private bent!: GPUBuffer; private ib!: GPUBuffer; private jobs: Job[] = []; private seat = 0; private dentBuf!: GPUBuffer; private dents = new Float32Array(MOST * DENT); private sent = new Float32Array(MOST * DENT); private sentAfter = new Uint32Array(64); private number = -1;
  private layout: GPUBindGroupLayout; private work: GPUBindGroupLayout; private uniform: GPUBuffer; private group!: GPUBindGroup; private data = new Float32Array((COUNT + 1) * 8 + 8); private ints = new Uint32Array(this.data.buffer); private module!: GPUShaderModule; private pipes = new Map<string, GPURenderPipeline>(); private plain: GPUBindGroup | null = null; private body = 0;
  private nodes = new Float32Array(ROW * (2 * COUNT + 2)); private prev = new Map<number, Mat4>(); private poses = new Map<number, Mat4>(); private loose = new Uint8Array(COUNT); /** what is `tight` on this part is not there any more */ private bare = new Uint8Array(COUNT); private gone = new Uint8Array(COUNT + 1); private broken = new Uint8Array(COUNT); private points: Points[] = []; private falls = new Map<number, Gone>(); private flying: number[] = [];
  private under: { set: NonNullable<ReturnType<Car['sets']['get']>>; draws: UnderDraw[]; bent: GPUBuffer } | null = null; private open = false; private tmp = mat4.create(); private shade: Lying; /** bent points of the loose parts, as long as nothing new happens */ private hung = new Map<number, { key: number; points: number[][] }>(); private floor: StageFloor | null = null;

  constructor(private gpu: Gpu, private car: Car, private frame: GPUBindGroupLayout, private code: string) {
    const d = gpu.device, U = GPUBufferUsage, { uni, sto, rw, tex, smp } = entry; this.layout = layoutOf(gpu, 'damage', [uni(0), tex(1), smp(2)]); this.work = layoutOf(gpu, 'dents', [uni(0, false, 4), sto(1, 4), sto(2, 4), sto(3, 4), rw(4)]);
    this.uniform = d.createBuffer({ size: this.data.byteLength, usage: U.UNIFORM | U.COPY_DST, label: 'damage' }); this.shade = new Lying(gpu);
  }

  async load(loader: Loader, textures: Textures) {
    const d = this.gpu.device, car = this.car, U = GPUBufferUsage, outside = car.sets.get('exterior'), cabin = car.sets.get('cabin'), raw = outside?.raw; if (!outside || !raw) return; const p = await loader.pack<HurtMeta>(`${car.folder}/hurt.pack`), a = await p.all('ib', 'extra', 'mid', 'part', 'room', 'cabin', 'cabin_ib', 'cabin_mid', 'cabin_cut', 'room_in', 'cabin_in'), all = new Uint8Array(raw.length + a.extra.length), vb = (all.set(raw), all.set(a.extra as Uint8Array, raw.length), refine(all, a.mid as Uint32Array, a.part as Uint8Array)), node = outside.nodes.find(n => n.meta.name === 'body')!; outside.raw = undefined; this.body = node.id;
    const by = new Map(node.meta.draws.map(x => [x.name, x])); for (const x of p.meta.draws) { const o = by.get(x.name)!; for (const [part, first, count] of x.parts) this.pieces.push({ kind: o.kind, lod: o.lod ?? 0, part: part & 63, first, count, index: o.index ?? 0, name: x.name, hero: o.hero !== 0, tight: part > 63 }); }
    this.panes = this.pieces.filter(x => x.kind === 'glass'); this.rest = bufferOf(d, vb, U.VERTEX | U.STORAGE, 'bodywork'); this.bent = d.createBuffer({ size: vb.byteLength / 20 * BENT, usage: U.VERTEX | U.STORAGE | U.COPY_SRC, label: 'bodywork, bent' }); this.ib = bufferOf(d, a.ib, U.INDEX, 'bodywork indices'); this.dentBuf = d.createBuffer({ size: MOST * DENT * 4, usage: U.STORAGE | U.COPY_DST, label: 'dents' }); this.points = this.outermost(vb, a.ib as Uint32Array, node.meta.lo, node.meta.size);
    const under = await car.load(loader, textures, 'under').then(() => car.sets.get('under') ?? null, () => null), dents = shader(d, noiseCode + dentCode, 'dents'), layout = d.createPipelineLayout({ bindGroupLayouts: [this.work] }), [skin, inner] = await Promise.all(['skin', 'cabin'].map(entryPoint => d.createComputePipelineAsync({ label: entryPoint, layout, compute: { module: dents, entryPoint } })));
    const job = (pipe: GPUComputePipeline, rest: GPUBuffer, rooms: Uint8Array[], bent: GPUBuffer, count: number, lo: number[], size: number[]) => { const uniform = d.createBuffer({ size: 304, usage: U.UNIFORM | U.COPY_DST }); this.jobs.push({ pipe, uniform, count, lo, size, groups: rooms.map(room => d.createBindGroup({ layout: this.work, entries: [uniform, this.dentBuf, rest, bufferOf(d, room, U.STORAGE), bent].map((buffer, binding) => ({ binding, resource: { buffer } })) })) }); }, copy = (vb: GPUBuffer, label: string) => d.createBuffer({ size: vb.size, usage: U.VERTEX | U.STORAGE, label });
    job(skin, this.rest, [a.room as Uint8Array, a.room_in as Uint8Array], this.bent, vb.length / 20, node.meta.lo, node.meta.size); if (cabin?.raw && cabin.rawIndex) {
      // the walls of the cabin close behind the bodywork are made of finer triangles: those that these replace collapse, the new ones come behind all others
      const n = cabin.nodes.find(q => q.meta.name === 'body')!.meta, fine = a.cabin_ib as Uint32Array, first = cabin.rawIndex.byteLength / 4, all = new Uint32Array(first + fine.length); new Uint8Array(all.buffer).set(cabin.rawIndex); for (const t of a.cabin_cut as Uint32Array) all[t * 3 + 1] = all[t * 3 + 2] = all[t * 3]; all.set(fine, first);
      const rest = bufferOf(d, refine(cabin.raw, a.cabin_mid as Uint32Array), U.VERTEX | U.STORAGE, 'cabin, finer'), bent = copy(rest, 'cabin, bent'); this.cabin = { vb: bent, ib: bufferOf(d, all, U.INDEX, 'cabin indices, finer'), more: new Map(p.meta.cabin.map(([name, at, count]) => [name, [first + at, count]])) }; job(inner, rest, [a.cabin as Uint8Array, a.cabin_in as Uint8Array], bent, rest.size / 20, n.lo, n.size); cabin.raw = cabin.rawIndex = undefined;
    }
    if (under) { const n = under.nodes[0].meta, bent = copy(under.vb, 'under the bodywork, bent'), count = under.vb.size / 20; this.under = { set: under, bent, draws: under.nodes.flatMap(q => q.meta.draws as UnderDraw[]) }; job(inner, under.vb, [new Uint8Array(count + 3 & ~3).fill(170)], bent, count, n.lo, n.size); }
    const scratch = await textures.image(await loader.bytes(`${car.folder}/scratch.avif`), { kind: 'data', label: 'scratches' }), sampler = d.createSampler({ label: 'scratches', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }); this.group = d.createBindGroup({ layout: this.layout, label: 'damage', entries: [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: scratch.createView() }, { binding: 2, resource: sampler }] });
    this.module = shader(d, `${this.code}\n${noiseCode}\n${cracksCode}\n${panesCode}\nconst FIRST_PANE = ${FIRST_PANE}u;\n${lampCode}\n${hurtCode}`, 'damage'); this.plain = outside.plain(); const one = [HDR], two = [HDR, MOVE];
    await Promise.all([...(['opaque', 'lamp', 'mirror'] as DrawKind[]).flatMap(k => [this.build(k, one, 'ccw'), this.build(k, one, 'cw'), this.build(k, two, 'ccw')]), this.build('opaque', one, 'ccw', true), this.build('opaque', one, 'cw', true), this.build('opaque', two, 'ccw', true), this.build('glass', one, 'ccw', true), this.build('glass', two, 'ccw', true), this.build('print', one, 'ccw', true), this.build('opaque', [], 'ccw', true), this.shade.load(this.frame)]); this.ready = true;
  }
  /** both: sheet that is seen from its back too */
  private async build(kind: DrawKind, formats: GPUTextureFormat[], frontFace: GPUFrontFace, both = false) {
    const d = this.gpu.device, blend: GPUBlendState | undefined = kind === 'glass' ? { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } : undefined, A = (format: GPUVertexFormat, offset: number, shaderLocation: number): GPUVertexAttribute => ({ format, offset, shaderLocation });
    this.pipes.set(`${formats.length ? kind : 'depth'} ${formats.length} ${frontFace} ${both}`, await d.createRenderPipelineAsync({
      label: `damage ${kind} ${formats.length}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.frame, this.car.layout, this.car.setLayout, this.layout] }),
      vertex: { module: this.module, entryPoint: formats.length ? 'hurt_vertex' : 'hurt_depth', buffers: [{ arrayStride: 20, attributes: [A('unorm16x4', 0, 0), A('snorm16x2', 8, 1), A('snorm8x4', 12, 2), A('unorm16x2', 16, 3)] }, { arrayStride: BENT, attributes: [A('float32x3', 0, 4), A('snorm16x2', 12, 5), A('unorm8x4', 16, 6), A('snorm8x4', 20, 7)] }] },
      ...(formats.length ? { fragment: { module: this.module, entryPoint: `hurt_${kind}${formats.length > 1 && !blend ? '_two' : ''}`, targets: formats.map((format, i) => ({ format, ...(blend ? i ? { writeMask: 0 } : { blend } : {}), ...(kind === 'print' ? { writeMask: 8 } : {}) })) } } : {}), primitive: { topology: 'triangle-list', cullMode: both ? 'none' : 'back', frontFace }, depthStencil: formats.length ? depthState(!blend && kind !== 'print') : { ...depthState(), depthBias: -2, depthBiasSlopeScale: -2 },
    }));
  }
  /** The places of every part on which it can come to lie. */
  private outermost(vb: Uint8Array, ib: Uint32Array, lo: number[], size: number[]): Points[] {
    const H = new Uint16Array(vb.buffer, vb.byteOffset), out: Points[] = []; for (let part = 1; part < FIRST_LAMP; part++) {
      const n = this.car.node(FLAP_NODE[part])?.meta; if (n) { out[part] = { who: [], rest: new Float32Array(), at: [0, 1, 2, 3, 4, 5, 6, 7].map(k => [0, 1, 2].map(j => n.lo[j] + (k >> j & 1) * n.size[j])) }; continue; }
      const all = new Set<number>(); for (const x of this.pieces) if ((SITS_ON[x.part] ?? x.part) === part && x.lod === 0) for (let i = x.first; i < x.first + x.count; i++) all.add(ib[i]); const who = [...all].sort((a, b) => a - b), xyz = new Float32Array(who.length * 3); who.forEach((v, i) => { for (let k = 0; k < 3; k++) xyz[i * 3 + k] = lo[k] + size[k] * H[v * 10 + k] / 65535; }); const some = spread(xyz); out[part] = { at: outermost(part, xyz).map(i => [...xyz.subarray(i * 3, i * 3 + 3)]), who: some.map(i => who[i]), rest: Float32Array.from(some.flatMap(i => [...xyz.subarray(i * 3, i * 3 + 3)])) };
    } return out;
  }

  // ---------------------------------------------------------------- once per picture, after the nodes of the car have been set
  prepare(i: FrameInput) {
    const now = i.damage; this.on = false; this.lost.clear(); this.flying.length = 0; if (!this.ready || !now) return; const { state, t } = now, F = state.fate; let any = false; for (const D of state.dents) if (D.t0 <= t) { any = true; break; }
    for (let k = 1; k < COUNT; k++) { const f = F[k], q = F[SITS_ON[k] ?? k]; this.loose[k] = q.loose <= t ? 1 : 0; this.gone[k] = q.gone <= t && k < FIRST_LAMP || SITS_ON[k] && q.gone <= t ? 1 : 0; this.broken[k] = k >= FIRST_LAMP && k < FIRST_PANE && f.gone <= t ? 1 : 0; this.bare[k] = k >= FIRST_PANE ? f.gone + .12 <= t ? 1 : 0 : this.loose[k]; any ||= f.loose <= t || f.gone <= t; } if (!any) { this.poses.clear(); return; }
    this.on = true; this.bend(now, i.cockpit ? 1 : 0); const inv = mat4.invRigid(this.tmp, i.car), eye = transformPoint(inv, [i.camera[12], i.camera[13], i.camera[14]]), far = (x: Piece) => centreOf(x.part).reduce((s, c, k) => s + (c - eye[k]) ** 2, 0); this.panes.sort((a, b) => far(b) - far(a)); this.open = !!this.under && [ID.bonnet, ID.bumperF, ID.pod].some(k => this.loose[k]);
    for (let k = 1; k < FIRST_LAMP; k++) { const f = F[k]; if (!this.loose[k]) { this.poses.delete(k); continue; } let m = this.poses.get(k); if (!m) this.poses.set(k, m = mat4.create()); if (this.gone[k]) { if (this.lay(k, f, now, m, i.car)) { mat4.mul(m, inv, m); this.flying.push(k); } else this.poses.delete(k); if (FLAP_NODE[k]) this.lost.add(FLAP_NODE[k]); } else if (!this.hang(k, state, t, i.speed, i.car, m)) this.poses.delete(k); }
    this.send(i, now);
  }
  /** How a part hangs at the time t; car: where the car is then, car space → world. Returns false while nothing is loose. */
  private hang(k: number, state: DamageState, t: number, v: number, car: ArrayLike<number>, m: Mat4): boolean {
    const dents = state.dents.filter(D => D.t0 <= t), key = state.version * 256 + dents.length, T = Track.last; let h = this.hung.get(k); if (h?.key !== key) this.hung.set(k, h = { key, points: bend(this.points[k].at, dents) }); if (T && this.floor?.track !== T) this.floor = new StageFloor(T); return !!this.floor && hang(k, state.fate[k], t, around(h!.points, dents, t, v, car, this.floor), m as Float64Array);
  }
  /** Where a part lies that is off the car: car space at the moment of the loss → world; car: where that is now. */
  private lay(k: number, f: Fate, now: DamageNow, m: Mat4, car: Mat4): boolean {
    const o = f.off, P = this.points[k], T = Track.last; if (!o || !P || !T) return false; let g = this.falls.get(k); if (!g || g.of !== f || g.t !== f.gone) {
      const list = now.state.dents.filter(D => D.t0 <= f.gone), pose = mat4.create(); this.hang(k, now.state, f.gone, Math.hypot(o.vx, o.vy, o.vz), o.car, pose);
      const make: Gone['make'] = (shape, middle, ways) => new Fall(k, f, shape, middle, pose, new StageFloor(T), ways), guess = bend(P.at, list);
      g = { of: f, t: f.gone, ripe: Math.max(f.gone, ...list.map(D => D.t0 + Math.max(D.t1 - D.t0, .05 + .12 * D.depth))), asked: !P.who.length, make, fall: make(guess, middleOf(k).map((x, j) => x + guess.reduce((sum, q, i) => sum + q[j] - P.at[i][j], 0) / guess.length)), boxes: cut(guess) }; this.falls.set(k, g);
    }
    if (!g.asked && now.t >= g.ripe) { g.asked = true; this.fetch(k, g).catch(() => { }); } g.fall.at(now.t - f.gone, m as Float64Array, car); this.shade.place(k, m, g.boxes); return true;
  }
  /** The graphics card bends the metal, so it alone knows where the points of a part are in the end. They come a few pictures after the blow: the part still flies then, and its way is worked out once more so that it lies on them. */
  private async fetch(k: number, g: Gone) {
    const d = this.gpu.device, { who, rest } = this.points[k], runs: [number, number, number][] = [], place = new Uint32Array(who.length); let end = 0, run = runs[0]; who.forEach((v, i) => { if (!run || v - run[1] > 60) runs.push(run = [v, v, end]); end += (v - run[1] + (v === run[0] ? 1 : 0)) * BENT; run[1] = v; place[i] = (run[2] + (v - run[0]) * BENT) / 4; });
    const back = d.createBuffer({ size: end, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, label: 'shape of a part' }), enc = d.createCommandEncoder({ label: 'shape of a part' }); for (const [a, b, at] of runs) enc.copyBufferToBuffer(this.bent, a * BENT, back, at, (b - a + 1) * BENT); this.gpu.queue.submit([enc.finish()]); await back.mapAsync(GPUMapMode.READ); const f = new Float32Array(back.getMappedRange()), xyz = Float32Array.from(rest, (_, i) => f[place[i / 3 | 0] + i % 3]); back.destroy(); if (this.falls.get(k) !== g) return;
    const all = who.map((_, i) => xyz.subarray(i * 3, i * 3 + 3)); g.fall = g.make(all, middleOf(k).map((x, j) => x + all.reduce((sum, q, i) => sum + q[j] - rest[i * 3 + j], 0) / who.length), g.fall.ways); g.boxes = cut(all);
  }
  /** Bend the metal when the dents are not those of the last picture. seat = 1: seen from the seat, where the roof must not come down into the view of the road. */
  private bend({ state, t }: DamageNow, seat: number) {
    let list = state.dents.filter(D => D.t0 <= t); if (list.length > MOST) list = [...list].sort((a, b) => b.depth + .08 * b.scratch - a.depth - .08 * a.scratch).slice(0, MOST); const a = this.dents, F = state.fate, after = new Uint32Array(64); a.fill(0);
    list.forEach((D: Dent, k) => { const g = grown(D, t), s = Math.min(1, (t - D.t0) / Math.max(D.t1 - D.t0, .004)); a.set([D.x, D.y, D.z, D.depth * g, D.nx, D.ny, D.nz, D.r, D.ux, D.uy, D.uz, D.top, D.sx * s, D.sy * s, D.sz * s, D.scratch], k * DENT); for (let i = 1; i < FIRST_LAMP + 11; i++) if (F[SITS_ON[i] ?? i].gone < D.t0 && (i < FIRST_LAMP || SITS_ON[i])) after[k] |= 1 << i; });
    if (seat === this.seat && list.length === this.number && a.every((x, k) => x === this.sent[k]) && after.every((x, k) => x === this.sentAfter[k])) return; this.seat = seat; this.number = list.length; this.sent.set(a); this.sentAfter.set(after);
    const d = this.gpu.device, q = this.gpu.queue, enc = d.createCommandEncoder({ label: 'dents' }), p = enc.beginComputePass({ label: 'dents' }); q.writeBuffer(this.dentBuf, 0, a); for (const j of this.jobs) { const b = new ArrayBuffer(304), f = new Float32Array(b), u = new Uint32Array(b); f.set(j.lo, 0); f.set(j.size, 4); u[8] = j.count; u[9] = list.length; f[10] = 1; u.set(after, 12); q.writeBuffer(j.uniform, 0, b); p.setPipeline(j.pipe); p.setBindGroup(0, j.groups[seat] ?? j.groups[0]); p.dispatchWorkgroups(Math.ceil(j.count / 64)); } p.end(); q.submit([enc.finish()]);
  }
  private send(i: FrameInput, { state, t }: DamageNow) {
    const f = this.data, q = this.gpu.queue; for (let k = 0; k < COUNT; k++) { const a = state.fate[k], since = (x: number) => x <= t ? t - x : -1; f.set([a.x, a.y, a.z, since(a.loose), since(a.gone), a.seed, a.force, a.side], k * 8); } const e = (COUNT + 1) * 8; f[e] = i.lamps?.head ?? 0; f[e + 1] = i.lamps?.aux ?? 0; f[e + 2] = (i.state?.brake ?? 0) > .04 ? 1 : 0; f[e + 3] = i.lamps?.tail ?? 0; this.ints[e + 4] = this.body; q.writeBuffer(this.uniform, 0, f);
    const o = this.car.sets.get('exterior')!.nodes[0].meta, u = this.under?.set.nodes[0].meta, st = mat4.create(); for (const [k, w] of this.poses) {
      const was = this.prev.get(k) ?? mat4.copy(mat4.create(), w); mat4.mul(st, was, mat4.invRigid(st, w)); const flap = FLAP_NODE[k] ? this.car.node(FLAP_NODE[k])!.meta : null;
      for (const [at, m] of [[SKIN, flap ?? o], [INNER, u]] as const) if (m) this.nodes.set([m.lo[0], m.lo[1], m.lo[2], 0, m.size[0], m.size[1], m.size[2], 0, w[0], w[4], w[8], w[12], w[1], w[5], w[9], w[13], w[2], w[6], w[10], w[14], st[0], st[4], st[8], st[12], st[1], st[5], st[9], st[13], st[2], st[6], st[10], st[14]], (at - SKIN + k) * ROW); this.prev.set(k, mat4.copy(was, w));
    } for (const k of this.prev.keys()) if (!this.poses.has(k)) this.prev.delete(k); if (this.poses.size) q.writeBuffer(this.car.nodeBuf, SKIN * ROW * 4, this.nodes);
  }

  // ---------------------------------------------------------------- drawing
  private nodeOf(part: number, inner = false) { const k = SITS_ON[part] ?? part; return this.poses.has(k) ? (inner ? INNER : SKIN) + k : inner ? this.under!.set.nodes[0].id : this.body; }
  private pipe(kind: DrawKind, formats: GPUTextureFormat[], o: { depthOnly?: boolean; frontFace?: GPUFrontFace }, both: boolean) { const thin = kind === 'glass' || kind === 'print'; return this.pipes.get(o.depthOnly ? 'depth 0 ccw true' : `${kind} ${formats.length} ${o.frontFace ?? 'ccw'} ${thin || both && kind === 'opaque'}`); }

  /** Instead of the bodywork of the whole car. Groups 0 and 1 are set, 2 is that of the exterior. */
  draw(pass: GPURenderPassEncoder | GPURenderBundleEncoder, v: CarView, lod: number, formats: GPUTextureFormat[], o: { depthOnly?: boolean; frontFace?: GPUFrontFace }) {
    pass.setBindGroup(3, this.group); pass.setVertexBuffer(0, this.rest); pass.setVertexBuffer(1, this.bent); pass.setIndexBuffer(this.ib, 'uint32');
    for (const kind of v.kinds) { let now: GPURenderPipeline | undefined; for (const x of kind === 'glass' || kind === 'print' ? this.panes : this.pieces) { if (x.kind !== kind && kind !== 'print' || x.kind === 'glass' && (v.hero && !x.hero || v.without?.some(w => x.name.startsWith(w))) || x.lod !== lod || this.gone[x.part] || this.seat && x.part === ID.scoop || (x.part === WHOLE && this.open) || x.tight && this.bare[x.part]) continue; const pipe = this.pipe(kind, formats, o, x.part > 0); if (!pipe) break; if (pipe !== now) pass.setPipeline(now = pipe); pass.drawIndexed(x.count, 1, x.first, 0, this.nodeOf(x.part) | (x.index & 255) << 8 | x.part << 16 | (this.broken[x.part] ? BROKEN : 0)); } }
    this.inside(pass, lod, formats, o, v.kinds, false);
  }
  /** What comes to light where parts are missing. */
  private inside(pass: GPURenderPassEncoder | GPURenderBundleEncoder, lod: number, formats: GPUTextureFormat[], o: { depthOnly?: boolean; frontFace?: GPUFrontFace }, kinds: DrawKind[], free: boolean) {
    const u = this.under; if (!u || !kinds.includes('opaque')) return; let set = false; for (const x of u.draws) { const part = ID[(x.part ?? 'body') as keyof typeof ID] ?? 0; if ((x.lod ?? 0) !== lod || (free ? !part || !this.gone[part] || !this.poses.has(SITS_ON[part] ?? part) : part && this.gone[part]) || !free && !x.behind?.some(n => this.seen(ID[n as keyof typeof ID]) && (!this.seat || AHEAD.includes(n)))) continue; if (!set) { pass.setPipeline(this.car.pipe('opaque', formats, o)); pass.setBindGroup(2, u.set.group); pass.setVertexBuffer(0, u.bent); pass.setIndexBuffer(u.set.ib, 'uint32'); set = true; } pass.drawIndexed(x.count, 1, x.first, 0, this.nodeOf(part, true) | (free ? FREE : 0)); }
  }
  private seen(k: number) { return this.loose[k] === 1 || this.broken[k] === 1; }
  /** Parts that fly through the world or lie in it. */
  world(pass: GPURenderPassEncoder, frame: GPUBindGroup, offsets: number[], group: GPUBindGroup, lod: number, formats: GPUTextureFormat[], o: { depthOnly?: boolean; frontFace?: GPUFrontFace } = {}) {
    if (!this.on || !this.flying.length || !this.plain) return; pass.setBindGroup(0, frame, offsets); if (!o.depthOnly) this.shade.draw(pass, this.flying); pass.setBindGroup(1, group); pass.setBindGroup(2, this.plain); pass.setBindGroup(3, this.group); pass.setVertexBuffer(0, this.rest); pass.setVertexBuffer(1, this.bent); pass.setIndexBuffer(this.ib, 'uint32');
    for (const kind of (o.depthOnly ? ['opaque'] : ['opaque', 'lamp', 'mirror']) as DrawKind[]) { const pipe = this.pipe(kind, formats, o, true); if (!pipe) continue; let set = false; for (const x of this.pieces) { const k = SITS_ON[x.part] ?? x.part; if (x.lod !== lod || x.kind !== kind || x.tight || !this.gone[x.part] || !this.poses.has(k)) continue; if (!set) { pass.setPipeline(pipe); set = true; } pass.drawIndexed(x.count, 1, x.first, 0, SKIN + k | (x.index & 255) << 8 | x.part << 16 | FREE | (this.broken[x.part] ? BROKEN : 0)); } }
    const s = this.car.sets.get('exterior')!; let set = false; for (const k of FLAPS) if (this.gone[k] && this.poses.has(k)) { const n = this.car.node(FLAP_NODE[k])!; for (const x of n.meta.draws) if ((x.lod ?? 0) === lod) { if (!set) { pass.setPipeline(this.car.pipe('opaque', formats, o)); pass.setVertexBuffer(0, s.vb); pass.setIndexBuffer(s.ib, 'uint32'); set = true; } pass.drawIndexed(x.count, 1, x.first, 0, SKIN + k | FREE); } }
    this.inside(pass, lod, formats, o, ['opaque'], true);
  }
}
