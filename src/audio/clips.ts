/** Recorded sounds: crash.pack (made by pipeline/audio/clips.py) and the player for them. */
import { parsePack } from '../core/pack.ts';
import { clamp, FRAME, Rand } from './dsp.ts';

/** All sounds one behind the other; name → [first sample, number of samples] of every version. */
export interface Clips { data: Int16Array; at: Record<string, [number, number][]> }

/** bytes = content of crash.pack, decode = Opus file → samples at 48 kHz. A decoder may put silence in front: the click at the start tells how much. */
export async function unpackClips(bytes: Uint8Array, decode: (ogg: Uint8Array) => Promise<Float32Array> | Float32Array): Promise<Clips> {
  const p = parsePack<{ mark: number; at: Clips['at'] }>(bytes, 'crash.pack'), x = await decode(await p.get('ogg') as Uint8Array), { mark, at } = p.meta; let top = 0, off = 0; for (let i = 0; i < 3 * mark; i++) if (Math.abs(x[i]) > top) { top = Math.abs(x[i]); off = i - mark; }
  const data = new Int16Array(x.length - off); for (let i = Math.max(0, -off); i < data.length; i++) data[i] = clamp(x[i + off], -1, 1) * 32767; return { data, at };
}

const VOICES = 48, LOUD = 1 / 32767;
interface Voice { id: number; p: number; from: number; n: number; step: number; g: number; to: number; k: number; late: number; a: number; ga: number; b: number; gb: number; /** 1 = as recorded, less = duller */ open: number; y: number }
/** A loop on its way: place and gain now. */
export interface Round { name: string; p: number; g: number; y: number }

/** Plays the versions of a sound in turn, never the same one twice, into the buses. Allocates nothing while it plays. */
export class Player {
  /** sounds that had to end for a new one (tests) */ dropped = 0; active = 0; private last: Record<string, number> = {}; private data: Int16Array = new Int16Array(4); private at: Clips['at'] = {}; private V: Voice[] = Array.from({ length: VOICES }, () => ({ id: 0, p: 0, from: 0, n: 0, step: 1, g: 0, to: 0, k: 0, late: 0, a: 0, ga: 0, b: 0, gb: 0, open: 1, y: 0 })); private next = 1; private bus: Float32Array[]; private r: Rand;
  constructor(bus: Float32Array[], r: Rand) { this.bus = bus; this.r = r; }
  give(c: Clips) { this.data = c.data; this.at = c.at; for (const k in c.at) this.last[k] = -1; }
  has(name: string) { return this.at[name] !== undefined; }
  clear() { this.active = 0; }
  /** Starts a sound `late` samples after the start of the frame, `step` = 1 as recorded, more = higher and shorter, into bus a (and b). Returns its number for `turn`. */
  play(name: string, g: number, late: number, step: number, a: number, ga = 1, b = a, gb = 0, open = 1): number {
    const all = this.at[name]; if (!all || g < 1e-3) return 0; let i = this.r.int(all.length > 1 && this.last[name] >= 0 ? all.length - 1 : all.length); if (all.length > 1 && this.last[name] >= 0 && i >= this.last[name]) i++; this.last[name] = i;
    const V = this.V; let v = this.active; if (v < VOICES) this.active++; else { this.dropped++; v = 0; for (let k = 1; k < VOICES; k++) if ((V[k].n - V[k].p) * V[k].g < (V[v].n - V[v].p) * V[v].g) v = k; }
    const q = V[v]; q.id = this.next++; q.p = 0; [q.from, q.n] = all[i]; q.step = step; q.g = q.to = g; q.k = 0; q.late = Math.max(0, Math.round(late)); q.a = a; q.ga = ga; q.b = b; q.gb = gb; q.open = open; q.y = 0; return q.id;
  }
  /** A sound that is still heard gets another loudness, 0 = it ends; nearly there after `sec` seconds. */
  turn(id: number, g: number, sec: number) { for (let v = 0; v < this.active; v++) { const q = this.V[v]; if (q.id === id) { q.to = g; q.k = 1 - Math.exp(-3 / (sec * 48000)); } } }
  /** One frame of everything that sounds. */
  run() {
    const V = this.V, D = this.data; let v = 0;
    while (v < this.active) {
      const q = V[v]; if (q.late >= FRAME) { q.late -= FRAME; v++; continue; }
      const A = this.bus[q.a], B = this.bus[q.b], { from, step, to, k, open } = q, ga = q.ga * LOUD, gb = q.gb * LOUD, last = q.n - 3; let { p, g, y } = q, i = q.late;
      for (; i < FRAME && p < last; i++) { const j = p | 0, f = p - j, o = from + j, a = D[o - 1], b = D[o], c = D[o + 1], e = D[o + 2]; y += (b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a))) - y) * open; g += (to - g) * k; const z = y * g; A[i] += z * ga; B[i] += z * gb; p += step; }
      q.p = p; q.g = g; q.y = y; q.late = 0; if (p >= last || (to === 0 && g < 1e-4)) { const l = --this.active; V[v] = V[l]; V[l] = q; } else v++;
    }
  }
  /** One frame of a loop; the gain slides there. Returns whether it is heard. */
  round(q: Round, g: number, step: number, a: number, ga = 1, b = a, gb = 0, open = 1): boolean {
    if (g < 1e-4 && q.g < 1e-4) { q.g = 0; return false; } const all = this.at[q.name]; if (!all) return false; const [from, n] = all[0], D = this.data, A = this.bus[a], B = this.bus[b], d = (g - q.g) * .2 / FRAME; let { p, y } = q, h = q.g; if (h === 0) p = this.r.next() * n;
    for (let i = 0; i < FRAME; i++) { const j = p | 0, f = p - j, x = D[from + j], z = D[from + (j + 1 < n ? j + 1 : 0)]; y += (x + (z - x) * f - y) * open; h += d; const w = y * h * LOUD; A[i] += w * ga; B[i] += w * gb; p += step; if (p >= n) p -= n; } q.p = p; q.y = y; q.g = h; return true;
  }
}
