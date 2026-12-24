/** The power unit, live: five cylinders in line, exhaust, intake, turbo, straight-cut gears. The same model as sound_engine.py of the film, rewritten for a stream of blocks.
 *  Firing order 1-2-4-5-3, every 144 degrees: the firing note is order 2.5 (321 Hz at 7700 rpm). Runners of unequal length and small differences between the cylinders leave the half orders
 *  0.5, 1, 1.5 … audible: that is the growl of such an engine. */
import { Biquad, BLOCK, clamp, clip01, design, FRAME, Matrix, Partials, Rand, type Sampler, SIN, sin1, Slow, type SoundSet, SR, sst, Table, type Tape, tanh } from './dsp.ts';
import type { Kit } from './kit.ts';

const TAU = 2 * Math.PI;
/** Revs at which the ignition of the film's engine cuts in, and how each cylinder fills (index = firing position). */
const ORDER = [0, 1, 3, 4, 2], TRIM = [1.00, .94, 1.06, .96, 1.04];
/** Slowest revs of the film. Below them the model needs more than the film knew: the gas leaves a cylinder in nearly the same time at any speed, not over the same angle, and the valve gear does not fall silent. */
const SLOW = 5300;
const TEETH = [37, 34, 31, 29, 27, 25], TYRE_R = .325;

/** What happens to the engine, one block at a time; values at the end of the block, straight lines in between. */
export interface Drive {
  rpm: number; throttle: number; boost: number; gear: number; clutch: number; limiter: boolean; /** ignition 0 | 1 */ spark: number; speed: number; /** share of the wheels off the ground */ air: number; /** vertical acceleration of the body */ jolt: number;
}

// one crank cycle (two turns) as a table: opening of the inlet valves, pressure of the firings on the gears, open wastegate, shaking of the block
const CYC = 2048, wave = (f: (x: number) => number) => { const a = new Float32Array(CYC + 1); for (let i = 0; i <= CYC; i++) a[i] = f(i / CYC); return a; }, frac = (x: number) => x - Math.floor(x);
const INLET = wave(x => { let p = 0; for (let c = 0; c < 5; c++) { const th = frac(x - c / 5 + .5) * 720; if (th < 230) p += TRIM[ORDER[c]] * Math.sin(Math.PI * th / 230) ** 2; } return p; });
const FIRE = wave(x => { let p = 0; for (let c = 0; c < 5; c++) p += TRIM[c] * Math.exp(-(((frac(x - c / 5) * 720 - 75) / 42) ** 2)); return p; });
const GATE = wave(x => { let p = 0; for (let c = 0; c < 5; c++) p += Math.exp(-(((frac(x - c / 5) * 720 - 34) / 26) ** 2)); return p; });
const SHAKE = wave(x => .9 * Math.sin(2 * TAU * x + .4) + .8 * Math.sin(4 * TAU * x + 1.9) + .35 * Math.sin(TAU * x) + .25 * Math.sin(3 * TAU * x + 2));
const BLOW = new Table(u => u * u * Math.exp(2 * (1 - u)), 12, 1536), PUSH = new Table(x => Math.sin(Math.PI * x) ** 2, 1, 512), P17 = new Table(x => x ** 1.7, 5, 1024), P14 = new Table(x => x ** 1.4, 6, 1024);

