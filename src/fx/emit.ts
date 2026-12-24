/**
 * What leaves the wheels in the time between two pictures: a short list of jobs for the graphics card, which makes the single drops out of them.
 * Works in fixed steps of time and takes all chance from the clock of the car, so a replay throws the same water as the drive.
 */
import type { FrameInput } from '../render/parts';
import { CAR } from '../physics/params';
import { surfacePoint, Track } from '../world/track';

export const TICK = 1 / 240, JOB = 24, DROP_JOBS = 640, PUFF_JOBS = 320;
/** What a job makes. 1 – 5 drops: off the tread, beside the tyre, out of puddles, beside the bonnet, in front of a sliding wheel. 6 and 8 solid bits: dirt, leaves. From 10 on mist: behind the wheels, off the sheets, off the water beside the bonnet, tyre steam, exhaust, dark puff. */
export const KIND = { tread: 1, side: 2, sheet: 3, bow: 4, plough: 5, mud: 6, leaf: 8, mist: 10, skin: 11, front: 12, steam: 13, haze: 15, soot: 16 } as const;
/** The wheels every 1/120 s, for the sheets: a ring of 256 moments with 4 wheels each, then the wheels right now. */
export const MOMENTS = 256, SLOT = 16, SLOTS = MOMENTS * 4 + 4, STRIPS = 2048; const SKIN_LIFE = .85;

const clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const hash = (a: number, b: number) => { let x = Math.imul(a ^ Math.imul(b, 0x9E3779B1), 0x85EBCA6B); x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35); return (x ^ (x >>> 16)) >>> 0; };
/** numbers per wheel in a snapshot: place, direction of the way, speed over the ground, speed of the tread, water, dirt, soft, on the ground, slope of the ground, heading of the wheel, slip along and across */
const W = 17, CARV = 4 * W, TIP = CARV + 3, SNAP = TIP + 9;
/** mouth of the exhaust, middle of the rear bumper (car space) */
const MOUTH = [.4125, -1.99, .33], TAIL = [0, -1.75, .1];
interface Aim { fx?: number; fy?: number; v?: number; hx?: number; hy?: number; spin?: number; water?: number; p?: number[] }

/** How much of everything, 1 = as chosen below. The film shows about a third of the water that such a car moves; the game shows more of it. */
export const AMOUNT = { tread: 3, side: 3, sheet: .9, bow: 5, mist: .85, veil: .45, skin: .30, skinMist: 4.2, frontMist: 2.2, plough: 1.6, steam: 1, haze: 2.6, soot: 1 };

export class Emitter {
  readonly f = new Float32Array((DROP_JOBS + PUFF_JOBS) * JOB); readonly u = new Uint32Array(this.f.buffer);
  /** jobs and births of this picture */
  dropJobs = 0; puffJobs = 0; drops = 0; puffs = 0; /** clock of the car */ now = 0; /** true: the clock has jumped, everything in the air is gone */ fresh = true;
  /** wheels at the moments of the last seconds; which of them are new (first, number); pieces of sheets to draw */
  readonly slots = new Float32Array(SLOTS * SLOT); fresh0 = 0; fresh1 = 0; readonly strips = new Uint32Array(STRIPS); stripCount = 0; private moment = 0;
  private a = new Float64Array(SNAP); private b = new Float64Array(SNAP); private last = NaN; private sd = [0, 0, 0, 0].map(() => ({ s: NaN, d: 0 })); private ground = surfacePoint(); private n = { x: 0, y: 0, z: 1 }; private film = 1; private haze = 0; /** fine mist that all wheels make now, m2 per second */ veil = 0; /** how many drops of the full number there may be, 0 .. 1: each one stands for more water then */ room = 1; private way = [0, 0, 0, 0];

  reset() { this.last = NaN; for (const q of this.sd) q.s = NaN; }

