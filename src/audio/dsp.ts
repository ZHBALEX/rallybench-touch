/** Signal kit of the live sound: random numbers, tables, filters, Fourier transform, convolution, loops of noise, slow random curves, short sounds, compressor, limiter.
 *  Everything allocates in the constructor only; the process functions run on the audio thread, one block of BLOCK samples at a time. */

import { Heap } from './simd.ts';

export const SR = 48000;
/** Samples per block. The size of a render quantum of Web Audio. */
export const BLOCK = 128;
/** Two blocks make one block of the convolutions. */
export const FRAME = 2 * BLOCK;

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const clip01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Smooth step from a to b. */
export const sst = (a: number, b: number, x: number) => { const t = clip01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const db = (q: number) => Math.pow(10, q / 20);

// ---------------------------------------------------------------- random numbers
const QUANT = new Float32Array(4097);
{ // quantiles of the normal distribution (Acklam's approximation is not needed: integrate the density once)
  let x = -5, p = 2.866515719235e-7; const dx = 1e-4, n = 4096; let k = 1; QUANT[0] = -4.1;
  while (k < n && x < 5) { p += Math.exp(-.5 * (x + dx / 2) ** 2) / 2.5066282746310002 * dx; x += dx; while (k < n && p >= k / n) QUANT[k++] = x; } QUANT[n] = 4.1;
}

/** Small fast generator (xorshift). One per sound source, so that a render can be repeated exactly. */
export class Rand {
  private s = new Uint32Array(1);
  constructor(seed: number) { this.s[0] = Math.imul(seed + 1, 0x9e3779b1) || 1; for (let i = 0; i < 8; i++) this.u32(); }
  u32() { let x = this.s[0]; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.s[0] = x; return x >>> 0; }
  /** 0 … 1 */
  next() { return this.u32() * 2.3283064365386963e-10; }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(n: number) { return (this.next() * n) | 0; }
  /** Normal distribution, variance 1. */
  normal() { const q = this.next() * 4096, i = q | 0; return QUANT[i] + (QUANT[i + 1] - QUANT[i]) * (q - i); }
  lognormal(mean: number, sigma: number) { return Math.exp(mean + sigma * this.normal()); }
  poisson(m: number) { if (m <= 0) return 0; if (m > 24) return Math.max(0, Math.round(m + Math.sqrt(m) * this.normal())); const l = Math.exp(-m); let k = 0, p = this.next(); while (p > l) { k++; p *= this.next(); } return k; }
}

// ---------------------------------------------------------------- tables for functions that are needed for every sample
const SIN_N = 4096;
/** One period of a sine, one more point at the end. */
export const SIN = new Float32Array(SIN_N + 1); for (let i = 0; i <= SIN_N; i++) SIN[i] = Math.sin(2 * Math.PI * i / SIN_N);
/** Sine and cosine of a phase counted in turns (any sign). */
export function sin1(turns: number) { const q = (turns - Math.floor(turns)) * SIN_N, i = q | 0; return SIN[i] + (SIN[i + 1] - SIN[i]) * (q - i); }

/** Function on 0 … max as a table with straight lines between the points; constant beyond the end. */
export class Table {
  readonly v: Float32Array; readonly k: number; readonly n: number;
  constructor(f: (x: number) => number, max: number, n = 1024) { this.n = n; this.k = n / max; this.v = new Float32Array(n + 2); for (let i = 0; i <= n + 1; i++) this.v[i] = f(Math.min(i, n) / n * max); }
  at(x: number) { const q = x * this.k; if (q <= 0) return this.v[0]; if (q >= this.n) return this.v[this.n]; const i = q | 0; return this.v[i] + (this.v[i + 1] - this.v[i]) * (q - i); }
}
const TANH = new Table(Math.tanh, 6, 3072);
export function tanh(x: number) { return x < 0 ? -TANH.at(-x) : TANH.at(x); }

// ---------------------------------------------------------------- filters of first and second order (the same formulas as in the film: Butterworth, bilinear)
export type Coef = [b0: number, b1: number, b2: number, a1: number, a2: number];
const warp = (f: number) => Math.tan(Math.PI * Math.min(f, SR * .49) / SR);
export const design = {
  lp1(f: number): Coef { const k = warp(f), d = 1 / (1 + k); return [k * d, k * d, 0, (k - 1) * d, 0]; },
  hp1(f: number): Coef { const k = warp(f), d = 1 / (1 + k); return [d, -d, 0, (k - 1) * d, 0]; },
  lp2(f: number): Coef { const k = warp(f), q = Math.SQRT2, d = 1 / (1 + q * k + k * k); return [k * k * d, 2 * k * k * d, k * k * d, 2 * (k * k - 1) * d, (1 - q * k + k * k) * d]; },
  hp2(f: number): Coef { const k = warp(f), q = Math.SQRT2, d = 1 / (1 + q * k + k * k); return [d, -2 * d, d, 2 * (k * k - 1) * d, (1 - q * k + k * k) * d]; },
  /** Band pass, first order on each side. */
  bp1(lo: number, hi: number): Coef { const a = warp(lo), b = warp(hi), w = b - a, c = a * b, d = 1 / (1 + w + c); return [w * d, 0, -w * d, 2 * (c - 1) * d, (1 - w + c) * d]; },
  /** Bell. */
  peq(f: number, q: number, g: number): Coef { const w = 2 * Math.PI * f / SR, a = Math.sin(w) / (2 * q), A = 10 ** (g / 40), d = 1 / (1 + a / A), c = -2 * Math.cos(w) * d; return [(1 + a * A) * d, c, (1 - a * A) * d, c, (1 - a / A) * d]; },
  shelf(f: number, g: number, high = true): Coef {
    const w = 2 * Math.PI * f / SR, A = 10 ** (g / 40), s = Math.sin(w) / 2 * Math.SQRT2, c = Math.cos(w), r = 2 * Math.sqrt(A) * s, k = high ? 1 : -1, d = 1 / ((A + 1) - k * (A - 1) * c + r);
    return [A * ((A + 1) + k * (A - 1) * c + r) * d, -k * 2 * A * ((A - 1) + k * (A + 1) * c) * d, A * ((A + 1) + k * (A - 1) * c - r) * d, k * 2 * ((A - 1) - k * (A + 1) * c) * d, ((A + 1) - k * (A - 1) * c - r) * d];
  },
};

/** One second-order section with memory. */
export class Biquad {
  private c: Float64Array; private z = new Float64Array(2);
  constructor(c: Coef) { this.c = Float64Array.from(c); }
  set(c: Coef) { this.c.set(c); }
  reset() { this.z.fill(0); }
  /** y = filter(x); x and y may be the same array. */
  run(x: Float32Array, y: Float32Array = x, n = BLOCK) {
    const b0 = this.c[0], b1 = this.c[1], b2 = this.c[2], a1 = this.c[3], a2 = this.c[4]; let p = this.z[0], q = this.z[1];
    for (let i = 0; i < n; i++) { const v = x[i], o = b0 * v + p; p = b1 * v - a1 * o + q; q = b2 * v - a2 * o; y[i] = o; }
    this.z[0] = Math.abs(p) < 1e-20 ? 0 : p; this.z[1] = Math.abs(q) < 1e-20 ? 0 : q;
  }
  /** One value: for control curves. */
  step(v: number) { const c = this.c, z = this.z, o = c[0] * v + z[0]; z[0] = c[1] * v - c[3] * o + z[1]; z[1] = c[2] * v - c[4] * o; return o; }
}

// ---------------------------------------------------------------- Fourier transform
/** Complex transform of n = 2^k values, sorted output (Stockham, radix 4). The result is in outRe / outIm. */
export class FFT {
  readonly n: number; outRe: Float64Array; outIm: Float64Array; readonly re: Float64Array; readonly im: Float64Array; private tr: Float64Array; private ti: Float64Array; private c: Float64Array; private s: Float64Array;
  constructor(n: number) {
    this.n = n; this.re = new Float64Array(n); this.im = new Float64Array(n); this.tr = new Float64Array(n); this.ti = new Float64Array(n); this.c = new Float64Array(n); this.s = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.c[i] = Math.cos(2 * Math.PI * i / n); this.s[i] = -Math.sin(2 * Math.PI * i / n); } this.outRe = this.re; this.outIm = this.im;
  }
  /** Transforms re, im (they are overwritten). */
  run() {
    const n = this.n, C = this.c, S = this.s; let xr = this.re, xi = this.im, yr = this.tr, yi = this.ti, s = 1, m = n;
    for (; m >= 4; m >>= 2, s <<= 2) {
      const q = m >> 2, sq = s * q;
      for (let p = 0; p < q; p++) {
        const t = p * s, w1r = C[t], w1i = S[t], w2r = C[2 * t], w2i = S[2 * t], w3r = C[3 * t], w3i = S[3 * t]; let i = s * p, o = 4 * i;
        for (let k = 0; k < s; k++, i++, o++) {
          const ar = xr[i], ai = xi[i], br = xr[i + sq], bi = xi[i + sq], cr = xr[i + 2 * sq], ci = xi[i + 2 * sq], dr = xr[i + 3 * sq], di = xi[i + 3 * sq];
          const e = ar + cr, f = ai + ci, g = ar - cr, h = ai - ci, u = br + dr, v = bi + di, a = bi - di, b = dr - br;       // a, b = -j (b - d)
          yr[o] = e + u; yi[o] = f + v; const r1 = g + a, j1 = h + b, r2 = e - u, j2 = f - v, r3 = g - a, j3 = h - b;
          yr[o + s] = r1 * w1r - j1 * w1i; yi[o + s] = r1 * w1i + j1 * w1r; yr[o + 2 * s] = r2 * w2r - j2 * w2i; yi[o + 2 * s] = r2 * w2i + j2 * w2r; yr[o + 3 * s] = r3 * w3r - j3 * w3i; yi[o + 3 * s] = r3 * w3i + j3 * w3r;
        }
      }
      let t = xr; xr = yr; yr = t; t = xi; xi = yi; yi = t;
    }
    if (m === 2) { for (let k = 0; k < s; k++) { const a = xr[k], b = xi[k], c = xr[k + s], d = xi[k + s]; yr[k] = a + c; yi[k] = b + d; yr[k + s] = a - c; yi[k + s] = b - d; } xr = yr; xi = yi; }
    this.outRe = xr; this.outIm = xi;
  }
}

