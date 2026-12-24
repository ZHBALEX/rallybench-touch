/** A driver made of code. He sees the line of the film ahead of him and drives the real car with steering wheel and pedals: for the drive behind the menu, for tests and for the roll-out after the finish.
 *
 * Steering: the wanted side acceleration follows from the angle between the movement of the car and a point of the line ahead; the front wheels are turned to the slip angle that gives this acceleration, measured from the direction in which the front
 * axle really moves. So the same rule steers into a corner and catches a slide. */
import { centrePoint, type StagePoint, type Track } from '../world/track.ts';
import type { Car, Controls } from './car.ts';
import { newControls } from './car.ts';
import { DT, G } from './params.ts';
import { asin, atan, atan2, cos, exp, hypot, sin, tan } from './num.ts';

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

export interface Pace { /** side, forward and braking acceleration that he dares to use, m/s² */ side: number; push: number; stop: number; top: number }
export const PACE: Pace = { side: 6.1, push: 5.0, stop: 6.4, top: 33.6 };
/** Into a bend that is tighter than this radius (m) he pulls the handbrake for a moment, from so many metres before it to so many behind its beginning, until the tail is out by `slide` (rad). */
const HAND = { radius: 50, before: 5, after: 9, slide: .24, slow: 11 };
/** How he holds the tail: rad of the front wheels per rad/s of turning too much, and per rad of slide beyond `free`; share of the rear brakes; how much throttle a slide takes away. */
const TAIL = { calm: .10, free: .10, catch: .3, brakes: .5, ease: 2.2 };

/** Speed over s for a line: every corner at `side`, then back from the corners with the brakes and on from them with the engine. What a corner takes of the grip is missing for braking and driving. */
export class Plan {
  readonly ds = 1; readonly d: Float64Array; readonly v: Float64Array; readonly head: Float64Array;
  /** handbrake: from s to s, side +1 = right-hand bend */ readonly pulls: { from: number; to: number; side: number }[] = [];

  constructor(track: Track, pace: Pace, stopAt = Infinity) {
    const n = Math.floor(track.length / this.ds) + 1, P = centrePoint(), X = new Float64Array(n), Y = new Float64Array(n), K = new Float64Array(n), left = (v: number, k: number) => Math.sqrt(Math.max(.06, 1 - (v * v * k / (pace.side * 1.15)) ** 2)); this.d = new Float64Array(n); this.v = new Float64Array(n); this.head = new Float64Array(n);
    for (let i = 0; i < n; i++) { track.sample(i * this.ds, P); this.d[i] = P.lineD; X[i] = P.x + cos(P.heading) * P.lineD; Y[i] = P.y - sin(P.heading) * P.lineD; }
    const w = 4; for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n - 1, i + w); this.head[i] = atan2(X[b] - X[a], Y[b] - Y[a]); if (i) while (this.head[i] - this.head[i - 1] > Math.PI) this.head[i] -= 2 * Math.PI; if (i) while (this.head[i] - this.head[i - 1] < -Math.PI) this.head[i] += 2 * Math.PI; }
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3), k = K[i] = Math.abs(this.head[b] - this.head[a]) / ((b - a) * this.ds); this.v[i] = Math.min(Math.sqrt(pace.side / Math.max(k, 1e-5)), pace.top); if (i * this.ds > stopAt) this.v[i] = 0; }
    for (let i = 1; i < n; i++) if (K[i] > 1 / HAND.radius && K[i - 1] <= 1 / HAND.radius && i * this.ds < stopAt) this.pulls.push({ from: i * this.ds - HAND.before, to: i * this.ds + HAND.after, side: Math.sign(this.head[Math.min(n - 1, i + 3)] - this.head[i]) });
    for (let i = 1; i < n; i++) this.v[i] = Math.min(this.v[i], Math.sqrt(this.v[i - 1] ** 2 + 2 * Math.min(pace.push, 175 / Math.max(this.v[i - 1], 1)) * left(this.v[i - 1], K[i - 1]) * this.ds) + (i < 4 ? 9 : 0));
    for (let i = n - 2; i >= 0; i--) this.v[i] = Math.min(this.v[i], Math.sqrt(this.v[i + 1] ** 2 + 2 * pace.stop * left(this.v[i + 1], K[i + 1]) * this.ds));
  }
  private at(a: Float64Array, s: number) { const f = clamp(s / this.ds, 0, a.length - 1.0001), i = f | 0; return a[i] + (a[i + 1] - a[i]) * (f - i); }
  offset(s: number) { return this.at(this.d, s); } speed(s: number) { return this.at(this.v, s); } heading(s: number) { return this.at(this.head, s); }
}

