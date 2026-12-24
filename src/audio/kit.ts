/** What pipeline/audio/bake.py has prepared (audio.pack), unpacked for the synthesiser: responses of pipes and rooms, short sounds, spectra of noises, balance of the film. */
import type { Clips } from './clips.ts';
import { clamp, LOOP, noiseLoop, patterLoop, Rand, Tape } from './dsp.ts';

export interface SoundMeta {
  gains: Record<string, number>; colours: Record<string, number>; colourHz: [number, number]; kernels: Record<string, { scale: number; count: number; length: number }>;
  wood: { scale: number }[]; openStep: number; shake: { f: number[]; tau: number[]; a: number[] }; sampleRate: number;
}
export type SoundArrays = Record<string, { shape: number[]; data: Float32Array | Int16Array | Uint8Array }>;
export interface SoundData { meta: SoundMeta; arrays: SoundArrays; /** the recordings of crashes, if they are there already */ clips?: Clips }

export class Kit {
  readonly meta: SoundMeta; /** factors of the film's mix */ readonly g: Record<string, number>; private arrays: SoundArrays; private loops = new Map<string, Float32Array>(); private rand = new Rand(11);
  constructor(d: SoundData) { this.meta = d.meta; this.g = d.meta.gains; this.arrays = d.arrays; }
  private array(name: string) { const a = this.arrays[name]; if (!a) throw new Error('audio.pack has no ' + name); return a; }

  /** Impulse response, one array per channel (or per exhaust runner). */
  ir(name: string, scale = 1): Float32Array[] { const { data, shape } = this.array(name), n = shape[1], out: Float32Array[] = []; for (let c = 0; c < shape[0]; c++) { const h = new Float32Array(n); for (let i = 0; i < n; i++) h[i] = data[c * n + i] * scale; out.push(h); } return out; }
  /** Echo of the wood: 0 dense, 1 open. */
  wood(i: number) { return this.ir('wood' + i, this.meta.wood[i].scale / 32767); }

  /** Endless noise with one of the spectra. */
  loop(name: string): Float32Array {
    let y = this.loops.get(name); if (y) return y; const i = this.meta.colours[name]; if (i === undefined) throw new Error('no noise ' + name); const { data, shape } = this.array('colours'), n = shape[1], [a, b] = this.meta.colourHz;
    y = noiseLoop((data as Float32Array).subarray(i * n, (i + 1) * n), a, b, this.rand); this.loops.set(name, y); return y;
  }
  /** Reading head in such a noise. Heads of one noise that must not sound alike start far from each other. */
  tape(name: string, start = 0) { return new Tape(this.loop(name), Math.round(start * LOOP)); }
  /** Plain noise of variance 1. */
  white() { let y = this.loops.get('white'); if (!y) { y = new Float32Array(LOOP); for (let i = 0; i < LOOP; i++) y[i] = this.rand.normal(); this.loops.set('white', y); } return new Tape(y); }
  /** Rain of tiny hits, `rate` per second, as a loop. */
  patter(name: string, rate: number, sigma: number) { const k = this.meta.kernels[name]; return patterLoop({ data: this.array('k_' + name).data as Int16Array, count: k.count, scale: k.scale }, rate, sigma, this.rand); }
  /** Value of a spectrum at one frequency. */
  curve(name: string, hz: number) { const { data, shape } = this.array('colours'), n = shape[1], [a, b] = this.meta.colourHz, q = clamp(Math.log(hz / a) / Math.log(b / a) * (n - 1), 0, n - 1.001), i = q | 0, o = this.meta.colours[name] * n + i; return data[o] + (data[o + 1] - data[o]) * (q - i); }
  /** Short sounds for the sampler. */
  sounds() { const out: Record<string, { data: Int16Array; count: number; scale: number }> = {}; for (const k in this.meta.kernels) { const q = this.meta.kernels[k]; out[k] = { data: this.array('k_' + k).data as Int16Array, count: q.count, scale: q.scale }; } return out; }
}