/** Transform of real signals of length 2n through a complex one of length n. Spectra have n + 1 bins. */
export class RealFFT {
  readonly n: number; private f: FFT; private c: Float64Array; private s: Float64Array;
  constructor(n: number) { this.n = n; this.f = new FFT(n); this.c = new Float64Array(n + 1); this.s = new Float64Array(n + 1); for (let i = 0; i <= n; i++) { this.c[i] = Math.cos(Math.PI * i / n); this.s[i] = Math.sin(Math.PI * i / n); } }
  /** The 2n samples are a (n long) followed by b. */
  forward(a: Float32Array, b: Float32Array, re: Float32Array, im: Float32Array, at: number) {
    const n = this.n, h = n >> 1, f = this.f, fr = f.re, fi = f.im; for (let i = 0; i < h; i++) { fr[i] = a[2 * i]; fi[i] = a[2 * i + 1]; fr[i + h] = b[2 * i]; fi[i + h] = b[2 * i + 1]; } f.run(); const R = f.outRe, I = f.outIm, C = this.c, S = this.s;
    re[at] = R[0] + I[0]; im[at] = 0; re[at + n] = R[0] - I[0]; im[at + n] = 0; const q = n - 1;
    for (let k = 1; k < n; k++) { const j = (n - k) & q, ar = R[k], ai = I[k], br = R[j], bi = -I[j], er = .5 * (ar + br), ei = .5 * (ai + bi), or = .5 * (ai - bi), oi = -.5 * (ar - br), c = C[k], s = -S[k]; re[at + k] = er + or * c - oi * s; im[at + k] = ei + or * s + oi * c; }
  }
  /** Back to 2n samples; only the second half is written (overlap-save). Destroys nothing. */
  inverseLate(re: Float32Array, im: Float32Array, out: Float32Array, add: boolean) {
    const n = this.n, h = n >> 1, f = this.f, fr = f.re, fi = f.im, C = this.c, S = this.s, g = 1 / n;
    for (let k = 0; k < n; k++) { const j = n - k, ar = re[k], ai = im[k], br = re[j], bi = -im[j], er = .5 * (ar + br), ei = .5 * (ai + bi), dr = .5 * (ar - br), di = .5 * (ai - bi), c = C[k], s = S[k], or = dr * c - di * s, oi = dr * s + di * c; fr[k] = er - oi; fi[k] = -(ei + or); }    // conjugate in, conjugate out = inverse
    f.run(); const R = f.outRe, I = f.outIm; if (add) for (let i = 0; i < h; i++) { out[2 * i] += R[i + h] * g; out[2 * i + 1] -= I[i + h] * g; } else for (let i = 0; i < h; i++) { out[2 * i] = R[i + h] * g; out[2 * i + 1] = -I[i + h] * g; }
  }
}

