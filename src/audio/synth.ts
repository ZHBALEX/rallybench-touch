/** The whole sound of the game as one class without Web Audio: it runs in the audio thread (worklet.ts) and in Node (test/audio_render.ts) with the same result.
 *
 *   post(row, events, time)   state of the car for one picture (controls.ts), time in seconds on the clock of the pictures
 *   render(left, right)       the next 128 samples
 *
 * Inside: every source goes from its place through sheet metal and cabin to the microphone beside the driver; then the recorder in the car, which leans on its limiter. Outside: space.ts. A change of view takes 80 ms.
 * Pictures come in irregular steps, sound must not: the rows are played back about one picture late on a clock of their own, with straight lines between them. */
import { Biquad, BLOCK, clamp, Compressor, db, design, FRAME, Limiter, Matrix, Sampler, SR, sst, tanh } from './dsp.ts';
import { Engine, type Drive } from './engine.ts';
import { BUS, Road } from './road.ts';
import { Crash } from './crash.ts';
import { Space, SRC } from './space.ts';
import { Kit, type SoundData } from './kit.ts';
import { C, EV, MADE, STEPS } from './controls.ts';
import { ID } from '../damage/types.ts';

const DT = BLOCK / SR, ROWS = 4, TAPE = 1024, MASK = TAPE - 1, F = () => new Float32Array(FRAME);
/** Columns that run on for a moment when the next picture is late. */
const RUN_ON = [C.rpm, C.speed, C.lx, C.ly, C.lz]; const LISTENER = [C.lx, C.ly, C.lz, C.rx, C.ry];
/** The hand on the fader outside, dB, fitted to the eight outside shots of the film: `level` at 10 m; closer than that it takes back a part (`close`) of the gain in loudness. A car that drives away from a standing camera gets quieter as it should, one that is followed from far away is brought up (`far`). A camera that rides behind the car gets less, because the exhaust points at it. */
const OUTSIDE = { level: 13.7, close: .40, far: .32, stands: .04, exhaust: 4 };
const loss = (r: number) => 8.4 * Math.log10(r * r + .81), L10 = loss(10);

const cubic = (a: number, b: number, c: number, e: number, f: number) => b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));

/** Signals of the time keeper: notes with (Hz, start s, length s, strength). */
const NOTES: number[][][] = [[[880, 0, .13, 1]], [[1320, 0, .55, 1.1], [660, 0, .55, .5]], [[1175, 0, .10, .8], [1568, .11, .20, .8]], [[1047, 0, .14, .8], [1319, .15, .14, .8], [1568, .30, .14, .8], [2093, .45, .55, .9]]];
class Tones {
  private f = new Float64Array(12); private wait = new Float64Array(12); private left = new Float64Array(12); private p = new Float64Array(12); private g = new Float64Array(12); private a = new Float64Array(12); private next = 0; private open = 1; busy = 0;
  play(kind: number) { for (const [f, t, d, a] of NOTES[kind] ?? NOTES[0]) { const i = this.next = (this.next + 1) % 12; this.f[i] = f / SR; this.wait[i] = t * SR; this.left[i] = d * SR; this.p[i] = 0; this.g[i] = 0; this.a[i] = a * .085; this.busy = 2 * SR; } }
  /** Adds one frame. A pause fades the notes out in 30 ms and forgets them. */
  add(l: Float32Array, r: Float32Array, vol: number, paused: boolean) {
    if (this.busy <= 0) { this.open = 1; return; } this.busy -= FRAME; const m0 = this.open, m1 = this.open = paused ? Math.max(0, m0 - FRAME / (.030 * SR)) : 1, dm = (m1 - m0) / FRAME; if (m1 === 0) { this.busy = 0; this.left.fill(-1e9); }
    for (let i = 0; i < 12; i++) { let left = this.left[i]; if (left <= -4800) continue; let wait = this.wait[i], p = this.p[i], g = this.g[i]; const f = this.f[i], a = this.a[i] * vol; for (let j = 0; j < FRAME; j++) { if (wait-- > 0) continue; left--; g += ((left > 0 ? 1 : 0) - g) * (left > 0 ? .006 : .0011); p += f; if (p >= 1) p -= 1; const s = Math.sin(2 * Math.PI * p), y = (s + .22 * Math.sin(4 * Math.PI * p) + .10 * s * s * s) * g * a * (m0 + dm * j); l[j] += y; r[j] += y; } this.left[i] = left; this.wait[i] = wait; this.p[i] = p; this.g[i] = g; }
  }
}