/** Loud waves run faster at their crests: the front turns into a shock (`lead` seconds per unit of pressure). Four times oversampled. Delay: BLOCK samples. */
class Steepen {
  private h = new Float64Array(81); private hist = new Float32Array(FRAME + 24); private ring = new Float32Array(8192); private x = -1; private u = 0; private i = 0; private next = 0; private k: number;
  constructor(lead: number) {
    this.k = lead * SR * 4; const I0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / 2 / k) ** 2; s += t; } return s; }; let sum = 0;
    for (let i = 0; i < 81; i++) { const q = i - 40, a = q ? Math.sin(Math.PI * q / 4) / (Math.PI * q / 4) : 1; this.h[i] = a * I0(5 * Math.sqrt(1 - (q / 40) ** 2)) / I0(5); sum += this.h[i]; } for (let i = 0; i < 81; i++) this.h[i] /= sum;
  }
  run(x: Float32Array, y: Float32Array) {
    const h = this.h, H = this.hist, R = this.ring, M = R.length - 1, k = this.k, n = FRAME; H.copyWithin(0, n, n + 24); H.set(x, 24); let px = this.x, pu = this.u, next = this.next, i = this.i;
    for (let j = 0; j < n; j++) for (let q = 0; q < 4; q++) {
      // interpolation: the value belongs to the time 10 samples ago
      let a = 0; for (let t = 0, m = q; m < 81; t++, m += 4) a += h[m] * H[j + 24 - t]; let u = 4 * a; if (u > 4.6) u = 4.6;
      const w = i - k * u, z = w > px ? w : px; if (next <= z) { const g = (u - pu) / (z - px + 1e-9); while (next <= z) { R[next & M] = pu + (next - px) * g; next++; } } px = z; pu = u; i++;
    }
    this.x = px; this.u = pu; this.next = next; this.i = i; let o = i - 4 * n - 4 * BLOCK;                                       // the look-ahead that a pressure of 4.6 needs, and the delay of both filters, fit into one block
    for (let j = 0; j < n; j++, o += 4) { let a = h[40] * R[(o + 40) & M]; for (let m = 0; m < 40; m++) a += h[m] * (R[(o + m) & M] + R[(o + 80 - m) & M]); y[j] = a; }
    if (i > 1 << 28) { const d = i & ~M; this.i -= d; this.next -= d; this.x -= d; }
  }
}

export class Engine {
  /** Dry signals of the current frame: exhaust gas in the runners, noise of the engine bay in three parts, gears, turbo. */
  readonly runner = Array.from({ length: 5 }, () => new Float32Array(FRAME)); readonly intake = new Float32Array(FRAME); readonly shake = new Float32Array(FRAME); readonly gate = new Float32Array(FRAME); readonly gears = new Float32Array(FRAME); readonly whistle = new Float32Array(FRAME); readonly flutter = new Float32Array(FRAME);
  /** Pressure wave after the pipe has made it steep, and the same with the hiss of the jet: what goes down the pipe under the floor and out of the tail. */
  readonly hot = new Float32Array(FRAME); readonly wall = new Float32Array(FRAME);
  /** Written by the sampler: knocks of the valve gear, shots in the exhaust. */
  readonly clatter = new Float32Array(FRAME); readonly bangs = new Float32Array(FRAME);
  /** Curves for whoever wants to show them. */
  rpm = 900; load = 0; boost = 0; turbo = .34; spark = 1; shots = 0;

  private r = new Rand(21); private col = new Float32Array(FRAME); private flow = new Float32Array(FRAME); private late = new Float32Array(FRAME); private hp18 = new Biquad(design.hp1(18)); private lpFlow = new Biquad(design.lp1(1800)); private steep = new Steepen(.00042); private runners: Matrix;
  private th = new Float64Array(5); private A = new Float64Array(5); private D = new Float64Array(5); private J = new Float64Array(5); private W = new Float64Array(5); private cyc = 0; private count = 0; private time = 0; private cutAt = -9; private thr = 0; private thrSlow = 0; private thrTorque = 0; private noise = new Slow([2.5, 13, 34, 60, 18, 11, 1.6, 7, 30, 42, 14, 9, 12], 32);
  private hpIn = new Biquad(design.hp1(30)); private bpIn = new Biquad(design.bp1(120, 4200)); private eqIn = [new Biquad(design.peq(255, 1.4, 4)), new Biquad(design.peq(610, 1.6, 6)), new Biquad(design.peq(1180, 1.8, 5))]; private pulse = new Float32Array(BLOCK); private tone = new Float32Array(BLOCK);
  private mode: Float64Array; private modeZ: Float64Array; private modes: number; private wheelTurn = 0; private outTurn = 0; private gearP = new Partials([16, 34, 60, 18, 40, 9, 18, 28, 40], .55, 26); private whP = [new Partials([55], .35, 25), new Partials([30], .3, 27), new Partials([120], .1, 28)]; private press = new Float32Array(BLOCK); private torque = 0;
  private lift = { on: false, t: 0, a: 0, f: 38, q: 0, open: 1 }; private wasThr = 0; private ringT = 9; private ringUp = true; private blipT = 9; private jolt = 0; private hush = new Float32Array(FRAME);
  private K: { clatter: SoundSet; valve: SoundSet; bang: SoundSet }; private g: Record<string, number>; private sampler: Sampler; private busClatter: number; private busBang: number; private five = new Float32Array(BLOCK); private high = 0; private bigAt = -9; /** heard in the cabin: the flutter comes through the bulkhead */ cabin = true;
  private tapes: Record<'jet' | 'white' | 'gate' | 'gearRub' | 'gearRattle' | 'air' | 'flutter' | 'flutterIn', Tape>;