// ---------------------------------------------------------------- convolution
interface Route { input: number; p: number; hr: Float32Array; hi: Float32Array; top: Int32Array; re: number; im: number }
/** Many inputs through impulse responses into many outputs, in blocks of n samples without additional delay (uniform partitions, overlap-save).
 *  feed() once per input and block, then collect() for every output. Partitions of a response that carry nothing in the treble are only multiplied up to their last audible bin. */
export class Matrix {
  readonly n: number; private f: RealFFT; private floor: number; /** numbers per spectrum, a multiple of 4 */ private wide: number; private last: Float32Array[]; private at: Int32Array; private quiet: Int32Array; private parts: Int32Array; private routes: Route[][];
  private heap: Heap | null = null; private xr: Float32Array[] = []; private xi: Float32Array[] = []; private sr: Float32Array = new Float32Array(0); private si: Float32Array = new Float32Array(0);
  constructor(n: number, inputs: number, outputs: number, floor = 3e-5) {
    this.n = n; this.floor = floor; this.f = new RealFFT(n); this.wide = n + 4 & ~3; this.last = Array.from({ length: inputs }, () => new Float32Array(n)); this.at = new Int32Array(inputs); this.quiet = new Int32Array(inputs).fill(1 << 20); this.parts = new Int32Array(inputs); this.routes = Array.from({ length: outputs }, () => []);
  }
  /** Way from an input to an output. All of them have to be there before the first block. */
  route(input: number, output: number, ir: Float32Array, gain = 1) {
    const n = this.n, W = this.wide, p = Math.ceil(ir.length / n / 2) * 2, hr = new Float32Array(p * W), hi = new Float32Array(p * W), top = new Int32Array(p), a = new Float32Array(n), z = new Float32Array(n); let big = 0;
    for (let j = 0; j < p; j++) { a.fill(0); for (let i = 0; i < n && j * n + i < ir.length; i++) a[i] = ir[j * n + i] * gain; this.f.forward(a, z, hr, hi, j * W); for (let k = 0; k <= n; k++) big = Math.max(big, Math.hypot(hr[j * W + k], hi[j * W + k])); }
    for (let j = 0; j < p; j++) { let k = n; while (k > 0 && Math.hypot(hr[j * W + k], hi[j * W + k]) < big * this.floor) k--; top[j] = Math.min(W, k + 4 & ~3); }
    this.routes[output].push({ input, p, hr, hi, top, re: 0, im: 0 }); this.parts[input] = Math.max(this.parts[input], p); this.heap = null;
  }
  /** Moves all spectra into the memory of the fast loop. */
  private build() {
    const W = this.wide; let sum = 2 * W; for (const p of this.parts) sum += 2 * p * W; for (const R of this.routes) for (const r of R) sum += 2 * r.p * W; const h = this.heap = new Heap(4 * sum); this.sr = h.floats(W); this.si = h.floats(W); this.xr = []; this.xi = []; for (const p of this.parts) { this.xr.push(h.floats(p * W)); this.xi.push(h.floats(p * W)); }
    for (const R of this.routes) for (const r of R) { const a = h.floats(r.p * W), b = h.floats(r.p * W); a.set(r.hr); b.set(r.hi); r.hr = a; r.hi = b; r.re = a.byteOffset; r.im = b.byteOffset; } return h;
  }
  /** Forget everything that was heard. */
  clear() { for (let i = 0; i < this.last.length; i++) { this.last[i].fill(0); this.xr[i]?.fill(0); this.xi[i]?.fill(0); } this.quiet.fill(1 << 20); }
  feed(input: number, x: Float32Array) {
    if (!this.heap) this.build(); const P = this.parts[input]; let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i]; const q = this.quiet[input] = e < 1e-14 ? this.quiet[input] + 1 : 0; if (q > P + 1) return;
    const j = this.at[input] = (this.at[input] + 1) % P; this.f.forward(this.last[input], x, this.xr[input], this.xi[input], j * this.wide); this.last[input].set(x);
  }
  collect(output: number, y: Float32Array, add = false) {
    const h = this.heap ?? this.build(), sr = this.sr, si = this.si, B = 4 * this.wide, R = this.routes[output], ar = sr.byteOffset, ai = si.byteOffset; let any = false; sr.fill(0); si.fill(0);
    for (let r = 0; r < R.length; r++) {
      const w = R[r], P = this.parts[w.input], at = this.at[w.input], xr = this.xr[w.input].byteOffset, xi = this.xi[w.input].byteOffset; if (this.quiet[w.input] > P) continue; any = true;
      for (let j = 0; j < w.p; j += 2) { const n = Math.max(w.top[j], w.top[j + 1]); if (n === 0) continue; let a = at - j; if (a < 0) a += P; const b = a ? a - 1 : P - 1; h.mac(ar, ai, xr + a * B, xi + a * B, w.re + j * B, w.im + j * B, xr + b * B, xi + b * B, w.re + (j + 1) * B, w.im + (j + 1) * B, 4 * n); }
    }
    if (any) this.f.inverseLate(sr, si, y, add); else if (!add) y.fill(0);
  }
}

