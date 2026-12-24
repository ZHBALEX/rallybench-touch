/** The shade that lost parts throw on the ground: they hide a piece of the sky from it, the more the nearer they come. Every part counts as a few boxes; how much sky those hide is a closed form (wgsl/outside_light.wgsl, the same as for the car). Drawn as a small carpet over the finished ground, before the parts themselves. */
import type { Gpu } from '../core/gpu';
import { bufferOf, shader } from '../core/gpu';
import type { Mat4 } from '../core/math';
import { StageFloor } from '../damage/fall';
import { FIRST_LAMP } from '../damage/types';
import { Track } from '../world/track';
import { HDR, depthState, entry, layoutOf } from './layouts';
import { SHARED } from './shared';
import code from './wgsl/lying.wgsl?raw';

/** Boxes of a part at most and their length, m; squares of the carpet along one side; no shade is seen from a part that is higher than this, m. */
const SLICES = 7, LONG = .27, CELLS = 12, HIGH = 1.5, ROW = CELLS + 1, SLOT = 4 + SLICES * 8;
/** Boxes in car space: lower corner, upper corner. */
export type Boxes = [number[], number[]][];
/** A part cut across its longest side. points: places all over it, bent as they are. */
export function cut(points: readonly ArrayLike<number>[]): Boxes {
  const lo = [0, 1, 2].map(k => Math.min(...points.map(p => p[k]))), hi = [0, 1, 2].map(k => Math.max(...points.map(p => p[k]))), size = hi.map((x, k) => x - lo[k]), t = size.indexOf(Math.max(...size)), n = Math.min(SLICES, Math.max(1, Math.round(size[t] / LONG))), out: Boxes = [];
  for (let i = 0; i < n; i++) { const a = lo[t] + size[t] * i / n, b = lo[t] + size[t] * (i + 1) / n, near = points.filter(p => p[t] > a - .07 && p[t] < b + .07); if (near.length < 2) continue; const low = [0, 1, 2].map(k => Math.min(...near.map(p => p[k]))), high = [0, 1, 2].map(k => Math.max(...near.map(p => p[k]))); low[t] = a; high[t] = b; out.push([low, high]); } return out;
}