  constructor(kit: Kit, sampler: Sampler, busClatter: number, busBang: number) {
    const runner = kit.ir('ir_runner'), shake = kit.meta.shake; this.g = kit.g; this.sampler = sampler; this.busClatter = busClatter; this.busBang = busBang; sampler.bus[busClatter] = this.clatter; sampler.bus[busBang] = this.bangs; this.runners = new Matrix(FRAME, 5, 1); for (let c = 0; c < 5; c++) this.runners.route(c, 0, runner[ORDER[c]]); this.K = { clatter: sampler.set('clatter'), valve: sampler.set('valve'), bang: sampler.set('bang') };
    this.tapes = { jet: kit.tape('jet'), white: kit.white(), gate: kit.tape('gate'), gearRub: kit.tape('gearRub'), gearRattle: kit.tape('gearRattle'), air: kit.tape('air'), flutter: kit.tape('flutter'), flutterIn: kit.tape('flutter_in') };
    this.modes = shake.f.length; this.mode = new Float64Array(this.modes * 4); this.modeZ = new Float64Array(this.modes * 2); shake.f.forEach((f, i) => { const k = Math.exp(-1 / shake.tau[i] / SR), p = i * 1.7; this.mode.set([k * Math.cos(TAU * f / SR), k * Math.sin(TAU * f / SR), shake.a[i] * Math.cos(p), shake.a[i] * Math.sin(p)], i * 4); });
    for (let c = 0; c < 5; c++) this.th[c] = 720 - 144 * c - 1;
  }

  /** The car was put somewhere else: revs without the way between. */
  snap(rpm: number) { this.rpm = rpm; this.thr = this.thrSlow = this.thrTorque = this.load = 0; this.ringT = this.blipT = 9; this.lift.on = false; }
  /** The gear lever has moved: spark cut and dogs dragging the revs down, or a stab on the throttle. */
  shift(up: boolean) { this.ringT = up ? -.090 : -.185; this.ringUp = up; if (!up) this.blipT = 0; }
  /** A flame from the tail pipe, asked for by the physics. The engine has fired many shots of its own at such moments: then this is one of them. */
  backfire(strength: number) { if (this.time - this.bigAt > .035) this.shot(.55 + .9 * strength); }
  /** Something explodes in the pipe. */
  shot(strength: number, late = 0) { this.shots++; if (strength > .5) this.bigAt = this.time; this.sampler.play(this.K.bang, this.r.int(this.K.bang.count), this.busBang, clamp(strength, .08, 2.4), late); }