  /** The four wheels as they are now. */
  private look(i: FrameInput, o: Float64Array) {
    const c = i.state!, m = i.car, T = Track.last, v = Math.hypot(c.vx, c.vy), lost = c.wheels.every(w => w.x === 0 && w.y === 0);
    for (let k = 0; k < 4; k++) {
      const w = c.wheels[k], at = k * W, a = c.yaw + w.steer; let { x, y, z, water, dirt, soft } = w, on = w.contact;
      if (lost) { const lx = k & 1 ? CAR.trackHalf : -CAR.trackHalf, ly = k < 2 ? CAR.yFront : CAR.yRear; x = m[0] * lx + m[4] * ly + m[12]; y = m[1] * lx + m[5] * ly + m[13]; z = w.z; on = true; }
      let gx = 0, gy = 0; if (T) { const q = this.sd[k]; T.project(x, y, Number.isFinite(q.s) ? q.s : c.s, q); const n = T.normal(q.s, q.d, this.n, .35); gx = -n.x / n.z; gy = -n.y / n.z; if (lost) { const g = T.surface(q.s, q.d, this.ground); water = g.water; dirt = g.dirt; soft = g.soft; } }
      const hx = Math.sin(a), hy = Math.cos(a), rx = x - c.x, ry = y - c.y, wx = c.vx + (lost ? 0 : c.yawRate * ry), wy = c.vy - (lost ? 0 : c.yawRate * rx), wv = Math.hypot(wx, wy), roll = wv > 2.5, back = wx * hx + wy * hy < 0 ? -1 : 1, fx = roll ? wx / wv : hx * back, fy = roll ? wy / wv : hy * back; o[at + 13] = hx; o[at + 14] = hy; o[at + 15] = w.slipLong; o[at + 16] = w.slipLat; o[at] = x; o[at + 1] = y; o[at + 2] = z; o[at + 3] = fx; o[at + 4] = fy; o[at + 5] = wv; o[at + 6] = w.spinVel * CAR.tyreR; o[at + 7] = water; o[at + 8] = dirt; o[at + 9] = soft; o[at + 10] = on ? 1 : 0; o[at + 11] = gx; o[at + 12] = gy;
    }
    o[CARV] = c.vx; o[CARV + 1] = c.vy; o[CARV + 2] = c.vz; for (let k = 0; k < 3; k++) { o[TIP + k] = m[k] * MOUTH[0] + m[4 + k] * MOUTH[1] + m[8 + k] * MOUTH[2] + m[12 + k]; o[TIP + 3 + k] = m[k] * TAIL[0] + m[4 + k] * TAIL[1] + m[8 + k] * TAIL[2] + m[12 + k]; o[TIP + 6 + k] = m[4 + k]; } return v;
  }

