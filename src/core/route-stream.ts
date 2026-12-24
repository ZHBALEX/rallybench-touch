import { unpackRoute, type RouteData } from './route-decode.ts';

type Layer = 'forest' | 'ground';
type Dispose = () => void;
type Write = (buffer: GPUBuffer, data: Uint8Array, start?: number) => Promise<void>;
type Install = (index: number, data: RouteData, upload: Write) => Dispose | Promise<Dispose>;
const WIDTH = 160, LAST = 9, CAPACITY = 7;
export const routeFile = (layer: Layer, index: number) => `stage/stream/${layer}-${index}.pack`;
export const distanceToPage = (s: number, i: number) =>
  Math.max(0, i ? i * WIDTH - s : 0, i === LAST ? 0 : s - (i + 1) * WIDTH);

/** The track coordinate runs from 10 to 1500 m. Keep both directions
 * covered for rear views and hairpins. At racing speeds read up to six
 * seconds beyond the draw radius. Reversal flips the longer side. */
export function routeWindow(position: number, speed: number, direction: number) {
  const s = Math.min(1604, Math.max(0, position));
  const ahead = Math.min(585, 290 + Math.abs(speed) * 6);
  const lo = s - (direction < 0 ? ahead : 275);
  const hi = s + (direction < 0 ? 275 : ahead);
  const pages: number[] = [];
  for (let i = Math.max(0, Math.floor(lo / WIDTH)); i <= Math.min(LAST, Math.floor(hi / WIDTH)); i++) pages.push(i);
  const priority = (i: number) => {
    const distance = distanceToPage(s, i);
    return (i * WIDTH + WIDTH / 2 - s) * direction < 0 ? distance * 1.45 : distance;
  };
  return pages.sort((a, b) => priority(a) - priority(b));
}

type Pending = { finish: (result?: RouteData) => void; timer: ReturnType<typeof setTimeout> };
class Decoder {
  private worker?: Worker;
  private seq = 0;
  private disabled = false;
  private waiting = new Map<number, Pending>();
  dispose() {
    this.disabled = true;
    this.worker?.terminate();
    this.worker = undefined;
    for (const { finish, timer } of this.waiting.values()) { clearTimeout(timer); finish(); }
    this.waiting.clear();
  }
  async read(bytes: Uint8Array): Promise<RouteData> {
    if (typeof Worker === 'undefined' || this.disabled) return unpackRoute(bytes);
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('./route-worker.ts', import.meta.url), { type: 'module' });
        this.worker.onerror = e => { e.preventDefault(); this.dispose(); };
        this.worker.onmessage = ({ data }) => {
          const pending = this.waiting.get(data.id);
          if (!pending) return;
          this.waiting.delete(data.id);
          clearTimeout(pending.timer);
          pending.finish(data.payload);
        };
      } catch { this.dispose(); return unpackRoute(bytes); }
    }
    // Keep the small compressed input until the worker responds. Safari in a
    // restrictive context can refuse a module worker after construction.
    const result = await new Promise<RouteData | undefined>(finish => {
      const id = ++this.seq;
      this.waiting.set(id, { finish, timer: setTimeout(() => this.dispose(), 8000) });
      try { this.worker!.postMessage({ id, bytes }); } catch { this.dispose(); }
    });
    return result ?? unpackRoute(bytes);
  }
}

/** Ownership boundary: the renderer publishes a complete page and returns
 * only a release function. Neither download nor decode waits in the draw loop. */