/** How much of the push of a crash is felt in the seat. */
const DEEP = .7;

export class Synth {
  readonly kit: Kit; readonly engine: Engine; readonly road: Road; readonly space: Space; readonly crash: Crash; private sampler: Sampler; private bus: Float32Array[]; private G: Record<string, number>; private tones = new Tones();
  // ---- way of the sound in the cabin
  private pipe: Matrix; private room: Matrix; private tin = F(); private bay = F(); private t = F(); private el = F(); private er = F(); private cl = F(); private cr = F(); private engineComp = new Compressor(-28, 2.6, .012, .10, 8); private boxComp = new Compressor(-17, 1.5, .010, .15, 8, 1); private boxEq: Biquad[]; private tail: Matrix; private tailComp = new Compressor(-27, 2, .012, .12, 8);
  // ---- outside, sum, master
  private ol = F(); private or = F(); private L = F(); private R = F(); private hp = [new Biquad(design.hp2(24)), new Biquad(design.hp2(24))]; private low = new Biquad(design.lp2(110)); private glue = new Compressor(-13, 1.6, .020, .22, 8); private limiter = new Limiter(db(-1.5));
  /** 1 = in the cabin … 0 = outside; loudness of everything (start, pause, jump) */ private inside = 1; private level = 0; private first = true; private jump = -1; private volume = [1, 1, 1]; private volWas = [1, 1, 1]; private paused = false;
  // ---- clock of the pictures
  private rows = Array.from({ length: ROWS }, () => ({ t: -1e9, x: new Float64Array(C.size) })); private clock = 0; private age = 1e9; private gap = 1 / 60; private x = new Float64Array(C.size); private p0 = new Float64Array(5); private p1 = new Float64Array(5); private queue = new Float64Array(4 * 64); private queued = 0; private drive: Drive = { rpm: 900, throttle: 0, boost: 0, gear: 0, clutch: 1, limiter: false, spark: 1, speed: 0, air: 0, jolt: 0 };
  /** called with the sum in the cabin before the recorder (tests) */ meter: ((name: string, l: Float32Array, r: Float32Array) => void) | null = null;

  constructor(d: SoundData, warm = true) {
    const kit = this.kit = new Kit(d), s = this.sampler = new Sampler(kit.sounds(), Array.from({ length: BUS.count }, F), 512); this.bus = s.bus; this.G = kit.g; this.engine = new Engine(kit, s, BUS.clatter, BUS.bang); this.road = new Road(kit, s); this.space = new Space(kit); this.crash = new Crash(); if (d.clips) this.crash.give(d.clips);
    const P = this.pipe = new Matrix(FRAME, 4, 3, 1e-3), R = this.room = new Matrix(FRAME, 10, 2, 1e-3); P.route(0, 0, kit.ir('ir_tinPre')[0]); const a = kit.ir('ir_in_tail'), b = kit.ir('ir_in_pipe'), c = kit.ir('ir_in_tin'), e = kit.ir('ir_in_bay'); for (const o of [0, 1]) { P.route(0, 1 + o, a[o]); P.route(1, 1 + o, b[o]); P.route(2, 1 + o, c[o]); P.route(3, 1 + o, e[o]); }
    ['engine', 'box', 'floor', 'fl', 'fr', 'rl', 'rr', 'roof', 'glass', 'belt'].forEach((k, i) => { const h = kit.ir('ir_at_' + k); R.route(i, 0, h[0]); R.route(i, 1, h[1]); }); this.tail = new Matrix(FRAME, 1, 1, 1e-3); this.tail.route(0, 0, kit.ir('ir_tail')[0]);
    this.boxEq = [design.peq(850, .8, 2.5), design.peq(850, .8, 2.5), design.shelf(2600, 1), design.shelf(2600, 1), design.hp2(36), design.hp2(36)].map(q => new Biquad(q)); const { floor, fl, fr, glass, belt } = this.crash.inside; this.enter = [[BUS.floor, floor], [BUS.fl, fl], [BUS.fr, fr], [BUS.glass, glass], [BUS.belt, belt]]; if (warm) this.warm();
  }