  /** Fills the jobs of this picture. */
  step(i: FrameInput) {
    this.dropJobs = this.puffJobs = this.drops = this.puffs = 0; this.fresh0 = this.fresh1 = this.moment; const c = i.state; if (!c) return; const t = this.now = c.t; this.fresh = false;
    if (!(t >= this.last && t - this.last < .4)) { this.fresh = true; for (const q of this.sd) q.s = NaN; this.look(i, this.a); this.last = t; this.dry(t); return; }
    if (t === this.last) return; this.look(i, this.b); const a = this.a, b = this.b, span = t - this.last; if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 25) { this.fresh = true; a.set(b); this.last = t; this.dry(t); return; }
    this.film = .55 + .45 * clamp(i.rain * 1.6); const k1 = Math.floor(t / TICK), k0 = Math.floor(this.last / TICK);
    for (let k = k0 + 1; k <= k1; k++) { const e = (k * TICK - this.last) / span, e0 = e - TICK / span; for (let w = 0; w < 4; w++) { if (k > k1 - 24) this.wheel(k, w, Math.max(e0, 0), e, a, b); if (!(k & 1)) this.slot((k / 2 % MOMENTS) * 4 + w, w, k * TICK, e, a, b); } if (!(k & 1)) this.moment = k / 2; if (k > k1 - 24) this.car(k, i, Math.max(e0, 0), e, a, b); this.veil += (this.haze - this.veil) * TICK / .22; this.haze = 0; }
    this.fresh1 = this.moment; for (let w = 0; w < 4; w++) this.slot(MOMENTS * 4 + w, w, t, 1, a, b); this.sheets(t); this.last = t; this.a = b; this.b = a;
  }

  /** No water in the air. */
  private dry(t: number) { this.veil = 0; this.slots.fill(0); this.stripCount = 0; this.moment = this.fresh0 = this.fresh1 = Math.floor(t / TICK / 2); }

  /** One wheel at one moment. The way it has made since the start tells which part of the pattern it throws. */
  private slot(n: number, w: number, t: number, e: number, a: Float64Array, b: Float64Array) {
    const f = this.slots, o = n * SLOT, at = w * W, g = (n: number) => a[at + n] + (b[at + n] - a[at + n]) * e, fx = g(3), fy = g(4), l = 1 / (Math.hypot(fx, fy) || 1), v = g(5), h = g(7), now = n >= MOMENTS * 4, before = (this.moment % MOMENTS * 4 + w) * SLOT;
    const deep = clamp((h - .002) / .024, 0, 1.6) * clamp((Math.abs(v) - 2) / 9) * (g(10) < .5 ? 0 : 1) * (1 - .8 * g(9)), step = v * (t - f[before + 3]), way = f[before + 15] + (step > -2 && step < 8 ? step : 0);
    f[o] = g(0); f[o + 1] = g(1); f[o + 2] = g(2); f[o + 3] = t; f[o + 4] = fx * l; f[o + 5] = fy * l; f[o + 6] = v; f[o + 7] = h; f[o + 8] = g(11); f[o + 9] = g(12); f[o + 10] = g(6); f[o + 11] = deep * AMOUNT.skin * (w > 1 ? 1.1 : 1); f[o + 12] = w & 1 ? 1 : -1; f[o + 13] = w > 1 ? 1 : 0; f[o + 14] = 0; f[o + 15] = now ? way : way % 1000;
  }

  /** Which moments have water between them: list of pieces, each is one strip of triangles. */
  private sheets(t: number) {
    const f = this.slots, out = this.strips, N = MOMENTS, first = Math.max(this.moment - Math.floor(SKIN_LIFE / TICK / 2), 0); let n = 0;
    for (let w = 0; w < 4; w++) for (let m = first; m <= this.moment; m++) {
      const a = (m % N) * 4 + w, b = m === this.moment ? N * 4 + w : ((m + 1) % N) * 4 + w; if (!(f[a * SLOT + 11] > 0 || f[b * SLOT + 11] > 0) || t - f[a * SLOT + 3] > SKIN_LIFE) continue;
      for (let k = 0; k < (w < 2 ? 2 : 1) && n < STRIPS; k++) out[n++] = a | b << 11 | k << 22;
    }
    this.stripCount = n;
  }

  private wheel(k: number, w: number, e0: number, e1: number, a: Float64Array, b: Float64Array) {
    const at = w * W, g = (n: number) => a[at + n] + (b[at + n] - a[at + n]) * e1; if (g(10) < .5) return;
    const v = g(5), U = g(6), speed = Math.max(Math.abs(v), Math.abs(U) * .7), h = g(7), soft = g(9), wet = this.film * (1 - .85 * soft), rear = w > 1 ? 1 : 0; if (speed < 1.5) return;
    const q = Math.min(speed / 30, 1.5) ** 1.6, deep = clamp((h - .0025) / .024, 0, 1.8), film = ((.0011 + h) / .0011) ** .4;
    const put = (kind: number, area: number, count: number, aim?: Aim) => this.job(kind, k, w, area * TICK, count * TICK, e0, e1, a, b, aim), slipL = Math.abs(g(15)), slipQ = Math.abs(g(16)), slide = Math.hypot(slipL, slipQ), dirt = g(8);
    // m² of drops per second and how many of them are drawn
    put(KIND.tread, .30 * (rear ? 1.3 : 1) * q * film * wet * AMOUNT.tread, 2300 * Math.min(q, 1.2) * (1 + .15 * film));
    put(KIND.side, .44 * q * wet * AMOUNT.side, 2000 * Math.min(q, 1.2));
    if (deep > 0) put(KIND.sheet, (rear ? 5.1 : 8.9) * q * deep * AMOUNT.sheet, (rear ? 6000 : 10000) * Math.min(q, 1.2) * Math.min(deep, 1.2));
    if (deep > .12 && !rear) put(KIND.bow, .5 * q * deep * AMOUNT.bow, 12000 * Math.min(q, 1.2) * Math.min(deep, 1.2));
    if (deep > 0) put(KIND.skin, (rear ? .6 : 1) * q * deep * AMOUNT.skinMist, (rear ? 900 : 1600) * Math.min(q * 1.3, 1) * Math.min(deep, 1));
    if (deep > .12 && !rear) put(KIND.front, q * deep * AMOUNT.frontMist, 300 * Math.min(q * 1.3, 1) * Math.min(deep, 1));
    const fine = 3.9 * q * (rear ? 1.25 : .75) * (1 + 2.2 * clamp(h / .025, 0, 1.3)) * wet; this.haze += fine * AMOUNT.veil; put(KIND.mist, fine * AMOUNT.mist, 1300 * Math.min(q * 1.3, 1) * (1 + .5 * Math.min(deep, 1)));
    // a wheel that slides ploughs the water sideways, rubs steam out of the road and throws the tread back
    const across = clamp((slipQ - 1.2) / 9), rub = clamp((slide - 1.5) / 13, 0, 1.3); if (across > 0) put(KIND.plough, 1.5 * across * wet * AMOUNT.plough, 5200 * across * wet, { water: Math.min(slipQ, 16) });
    if (rub > 0 && soft < .8) { const sx = g(3) * v - g(13) * U, sy = g(4) * v - g(14) * U, l = Math.hypot(sx, sy) || 1; put(KIND.steam, 2.6 * rub * (1 - soft) * AMOUNT.steam, 420 * Math.min(rub, 1), { fx: sx / l, fy: sy / l, spin: .30 * Math.min(l, 18), hx: g(3), hy: g(4), v: v * .38 }); }
    // dirt that sticks to the tread, much more of it beside the road and when the wheel spins or slides
    const src = clamp(dirt + soft * 1.2) + .05 * wet; put(KIND.mud, .01, 900 * src * Math.min(1.4, .25 + speed / 26 + slide / 9) * (.55 + .9 * hash(k >> 4, w) / 4294967296)); if (soft > .25) put(KIND.leaf, .01, 26 * soft * Math.min(1, speed / 14));
  }

  private gas = 0;
  /** Exhaust and what the air behind the car lifts from the road. */
  private car(k: number, i: FrameInput, e0: number, e1: number, a: Float64Array, b: Float64Array) {
    const c = i.state!, at = (n: number, e: number) => a[n] + (b[n] - a[n]) * e, v = Math.hypot(c.vx, c.vy), dx = v > .5 ? c.vx / v : 0, dy = v > .5 ? c.vy / v : 1, bx = -at(TIP + 6, e1), by = -at(TIP + 7, e1), gas = c.throttle, tip = [0, 1, 2].map(n => at(TIP + n, e0)).concat([0, 1, 2].map(n => at(TIP + n, e1)));
    const kick = Math.max(0, gas - this.gas); this.gas += (gas - this.gas) * TICK * 9; const jet = 1.6 + 5 * gas * clamp(c.rpm / 6000), aim = { p: tip, fx: bx, fy: by, spin: jet, hx: dx, hy: dy, v: v * .85 };
    this.job(KIND.haze, k, 4, (.10 + .20 * gas) * TICK * AMOUNT.haze, (46 + 90 * gas) * TICK, e0, e1, a, b, aim); if (kick > .25 && c.rpm > 1500) this.job(KIND.soot, k, 4, 1.1 * kick * TICK * AMOUNT.soot, 150 * kick * TICK, e0, e1, a, b, aim);
    if (v > 9) { const tail = [3, 4, 5].map(n => at(TIP + n, e0)).concat([3, 4, 5].map(n => at(TIP + n, e1))); this.job(KIND.leaf, k, 4, .01 * TICK, 11 * clamp((v - 9) / 14) * TICK, e0, e1, a, b, { p: tail, fx: dx, fy: dy, v }); }
  }

  private job(kind: number, k: number, w: number, area: number, want: number, e0: number, e1: number, a: Float64Array, b: Float64Array, aim?: Aim) {
    const wheel = w < 4, mist = kind >= 10, seed = hash(k * 4 + w, kind), n = Math.floor(want * this.room + seed / 4294967296); if (n < 1 || (mist ? this.puffJobs >= PUFF_JOBS : this.dropJobs >= DROP_JOBS)) return;
    const f = this.f, o = (mist ? DROP_JOBS + this.puffJobs++ : this.dropJobs++) * JOB, at = (wheel ? w : 0) * W, g = (n: number, e: number) => a[at + n] + (b[at + n] - a[at + n]) * e;
    f[o] = g(0, e0); f[o + 1] = g(1, e0); f[o + 2] = g(2, e0); f[o + 3] = (k - 1) * TICK; f[o + 4] = g(0, e1); f[o + 5] = g(1, e1); f[o + 6] = g(2, e1); f[o + 7] = k * TICK;
    const fx = g(3, e1), fy = g(4, e1), l = 1 / (Math.hypot(fx, fy) || 1); f[o + 8] = fx * l; f[o + 9] = fy * l; f[o + 10] = g(5, e1); f[o + 11] = w & 1 ? 1 : -1; f[o + 12] = g(11, e1); f[o + 13] = g(12, e1); f[o + 14] = g(7, e1); f[o + 15] = area / Math.max(want * this.room, .25);
    f[o + 16] = aim?.hx ?? g(13, e1); f[o + 17] = aim?.hy ?? g(14, e1); f[o + 18] = aim?.spin ?? g(6, e1); if (aim) { if (aim.p) for (let n = 0; n < 3; n++) { f[o + n] = aim.p[n]; f[o + 4 + n] = aim.p[3 + n]; } if (aim.fx !== undefined) { f[o + 8] = aim.fx; f[o + 9] = aim.fy!; } if (aim.v !== undefined) f[o + 10] = aim.v; if (aim.water !== undefined) f[o + 14] = aim.water; } f[o + 19] = w > 1 ? 1 : 0; this.u[o + 20] = seed; this.u[o + 21] = mist ? this.puffs : this.drops; this.u[o + 22] = n; this.u[o + 23] = kind; if (mist) this.puffs += n; else this.drops += n;
  }
}