  /** One firing of the cylinder at position c, `at` samples into the block. */
  private fire(c: number, at: number, load: number, rpm: number, spark: number, limiter: boolean) {
    const r = this.r, k = ++this.count, soft = Math.pow(1 - load, 1.4), w = r.normal() + .35 * this.W[c]; this.W[c] = w; const cut = limiter && k % 3 !== 0, fuel = spark >= .5 && !cut ? 1 : 0, now = this.time + at / SR; if (!fuel) this.cutAt = now; const back = now - this.cutAt;
    let a = clamp(1 + (.085 + .17 * soft) * w, .15, 2.2); if (r.next() < .035 * soft) a *= .25; a *= TRIM[ORDER[c]]; if (back > 0 && back < .035) a *= 1.35;
    // at idle the cylinders hold little: the film never went below 5000 rpm
    const fill = .42 + .58 * sst(900, 4200, rpm + 2600 * load);
    this.A[c] = a * fill * (.13 + .87 * fuel * (.42 + .58 * load)); this.D[c] = a * fill * (.35 + .65 * load); this.J[c] = Math.abs(r.normal()) * (2 + 7 * soft) + r.normal() * 1.2;
    const e = rpm > SLOW ? Math.pow(rpm / 7000, 1.4) : .677 * Math.pow(Math.max(rpm, 300) / SLOW, .8), s = this.sampler; s.play(this.K.clatter, c, this.busClatter, a * (.35 + .65 * load * fuel) * r.lognormal(0, .30) * e, at + .0009 * SR); s.play(this.K.valve, r.int(6), this.busClatter, .5 * r.lognormal(0, .4) * e, at + (.0011 + .0002 * r.normal()) * SR); s.play(this.K.valve, r.int(6), this.busClatter, .5 * r.lognormal(0, .4) * e, at + (.0023 + .0002 * r.normal()) * SR);
    // unburnt charge going off in the pipe: on the overrun, after the spark cut, on the limiter
    const after = back > .004 && back < .045, over = clip01((.20 - load) / .20) * (rpm > 4700 ? 1 : 0) * (.35 + 1.3 * sst(-.3, .8, this.noise.v[6])), p = after ? .42 : over * .13; if (r.next() < p) { const big = after || r.next() < .20; this.shot(big ? r.lognormal(Math.log(.95), .38) : r.lognormal(Math.log(.24), .50), at + r.range(.001, .004) * SR); }
  }

