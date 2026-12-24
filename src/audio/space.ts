/** The car as a listener outside hears it: travel time (that alone gives the Doppler shift), distance, direction, the mirror image in the wet road, and the wood that answers. Same laws as sound_space.py of the film.
 *  Everything is computed in the frame of the car; the listener moves in it. */
import { Biquad, BLOCK, clamp, db, design, FRAME, Matrix, Rand, Slow, SR, sst } from './dsp.ts';
import type { Kit } from './kit.ts';

export const SRC = { tail: 0, bay: 1, gear: 2, front: 3, rear: 4, body: 5 } as const;
/** Where the sources sit (right, forward, up), the way they face (1 forward, −1 back), and how much is left at the side and at the far end: low, middle, high. Then their share in the echo. */
const PLACE: { at: number[]; face: number; side: number[]; back: number[]; echo: number }[] = [
  { at: [.41, -1.87, .31], face: -1, side: [.92, .78, .58], back: [.84, .56, .27], echo: 1 },
  { at: [0, 1.35, .60], face: 1, side: [.92, .76, .52], back: [.64, .36, .14], echo: .45 },
  { at: [0, .30, .28], face: 1, side: [1, 1, 1], back: [.9, .8, .7], echo: .5 },
  { at: [0, 1.23, .14], face: 1, side: [1, 1, 1], back: [.85, .75, .60], echo: .30 },
  { at: [0, -1.23, .14], face: -1, side: [1, 1, 1], back: [.85, .75, .60], echo: .30 },
  { at: [0, 0, .35], face: -1, side: [1, 1, 1], back: [1, .9, .8], echo: .8 },
];
/** dB per metre in the three bands: wet air, leaves, tall grass. */
const AIR = [0, .012, .075], N = PLACE.length, SOUND = 338, EARS = .11, TREES = 7, RING = 1 << 16, MASK = RING - 1, WOOD = 1024;
/** Level falls with r^−0.84: the ear follows a car better than a level meter does. */
const near = (r: number) => Math.pow(r * r + .81, -.42);

/** One place to listen from. Two of them exist, so that a cut of the camera can be blended. */
class Place {
  private z = new Float64Array(10); private go = new Float64Array(5); private d = new Float64Array(4 * N + TREES); private g = new Float64Array(4 * N + 2 * TREES); private lp = [new Biquad(design.lp1(5200)), new Biquad(design.lp1(5200))]; private tree = new Float64Array(TREES * 2); private open = .3; private fresh = true; private mirror = new Float32Array(BLOCK);
  /** share in the mix, now and at the end of the block */ gain = 0; goal = 0; /** the hand on the fader for this place, now and at the end of the block */ fader = 1; want = 1;
  constructor(r: Rand) { for (let i = 0; i < TREES; i++) { this.tree[2 * i] = 2 * Math.PI * (i + r.range(-.3, .3)) / TREES; this.tree[2 * i + 1] = r.range(9, 24); } }

  /** Jump to a new place. */
  jump() { this.fresh = true; }
  /** Way of the listener without the small jerks of single pictures: two low passes in a row, 45 ms. */
  private follow(x: number, y: number, z: number, rx: number, ry: number) { const Z = this.z, G = this.go, k = this.fresh ? 1 : .058; G[0] = x; G[1] = y; G[2] = z; G[3] = rx; G[4] = ry; for (let i = 0; i < 5; i++) { Z[i] += (G[i] - Z[i]) * k; Z[5 + i] += (Z[i] - Z[5 + i]) * k; } }

