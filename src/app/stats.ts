/** Numbers about the pictures: for the small overlay (?stats=1), for tools/bench.mjs and for tests (window.__stats, window.__frames, window.__dump). */
import type { Renderer } from '../render/renderer';
import type { Pace } from './pace';

const KEEP = 36000;

export class Stats {
  /** one line per picture: time since the last one, time of the processor, time of the graphics card (mean), scale, place on the stage */
  readonly real = new Float32Array(KEEP); readonly cpu = new Float32Array(KEEP); readonly gpu = new Float32Array(KEEP); readonly scale = new Float32Array(KEEP); readonly place = new Float32Array(KEEP); n = 0;
  private el: HTMLElement | null = null; private next = 0; private sorted = new Float32Array(240);
  constructor(private R: Renderer, private pace: Pace) {}

  add(real: number, cpu: number, gpu: number, s: number) { const i = this.n++ % KEEP; this.real[i] = real; this.cpu[i] = cpu; this.gpu[i] = gpu; this.scale[i] = this.pace.scale; this.place[i] = s; }

  /** the last pictures, newest last */
  get last() { const n = Math.min(this.n, KEEP), k = (a: Float32Array) => { const o = new Array(n); for (let i = 0; i < n; i++) o[i] = +a[(this.n - n + i) % KEEP].toFixed(2); return o; }; return { real: k(this.real), cpu: k(this.cpu), gpu: k(this.gpu), scale: k(this.scale), place: k(this.place) }; }
  get summary() {
    const R = this.R, P = this.pace, n = Math.min(this.n, 600); let sum = 0, cpu = 0, worst = 0; for (let k = 0; k < n; k++) { const i = (this.n - 1 - k) % KEEP; sum += this.real[i]; cpu += this.cpu[i]; worst = Math.max(worst, this.real[i]); }
    return { name: R.gpu.name, ms: { ...R.timer.ms }, textures: R.textures.bytes / 1e6, frames: this.n, fps: n ? 1000 * n / sum : 0, cpu: n ? cpu / n : 0, worst, scale: P.scale, size: P.size, cost: P.cost, load: P.load, history: P.history, every: P.every, period: P.period, changes: P.changes, note: P.note, width: R.opt.width, height: R.opt.height, inner: [R.rw, R.rh] };
  }

  /** The overlay, twice a second. */
  show(now: number, more = '') {
    if (now < this.next) return; this.next = now + 500; if (!this.el) { this.el = document.createElement('pre'); this.el.style.cssText = 'position:fixed;left:0;bottom:0;margin:0;padding:.6em .9em;z-index:30;pointer-events:none;font:11px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#cfe;background:rgba(0,0,0,.55);white-space:pre'; document.body.append(this.el); }
    const m = this.R.timer.ms, n = Math.min(this.n, 240), a = this.sorted.subarray(0, n); for (let k = 0; k < n; k++) a[k] = this.real[(this.n - 1 - k) % KEEP]; a.sort(); let sum = 0, cpu = 0; for (let k = 0; k < n; k++) { sum += a[k]; cpu += this.cpu[(this.n - 1 - k) % KEEP]; } const P = this.pace, o = this.R.opt;
    const rows = Object.keys(m).filter(k => k !== '(gpu)' && m[k] >= .01).sort((p, q) => m[q] - m[p]).map(k => `${k.padEnd(16)}${m[k].toFixed(2).padStart(7)}`);
    this.el.textContent = [`${(1000 * n / sum).toFixed(1)} fps   99 % ${a[Math.min(n - 1, Math.floor(n * .99))]?.toFixed(1)} ms   worst ${a[n - 1]?.toFixed(1)} ms`, `gpu ${(m['(gpu)'] ?? 0).toFixed(2)} ms   cpu ${(cpu / n).toFixed(2)} ms   target ${P.target.toFixed(1)} ms`, `${o.width} x ${o.height}   world ${this.R.rw} x ${this.R.rh}   scale ${P.size.toFixed(2)} · ${P.scale.toFixed(2)}   ${P.note}`, `cost ${P.cost ? `${P.cost.fixed.toFixed(1)} + ${P.cost.output.toFixed(1)} + ${P.cost.world.toFixed(1)}` : '?'} ms   load ${P.load.toFixed(2)}   every ${P.every}`, more, '', ...rows].join('\n');
  }

  /** Half floats of the last picture before lens and film ('frame') or of the world without the cabin ('world'), base64, rows from the top, RGBA. */
  async dump(which = 'frame'): Promise<{ w: number; h: number; data: string }> {
    const { w, h, data } = await this.R.read(which === 'world' ? this.R.t.world : this.R.hdr), b = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); let s = ''; const step = 0x6000, out: string[] = []; for (let i = 0; i < b.length; i += step) { s = String.fromCharCode.apply(null, b.subarray(i, i + step) as unknown as number[]); out.push(btoa(s)); } return { w, h, data: out.join('') };
  }
}