  /** Generates one block; `at` = 0 or BLOCK, the half of the frame. */
  block(d: Drive, at: number) {
    const N = BLOCK, dt = N / SR, n = this.noise, v = n.v, s = n.d; n.next(); this.time += dt;
    // ---- the driver's foot and the revs, 375 times a second
    let foot = d.throttle; this.blipT += dt; const b = this.blipT; if (b < .3) { foot = Math.max(foot, .95 * Math.exp(-(((b - .062) / .040) ** 2))); foot *= 1 - .9 * Math.exp(-(((b - .150) / .022) ** 2)); }
    const thr0 = this.thr, k24 = 1 - Math.exp(-TAU * 24 * dt), thr = this.thr += (foot - thr0) * k24; this.thrSlow += (thr - this.thrSlow) * (1 - Math.exp(-TAU * 1.2 * dt)); this.thrTorque += (40 * (thr - this.thrSlow) - this.thrTorque) * (1 - Math.exp(-TAU * 9 * dt)); this.jolt += (clamp(d.jolt, -12, 14) - this.jolt) * (1 - Math.exp(-TAU * 14 * dt));
    let rpm = d.rpm + clip01(d.rpm / 3000) * (16 * v[0] + 16 * v[1] + 9 * v[2]) - 2.5 * this.jolt + this.thrTorque; this.ringT += dt; const g = this.ringT; if (g > 0 && g < .6) rpm += this.ringUp ? -150 * Math.exp(-g / .075) * Math.sin(TAU * 9.5 * g) : 110 * Math.exp(-g / .085) * Math.sin(TAU * 8.5 * g); if (rpm < 0) rpm = 0;
    const boost = d.boost * .92, load0 = this.load, way = thr * (.55 + .45 * sst(4200, 6200, rpm)) * (1 - .55 * d.air), load1 = clip01(way) * (.55 + .45 * clip01(boost / .95)), spin = .34 + .70 * way * Math.min(rpm / 7600, 1.05); this.turbo += (spin - this.turbo) * dt / (spin > this.turbo ? .22 : .80); this.boost = boost; this.high = Math.max(boost, this.high * Math.exp(-dt / .20)); this.spark = d.spark;
    // ---- exhaust: gas pressed out of the five cylinders. Blow-down at first, then the piston pushes
    const flow = this.flow, dth0 = this.rpm * 6 / SR, dth1 = rpm * 6 / SR, dd = (dth1 - dth0) / N, dl = (load1 - load0) / N, BL = BLOW.v, bk = BLOW.k, PU = PUSH.v, pk = PUSH.k / 240, slim = rpm < SLOW ? bk * Math.pow(SLOW / Math.max(rpm, 600), .62) : bk; for (let i = at; i < at + N; i++) flow[i] = 0;
    for (let c = 0; c < 5; c++) {
      const y = this.runner[c]; let th = this.th[c], A = this.A[c], D = .20 * this.D[c], J = this.J[c], w = dth0, l = load0;
      for (let i = at; i < at + N; i++) {
        w += dd; l += dl; th += w; if (th >= 720) { th -= 720; this.fire(c, i - at, l, rpm, d.spark, d.limiter); A = this.A[c]; D = .20 * this.D[c]; J = this.J[c]; }
        const t = th - J; let q = 0;
        if (t > 0) { const u = t / (25 - 7 * l) * slim; if (u < 1536) { const j = u | 0; q = A * (BL[j] + (BL[j + 1] - BL[j]) * (u - j)); } if (t > 25 && t < 265) { const x = (t - 25) * pk, j = x | 0; q += D * (PU[j] + (PU[j + 1] - PU[j]) * (x - j)); } }
        y[i] = q; flow[i] += q;
      }
      this.th[c] = th;
    }
    // ---- everything that follows the crank: inlet valves, wastegate, shaking of the block, firings on the gears
    const cyc0 = this.cyc, dc0 = this.rpm / 120 / SR, dc = (rpm / 120 / SR - dc0) / N, pulse = this.pulse, press = this.press, gate = this.gate, open = sst(.72, .92, boost), wob = .5 / TAU, sh0 = v[4] * wob, shd = s[4] * wob; let cyc = cyc0, w = dc0; const shk = this.hush, five = this.five;
    for (let i = 0; i < N; i++) { w += dc; cyc += w; if (cyc >= 1) cyc -= 1; const x = cyc * CYC, j = x | 0, f = x - j; pulse[i] = INLET[j] + (INLET[j + 1] - INLET[j]) * f; press[i] = FIRE[j] + (FIRE[j + 1] - FIRE[j]) * f; gate[at + i] = GATE[j] + (GATE[j + 1] - GATE[j]) * f; let y = x + (sh0 + shd * i) * CYC; if (y < 0) y += CYC; else if (y >= CYC) y -= CYC; const m = y | 0; shk[i] = SHAKE[m] + (SHAKE[m + 1] - SHAKE[m]) * (y - m); five[i] = SIN[((cyc * 20480) | 0) & 4095]; } this.cyc = cyc;
    { const T = this.tapes.gate, D = T.d, M = D.length - 1, p = T.p; if (open > 0) for (let i = 0; i < N; i++) gate[at + i] *= D[(p + i) & M] * open; else gate.fill(0, at, at + N); T.skip(); }
    // ---- shaking of the block through its mounts: seven modes of the shell
    { const q = (rpm / 7000) ** 2, a0 = (.45 + .55 * load0) * q * (1 + .35 * v[5]), a1 = (.45 + .55 * load1) * q * (1 + .35 * (v[5] + s[5] * N)), da = (a1 - a0) / N, o = this.shake; let a = a0; for (let i = 0; i < N; i++) { shk[i] *= a; a += da; o[at + i] = 0; }
      for (let m = 0; m < this.modes; m++) { const c = this.mode[4 * m], e = this.mode[4 * m + 1], gc = this.mode[4 * m + 2], gs = this.mode[4 * m + 3]; let x = this.modeZ[2 * m], y = this.modeZ[2 * m + 1]; for (let i = 0; i < N; i++) { const t = x * c - y * e + shk[i]; y = x * e + y * c; x = t; o[at + i] += y * gc + x * gs; } this.modeZ[2 * m] = x; this.modeZ[2 * m + 1] = y; } }
    // ---- intake: hollow roar through the scoop and the air box, only with an open throttle
    { this.hpIn.run(pulse); const t = this.tone, T = this.tapes.white, W = T.d, M = W.length - 1, p = T.p, G = this.g.intakePulse, h = .85 * Math.pow(Math.max(thr, 0), 1.2), e0 = 1.3 * thr0 * Math.exp(.25 * v[3]), e1 = 1.3 * thr * Math.exp(.25 * (v[3] + s[3] * N)), de = (e1 - e0) / N; let e = e0; for (let i = 0; i < N; i++) { const q = pulse[i] * G; e += de; t[i] = .45 * tanh(q * e) + h * W[(p + i) & M] * (q > -.35 ? P14.at(.35 + q) : 0); } T.skip(); this.bpIn.run(t); for (const f of this.eqIn) f.run(t); const y = this.intake, lv = (x: number) => (.05 + .95 * Math.pow(Math.max(x, 0), 1.5)) * Math.pow(rpm / 7500, 1.5), l0 = lv(thr0), l1 = lv(thr); for (let i = 0; i < N; i++) y[at + i] = t[i] * (l0 + (l1 - l0) * i / N); }
    this.gearbox(d, at, load1, press); this.turbine(at, load1); this.rpm = rpm; this.load = load1; this.wasThr = thr;
  }