// ---------------------------------------------------------------- noise
export const LOOP = 1 << 17;
/** Seamless loop of noise (2.7 s) with a given spectrum: `curve` = amplitude at points spaced evenly in log frequency from f0 to f1, for white noise of variance 1. */
export function noiseLoop(curve: Float32Array, f0: number, f1: number, r: Rand, n = LOOP): Float32Array {
  const h = n >> 1, f = new FFT(h), re = new Float64Array(h + 1), im = new Float64Array(h + 1), m = curve.length, k = (m - 1) / Math.log(f1 / f0), g = Math.sqrt(1 / n);
  for (let i = 1; i < h; i++) { const q = clamp(Math.log(i * SR / n / f0) * k, 0, m - 1.001), j = q | 0, a = (curve[j] + (curve[j + 1] - curve[j]) * (q - j)) * g * .7071; re[i] = a * r.normal(); im[i] = a * r.normal(); }
  for (let i = 0; i < h; i++) { const j = h - i, ar = re[i], ai = im[i], br = re[j], bi = -im[j], er = ar + br, ei = ai + bi, dr = ar - br, di = ai - bi, c = Math.cos(Math.PI * i / h), s = Math.sin(Math.PI * i / h), or = dr * c - di * s, oi = dr * s + di * c; f.re[i] = er - oi; f.im[i] = -(ei + or); }
  f.run(); const y = new Float32Array(n); for (let i = 0; i < h; i++) { y[2 * i] = f.outRe[i]; y[2 * i + 1] = -f.outIm[i]; } return y;
}
/** Reading position in a loop. */
export class Tape {
  p: number; readonly d: Float32Array;
  constructor(d: Float32Array, start = 0) { this.d = d; this.p = start & (d.length - 1); }
  /** y[at …] += g · noise for one block, g going from g0 to g1; `late` = so many samples behind the reading position. Does not move the tape. */
  add(y: Float32Array, at: number, g0: number, g1: number, late = 0) { if (g0 === 0 && g1 === 0) return; const d = this.d, m = d.length - 1, p = this.p - late, s = (g1 - g0) / BLOCK; let g = g0; for (let i = 0; i < BLOCK; i++) { y[at + i] += d[(p + i) & m] * g; g += s; } }
  skip(n = BLOCK) { this.p = (this.p + n) & (this.d.length - 1); }
}
/** A noise on its way into a bus: the gain slides to its new value within the block. `late` = the same noise so many samples later, for the second wheel of an axle. */
export class Voice {
  private g = 0; private tape: Tape; private bus: Float32Array; private late: number;
  constructor(tape: Tape, bus: Float32Array, late = 0) { this.tape = tape; this.bus = bus; this.late = late; }
  to(at: number, g: number) { this.tape.add(this.bus, at, this.g, g, this.late); this.g = g; }
}
/** Loop of thousands of overlapping hits: `rate` per second, random strength. For textures that are too dense to be played one by one. */
export function patterLoop(set: { data: Int16Array; count: number; scale: number }, rate: number, sigma: number, r: Rand, n = LOOP): Float32Array {
  const y = new Float32Array(n), L = set.data.length / set.count, g = set.scale / 32767, c = Math.round(rate * n / SR); for (let k = 0; k < c; k++) { const p = r.int(n), o = r.int(set.count) * L, a = g * r.lognormal(0, sigma); for (let i = 0; i < L; i++) y[(p + i) & (n - 1)] += set.data[o + i] * a; } return y;
}

