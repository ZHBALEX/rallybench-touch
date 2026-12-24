/** Engine, turbo, clutch, six gears, three differentials and the brakes.
 *
 * Engine and wheels are five spinning masses. Clutch, differential locks and brakes are friction couplings between them: each one tries to bring a difference of speed to zero, with a limited torque. The step solves all of them together
 * (projected Gauss-Seidel, warm start), so a locked wheel, a spinning axle or a slipping clutch need no special cases and nothing can start to oscillate. */
import { CAR, DT, type CarParams } from './params.ts';
import { exp, pow } from './num.ts';

const RPM = 30 / Math.PI, clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const UP = { cut: .078, neutral: .014, gear: .034 }, DOWN = { gear: .085, end: .165 };
/** Foot off the throttle: the engine holds the car back by this share more than its friction (race engine, high compression), and the centre differential hands that to the rear axle: share that the front axle gets, and how much of the lock is left.
 * The nose goes down, the rear tyres brake with less load on them, and the car turns in. Not while the brakes work: they have their own balance. */
export const COAST = { drag: .7, front: .12, lock: .25 };
/** Handbrake: the driver opens the clutch and keeps the engine at the speed that fits the front wheels, at least at `rpm`, at `gas` with the foot down, so there is power when the clutch bites again. Seconds to open and to bite. */
export const PULL = { rpm: 3800, gas: 6600, open: .02, bite: .15 };

export class Powertrain {
  readonly p: CarParams;
  /** engine speed, rad/s */
  w = 110;
  gear = 1; throttle = 0; boost = 0; clutch = 0; limiter = false;
  /** seconds since the last change of gear was asked for; direction and target of the running one */
  shiftTime = 9; shiftDir = 0; private target = 1; private from = 1;
  /** torque of the clutch in the last step, N m at the crankshaft */
  clutchTorque = 0;
  /** engine torque in the last step */
  torque = 0;
  /** moment of the last pops in the exhaust, strength 0 … 1 (read and cleared by the car) */
  pop = 0;
  private turbo = .34; private pressure = 0; private cut = 0; private load = 0; private lastFoot = 0; private popLeft = 0; private popWait = 0; private seed = 1; private centre = 1; private grab = 1; private coast = 0; private shock = 0;
  private P = new Float64Array(8); private ratio = new Float64Array(8);

  constructor(p: CarParams = CAR) { this.p = p; for (let g = 1; g <= 6; g++) this.ratio[g] = 8200 / RPM / (p.top[g - 1] / p.tyreR); this.ratio[7] = -8200 / RPM / (p.topReverse / p.tyreR); }

  reset(rpm = 1050, gear = 1) { this.w = rpm / RPM; this.gear = this.target = this.from = gear; this.throttle = this.boost = this.pressure = this.load = this.lastFoot = this.cut = this.pop = this.popLeft = this.popWait = 0; this.turbo = .34; this.shiftTime = 9; this.shiftDir = 0; this.centre = this.grab = 1; this.coast = this.shock = 0; this.limiter = false; this.clutch = 0; this.seed = 1; this.P.fill(0); }

  get rpm() { return this.w * RPM; }
  get shifting() { return this.shiftTime < (this.shiftDir > 0 ? UP.cut : DOWN.end); }
  /** total ratio between crankshaft and wheels of gear g (−1 reverse, 0 neutral) */
  ratioOf(g: number) { return g < 0 ? this.ratio[7] : this.ratio[g]; }

  /** A hard hit: the clutch comes open for so many seconds. */
  stun(sec: number) { this.shock = Math.max(this.shock, sec); }
  /** Ask for the next gear up (+1) or down (−1). Reverse is −1, neutral 0. Returns false when there is none or the last change is still running. */
  shift(dir: number, to = this.target + dir): boolean {
    if (to > 6 || to < -1 || to === this.target || this.shifting) return false; this.from = this.gear; this.target = to; this.shiftDir = to > this.from ? 1 : -1; this.shiftTime = 0; return true;
  }