  /** Straight-cut gears: the wheel of the selected gear, transfer case, final drive. The teeth are pressed together by the firing pulses, so the whine carries the roughness of the engine. */
  private gearbox(d: Drive, at: number, load: number, press: Float32Array) {
    const N = BLOCK, n = this.noise, v = n.v, y = this.gears, wheel = d.speed / (TAU * TYRE_R), out = wheel * 4.89 * (1 + .006 * v[7] + .003 * v[8]), P = this.gearP; P.next(); y.fill(0, at, at + N); const go = d.speed > .15 ? 1 : 0;
    const tq = Math.abs(load * 1.15 - .16) * (.2 + .8 * d.spark) * (1 - .8 * d.clutch) * (d.gear === 0 ? 0 : 1); this.torque += (tq - this.torque) * (1 - Math.exp(-TAU * 40 * N / SR)); if (!go) return;
    const teeth = d.gear < 0 ? 40 : TEETH[clamp(d.gear, 1, 6) - 1], sel = d.gear === 0 ? 0 : 1;
    P.add(0, out * teeth, sel, y, at); P.add(1, out * teeth * 2, .50 * sel, y, at); P.add(2, out * teeth * 3, .26 * sel, y, at); P.add(3, out * 33, .50, y, at); P.add(4, out * 66, .24, y, at); P.add(5, out * 9, .60, y, at); P.add(6, out * 18, .36, y, at); P.add(7, out * 27, .22, y, at); P.add(8, out * 45, .10, y, at);
    const a = (.12 + .88 * Math.pow(this.torque, .8)) * Math.pow(d.speed / 28, 1.1), rough = Math.exp(.38 * v[9]), rough1 = Math.exp(.38 * (v[9] + n.d[9] * N)), R = this.tapes.gearRub, Q = this.tapes.gearRattle, rd = R.d, qd = Q.d, M = rd.length - 1, rp = R.p, qp = Q.p, dOut = out / SR, dWheel = wheel / SR, fk = 1.5 * (.35 + .65 * load), chat = (1 - load) * .45; let po = this.outTurn, pw = this.wheelTurn;
    for (let i = 0; i < N; i++) {
      po += dOut; if (po >= 1) po -= 1; pw += dWheel; if (pw >= 1) pw -= 1; const e = rough + (rough1 - rough) * i / N, p = (.25 + press[i] * fk) * e * (1 + .34 * SIN[(po * 4096) | 0] + .20 * SIN[((po * 8192 + 652) | 0) & 4095] + .14 * SIN[((pw * 16384) | 0) & 4095]), c = SIN[((po * 16384) | 0) & 4095], x = p > .3 ? (p - .3) * .30 : 0;
      y[at + i] = (y[at + i] * p + rd[(rp + i) & M] * x + (c > 0 ? qd[(qp + i) & M] * c * c * c * chat : 0)) * a;
    }
    this.outTurn = po; this.wheelTurn = pw; R.skip(); Q.skip();
  }