// ---------------------------------------------------------------- slow random curves
/** Bank of smooth random curves of variance 1, each moving at up to its own frequency. New values 125 times a second, straight lines between them. */
export class Slow {
  readonly n: number; /** value at the start of the block, change per sample */ readonly v: Float64Array; readonly d: Float64Array;
  private c: Float64Array; private z: Float64Array; private norm: Float64Array; private r: Rand; private tick = 0; private static readonly EVERY = 3;
  constructor(freqs: ArrayLike<number>, seed: number, order = 1) {
    const n = this.n = freqs.length, fs = SR / BLOCK / Slow.EVERY; this.v = new Float64Array(n); this.d = new Float64Array(n); this.c = new Float64Array(n * 5); this.z = new Float64Array(n * 2); this.norm = new Float64Array(n); this.r = new Rand(seed);
    for (let i = 0; i < n; i++) {
      const k = Math.tan(Math.PI / 2 * Math.min(freqs[i] / (fs / 2), .98)), q = Math.SQRT2, c = order === 1 ? [k / (1 + k), k / (1 + k), 0, (k - 1) / (1 + k), 0] : (d => [k * k * d, 2 * k * k * d, k * k * d, 2 * (k * k - 1) * d, (1 - q * k + k * k) * d])(1 / (1 + q * k + k * k)); this.c.set(c, i * 5);
      let p = 0, u = 0, e = 0; for (let j = 0; j < 4000; j++) { const x = j ? 0 : 1, o = c[0] * x + p; p = c[1] * x - c[3] * o + u; u = c[2] * x - c[4] * o; e += o * o; } this.norm[i] = 1 / Math.sqrt(e);
    }
    for (let i = 0; i < 400; i++) this.next();
  }
  private draw(i: number) { const c = this.c, z = this.z, j = i * 5, x = this.r.normal(), o = c[j] * x + z[2 * i]; z[2 * i] = c[j + 1] * x - c[j + 3] * o + z[2 * i + 1]; z[2 * i + 1] = c[j + 2] * x - c[j + 4] * o; return o * this.norm[i]; }
  /** Moves all curves on by one block. The curves take turns, so the work is spread evenly. */
  next() { const T = Slow.EVERY, L = T * BLOCK, k = this.tick = (this.tick + 1) % T; for (let i = 0; i < this.n; i++) { this.v[i] += this.d[i] * BLOCK; if (i % T === k) this.d[i] = (this.draw(i) - this.v[i]) / L; } }
}

