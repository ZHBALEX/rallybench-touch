/** The car of the best run, drawn as a car one can look through. Which run and where it is: src/game/tape.ts. See docs/outside.md. */
import { shader } from '../core/gpu';
import type { Loader } from '../core/loader';
import { mat4, type Mat4 } from '../core/math';
import type { CarSet } from './car';
import { HDR, depthState, entry, layoutOf } from './layouts';
import type { FrameInput, WorldPart, WorldView } from './parts';
import type { Renderer } from './renderer';
import { SHARED } from './shared';
import code from './wgsl/ghost.wgsl?raw';

/** Alpha of its pixels in the picture of the world: between the parts of the own car (up to .5) and the world (1), see wgsl/taa.wgsl. */
const TAG = .875;
/** Fainter than this it is more background than car: its pixels then keep the movement of the world. */
const FAINT = .4;
/** Farther away than this it is not drawn, m; ball around the car, m; numbers of a part. */
const FAR = 300, RADIUS = 2.4, PART = 20;
/** Place of the planes around the view in ViewData.f. */
const PLANES_AT = 92;

interface Run { first: number; count: number; id: number }
/** What moves of a part: number of the wheel that it steers with or −1, does it roll, is it a flap behind a wheel. */
interface Joint { wheel: number; rolls: boolean; flap: boolean }
const WHEELS = ['fl', 'fr', 'rl', 'rr'], jointOf = (name: string): Joint => { const [what, where] = name.split('_'); return { wheel: what === 'wheel' || what === 'hub' ? WHEELS.indexOf(where) : -1, rolls: what === 'wheel', flap: what === 'flap' }; };

export class Ghost implements WorldPart {
  readonly name = 'ghost'; private set: CarSet | null = null; private runs: Run[] = []; private joints: Joint[] = []; private uniform!: GPUBuffer; private buffer!: GPUBuffer; private group!: GPUBindGroup; private tagPipe!: GPURenderPipeline; private lightPipe!: GPURenderPipeline;
  private data = new Float32Array(20); private parts!: Float32Array; private turn: Mat4 = mat4.create(); private spin: Mat4 = mat4.create(); private show = 0;

  constructor(private R: Renderer) {}

  async load(_: Loader) {
    const set = this.R.car.car.sets.get('exterior'), d = this.R.gpu.device, U = GPUBufferUsage; if (!set) return; const nodes = set.nodes; this.parts = new Float32Array(nodes.length * PART); this.joints = nodes.map(n => jointOf(n.meta.name));
    // the coarse car, neighbours in the list of triangles as one draw; stickers lie on the panes and would only fight with them
    nodes.forEach((n, k) => { for (const x of n.meta.draws) { if (x.lod !== 1 || x.name?.startsWith('stickers')) continue; const id = k + (x.kind === 'glass' ? 256 : 0), last = this.runs[this.runs.length - 1]; if (last && last.id === id && last.first + last.count === x.first) last.count += x.count; else this.runs.push({ first: x.first, count: x.count, id }); } });
    this.uniform = d.createBuffer({ size: this.data.byteLength, usage: U.UNIFORM | U.COPY_DST, label: 'ghost' }); this.buffer = d.createBuffer({ size: this.parts.byteLength, usage: U.STORAGE | U.COPY_DST, label: 'ghost, parts' });
    const layout = layoutOf(this.R.gpu, 'ghost', [entry.uni(0, false, 3), entry.sto(1, 1)]), module = shader(d, SHARED + '\n' + code, 'ghost'); this.group = d.createBindGroup({ layout, label: 'ghost', entries: [this.uniform, this.buffer].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const pipe = (entryPoint: string, target: GPUColorTargetState, depthStencil: GPUDepthStencilState) => d.createRenderPipelineAsync({ label: entryPoint, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, layout, this.R.car.car.setLayout] }), fragment: { module, entryPoint, targets: [target] }, primitive: { topology: 'triangle-list', cullMode: 'back' }, depthStencil,
      vertex: { module, entryPoint: 'ghost_vertex', buffers: [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'unorm16x4' }, { shaderLocation: 1, offset: 8, format: 'snorm16x2' }, { shaderLocation: 3, offset: 16, format: 'unorm16x2' }] }] } });
    [this.tagPipe, this.lightPipe] = await Promise.all([pipe('ghost_tag', { format: HDR, writeMask: 8 }, depthState()), pipe('ghost_light', { format: HDR, writeMask: 7, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }, depthState(false, 'equal'))]); this.set = set;
  }

  prepare(i: FrameInput) {
    const g = i.ghost, set = this.set; this.show = 0; if (!g || !set || g.show < .02) return; this.show = g.show; const u = this.data, f = this.parts, s = g.state, q = this.R.gpu.queue; u.set(g.car); u[16] = s.s; u[17] = s.d; u[18] = g.show; u[19] = g.show > FAINT ? TAG : 1;
    for (let k = 0; k < set.nodes.length; k++) {
      const n = set.nodes[k].meta, p = n.pivot, m = this.turn, o = k * PART, { wheel, rolls, flap } = this.joints[k]; mat4.translation(m, 0, 0, 0);
      // wheels steer and roll, the flaps behind them hang in the wind; all axes are those of the car
      if (wheel >= 0) { mat4.axisAngle(m, 0, 0, 1, -s.wheels[wheel].steer); if (rolls) mat4.mul(m, m, mat4.axisAngle(this.spin, 1, 0, 0, -s.wheels[wheel].spin)); } else if (flap) mat4.axisAngle(m, 1, 0, 0, -Math.min(.55, (s.speed / 30) ** 2 * .42));
      for (let a = 0; a < 3; a++) { f[o + a] = n.lo[a]; f[o + 4 + a] = n.size[a]; const r = o + 8 + a * 4; f[r] = m[a]; f[r + 1] = m[4 + a]; f[r + 2] = m[8 + a]; f[r + 3] = p ? p[a] - m[a] * p[0] - m[4 + a] * p[1] - m[8 + a] * p[2] : 0; }
    }
    q.writeBuffer(this.uniform, 0, u); q.writeBuffer(this.buffer, 0, f);
  }

  draw() { /* one can look through it: it comes after everything else */ }
  /** Loaded last, so its turn comes before that of the panes of the own car. */
  late(pass: GPURenderPassEncoder, v: WorldView) {
    const set = this.set; if (this.show <= 0 || !set || v.target !== 'main') return; const f = v.data.f, c = v.data.pos, x = this.data[12] - c[0], y = this.data[13] - c[1], z = this.data[14] + .8 - c[2]; if (x * x + y * y + z * z > FAR * FAR) return;
    for (let o = PLANES_AT; o < PLANES_AT + 20; o += 4) if (f[o] * x + f[o + 1] * y + f[o + 2] * z + f[o + 3] < -RADIUS) return;
    pass.setBindGroup(1, this.group); pass.setBindGroup(2, set.group); pass.setVertexBuffer(0, set.vb); pass.setIndexBuffer(set.ib, 'uint32');
    for (let k = 0; k < 2; k++) { pass.setPipeline(k ? this.lightPipe : this.tagPipe); for (const r of this.runs) pass.drawIndexed(r.count, 1, r.first, 0, r.id); }
  }
}