  /** Whistle of the compressor, hiss of the air, and the flutter when the throttle shuts against the boost. */
  private turbine(at: number, load: number) {
    const five = this.five, N = BLOCK, dt = N / SR, v = this.noise.v, w = this.whistle, f = this.flutter, T = this.turbo, P = this.boost, F = 9300 * T * (1 + .004 * v[11]), L = this.lift; w.fill(0, at, at + N); f.fill(0, at, at + N); for (const p of this.whP) p.next();
    const am = (1 + .30 * v[10]) * Math.pow(clip01(T - .30), 1.6); this.whP[0].add(0, F, am, w, at); this.whP[1].add(0, F / 6, .20 * am, w, at);
    { const A = this.tapes.air, D = A.d, M = D.length - 1, p = A.p, h = .85 * clip01(T - .35) ** 2 * (.25 + .75 * P); const beat = .30 * load; for (let i = 0; i < N; i++) w[at + i] = w[at + i] * (1 + beat * five[i]) + D[(p + i) & M] * h * (1 + .35 * five[i]); A.skip(); }
    // surge: the air runs back through the wheel, 35 times a second and slowing down
    if (this.thr < .30 && this.wasThr >= .30 && this.high > .34) this.surge(this.high);
    if (L.on) {
      const Z = this.cabin ? this.tapes.flutterIn : this.tapes.flutter, D = Z.d, M = D.length - 1, p = Z.p, e = Math.pow(L.a, 1.3), tau = .10 + .13 * L.a; if (this.thr > .45 && L.t > .06) L.open = 0; const shut = L.open; this.hold += (shut - this.hold) * (1 - Math.exp(-TAU * 25 * dt)); let q = L.q; const rate = L.f * Math.exp(-L.t / 1.3) * (1 + .05 * v[12]) / SR, lv = e * Math.exp(-L.t / tau) * this.hold, lv1 = e * Math.exp(-(L.t + dt) / tau) * this.hold; let mid = 0;
      for (let i = 0; i < N; i++) { q += rate; const c = .5 - .5 * sin1(q + .25), a = c * Math.sqrt(c) * (1 + .1 * (c - 1)); mid = a; f[at + i] = D[(p + i) & M] * a * (lv + (lv1 - lv) * i / N); } this.whP[2].add(0, 1250 - 260 * mid, .14 * lv * mid, f, at); Z.skip(); L.q = q % 1; L.t += dt; if (L.t > .75 || (this.hold < .01 && !L.open)) L.on = false;
    }
  }
  private hold = 1;
  surge(strength: number) { const L = this.lift; if (L.on && L.t < .15) return; L.on = true; L.t = 0; L.a = clamp(strength, .3, 1.05); L.f = this.r.range(34, 41); L.q = 0; L.open = 1; this.hold = 1; }

  /** Starts a new frame: empties what the sampler writes to. */
  begin() { this.clatter.fill(0); this.bangs.fill(0); }

  /** After both blocks of a frame and the sampler: runners, collector, steep wave, jet. */
  frame() {
    const N = FRAME, col = this.col, wall = this.wall, hot = this.hot, flow = this.flow, late = this.late, B = this.bangs, k = this.g.collector; for (let c = 0; c < 5; c++) this.runners.feed(c, this.runner[c]); this.runners.collect(0, col); this.hp18.run(col, col, N); for (let i = 0; i < N; i++) col[i] = col[i] * k + 1.5 * B[i]; this.steep.run(col, hot);
    // the jet hisses in time with the gas; it waits for the wave, which took BLOCK samples longer
    for (let i = 0; i < N; i++) flow[i] = flow[i] > 0 ? flow[i] / 1.2 : 0; this.lpFlow.run(flow, flow, N); const T = this.tapes.jet, D = T.d, M = D.length - 1, p = T.p, g = .24 * (.30 + .70 * this.load); for (let i = 0; i < N; i++) { const q = i < BLOCK ? late[i] : flow[i - BLOCK]; wall[i] = hot[i] + g * D[(p + i) & M] * P17.at(q); } for (let i = 0; i < BLOCK; i++) late[i] = flow[i + N - BLOCK]; T.skip(N);
  }
}