/** Partials that are alive: each a carrier with random phase and strength, `width` Hz wide. Real whistles and gears never hold a clean sine. */
export class Partials {
  private ph: Float64Array; private a: Float64Array; private b: Float64Array; private slow: Slow; readonly n: number; private sharp: number;
  constructor(widths: number[], sharp: number, seed: number) { this.n = widths.length; this.sharp = sharp; this.ph = new Float64Array(this.n); this.a = new Float64Array(this.n); this.b = new Float64Array(this.n); this.slow = new Slow(widths.flatMap(w => [w, w]), seed, 2); for (let i = 0; i < this.n; i++) this.ph[i] = (i * .37) % 1; }
  next() { this.slow.next(); }
  /** y += amp · partial i at f Hz, for one block. */
  add(i: number, f: number, amp: number, y: Float32Array, at: number, n = BLOCK) {
    const s = this.sharp, v = this.slow.v, d = this.slow.d, a = v[2 * i] + d[2 * i] * n, b = v[2 * i + 1] + d[2 * i + 1] * n, g = amp * (s + (1 - s) * a), A1 = g * Math.cos(.9 * b), B1 = g * Math.sin(.9 * b) + amp * (1 - s) * b; let A = this.a[i], B = this.b[i]; const dA = (A1 - A) / n, dB = (B1 - B) / n;
    const TAU = 2 * Math.PI, p = this.ph[i], w = f / SR, wc = Math.cos(TAU * w), ws = Math.sin(TAU * w); let c = Math.cos(TAU * p), q = Math.sin(TAU * p);
    if (f < SR * .47) for (let j = 0; j < n; j++) { const t = c * wc - q * ws; q = q * wc + c * ws; c = t; A += dA; B += dB; y[at + j] += A * q + B * c; }
    this.ph[i] = (p + w * n) % 1; this.a[i] = A1; this.b[i] = B1;
  }
}