export class Ai {
  readonly out: Controls = newControls(); readonly car: Car; plan: Plan;
  private aim = { x: 0, y: 0, z: 0 }; private gas = 0; private brake = 0; private wait = 0; private grip = 1;
  constructor(car: Car, plan: Plan) { this.car = car; this.plan = plan; }
  reset() { this.gas = this.brake = this.wait = 0; this.grip = 1; const o = this.out; o.steer = o.throttle = o.brake = o.handbrake = o.clutch = 0; o.rear = 1; }

  /** Forget what the feet did (waiting at the start line). */
  hold() { this.gas = 1; this.brake = 0; }

  step(): Controls {
    const c = this.car, o = this.out, p = c.p, L = this.plan, v = Math.max(c.speed, 0), vx = c.vel[0], vy = c.vel[1], V = hypot(vx, vy);
    // ---- steering
    const far = clamp(4.2 + V * .42, 5, 22) + 1.4 * Math.max(0, V - 32); c.track.toWorld(c.s + far, L.offset(c.s + far), this.aim); const course = V > 3 ? atan2(vx, vy) : c.yaw; let to = atan2(this.aim.x - c.pos[0], this.aim.y - c.pos[1]) - course; to = atan2(sin(to), cos(to));
    const want = clamp(2 * V * V * sin(to) / far, -10.5, 10.5), side = c.sideSpeed - c.rot[2] * (p.yFront - p.cgY), free = V > 3 ? atan2(side, Math.max(v, 3)) : 0, k = clamp(want / (.97 * G * 1.02), -.985, .985), slip = V > 3 ? p.tarmac.peakY * tan(asin(k) / p.tarmac.shape) / tan(Math.PI / 2 / p.tarmac.shape) : atan(2 * p.wheelbase * sin(to) / far);
    // the tail: r = turning to the right, tail = slip angle of the rear axle (+ = the nose points to the right of the way that it goes). He calms the turning that the path does not need, and steers against a tail that comes round
    const r = -c.rot[2], tail = V > 5 ? atan2(r * (p.cgY - p.yRear) - c.sideSpeed, Math.max(v, 3)) : 0, much = Math.sign(tail) * Math.max(0, Math.abs(tail) - TAIL.free), calm = V > 5 ? TAIL.calm * (r - want / V) + TAIL.catch * much : 0;
    const goal = clamp(free + slip - calm, -p.steerMax, p.steerMax); o.steer += clamp((goal - o.steer) * (1 - exp(-DT / .035)), -2.4 * DT, 2.4 * DT);
    // ---- speed
    const now = L.speed(c.s + v * .12), next = L.speed(c.s + v * .12 + 6), acc = (next * next - now * now) / 12, need = (now - v) * 1.6 + acc, drag = .5 + p.drag * v * v / 1200; let gas = clamp((need + drag) / (v < 20 ? 8 : 165 / Math.max(v, 1)), 0, 1), brake = clamp(-(need + drag + .7) / 11.5, 0, .75); if (now < .3 && v < 1.5) { brake = 1; gas = 0; }
    const spin = (c.slipX[0] + c.slipX[1] + c.slipX[2] + c.slipX[3]) * .25 / Math.max(v, 5); gas *= clamp(1 - TAIL.ease * Math.max(0, Math.abs(much) - .04), .15, 1); this.grip = clamp(this.grip + DT * (spin > .14 ? -(spin - .14) * 30 : 1.8), .25, 1); gas *= this.grip; const lock = Math.max(-c.slipX[0], -c.slipX[1], -c.slipX[2], -c.slipX[3]) / Math.max(v, 3); if (lock > .16) brake *= clamp(1 - (lock - .16) * 5, .2, 1);
    this.gas += clamp(gas - this.gas, -DT / .06, DT / .16); this.brake += clamp(brake - this.brake, -DT / .06, DT / .10); o.throttle = this.gas; o.brake = this.brake; o.rear = TAIL.brakes; o.handbrake = 0; o.clutch = Math.max(0, o.clutch - DT / .16);
    for (const q of L.pulls) if (c.s > q.from && c.s < q.to && v > HAND.slow && -q.side * atan2(c.sideSpeed, v) < HAND.slide) { o.handbrake = 1; o.throttle = 0; }
    this.gears(v, brake); return o;
  }

  private gears(v: number, brake: number) {
    const c = this.car, D = c.drive, p = c.p; this.wait -= DT; if (D.shifting || this.wait > 0) return; const g = D.gear, at = (q: number) => v / p.top[q - 1] * 8200; if (g < 1) { D.shift(1, 1); return; }
    if (g < 6 && D.rpm > 7650 && at(g + 1) > 4300 && c.air < .02) { D.shift(1); this.wait = .28; } else if (g > 1 && at(g - 1) < (brake > .1 ? 6800 : 5000) && at(g) < 6200) { D.shift(-1); this.wait = .22; }
  }
}
export type { StagePoint };