export class Lying {
  private pipe: GPURenderPipeline | null = null; private uniform: GPUBuffer; private vb: GPUBuffer; private ib: GPUBuffer; private group: GPUBindGroup; private layout: GPUBindGroupLayout; private carpet = new Float32Array(ROW * ROW * 3); private slot = new Float32Array(SLOT); private floors: StageFloor[] = []; private were: (Float64Array | undefined)[] = []; private boxes: (Boxes | undefined)[] = []; private seen = new Uint8Array(FIRST_LAMP);
  constructor(private gpu: Gpu) {
    const d = gpu.device, U = GPUBufferUsage, at: number[] = []; for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) { const a = y * ROW + x; at.push(a, a + 1, a + ROW, a + ROW, a + 1, a + ROW + 1); } this.ib = bufferOf(d, new Uint16Array(at), U.INDEX, 'shade of lost parts'); this.vb = d.createBuffer({ size: FIRST_LAMP * this.carpet.byteLength, usage: U.VERTEX | U.COPY_DST, label: 'shade of lost parts' }); this.uniform = d.createBuffer({ size: FIRST_LAMP * SLOT * 4, usage: U.UNIFORM | U.COPY_DST, label: 'shade of lost parts' });
    this.layout = layoutOf(gpu, 'shade of lost parts', [entry.uni(0, false, 3)]); this.group = d.createBindGroup({ layout: this.layout, label: 'shade of lost parts', entries: [{ binding: 0, resource: { buffer: this.uniform } }] });
  }
  async load(frame: GPUBindGroupLayout) {
    const d = this.gpu.device, module = shader(d, `${SHARED}\nconst SLICES = ${SLICES}; const PARTS = ${FIRST_LAMP}; const ROW = ${ROW}u;\n${code}`, 'shade of lost parts'); this.pipe = await d.createRenderPipelineAsync({
      label: 'shade of lost parts', layout: d.createPipelineLayout({ bindGroupLayouts: [frame, this.layout] }), vertex: { module, entryPoint: 'lying_vertex', buffers: [{ arrayStride: 12, attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }] }] },
      // only the colour gets darker: the alpha tells what moves with the car
      fragment: { module, entryPoint: 'lying_shade', targets: [{ format: HDR, blend: { color: { srcFactor: 'zero', dstFactor: 'src' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] }, primitive: { topology: 'triangle-list' }, depthStencil: depthState(false, 'greater-equal'),
    });
  }

  /** Part k is there now: m = car space at the moment of the loss → world. */
  place(k: number, m: Mat4, boxes: Boxes) {
    const T = Track.last, was = this.were[k] ??= new Float64Array(16); if (!T || !boxes.length || this.boxes[k] === boxes && was.every((x, i) => x === m[i])) return; was.set(m); this.boxes[k] = boxes; const s = this.slot, floor = this.floors[k] ??= new StageFloor(T); let low = 1e9, x = 0, y = 0, long = 0, dx = 1, dy = 0; s.fill(0);
    boxes.forEach(([lo, hi], i) => {
      // a turned box seen from above, as an upright one; no part fills its corners
      const half = [0, 1, 2].map(j => (hi[j] - lo[j]) / 2), mid = [0, 1, 2].map(j => (hi[j] + lo[j]) / 2), c = [0, 1, 2].map(j => m[j] * mid[0] + m[4 + j] * mid[1] + m[8 + j] * mid[2] + m[12 + j]); let most = 0, ux = 1, uy = 0; for (let j = 0; j < 3; j++) { const l = Math.hypot(m[j * 4], m[j * 4 + 1]); if (l * half[j] > most) { most = l * half[j]; ux = m[j * 4] / l; uy = m[j * 4 + 1] / l; } }
      let a = 0, b = 0, v = 0; for (let j = 0; j < 3; j++) { a = Math.hypot(a, half[j] * (m[j * 4] * ux + m[j * 4 + 1] * uy)); b = Math.hypot(b, half[j] * (m[j * 4 + 1] * ux - m[j * 4] * uy)); v += half[j] * Math.abs(m[j * 4 + 2]); } low = Math.min(low, c[2] - v); x += c[0] / boxes.length; y += c[1] / boxes.length; if (a > long) { long = a; dx = ux; dy = uy; }
      // no part is a box: it is round below and touches the ground only along a line
      s.set([c[0], c[1], c[2] - v + .3 * Math.min(a, b, 2 * v), c[2] + v, ux, uy, a, b], 4 + i * 8);
    });
    const n = boxes.length; if (n > 1) { const ex = s[4 + (n - 1) * 8] - s[4], ey = s[5 + (n - 1) * 8] - s[5], l = Math.hypot(ex, ey); if (l > .3) { dx = ex / l; dy = ey / l; } }
    floor.near(x, y); const up = low - floor.height(x, y); this.seen[k] = up < HIGH ? 1 : 0; if (!this.seen[k]) return; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (let i = 0; i < n; i++) { const o = 4 + i * 8, X = s[o] - x, Y = s[o + 1] - y, r = Math.abs(s[o + 4] * dx + s[o + 5] * dy), q = Math.abs(s[o + 5] * dx - s[o + 4] * dy), p = X * dx + Y * dy, e = Y * dx - X * dy, h = s[o + 6] * r + s[o + 7] * q, g = s[o + 6] * q + s[o + 7] * r; a0 = Math.min(a0, p - h); a1 = Math.max(a1, p + h); b0 = Math.min(b0, e - g); b1 = Math.max(b1, e + g); }
    const more = .35 + Math.min(.55, .5 * Math.max(up, 0) + .3 * long); a0 -= more; a1 += more; b0 -= more; b1 += more; s[0] = n; s[1] = 1 - Math.max(0, up) / HIGH; s[2] = more / (a1 - a0); s[3] = more / (b1 - b0);
    for (let j = 0, o = 0; j < ROW; j++) for (let i = 0; i < ROW; i++, o += 3) { const p = a0 + (a1 - a0) * i / CELLS, e = b0 + (b1 - b0) * j / CELLS, X = x + dx * p - dy * e, Y = y + dy * p + dx * e; this.carpet[o] = X; this.carpet[o + 1] = Y; this.carpet[o + 2] = floor.height(X, Y); }
    const q = this.gpu.queue; q.writeBuffer(this.uniform, k * SLOT * 4, s); q.writeBuffer(this.vb, k * this.carpet.byteLength, this.carpet);
  }
  /** Group 0 is set. */
  draw(pass: GPURenderPassEncoder, parts: readonly number[]) { if (!this.pipe) return; let set = false; for (const k of parts) if (this.seen[k]) { if (!set) { pass.setPipeline(this.pipe); pass.setBindGroup(1, this.group); pass.setVertexBuffer(0, this.vb); pass.setIndexBuffer(this.ib, 'uint16'); set = true; } pass.drawIndexed(CELLS * CELLS * 6, 1, 0, k * ROW * ROW, k); } }
}