// ---------------------------------------------------------------- short sounds
/** All short sounds of the game in one array, and the voices that play them into buses. */
export interface SoundSet { at: number; n: number; count: number }
export class Sampler {
  private data: Float32Array; private off: Record<string, SoundSet> = {}; readonly bus: Float32Array[]; private pos: Int32Array; private end: Int32Array; private gain: Float32Array; private to: Int32Array; private wait: Int32Array; readonly voices: number; active = 0; dropped = 0;
  constructor(sets: Record<string, { data: Int16Array | Float32Array; count: number; scale: number }>, buses: Float32Array[], voices = 320) {
    this.voices = voices; this.bus = buses; let n = 0; for (const k in sets) n += sets[k].data.length; this.data = new Float32Array(n); n = 0;
    for (const k in sets) { const q = sets[k], g = q.data instanceof Int16Array ? q.scale / 32767 : q.scale; for (let i = 0; i < q.data.length; i++) this.data[n + i] = q.data[i] * g; this.off[k] = { at: n, n: q.data.length / q.count, count: q.count }; n += q.data.length; }
    this.pos = new Int32Array(voices); this.end = new Int32Array(voices); this.gain = new Float32Array(voices); this.to = new Int32Array(voices); this.wait = new Int32Array(voices);
  }
  /** Silence. */
  clear() { this.active = 0; }
  /** Set of sounds by name: look it up once, before playing. */
  set(name: string): SoundSet { const q = this.off[name]; if (!q) throw new Error('no sound ' + name); return q; }
  /** Plays variant i of a set into a bus, `late` samples after the start of the current block. */
  play(q: SoundSet, i: number, bus: number, gain: number, late = 0) {
    if (this.active >= this.voices) { this.dropped++; return; } const v = this.active++; this.pos[v] = q.at + i * q.n; this.end[v] = this.pos[v] + q.n; this.gain[v] = gain; this.to[v] = bus; this.wait[v] = late < 0 ? 0 : late | 0;
  }
  /** Adds one block of all voices to their buses, from sample `at` on. */
  run(at = 0) {
    const d = this.data; let v = 0;
    while (v < this.active) {
      const w = this.wait[v]; if (w >= BLOCK) { this.wait[v] = w - BLOCK; v++; continue; }
      const p = this.pos[v], n = Math.min(BLOCK - w, this.end[v] - p), y = this.bus[this.to[v]], g = this.gain[v]; const o = at + w; for (let i = 0; i < n; i++) y[o + i] += d[p + i] * g;
      if (p + n >= this.end[v]) { const l = --this.active; this.pos[v] = this.pos[l]; this.end[v] = this.end[l]; this.gain[v] = this.gain[l]; this.to[v] = this.to[l]; this.wait[v] = this.wait[l]; } else { this.pos[v] = p + n; this.wait[v] = 0; v++; }
    }
  }
}