  /** Adds one block to l, r (from the ring buffers of the sources, at sample `at`) and to the inputs of the echo (at sample `atEcho`). */
  run(p: ArrayLike<number>, open: number, src: Float32Array[], mix: Float32Array, w: number, l: Float32Array, r: Float32Array, el: Float32Array, er: Float32Array, atEcho: number, at: number, flick: Slow) {
    this.follow(p[0], p[1], p[2], p[3], p[4]); const Z = this.z, x = Z[5], y = Z[6], z = Z[7], q = Math.hypot(Z[8], Z[9]) || 1, rx = Z[8] / q, ry = Z[9] / q, fx = -ry, fy = rx, D = this.d, G = this.g, first = this.fresh, c52 = .6157, s52 = .7880, f0 = this.gain * this.fader, f1 = this.goal * this.want; this.gain = this.goal; this.fader = this.want; if (first) this.open = open; else this.open += clamp(open - this.open, -.0002, .0002);
    for (let e = 0; e < 2; e++) {
      const sg = e ? 1 : -1, ex = x + rx * sg * EARS, ey = y + ry * sg * EARS, out = e ? r : l, M = this.mirror, ax = fx * c52 + rx * sg * s52, ay = fy * c52 + ry * sg * s52; M.fill(0);
      for (let k = 0; k < N; k++) {
        // the wheel on the side of the listener is the one we hear
        const P = PLACE[k].at, wheel = k === SRC.front || k === SRC.rear, px = wheel ? .62 * clamp(x / 1.2, -1, 1) : P[0], dx = px - ex, dy = P[1] - ey, dz = P[2] - z, s2 = dx * dx + dy * dy, d1 = Math.sqrt(s2 + dz * dz), mic = .60 + .40 * (dx * ax + dy * ay) / Math.max(d1, .05), i = 2 * k + e, g = mic * near(d1), late = clamp(d1 / SOUND * SR, 0, RING - 4 * FRAME) + 3; if (first) { D[i] = late; G[i] = g; }
        this.read(src[k], w, D[i], late, G[i] * f0, g * f1, out, at); D[i] = late; G[i] = g;
        if (!wheel) { const uz = -P[2] - z, d2 = Math.sqrt(s2 + uz * uz), j = 2 * N + i, h = mic * near(d2) * .55, lag = clamp(d2 / SOUND * SR, 0, RING - 4 * FRAME) + 3; if (first) { D[j] = lag; G[j] = h; } this.read(src[k], w, D[j], lag, G[j] * f0, h * f1, M, 0); D[j] = lag; G[j] = h; }
      }
      this.lp[e].run(M); for (let i = 0; i < BLOCK; i++) out[at + i] += M[i];
    }
    // ---- rows of trees around the listener scatter the sound back, each on its own way, so the echo carries other pitches than the car itself
    const far = 1 + 2.2 * this.open, level = near(34 + 38 * this.open) * .8 * Math.sqrt(2.2 / TREES), v = flick.v;
    for (let t = 0; t < TREES; t++) {
      const a = this.tree[2 * t], rad = this.tree[2 * t + 1] * far, u = Math.sin(a), f = Math.cos(a), qx = x + rad * (u * rx + f * fx), qy = y + rad * (u * ry + f * fy), d1 = Math.hypot(qx, qy + 1.2, z + 2.6), lag = clamp((d1 + Math.hypot(rad, 3)) / SOUND * SR - WOOD, 4, RING - 4 * FRAME), j = 4 * N + t, h = Math.pow(d1 * d1 + 64, -.42) * 9.18 * level * (.45 + .95 * v[t]), gl = h * Math.sqrt(1 - u * .8), gr = h * Math.sqrt(1 + u * .8), i = j + t; if (first) { D[j] = lag; G[i] = gl; G[i + 1] = gr; }
      this.scatter(mix, w, D[j], lag, G[i] * f0, gl * f1, G[i + 1] * f0, gr * f1, el, er, atEcho); D[j] = lag; G[i] = gl; G[i + 1] = gr;
    }
    this.fresh = false;
  }

  /** Reads a source d0 … d1 samples late (cubic), gain g0 … g1. */
  private read(R: Float32Array, w: number, d0: number, d1: number, g0: number, g1: number, out: Float32Array, at: number) {
    if (g0 < 1e-7 && g1 < 1e-7) return; const dd = 1 - (d1 - d0) / BLOCK, dg = (g1 - g0) / BLOCK; let p = w + RING - d0, g = g0;
    for (let i = 0; i < BLOCK; i++) { const k = p | 0, f = p - k, a = R[(k - 1) & MASK], b = R[k & MASK], c = R[(k + 1) & MASK], e = R[(k + 2) & MASK]; out[at + i] += (b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)))) * g; p += dd; g += dg; }
  }
  private scatter(R: Float32Array, w: number, d0: number, d1: number, l0: number, l1: number, r0: number, r1: number, l: Float32Array, r: Float32Array, at: number) {
    const dd = 1 - (d1 - d0) / BLOCK, dl = (l1 - l0) / BLOCK, dr = (r1 - r0) / BLOCK; let p = w + RING - d0, gl = l0, gr = r0; for (let i = 0; i < BLOCK; i++) { const k = p | 0, f = p - k, b = R[k & MASK], y = b + (R[(k + 1) & MASK] - b) * f; l[at + i] += y * gl; r[at + i] += y * gr; p += dd; gl += dl; gr += dr; }
  }
}

export class Space {
  /** Dry signals of the sources for this frame, as if measured one metre away. */
  readonly src = Array.from({ length: N }, () => new Float32Array(FRAME));
  private ring = Array.from({ length: N }, () => new Float32Array(RING)); private mix = new Float32Array(RING); private w = 0; private lo: Biquad[]; private hi: Biquad[]; private bands = new Float64Array(3 * N).fill(1); private a = new Float32Array(FRAME); private b = new Float32Array(FRAME); private m = new Float32Array(FRAME);
  private one: Place; private two: Place; private shot = -1; private flick = new Slow(Array(TREES).fill(34), 55, 2); private bp = new Biquad(design.bp1(130, 5200)); private dull = new Biquad(design.shelf(1800, -5));
  private wood: Matrix; private el = new Float32Array(WOOD); private er = new Float32Array(WOOD); private e2 = new Float32Array(WOOD); private outL = new Float32Array(WOOD); private outR = new Float32Array(WOOD); private fill = 0;
  constructor(kit: Kit) {
    const r = new Rand(5); this.one = new Place(r); this.two = new Place(r); this.one.gain = this.one.goal = 1; this.lo = PLACE.map(() => new Biquad(design.lp1(480))); this.hi = PLACE.map(() => new Biquad(design.hp1(3000)));
    this.wood = new Matrix(WOOD, 4, 2, 1e-3); for (let o = 0; o < 2; o++) { const h = kit.wood(o); this.wood.route(2 * o, 0, h[0]); this.wood.route(2 * o + 1, 1, h[1]); }
  }