export class RouteStream {
  private layers = new Map<Layer, Install>();
  private resident = new Map<number, Dispose[]>();
  private wanted: number[];
  private retryAt = new Map<number, number>();
  private decoder = new Decoder();
  private loading = false;
  private stopped = false;
  private s: number;
  private anchor: number;
  private direction = 1;
  private nextCheck = 0;
  private queue?: GPUQueue;
  private read: (path: string) => Promise<Uint8Array>;
  private failures = 0;
  private released = 0;
  private loaded = 0;
  private lastLoad = 0;
  private active = -1;
  started = false;
  constructor(read: (path: string) => Promise<Uint8Array>, start = 0) {
    this.read = read;
    this.s = this.anchor = start;
    this.wanted = routeWindow(start, 0, 1);
  }
  get initial() { return this.wanted; }
  get stats() {
    return { position: this.s, direction: this.direction, wanted: this.wanted.slice(), active: this.active,
      pages: [...this.resident.keys()].sort(), layers: [...this.layers.keys()], loaded: this.loaded,
      released: this.released, failures: this.failures, lastLoad: this.lastLoad };
  }
  distanceTo(i: number) { return distanceToPage(this.s, i); }
  register(name: Layer, install: Install) { this.layers.set(name, install); }
  async prime(queue: GPUQueue) {
    this.queue = queue;
    if (this.layers.size) for (const i of this.wanted) await this.load(i);
    this.started = true;
  }
  update(s: number, speed: number, now: number) {
    if (this.stopped || !this.started || !this.layers.size || !Number.isFinite(s)) return;
    const jump = Math.abs(s - this.s) > 65;
    this.s = s;
    if (now < this.nextCheck && !jump) return;
    this.nextCheck = now + 90;
    if (jump) this.direction = 1;
    else if (Math.abs(s - this.anchor) >= 1.5) this.direction = s < this.anchor ? -1 : 1;
    if (jump || Math.abs(s - this.anchor) >= 1.5) this.anchor = s;
    this.wanted = routeWindow(s, speed, this.direction);
    // A short buffer behind the cutoff prevents reloading on every correction.
    for (const i of this.resident.keys()) {
      if (!this.wanted.includes(i) && this.distanceTo(i) > 335) this.drop(i);
    }
    this.pump();
  }
  private pump() {
    if (this.stopped || this.loading) return;
    const i = this.wanted.find(i => !this.resident.has(i) && (this.retryAt.get(i) ?? 0) <= performance.now());
    if (i === undefined) return;
    this.loading = true;
    this.load(i).finally(() => { this.loading = false; this.pump(); });
  }
  private drop(i: number) {
    const handles = this.resident.get(i);
    if (!handles) return;
    this.resident.delete(i);
    for (const release of handles) release();
    this.released++;
  }
  private async load(index: number) {
    this.active = index;
    const t = performance.now(), handles: Dispose[] = [];
    const stale = () => this.stopped || !this.wanted.includes(index);
    const upload: Write = async (buffer, data, start = 0) => {
      const step = this.started ? 1024 * 1024 : Math.max(4, data.byteLength);
      for (let offset = 0; offset < data.byteLength; offset += step) {
        if (this.started && typeof requestAnimationFrame !== 'undefined')
          await new Promise(resolve => requestAnimationFrame(resolve));
        if (stale()) throw new Error('Route changed');
        this.queue!.writeBuffer(buffer, start + offset, data.buffer as ArrayBuffer, data.byteOffset + offset, Math.min(step, data.byteLength - offset));
      }
    };
    try {
      const layers = Array.from(this.layers);
      const payloads = await Promise.all(layers.map(async ([layer]) => {
        const bytes = await this.read(routeFile(layer, index));
        return stale() ? null : this.decoder.read(bytes);
      }));
      if (stale()) return;
      if (this.resident.size >= CAPACITY) {
        const victim = [...this.resident.keys()].filter(i => !this.wanted.includes(i))
          .sort((a, b) => this.distanceTo(b) - this.distanceTo(a))[0];
        if (victim === undefined) throw Error('Route storage exhausted');
        this.drop(victim);
      }
      for (let k = 0; k < layers.length; k++) {
        if (stale() || !payloads[k]) return;
        handles.push(await layers[k][1](index, payloads[k]!, upload));
      }
      if (stale()) return;
      this.resident.set(index, handles.splice(0));
      this.retryAt.delete(index);
      this.loaded++;
      this.lastLoad = Math.round(performance.now() - t);
    } catch (error) {
      if (!stale()) {
        this.failures++;
        this.retryAt.set(index, performance.now() + 2400);
        console.warn('Route detail unavailable, keeping base layer', index, error);
      }
    } finally {
      this.active = -1;
      for (const release of handles) release();
    }
  }
  dispose() {
    this.stopped = true;
    for (const i of this.resident.keys()) this.drop(i);
    this.decoder.dispose();
    this.layers.clear();
  }
}