  /** Runs everything once before it is heard, so that the first seconds are not computed by unprepared code. */
  private warm() {
    const row = new Float32Array(C.size), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK); row[C.master] = row[C.engine] = row[C.effects] = 1; row[C.ly] = -6; row[C.rx] = 1; row[C.lz] = 2; row[C.gear] = 3; row[C.boost] = .9; row[C.rain] = .8; row[C.wiper] = .5; for (let i = 0; i < 4; i++) { row[C.load + i] = row[C.touch + i] = 1; row[C.shake + i] = .2; row[C.dirt + i] = .3; row[C.pool + i] = .4; }
    for (let k = 0; k < 120; k++) { row[C.rpm] = 3000 + 40 * k; row[C.speed] = 10 + .1 * k; row[C.throttle] = k % 40 < 25 ? 1 : 0; row[C.inside] = k % 30 < 15 ? 1 : 0; this.post(row, k % 10 ? [] : [EV.knock, .6, 0, k & 3, EV.splash, .5, 0, 1], k / 60); for (let b = 0; b < 6; b++) this.render(l, r); }
    // the crash by itself: nothing of it may be left in the filters of the others
    for (let k = 0; k < 160; k++) { if (k % 40 === 0) for (const [type, what] of [[EV.crunch, MADE.tree], [EV.scrape, MADE.stone], [EV.shatter, ID.doorL], [EV.torn, ID.bumperF]]) this.crash.event(type, .8, 0, what); this.crash.frame(this.x); }
    this.first = true; this.level = 0; this.age = 1e9; this.queued = 0; for (const q of this.rows) q.t = -1e9; this.clear(true, true); this.limiter.reset(); this.tapeL.fill(0); this.tapeR.fill(0); this.made = this.head = 0; this.speed = 1;
  }
  private clear(cabin: boolean, outside: boolean) {
    if (cabin) { this.pipe.clear(); this.room.clear(); for (const b of [...this.boxEq, ...this.bare]) b.reset(); this.engineComp.reset(); this.boxComp.reset(); } if (outside) { this.space.clear(); this.tail.clear(); this.tailComp.reset(); }
    if (cabin && outside) { this.sampler.clear(); this.crash.clear(); this.glue.reset(); this.low.reset(); for (const b of this.hp) b.reset(); }
  }

  /** State of the car at `time`; events: type, strength, side, wheel, … */
  post(row: ArrayLike<number>, events: ArrayLike<number>, time: number) {
    const R = this.rows, last = R[ROWS - 1], q = R.shift()!; R.push(q); const d = time - last.t; if (this.first || d > .25 || d <= 0) { for (const o of R) { o.t = time - .02; for (let i = 0; i < C.size; i++) o.x[i] = row[i]; } this.clock = time - .02; } else this.gap += (d - this.gap) * .06;
    q.t = time; for (let i = 0; i < C.size; i++) q.x[i] = row[i]; this.age = 0; if (this.first) { this.first = false; this.x.set(q.x); this.jump = q.x[C.jump]; this.inside = q.x[C.inside]; this.engine.snap(q.x[C.rpm]); for (let i = 0; i < 3; i++) this.volume[i] = this.volWas[i] = this.gainOf(i); }
    for (let i = 0; i < events.length; i++) { if (this.queued >= this.queue.length) break; this.queue[this.queued++] = events[i]; }
  }
  private gainOf(i: number) { const v = clamp(this.x[C.master + i], 0, 1.2); return i ? v * v : (v / .8) ** 2; }
  beep(kind: number) { if (!this.paused) this.tones.play(kind); }
  pause(on: boolean) { this.paused = on; }

  /** Controls at the end of the next block. */
  private step() {
    const R = this.rows, last = R[ROWS - 1], x = this.x; this.age += DT; const want = last.t + this.age - this.gap * 1.15 - .004, err = want - this.clock; this.clock = Math.abs(err) > .12 ? want : this.clock + DT + err * DT / .35;
    let k = ROWS - 2; while (k > 0 && R[k].t > this.clock) k--; const a = R[k], b = R[k + 1], u = b.t > a.t ? (this.clock - a.t) / (b.t - a.t) : 1, w = clamp(u, 0, 1), near = w > .5 ? b.x : a.x;
    if (near[C.jump] !== this.jump) return false; const A = a.x, B = b.x, whole = A[C.jump] === B[C.jump]; for (let i = 0; i < C.size; i++) x[i] = whole ? A[i] + (B[i] - A[i]) * w : near[i]; if (whole && u > 1) { const e = Math.min(u, 1.7); for (const i of RUN_ON) x[i] = A[i] + (B[i] - A[i]) * e; }
    for (const i of STEPS) x[i] = near[i]; if (A[C.shot] !== B[C.shot]) for (const i of LISTENER) x[i] = near[i]; return true;
  }

  // ---- the finished sound and the head that reads it; numbers of samples since the start
  private tapeL = new Float32Array(TAPE); private tapeR = new Float32Array(TAPE); private made = 0; private head = 0; private speed = 1;
  private make() { this.frame(); const o = this.made & MASK; this.tapeL.set(this.L, o); this.tapeR.set(this.R, o); this.made += FRAME; }

  /** The next 128 samples. At normal speed a plain copy; in slow motion the head moves slower, and everything gets deeper together, like a tape that is held back. */
  render(l: Float32Array, r: Float32Array) {
    const A = this.tapeL, B = this.tapeR, q = this.x[C.rate], to = q > 0 ? clamp(q, .2, 1) : 1, from = this.speed; let p = this.head;
    if (from === 1 && to === 1) { while (this.made - p < BLOCK) this.make(); for (let i = 0; i < BLOCK; i++) { const k = (p + i) & MASK; l[i] = A[k]; r[i] = B[k]; } this.head = p + BLOCK; return; }
    // back at normal speed: one block that ends exactly on a sample
    const land = to === 1 && from > .985, a = land ? 1 + (Math.ceil(p) - p) / BLOCK : from, d = land ? 0 : (to - from) / BLOCK; while (this.made < p + 1.01 * BLOCK + 4) this.make(); let s = a;
    for (let i = 0; i < BLOCK; i++) { const k = Math.floor(p), f = p - k, h = (k - 1) & MASK, j = k & MASK, m = (k + 1) & MASK, n = (k + 2) & MASK; l[i] = cubic(A[h], A[j], A[m], A[n], f); r[i] = cubic(B[h], B[j], B[m], B[n], f); p += s; s += d; } this.head = land ? Math.round(p) : p; this.speed = to;
  }

  private frame() {
    const L = this.L, R = this.R, E = this.engine, W = this.road, x = this.x, D = this.drive, B = this.bus, G = this.G; L.fill(0); R.fill(0); const silent = this.first || this.paused || this.age > .35, level0 = this.level;
    if ((silent && level0 <= 0) || this.first) { this.age += 2 * DT; this.queued = this.first ? 0 : this.queued; if (this.tones.busy > 0) { this.tones.add(L, R, this.volume[0], this.paused); this.finish(L, R); } return; }
    // ---- which of the two worlds is heard
    const goal = x[C.inside]; if (goal > .5 && this.inside === 0) this.clear(true, false); if (goal < .5 && this.inside === 1) this.clear(false, true); const in0 = this.inside, move = FRAME / (.080 * SR), in1 = this.inside = goal > .5 ? Math.min(1, in0 + move) : Math.max(0, in0 - move), cabin = in0 > 0 || in1 > 0, outside = in0 < 1 || in1 < 1; E.cabin = W.cabin = cabin; W.outside = outside;
    // ---- events
    for (let i = 0; i + 3 < this.queued; i += 4) { const q = this.queue, k = q[i], s = q[i + 1]; if (k === EV.shiftUp || k === EV.shiftDown) E.shift(k === EV.shiftUp); if (k === EV.backfire) E.backfire(s); W.event(k, s, q[i + 2], q[i + 3]); this.crash.event(k, s, q[i + 2], q[i + 3]); } this.queued = 0;
    // ---- sources
    for (const b of B) b.fill(0); let moved = false;
    for (let at = 0; at < FRAME; at += BLOCK) {
      if (!this.step()) moved = true; D.rpm = x[C.rpm]; D.throttle = x[C.throttle]; D.boost = x[C.boost]; D.gear = x[C.gear]; D.clutch = x[C.clutch]; D.limiter = x[C.limiter] > .5; D.spark = x[C.cut] > .5 ? 0 : 1; D.speed = x[C.speed]; D.air = x[C.air]; D.jolt = x[C.jolt]; E.block(D, at); W.block(x, at); this.sampler.run(at); const p = at ? this.p1 : this.p0; for (let i = 0; i < 5; i++) p[i] = x[C.lx + i];
    }
    E.frame(); const K = this.crash, hurt = K.frame(x), vol = this.volume, was = this.volWas; for (let i = 0; i < 3; i++) { was[i] = vol[i]; vol[i] += (this.gainOf(i) - vol[i]) * .15; }
    // engine and road step back for a moment when it crashes: e, f; the crash itself: c
    const e0 = was[1] * K.duck0, de = (vol[1] * K.duck1 - e0) / FRAME, f0 = was[2] * K.duck0, df = (vol[2] * K.duck1 - f0) / FRAME, c0 = was[2], dc = (vol[2] - c0) / FRAME;
    if (cabin) {
      const { cl, cr, el, er, bay, tin, t } = this, P = this.pipe, Q = this.room; for (let i = 0; i < FRAME; i++) bay[i] = E.shake[i] * G.shake + E.intake[i] * G.intake + B[BUS.clatter][i] * G.clatter + E.gate[i] * G.gate;
      P.feed(0, E.wall); P.feed(1, E.hot); P.feed(3, bay); P.collect(0, tin); for (let i = 0; i < FRAME; i++) tin[i] = tanh(tin[i]); P.feed(2, tin); P.collect(1, el); P.collect(2, er); this.engineComp.run(el, er, FRAME);
      for (let i = 0; i < FRAME; i++) t[i] = 1.2 * (E.whistle[i] * G.whistle + E.flutter[i] * G.flutter) * (e0 + de * i); Q.feed(0, t); for (let i = 0; i < FRAME; i++) t[i] = E.gears[i] * G.gear * (e0 + de * i) + B[BUS.box][i] * (f0 + df * i); Q.feed(1, t);
      const S = [BUS.floor, BUS.fl, BUS.fr, BUS.rl, BUS.rr, BUS.roof, BUS.glass, BUS.belt]; for (let k = 0; k < 8; k++) { const y = B[S[k]]; for (let i = 0; i < FRAME; i++) y[i] *= f0 + df * i; } if (hurt) for (const [k, z] of this.enter) { const y = B[k]; for (let i = 0; i < FRAME; i++) y[i] += z[i] * (c0 + dc * i); } for (let k = 0; k < 8; k++) Q.feed(2 + k, B[S[k]]); Q.collect(0, cl); Q.collect(1, cr);
      for (let i = 0; i < FRAME; i++) { const e = (e0 + de * i) * G.engineOut, f = f0 + df * i; cl[i] += el[i] * e + B[BUS.windL][i] * f; cr[i] += er[i] * e + B[BUS.windR][i] * f; }
      if (hurt) { const { left, right } = K.inside; for (let i = 0; i < FRAME; i++) { const c = c0 + dc * i; cl[i] += left[i] * c; cr[i] += right[i] * c; } }
      // through a hole the engine is heard as it is, not only through the sheet metal
      if (x[C.holeL] + x[C.holeR] > 0) for (const c of [0, 1]) { const y = c ? cr : cl, g = .5 * (x[C.holeL] + x[C.holeR]) * G.engineOut; this.bare[c].run(c ? er : el, t, FRAME); for (let i = 0; i < FRAME; i++) y[i] += t[i] * (e0 + de * i) * g; }
      if (this.meter) this.meter('cabin', cl, cr);
      // the recorder in the car: one small microphone close to its limit, so the parts lean on each other
      this.boxComp.run(cl, cr, FRAME); const q = this.boxEq; for (let c = 0; c < 2; c++) { const y = c ? cr : cl; q[c].run(y, y, FRAME); q[2 + c].run(y, y, FRAME); for (let i = 0; i < FRAME; i++) y[i] = tanh(y[i] + .05) - .0499584; q[4 + c].run(y, y, FRAME); }
      const g0 = Math.sin(Math.PI / 2 * in0) * G.masterIn * K.lift0, dg = (Math.sin(Math.PI / 2 * in1) * G.masterIn * K.lift1 - g0) / FRAME; for (let i = 0; i < FRAME; i++) { const g = g0 + dg * i; L[i] += cl[i] * g; R[i] += cr[i] * g; } if (hurt) { const y = K.inside.deep; for (let i = 0; i < FRAME; i++) { const z = DEEP * y[i] * (c0 + dc * i) * (g0 + dg * i); L[i] += z; R[i] += z; } }
    }
    if (outside) {
      const { ol, or, t } = this, S = this.space.src; ol.fill(0); or.fill(0); this.tail.feed(0, E.wall); this.tail.collect(0, t); for (let i = 0; i < FRAME; i++) t[i] *= G.oTailIn; this.tailComp.run(t, null, FRAME); const sF = S[SRC.front], sR = S[SRC.rear], sB = S[SRC.body], sT = S[SRC.tail], sY = S[SRC.bay], sG = S[SRC.gear], c = B[BUS.clatter];
      for (let i = 0; i < FRAME; i++) { const e = e0 + de * i, f = f0 + df * i; sT[i] = t[i] * G.oTailOut * e; sY[i] = (E.intake[i] * G.oIntake + c[i] * G.oClatter + E.whistle[i] * G.oWhistle + E.flutter[i] * G.oFlutter + E.gate[i] * G.oGate) * e; sG[i] = E.gears[i] * G.oGear * e; sF[i] = B[BUS.front][i] * f; sR[i] = B[BUS.rear][i] * f; sB[i] = B[BUS.body][i] * f; } if (hurt) for (let i = 0; i < FRAME; i++) sB[i] += K.body[i] * (c0 + dc * i);
      const p = this.p1, d = Math.max(1, Math.hypot(p[0], p[1], p[2] - .4)), over = loss(d) - L10, tail = x[C.still] > .5 ? 0 : sst(.2, .9, -p[1] / d) * (1 - sst(10, 25, d)); this.exhaust += (tail - this.exhaust) * (in0 >= 1 || x[C.shot] !== this.shot ? 1 : .012); this.shot = x[C.shot]; const want = db(OUTSIDE.level + over * (over < 0 ? OUTSIDE.close : x[C.still] > .5 ? OUTSIDE.stands : OUTSIDE.far) - OUTSIDE.exhaust * this.exhaust); this.space.run(this.p0, this.p1, x[C.shot], x[C.open], x[C.still] > .5 ? 1.2 : .92, want, ol, or);
      const g0 = Math.cos(Math.PI / 2 * in0), dg = (Math.cos(Math.PI / 2 * in1) - g0) / FRAME; for (let i = 0; i < FRAME; i++) { const g = g0 + dg * i, f = (f0 + df * i) * g, w = cabin && in0 > 0 && in1 > 0 && goal > .5 ? 0 : 1; L[i] += ol[i] * g + (B[BUS.woodL][i] + B[BUS.windL][i] * w) * f; R[i] += or[i] * g + (B[BUS.woodR][i] + B[BUS.windR][i] * w) * f; }
    }
    // ---- master of the film: rumble out, bass in the middle, glue
    this.hp[0].run(L, L, FRAME); this.hp[1].run(R, R, FRAME); const s = this.t; for (let i = 0; i < FRAME; i++) s[i] = .5 * (L[i] - R[i]); this.low.run(s, s, FRAME); for (let i = 0; i < FRAME; i++) { L[i] -= s[i]; R[i] += s[i]; } this.glue.run(L, R, FRAME);
    // ---- start, pause, a car that was put somewhere else: down in 30 ms, up in 70 ms
    const down = silent || moved, to = down ? Math.max(0, level0 - FRAME / (.030 * SR)) : Math.min(1, level0 + FRAME / (.070 * SR)); this.level = to; if (moved && to === 0) { const q = this.rows[ROWS - 1].x; this.jump = q[C.jump]; x.set(q); this.engine.snap(q[C.rpm]); this.clear(true, true); this.inside = q[C.inside]; }
    const g0 = level0 * level0 * was[0] * G.masterOut, dg = (to * to * vol[0] * G.masterOut - g0) / FRAME; for (let i = 0; i < FRAME; i++) { const g = g0 + dg * i; L[i] *= g; R[i] *= g; }
    this.tones.add(L, R, vol[0], this.paused); this.finish(L, R);
  }
  private shot = -1; private exhaust = 0; /** where a crash gets into the cabin */ private enter: [bus: number, y: Float32Array][]; private bare = [new Biquad(design.hp1(900)), new Biquad(design.hp1(900))];
  private finish(L: Float32Array, R: Float32Array) { this.limiter.run(L, R); this.limiter.run(L, R, BLOCK); }
}