  /** Nothing of what was heard outside is left (the car was put somewhere else). */
  clear() { for (const q of this.ring) q.fill(0); this.mix.fill(0); this.el.fill(0); this.er.fill(0); this.outL.fill(0); this.outR.fill(0); this.wood.clear(); this.shot = -1; this.one.jump(); this.one.gain = this.one.goal = 1; this.two.gain = this.two.goal = 0; }

  /** One frame. p0, p1 = listener (x, y, z, right hand x, y) at the end of both blocks, `shot` = number of the camera position, open = 0 dense wood … 1 clearing, echo = loudness of the answer of the wood, level = gain that this place should have. Adds to l, r. */
  run(p0: ArrayLike<number>, p1: ArrayLike<number>, shot: number, open: number, echo: number, level: number, l: Float32Array, r: Float32Array) {
    const H = this.hold, G = this.go, cut = shot !== this.shot; if (cut) { if (this.shot >= 0) { const o = this.one; this.one = this.two; this.two = o; o.goal = o.gain; o.want = o.fader; this.one.gain = 0; } this.shot = shot; this.one.jump(); this.one.fader = level; H.set(this.was); } else for (let i = 0; i < 5; i++) G[i] = p1[i] - this.was[i];
    for (let i = 0; i < 5; i++) { H[i] += G[i]; this.was[i] = p1[i]; }                         // the old place keeps its way while it fades
    this.leave(p1); const step = BLOCK / (.080 * SR);
    for (let h = 0; h < 2; h++) {
      const p = h || cut ? p1 : p0, at = h * BLOCK, w = this.w + at; this.one.want = this.one.fader + (level - this.one.fader) * .01; this.one.goal = Math.min(1, this.one.gain + step); this.two.goal = Math.max(0, this.two.gain - step); this.flick.next();
      this.one.run(p, open, this.ring, this.mix, w, l, r, this.el, this.er, this.fill + at, at, this.flick); if (this.two.gain > 0) this.two.run(H, open, this.ring, this.mix, w, l, r, this.el, this.er, this.fill + at, at, this.flick);
    }
    this.w = (this.w + FRAME) & MASK; for (let i = 0; i < FRAME; i++) { l[i] += this.outL[this.fill + i]; r[i] += this.outR[this.fill + i]; } this.fill += FRAME;
    if (this.fill === WOOD) { this.fill = 0; this.echo += (echo - this.echo) * .2; const k = sst(.30, .58, open) * this.echo, c = this.echo - k; for (let o = 0; o < 2; o++) { const g = o ? k : c; for (let i = 0; i < WOOD; i++) this.e2[i] = this.el[i] * g; this.wood.feed(2 * o, this.e2); for (let i = 0; i < WOOD; i++) this.e2[i] = this.er[i] * g; this.wood.feed(2 * o + 1, this.e2); } this.wood.collect(0, this.outL); this.wood.collect(1, this.outR); this.el.fill(0); this.er.fill(0); }
  }
  private echo = 1; private hold = new Float64Array(5); private go = new Float64Array(5); private was = new Float64Array(5);

  /** The sources leave the car: three bands, weighted by the direction of the listener and by the way through wet air; then into the ring buffers. */
  private leave(p: ArrayLike<number>) {
    const m = this.m; m.fill(0);
    for (let k = 0; k < N; k++) {
      const P = PLACE[k], x = this.src[k], R = this.ring[k], dx = p[0] - P.at[0], dy = p[1] - P.at[1], dz = p[2] - P.at[2], d = Math.max(.2, Math.hypot(dx, dy, dz)), c = dy * P.face / d, G = this.bands, w = this.w; this.lo[k].run(x, this.a, FRAME); this.hi[k].run(x, this.b, FRAME);
      const g = (b: number) => (c > 0 ? P.side[b] + (1 - P.side[b]) * Math.pow(c, 1.5) : P.side[b] - (P.back[b] - P.side[b]) * c) * db(-AIR[b] * d), l1 = g(0), m1 = g(1), h1 = g(2), l0 = G[3 * k], m0 = G[3 * k + 1], h0 = G[3 * k + 2], n = 1 / FRAME; G[3 * k] = l1; G[3 * k + 1] = m1; G[3 * k + 2] = h1;
      for (let i = 0; i < FRAME; i++) { const a = this.a[i], b = this.b[i], u = i * n, v = x[i]; R[w + i] = a * (l0 + (l1 - l0) * u) + b * (h0 + (h1 - h0) * u) + (v - a - b) * (m0 + (m1 - m0) * u); m[i] += v * P.echo; }
    }
    this.bp.run(m, m, FRAME); this.dull.run(m, m, FRAME); this.mix.set(m, this.w);
  }
}