// ---------------------------------------------------------------- dynamics
/** Compressor of the film: level over 24 samples (0.5 ms), soft knee, attack and release on the dB scale. */
export class Compressor {
  private static readonly K = 24; private sum = 0; private count = 0; private c = 0; private g = 1; private dg = 0; private a: number; private b: number; private slope: number; private make: number; private thr: number; private knee: number;
  constructor(thr: number, ratio: number, att: number, rel: number, knee: number, makeup = 0) { const K = Compressor.K; this.thr = thr; this.knee = knee; this.a = Math.exp(-K / SR / att); this.b = Math.exp(-K / SR / rel); this.slope = 1 - 1 / ratio; this.make = makeup; this.g = db(makeup); }
  reset() { this.sum = this.count = this.c = this.dg = 0; this.g = db(this.make); }
  /** Reduction right now, dB. */
  get reduction() { return this.c; }
  run(l: Float32Array, r: Float32Array | null, n = BLOCK) {
    const K = Compressor.K; let i = 0, g = this.g, sum = this.sum, count = this.count;
    while (i < n) {
      const m = Math.min(n, i + K - count), d = this.dg; count += m - i;
      if (r) for (; i < m; i++) { const a = l[i], b = r[i]; sum += .5 * (a * a + b * b); g += d; l[i] = a * g; r[i] = b * g; } else for (; i < m; i++) { const a = l[i]; sum += a * a; g += d; l[i] = a * g; }
      if (count === K) {
        const o = 4.342944819 * Math.log(sum / K + 1e-12) - this.thr, k = this.knee, q = (o < -k / 2 ? 0 : o > k / 2 ? o : (o + k / 2) * (o + k / 2) / (2 * k)) * this.slope, z = q > this.c ? this.a : this.b; this.c = q + (this.c - q) * z; if (this.c < 1e-9) this.c = 0; sum = 0; count = 0; this.dg = (Math.exp(.1151292546 * (this.make - this.c)) - g) / K;
      }
    }
    this.g = g; this.sum = sum; this.count = count;
  }
}

/** Peak limiter with look-ahead (one block): the gain is down before the peak arrives, and comes back slowly. Two release times, so that a single bang does not pump the engine. */
export class Limiter {
  private l = new Float32Array(BLOCK); private r = new Float32Array(BLOCK); private need = 1; private g = 1; private slow = 1; private pl = 0; private pr = 0; private ceil: number;
  constructor(ceil: number) { this.ceil = ceil; }
  reset() { this.l.fill(0); this.r.fill(0); this.need = this.g = this.slow = 1; this.pl = this.pr = 0; }
  /** One block of l and r, from sample `at` on. */
  run(l: Float32Array, r: Float32Array, at = 0) {
    // peak of the incoming block, with an estimate of the peaks between the samples
    let p = 0, a0 = this.pl, b0 = this.pr; for (let i = at; i < at + BLOCK; i++) { const a = l[i], b = r[i], m = Math.max(Math.abs(a), Math.abs(b), Math.abs(a + a0) * .62, Math.abs(b + b0) * .62); if (m > p) p = m; a0 = a; b0 = b; } this.pl = a0; this.pr = b0;
    const need = p > this.ceil ? this.ceil / p : 1; this.slow = Math.min(1, this.slow + (1 - this.slow) * .012); this.slow = Math.min(this.slow, Math.sqrt(need) * .5 + .5 * this.slow); const up = this.g + (this.slow - this.g) * .10, end = Math.min(this.need, need, up), g0 = this.g, d = (end - g0) / BLOCK; this.need = need;
    // while the peak is still on its way the gain slides down; the block that carries it is played with the final value
    for (let i = 0; i < BLOCK; i++) { const g = g0 + d * (i + 1), a = this.l[i], b = this.r[i]; this.l[i] = l[at + i]; this.r[i] = r[at + i]; l[at + i] = a * g; r[at + i] = b * g; } this.g = end;
  }
}
