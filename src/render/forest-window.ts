/** Slots are recycled in one GPU arena. The indirect draw bundles stay
 * valid across page changes; no pipeline, bind group or bundle creation
 * is needed while driving. Only the tiny 10 m cell bounds stay on CPU. */
import type { RouteStream } from '../core/route-stream.ts';

export interface ForestClass {
  name: string; maxDist: number; since?: number;
  cells: { first: number; count: number; x: number; y: number; r: number }[];
}
export interface ForestLayout {
  near: number[]; group: number[]; total: number;
  span: number; before: number; after: number;
}

const SLOTS = 7;
const INST = 20, SD = 4;

export function forestCells(fields: ForestClass[], data: Uint8Array, main: number, at: number, extension = 0, since = 0) {
  const a = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
  const groups: ForestClass[] = [];
  let prior = -1;
  for (let i = 0; i < a.length; i += 6) {
    const type = a[i], start = a[i+1];
    if (type !== prior || start === main) {
      const { name, maxDist } = fields[type];
      groups.push({ name, maxDist, cells: [], since });
      prior = type;
    }
    groups[groups.length-1].cells.push({
      first: start < main ? at + start : extension + start - main,
      count: a[i+2], x: a[i+3], y: a[i+4], r: a[i+5],
    });
  }
  return groups;
}

export class ForestWindow {
  readonly inst: GPUBuffer;
  readonly sd: GPUBuffer;
  readonly classes: ForestClass[];
  private readonly available = Array.from({length: SLOTS}, (_, i) => i);
  private readonly slots = new Map<number, ForestClass[]>();

  constructor(route: RouteStream, device: GPUDevice, info: ForestLayout, fields: ForestClass[],
    base: { inst: Uint8Array; sd: Uint8Array; cells: Uint8Array }, compact: boolean) {
    const n = base.sd.length / SD;
    // Reserve the mirrored approach and runout separately. A normal slot
    // therefore needs only 160 m of placements, even at the finish.
    const approach = n + SLOTS * info.span;
    const capacity = approach + info.before + info.after;
    const buffer = (size: number, label: string) => device.createBuffer({
      size, label, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.inst = buffer(capacity * INST, 'forest placements');
    this.sd = buffer(capacity * SD, 'forest lighting coordinates');
    device.queue.writeBuffer(this.inst, 0, base.inst as BufferSource);
    device.queue.writeBuffer(this.sd, 0, base.sd as BufferSource);
    const permanent = forestCells(fields, base.cells, n, 0);
    this.classes = permanent.slice();

    route.register('forest', async (index, { arrays: {inst, sd, cells}, meta }, upload) => {
      const main: number = meta.main, extra = sd.length / SD - main;
      if (meta.id !== index || !Number.isInteger(main) || main < 0 || main > info.span ||
          inst.length !== (main + extra) * INST || extra !== (index === 0 ? info.before : index === 9 ? info.after : 0))
        throw Error('Mismatched forest page');
      const slot = this.available.pop();
      if (slot === undefined) throw Error('No spare forest slot');
      const start = n + slot * info.span;
      const end = approach + (index === 0 ? 0 : info.before);
      try {
        await upload(this.inst, inst.subarray(0, main * INST), start * INST);
        await upload(this.sd, sd.subarray(0, main * SD), start * SD);
        if (extra) {
          await upload(this.inst, inst.subarray(main * INST), end * INST);
          await upload(this.sd, sd.subarray(main * SD), end * SD);
        }
        // Only publish when both GPU arrays are ready. A jump or a very late
        // connection can put this page inside the current view. Dither just
        // the new ground cover in that case, leaving all trees untouched.
        const late = route.started && route.distanceTo(index) < (compact ? 140 : 240);
        this.slots.set(slot, forestCells(fields, cells, main, start, end, late ? performance.now() : 0));
        this.update(permanent);
        return this.disposer(slot, permanent);
      } catch (err) {
        this.available.push(slot);
        throw err;
      }
    });
  }

  private update(permanent: ForestClass[]) {
    this.classes.length = permanent.length;
    for (const groups of this.slots.values()) this.classes.push(...groups);
  }

  private disposer(slot: number, permanent: ForestClass[]) {
    return () => {
      if (!this.slots.delete(slot)) return;
      this.available.push(slot);
      this.update(permanent);
    };
  }
}