  private rnd() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }

  /** One step. foot = pedal 0 … 1, pedal = clutch 0 … 1 (pressed), wheel = speeds of the four wheels (rad/s, changed), road = torque of the road on them, brake = torque limits, release = 0 … 1 opens the drive to the rear axle, light = share of the weight that is off the ground. */
  step(foot: number, pedal: number, wheel: Float64Array, road: Float64Array, brake: Float64Array, release: number, light: number) {
    const p = this.p, dt = DT, up = this.shiftDir > 0; this.shiftTime += dt; const st = this.shiftTime, busy = this.shifting;
    // ---- gear lever
    let engaged = 1;
    if (busy) {
      if (up) { engaged = st < UP.neutral ? 1 : st < UP.gear ? 0 : 1; if (st >= UP.neutral) this.gear = st < UP.gear && this.target > 1 ? this.from : this.target; }
      else { engaged = st < DOWN.gear ? 0 : sst(DOWN.gear, DOWN.end, st); if (st >= DOWN.gear) this.gear = this.target; }
    } else this.gear = this.target;
    const G = this.ratioOf(this.gear), rpm = this.w * RPM;
    // ---- throttle: foot, blip on the way down, spark cut on the way up, limiter
    let gas = foot; if (busy && !up && this.target > 0) { const want = this.ratioOf(this.target) * (wheel[0] + wheel[1] + wheel[2] + wheel[3]) * .25; gas = st < DOWN.gear + .02 ? clamp((want * 1.02 - this.w) * .05, 0, 1) : foot; }
    this.shock -= dt; const pulled = (release > .1 || this.shock > 0) && this.gear !== 0; this.grab = pulled ? Math.max(0, this.grab - dt / PULL.open) : Math.min(1, this.grab + dt / PULL.bite); if (this.grab < 1 && this.gear !== 0) { const want = Math.max(Math.abs(G) * Math.abs(wheel[0] + wheel[1]) * .5, (foot > .3 ? PULL.gas : PULL.rpm) / RPM); if (pulled || this.w < want) gas = clamp((want - this.w) * .03, 0, 1); }
    this.throttle += (gas - this.throttle) * (1 - exp(-dt / (gas > this.throttle ? .035 : .022))); this.cut -= dt; if (rpm > p.limiter) this.cut = .028; this.limiter = this.cut > 0; const spark = this.limiter || (busy && up) ? 0 : 1;
    // a half open throttle lets nearly all the air through that a slow engine can take
    const air = 1 - pow(1 - this.throttle, 3.2 - 2.2 * Math.min(rpm / 8200, 1));
    // ---- turbo: the shaft has inertia, the pressure collapses when the throttle shuts (same law as the sound of the film)
    this.load = air * (.55 + .45 * sst(3000, 5400, rpm)) * (1 - .4 * light) * (spark ? 1 : .8); const goal = .34 + .70 * this.load * Math.min(rpm / 7600, 1.05); this.turbo += (goal - this.turbo) * dt / (goal > this.turbo ? .20 : .80); const pr = this.load * this.turbo; this.pressure += (pr - this.pressure) * dt / (pr > this.pressure ? .09 : .035); this.boost = clamp(this.pressure / .92, 0, 1);
    // ---- torque of the engine
    const q = clamp(rpm / 1000, 0, 8.999), i = q | 0, full = (p.torque[i] + (p.torque[i + 1] - p.torque[i]) * (q - i)) * (p.noBoost + (1 - p.noBoost) * this.boost), drag = p.frictionA + p.frictionB * rpm; const lift = 1 - Math.min(1, this.throttle * 6); let T = (full + drag) * air * spark - drag * (1 + COAST.drag * lift * lift * sst(2200, 4200, rpm) * (1 - clamp((brake[0] - 40) / 300, 0, 1))); if (rpm < p.idle + 60) T += clamp((p.idle + 60 - rpm) * .6, 0, 90); T *= T > 0 ? p.efficiency : 1; this.torque = T;
    // ---- clutch: opens by itself before the engine dies; in the first gear and in reverse it slips until the engine has torque, the more throttle the higher the revs
    const hold = 1 - pedal, start = Math.abs(this.gear) === 1 ? foot : 0, soft = G === 0 ? 0 : sst(p.idle * .95 + 1700 * start, p.idle + 2100 + 1500 * start, rpm), cap = p.clutchTorque * engaged * hold * this.grab * this.grab * (this.gear === 0 ? 0 : soft); this.clutch = 1 - engaged * hold * this.grab * (this.gear === 0 ? 0 : Math.min(1, soft * 3));
    // ---- speeds without couplings
    const iE = 1 / p.engineInertia, iW = 1 / p.wheelInertia; let we = this.w + T * iE * dt, w0 = wheel[0] + road[0] * iW * dt, w1 = wheel[1] + road[1] * iW * dt, w2 = wheel[2] + road[2] * iW * dt, w3 = wheel[3] + road[3] * iW * dt;
    this.centre += ((release > .1 ? 0 : 1) - this.centre) * (1 - exp(-dt / (release > .1 ? .012 : .11))); const c = this.centre, back = this.gear > 0 ? clamp(-this.clutchTorque / 40, 0, 1) * (1 - clamp((brake[0] - 40) / 300, 0, 1)) : 0; this.coast += (back - this.coast) * (1 - exp(-dt / .03)); const sF = (p.frontShare + (1 - p.frontShare) * (1 - c) + (COAST.front - p.frontShare) * this.coast * c) * .5, sR = .5 - sF;
    const P = this.P, axle = Math.abs(this.clutchTorque * G), lock = (d: { preload: number; ramp: number; viscous: number }, share: number, dw: number) => (d.preload + d.ramp * axle * share + d.viscous * Math.abs(dw)) * dt;
    const cC = lock(p.centre, 1, (w0 + w1 - w2 - w3) * .5) * c * (1 - (1 - COAST.lock) * this.coast), cF = lock(p.front, 2 * sF, w0 - w1), cR = lock(p.rear, 2 * sR, w2 - w3), cE = cap * dt, kE = 1 / (iE + G * G * 2 * (sF * sF + sR * sR) * iW);
    // warm start
    for (let n = 0; n < 8; n++) P[n] *= .9; P[0] = clamp(P[0], -cE, cE); P[1] = clamp(P[1], -cC, cC); P[2] = clamp(P[2], -cF, cF); P[3] = clamp(P[3], -cR, cR); for (let n = 0; n < 4; n++) { const b = brake[n] * dt; P[4 + n] = clamp(P[4 + n], -b, b); }
    we -= P[0] * iE; w0 += (G * sF * P[0] - .5 * P[1] - P[2] - P[4]) * iW; w1 += (G * sF * P[0] - .5 * P[1] + P[2] - P[5]) * iW; w2 += (G * sR * P[0] + .5 * P[1] - P[3] - P[6]) * iW; w3 += (G * sR * P[0] + .5 * P[1] + P[3] - P[7]) * iW;
    for (let n = 0; n < 5; n++) {
      let o = P[0], x = clamp(o + (we - G * (sF * (w0 + w1) + sR * (w2 + w3))) * kE, -cE, cE); P[0] = x; x -= o; we -= x * iE; w0 += G * sF * x * iW; w1 += G * sF * x * iW; w2 += G * sR * x * iW; w3 += G * sR * x * iW;
      o = P[1]; x = clamp(o + (w0 + w1 - w2 - w3) * .5 / iW, -cC, cC); P[1] = x; x = (x - o) * .5 * iW; w0 -= x; w1 -= x; w2 += x; w3 += x;
      o = P[2]; x = clamp(o + (w0 - w1) * .5 / iW, -cF, cF); P[2] = x; x = (x - o) * iW; w0 -= x; w1 += x;
      o = P[3]; x = clamp(o + (w2 - w3) * .5 / iW, -cR, cR); P[3] = x; x = (x - o) * iW; w2 -= x; w3 += x;
      let b = brake[0] * dt; o = P[4]; x = clamp(o + w0 / iW, -b, b); P[4] = x; w0 -= (x - o) * iW; b = brake[1] * dt; o = P[5]; x = clamp(o + w1 / iW, -b, b); P[5] = x; w1 -= (x - o) * iW;
      b = brake[2] * dt; o = P[6]; x = clamp(o + w2 / iW, -b, b); P[6] = x; w2 -= (x - o) * iW; b = brake[3] * dt; o = P[7]; x = clamp(o + w3 / iW, -b, b); P[7] = x; w3 -= (x - o) * iW;
    }
    this.clutchTorque = P[0] / dt; this.w = Math.max(we, 60); wheel[0] = w0; wheel[1] = w1; wheel[2] = w2; wheel[3] = w3;
    // ---- unburnt mixture going off in the exhaust: foot off at high revs, spark cut, limiter
    if (this.lastFoot > .5 && foot < .2 && rpm > 4600) { this.popLeft = 1 + Math.floor(this.rnd() * 4); this.popWait = .06 + .1 * this.rnd(); } this.lastFoot += (foot - this.lastFoot) * .05; if (st <= dt * 1.5 && up && this.load > .5) { this.popLeft = Math.max(this.popLeft, this.rnd() < .55 ? 1 : 0); this.popWait = .035; } if (this.limiter && this.popLeft === 0 && this.rnd() < .02) { this.popLeft = 1; this.popWait = .01; }
    if (this.popLeft > 0) { this.popWait -= dt; if (this.popWait <= 0) { this.pop = .35 + .65 * this.rnd(); this.popLeft--; this.popWait = .035 + .16 * this.rnd(); if (foot > .4 && this.popLeft > 0) this.popLeft = 0; } }
  }
}
