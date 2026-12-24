/** The body of the driver at work. Trunk, shoulders, both arms, head and legs hang together in one skeleton: he steers with both hands, reaches for the gear lever and the handbrake with the right one while the left one goes on steering,
 * leans against the forces, and his feet work the pedals. Only the picture knows of this, the physics never does. The numbers of the skeleton come with driver.pack (meta.body, made by pipeline/car/in_body.py).
 * Car space: X right, Y forward, Z up, metres. The left arm is the right one in a mirror at the opposite steering angle. */
import { clamp, smooth, DEG } from '../core/math.ts';
import { CAR, G } from '../physics/params.ts';
import type { CarState } from '../types.ts';

type V = [number, number, number];
/** turn, row by row */
type R = number[];
interface Rigid { r: R; t: V }
interface Tool { R: number[]; W: V; swivel: number; shift: V; pivot: V }
interface Leg { hip: V; knee: V; ankle: V; heel: V }
export interface BodyMeta { centre: number; shoulder: V; upper: number; fore: number; pelvis: V; neck: V; wheel: { at: V; axis: V }; angles: number[]; rim: number[][]; tools: { shift: Tool; brake: Tool }; legs: { right: Leg; left: Leg } }

const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], size = (a: V) => Math.hypot(a[0], a[1], a[2]), unit = (a: V): V => mul(a, 1 / (size(a) || 1));
const UNIT: R = [1, 0, 0, 0, 1, 0, 0, 0, 1], NONE: V = [0, 0, 0];
const times = (a: R, b: R): R => { const o: R = []; for (let i = 0; i < 9; i += 3) for (let k = 0; k < 3; k++) o.push(a[i] * b[k] + a[i + 1] * b[3 + k] + a[i + 2] * b[6 + k]); return o; };
const turned = (a: R, v: V): V => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]], flip = (a: R): R => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
/** columns: y x z, y, z */
const frame = (y: V, z: V): R => { const x = cross(y, z); return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]; };
/** turn about a vector by its length (rad), and back */
const spin = (w: V): R => { const a = size(w); if (a < 1e-9) return UNIT; const [x, y, z] = mul(w, 1 / a), s = Math.sin(a), c = Math.cos(a), t = 1 - c; return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c]; };
const angle = (a: R): V => { const c = clamp((a[0] + a[4] + a[8] - 1) / 2, -1, 1), t = Math.acos(c), k = t < 1e-6 ? .5 : t / (2 * Math.sin(t)); return [(a[7] - a[5]) * k, (a[2] - a[6]) * k, (a[3] - a[1]) * k]; };
/** smallest turn that brings a to b */
const between = (a: V, b: V): R => { const [x, y, z] = cross(a, b), k = 1 / (1 + dot(a, b)); return [1 - (y * y + z * z) * k, x * y * k - z, x * z * k + y, x * y * k + z, 1 - (x * x + z * z) * k, y * z * k - x, x * z * k - y, y * z * k + x, 1 - (x * x + y * y) * k]; };
const chain = (a: Rigid, b: Rigid): Rigid => ({ r: times(a.r, b.r), t: add(turned(a.r, b.t), a.t) }), point = (a: Rigid, p: V): V => add(turned(a.r, p), a.t), inverse = (a: Rigid): Rigid => { const r = flip(a.r); return { r, t: mul(turned(r, a.t), -1) }; };
const about = (r: R, c: V, t: V = NONE): Rigid => ({ r, t: add(sub(c, turned(r, c)), t) }), STILL: Rigid = { r: UNIT, t: NONE };
const mirrored = (a: Rigid, c: number): Rigid => { const r = a.r, k = 2 * c; return { r: [r[0], -r[1], -r[2], -r[3], r[4], r[5], -r[6], r[7], r[8]], t: [k - r[0] * k - a.t[0], r[3] * k + a.t[1], r[6] * k + a.t[2]] }; };

/** Weight on a spring: soft movements that come to rest by themselves. */
class Soft { x = 0; v = 0; private w: number; private d: number; constructor(hz: number, damp: number) { this.w = 2 * Math.PI * hz; this.d = damp; } step(goal: number, dt: number) { this.v += (this.w * this.w * (goal - this.x) - 2 * this.d * this.w * this.v) * dt; return this.x += this.v * dt; } set(x: number) { this.x = x; this.v = 0; } }
class Soft3 { readonly a: Soft[]; constructor(hz: number, damp: number) { this.a = [0, 1, 2].map(() => new Soft(hz, damp)); } step(goal: V, dt: number) { for (let k = 0; k < 3; k++) this.a[k].step(goal[k], dt); } set(x: V) { x.forEach((v, k) => this.a[k].set(v)); } get x(): V { return [this.a[0].x, this.a[1].x, this.a[2].x]; } }

/** What the right hand holds. */
const RIM = 0, LEVER = 1, BRAKE = 2; type Hold = 0 | 1 | 2;
interface Grip { r: R; w: V; /** elbow, shoulder */ rest: number[] }
interface Arm extends Grip { s: V; e: V; f: V; up: V; hinge: V }

/** What the trunk does (degrees: + = back, to the right, to the left) and the right shoulder (m) while the hand is at the levers, and what pulling adds to it. */
const REACH: Record<Hold, { chest: V; shoulder: V }> = { [RIM]: { chest: [0, 0, 0], shoulder: [0, 0, 0] }, [LEVER]: { chest: [-1.4, 2.4, 2.6], shoulder: [.002, .013, -.008] }, [BRAKE]: { chest: [-1.8, 2.2, 1.6], shoulder: [.002, .014, -.012] } };
const PULL = { lever: { chest: [.9, .2, -1.5] as V, shoulder: [0, -.010, .003] as V }, brake: { chest: [3.0, .9, -5.2] as V, shoulder: [0, -.018, .006] as V } };
/** The way of the hand (m, car space): how it lifts off, and from where it comes to its new hold. The rim is left and taken from outside with the palm, the levers from behind and above. */
const LIFT: Record<Hold, V> = { [RIM]: [.004, -.012, .004], [LEVER]: [.018, -.022, .034], [BRAKE]: [.022, -.030, .036] }, COME: Record<Hold, V> = { [RIM]: [.010, -.020, .006], [LEVER]: [.020, -.030, .040], [BRAKE]: [.022, -.036, .040] }, PALM = .036;
/** Gear lever: swing in rad (as in the film), seconds out, held, back; handbrake: rad when pulled */
const SWING = { angle: .131, out: { up: .056, down: .072 }, held: .018, back: .125, late: .6 }, HANDBRAKE = .35;
/** Seconds of a movement: at least, per metre. */
const WAY = { base: .115, metre: .50, most: .36 };

export class DriverBody {
  /** 5 chains of 8 bones, 12 numbers each (3 rows): what the bone has done since the straight wheel. Chains: right arm, left arm, right leg, left leg, neck. */
  readonly bones = new Float32Array(5 * 8 * 12);
  /** where the head has gone with the trunk (m) */ head: V = [0, 0, 0];
  /** gear lever and handbrake as the hand moves them, pedals, rad */ lever = 0; handbrake = 0; readonly pedals = { gas: 0, brake: 0, clutch: 0 };
  /** clothes of the right arm: steering angle they show; shares of the open hand, the hand on the lever, the hand on the handbrake (the rest is the hand on the rim) */ sleeve = 0; readonly grip: V = [0, 0, 0];
  /** middle of the right palm; 0 = on the rim … 1 = away from it */ hand: V = [0, 0, 0]; away = 0;
  /** what the right hand holds or reaches for */ goal: Hold = RIM;

  private rest: Rigid[]; private up0: V; private hinge0: V; private s0: V; private legs: { hip: V; ankle: V; heel: V; pole: V; lt: number; ls: number; thigh: Rigid; shin: Rigid }[];
  private t = NaN; private noise = 0; private chest = new Soft3(2.5, .62); private heave = new Soft(3.6, .34); private arm = new Soft3(3.6, .9); private lean = new Soft3(3.1, .88); private elbows = [new Soft(2.6, .45), new Soft(2.4, .45)]; private feet = { gas: new Soft(6, .9), brake: new Soft(7, .9), clutch: new Soft(5, .9), left: new Soft(3.2, .95) }; private pulled = new Soft(7.5, .85);
  private at: Grip; private was: Grip; /** steering, lever, handbrake at those two moments, and the time between them */ private in1 = [0, 0, 0]; private in2 = [0, 0, 0]; private gap = 0; /** what changes per second: revs, revs in the next lower gear, steering wheel; and the pull of the car, m/s2 */ private rate = { rpm: 0, low: 0, steer: 0, pull: 0 }; private rpmWas = 0; private gearWas = 0; private lowWas = 0; private busy = false;
  /** the movement that is under way: seconds since it began, its length, what is still missing to the goal at its beginning with its speed, ways of lifting off and coming in */
  private go = { t: 9, T: .25, p: NONE, pv: NONE, q: NONE, qv: NONE, rest: [0, 0, 0, 0], lift: NONE, come: NONE, from: RIM as Hold, mix: [0, 0, 0] as V, away: 0 };
  /** gears that were asked for and that the hand has not shown yet; the one it is showing: seconds since the beginning */
  private asked: { dir: number; age: number }[] = []; private swing: { dir: number; t: number } | null = null; /** until when the hand stays at a lever that nobody needs, seconds from now; the handbrake was asked for; how long the hand has pulled it */ private stay = 0; private idle = 0; /** he waited for a gear that did not come: he only goes there again when it is asked for */ private bored = false; private tug = false; private held = 0;

  private m: BodyMeta;
  constructor(m: BodyMeta) {
    this.m = m; const q = this.reach(this.rim(0), add(m.shoulder, this.shift(0))); this.up0 = q.up; this.hinge0 = q.hinge; this.s0 = q.s; this.rest = this.frames(q, STILL).map(inverse); this.at = this.was = this.rim(0);
    this.legs = [m.legs.right, m.legs.left].map((l, k) => { const n = unit(cross(sub(l.knee, l.hip), sub(l.ankle, l.knee))), f = (a: V, b: V): Rigid => { const y = unit(sub(b, a)); return inverse({ r: frame(y, unit(add(n, y, -dot(n, y)))), t: a }); }; return { hip: l.hip, ankle: l.ankle, heel: l.heel, pole: [k ? -.1 : .1, 0, 1], lt: size(sub(l.knee, l.hip)), ls: size(sub(l.ankle, l.knee)), thigh: f(l.hip, l.knee), shin: f(l.knee, l.ankle) }; });
    this.reset(null);
  }

  // ---------------------------------------------------------------- holds
  private row(a: number): { a: number[]; b: number[]; f: number } { const A = this.m.angles, x = clamp((a - A[0]) / (A[1] - A[0]), 0, A.length - 1.0001), i = Math.floor(x); return { a: this.m.rim[i], b: this.m.rim[i + 1], f: x - i }; }
  private shift(a: number): V { const { a: p, b: q, f } = this.row(a); return [13, 14, 15].map(k => p[k] + (q[k] - p[k]) * f) as V; }
  /** Right hand on the rim: it turns with the wheel and rolls a little on it. */
  private rim(a: number): Grip {
    const { a: p, b: q, f } = this.row(a), n = (k: number) => p[k] + (q[k] - p[k]) * f, y = unit([n(1), n(4), n(7)]), z0: V = [n(2), n(5), n(8)], z = unit(add(z0, y, -dot(z0, y))), W = spin(mul(this.m.wheel.axis, a * DEG)), c = this.m.wheel.at; return { r: times(W, frame(y, z)), w: add(c, turned(W, sub([n(9), n(10), n(11)], c))), rest: [n(12), n(13), n(14), n(15)] };
  }
  /** Right hand on the gear lever or on the handbrake, which leans by so many rad (+ = back). */
  private tool(t: Tool, lean: number): Grip { const T = spin([lean, 0, 0]); return { r: times(T, t.R), w: add(t.pivot, turned(T, sub(t.W, t.pivot))), rest: [t.swivel, t.shift[0], t.shift[1], t.shift[2]] }; }
  private grab(h: Hold, steer: number, lever: number, brake: number): Grip { return h === RIM ? this.rim(steer) : h === LEVER ? this.tool(this.m.tools.shift, lever) : this.tool(this.m.tools.brake, brake); }

  // ---------------------------------------------------------------- skeleton
  /** Two bones from the shoulder to the wrist. */
  private reach(g: Grip, s: V): Arm {
    const { upper: U, fore: L } = this.m; let d = sub(g.w, s), l = size(d); const far = l - (U + L) * .994; if (far > 0) { s = add(s, d, far / l); d = sub(g.w, s); l = size(d); }          // too far away: the shoulder goes with the arm
    const u = mul(d, 1 / l), x = (U * U - L * L + l * l) / (2 * l), h = Math.sqrt(Math.max(0, U * U - x * x)), dn = unit(add([0, 0, -1], u, u[2])); let out = cross(dn, u); if (out[0] < 0) out = mul(out, -1);
    const p = g.rest[0] * DEG, e = add(s, add(mul(u, x), add(mul(dn, Math.cos(p)), out, Math.sin(p)), h)); return { ...g, s, e, f: unit(sub(g.w, e)), up: unit(sub(e, s)), hinge: add(mul(out, Math.cos(p)), dn, -Math.sin(p)) };
  }
  /** Upper arm without and with its own roll, forearm at the elbow and at the wrist, hand. */
  private frames(q: Arm, C: Rigid): Rigid[] {
    const z0: V = [q.r[2], q.r[5], q.r[8]], z = unit(add(z0, q.f, -dot(z0, q.f))), u0 = turned(C.r, this.up0); return [{ r: times(between(u0, q.up), times(C.r, frame(this.up0, this.hinge0))), t: q.s }, { r: frame(q.up, q.hinge), t: q.s }, { r: frame(q.f, q.hinge), t: q.e }, { r: frame(q.f, z), t: q.w }, { r: q.r, t: q.w }];
  }
  private put(c: number, i: number, b: Rigid) { const o = (c * 8 + i) * 12, f = this.bones; for (let k = 0; k < 3; k++) { f[o + k * 4] = b.r[k * 3]; f[o + k * 4 + 1] = b.r[k * 3 + 1]; f[o + k * 4 + 2] = b.r[k * 3 + 2]; f[o + k * 4 + 3] = b.t[k]; } }
  private putArm(c: number, q: Arm, C: Rigid) {
    const own = (b: Rigid) => c ? mirrored(b, this.m.centre) : b, s = point(inverse(C), q.s); this.put(c, 0, STILL); this.put(c, 1, own(C)); this.put(c, 2, own(chain(C, { r: UNIT, t: sub(s, this.s0) }))); this.frames(q, C).forEach((b, i) => this.put(c, 3 + i, own(chain(b, this.rest[i]))));
  }
  private putLeg(k: number, foot: Rigid) {
    const l = this.legs[k], a = point(foot, l.ankle), d = sub(a, l.hip), L = Math.min(size(d), (l.lt + l.ls) * .9995), u = unit(d), x = (l.lt ** 2 - l.ls ** 2 + L * L) / (2 * L), knee = add(add(l.hip, u, x), unit(add(l.pole, u, -dot(u, l.pole))), Math.sqrt(Math.max(l.lt ** 2 - x * x, 0))), n = unit(cross(sub(knee, l.hip), sub(a, knee)));
    const f = (p: V, q: V): Rigid => { const y = unit(sub(q, p)); return { r: frame(y, unit(add(n, y, -dot(n, y)))), t: p }; }; this.put(2 + k, 0, STILL); this.put(2 + k, 1, chain(f(l.hip, knee), l.thigh)); this.put(2 + k, 2, chain(f(knee, a), l.shin)); for (let i = 3; i < 8; i++) this.put(2 + k, i, foot);
  }

  // ---------------------------------------------------------------- what he wants
  /** Seconds until the gearbox will want the next gear, as a driver feels it coming: from the revs, how fast they change, and how the car speeds up or slows down. */
  private soon(s: CarState): number {
    const g = s.gear, T = CAR.top, r = this.rate; if (g < 1) return 9; const low = g > 1 ? s.rpm * T[g - 1] / T[g - 2] : 9e9, from = s.brake > .15 ? 6900 : s.throttle > .5 ? 5000 : 4700, up = Math.max(r.rpm, r.pull * 8200 / T[g - 1]), down = g > 1 ? Math.min(r.low, r.pull * 8200 / T[g - 2]) : 0; let t = g === 1 && s.throttle > .05 ? .9 : 9;
    if (g < 6 && s.throttle > .4 && s.brake < .1 && s.rpm > 4500) t = Math.min(t, s.rpm > 7600 ? 0 : up > 200 ? (7650 - s.rpm) / up : 9); if (g > 1 && s.speed > 3 && s.rpm < 6900) t = Math.min(t, low < from ? 0 : down < -200 ? (low - from) / -down : 9); return t;
  }
  private send(to: Hold, dt: number) {
    const g = this.go, a = this.in1, b = this.in2, now = this.grab(to, a[0], a[1], a[2]), then = this.grab(to, b[0], b[1], b[2]), p = sub(this.at.w, now.w), q = angle(times(this.at.r, flip(now.r))), k = this.gap > 1e-5 ? 1 / this.gap : 0;
    const palm = (r: R, v: V): V => add(v, [r[2], r[5], r[8]], PALM), settled = g.t > g.T * .6; g.lift = !settled ? NONE : this.goal === RIM ? palm(this.at.r, LIFT[RIM]) : LIFT[this.goal]; g.come = to === RIM ? palm(now.r, COME[RIM]) : COME[to]; g.from = this.goal; g.away = this.away; g.mix = [...this.grip] as V;
    g.p = p; g.q = q; g.pv = mul(sub(p, sub(this.was.w, then.w)), k); g.qv = mul(sub(q, angle(times(this.was.r, flip(then.r)))), k); g.rest = this.at.rest.map((x, i) => x - now.rest[i]); g.T = Math.min(WAY.most, WAY.base + WAY.metre * size(p)) * (to === BRAKE ? .86 : 1); g.t = dt; this.goal = to; this.stay = to === RIM ? g.T + .3 : g.T + .45; this.idle = 0; this.held = 0;
  }
  /** Where the right hand should be. Returns whether it is there. */
  private decide(s: CarState, dt: number): boolean {
    const there = this.go.t >= this.go.T * .94, slow = Math.abs(s.speed) < 1.5, soon = this.soon(s), bent = Math.abs(s.steerWheel), flying = s.az < -.75 * G && !slow; this.stay -= dt; this.idle = this.swing || (slow && s.clutch > .5) ? 0 : this.idle + dt; if (s.handbrake > .35) this.tug = true; if (this.goal === BRAKE && there) this.held += dt; const brake = s.handbrake > .35 || (this.tug && this.held < .14); if (this.goal === BRAKE && !brake) this.tug = false; if (soon > 1.2 || this.asked.length || slow) this.bored = false;
    let to: Hold = this.goal; const w = this.swing, back = w ? (w.dir > 0 ? SWING.out.up : SWING.out.down) + SWING.held : 0;
    if (w && !(brake && w.t > back)) to = LEVER; else if (brake) to = BRAKE; else if (this.asked.length || (slow && s.gear > -1 && s.clutch > .5)) to = LEVER;
    else if (this.goal === RIM) { if (!this.bored && (soon < .34 || (s.brake > .3 && s.gear > 2 && soon < .9)) && bent < 48 && !flying && this.stay < 0) to = LEVER; }
    else if (this.goal === BRAKE ? this.handbrake < .06 : this.stay < 0) { this.bored = this.idle >= 1.6 && soon < .34; to = this.idle < 1.6 && soon < (bent > 55 ? .3 : 1.05) ? LEVER : RIM; }
    if (to === this.goal) return there; this.send(to, dt); return false;
  }

  // ---------------------------------------------------------------- time
  /** Everything where it belongs, without a movement: the first picture, or a jump in the replay. */
  reset(s: CarState | null) {
    const steer = s?.steerWheel ?? 0, slow = !s || Math.abs(s.speed) < 1.5, g = this.go; this.asked.length = 0; this.swing = null; this.tug = this.bored = false; this.held = 0; this.stay = .1; this.busy = s?.shifting ?? false; this.goal = s && s.handbrake > .5 ? BRAKE : s && slow && s.clutch > .5 ? LEVER : RIM; this.lever = 0; this.pulled.set(this.goal === BRAKE ? 1 : 0); this.handbrake = this.pulled.x * HANDBRAKE;
    this.in1 = [steer, 0, this.handbrake]; this.in2 = [...this.in1]; this.gap = 0; this.at = this.was = this.grab(this.goal, steer, 0, this.handbrake); g.t = 9; g.T = .25; g.rest = [0, 0, 0, 0]; g.p = g.pv = g.q = g.qv = g.lift = g.come = NONE; this.grip[0] = 0; this.grip[1] = this.goal === LEVER ? 1 : 0; this.grip[2] = this.goal === BRAKE ? 1 : 0; g.mix = [...this.grip] as V; g.away = this.away = this.goal === RIM ? 0 : 1; this.rate.rpm = this.rate.low = this.rate.steer = this.rate.pull = 0; this.rpmWas = s?.rpm ?? 0; this.gearWas = s?.gear ?? 1; this.lowWas = 0;
    this.chest.set(s ? this.forces(s) : NONE); this.heave.set(0); this.lean.set(REACH[this.goal].chest); this.arm.set(REACH[this.goal].shoulder); for (const e of this.elbows) e.set(0); const f = this.feet, held = slow && (s?.clutch ?? 0) > .5; f.gas.set(s?.throttle ?? 0); f.brake.set(held ? 0 : s?.brake ?? 0); f.clutch.set(held ? 1 : 0); f.left.set(held ? 0 : 1); this.t = s?.t ?? NaN; this.pose(s);
  }
  /** Where the forces push the trunk (degrees: + = back, to the right, to the left); the belts hold more and more. Turning the wheel pulls one shoulder forward and the other one back. */
  private forces(s: CarState): V { const soft = (x: number, most: number) => most * Math.tanh(x / most); return [soft(s.ax > 0 ? s.ax / G * .8 : s.ax / G * 2.7, 4), soft(-s.ay / G * 3.1, 4.6), -.036 * s.steerWheel]; }

  /** One picture later. The clock of the car (s.t) also stands still, runs slowly or backwards. */
  step(s: CarState) {
    const d = s.t - this.t; if (!(Math.abs(d) < .3)) { this.reset(s); return; } const dt = Math.abs(d), steer = s.steerWheel, g = this.go; if (dt < 1e-6) return; this.t = s.t; this.noise += dt;
    // ---- what happens in the car
    const low = s.gear > 1 ? s.rpm * CAR.top[s.gear - 1] / CAR.top[s.gear - 2] : 0, same = s.gear === this.gearWas && !s.shifting, k = 1 - Math.exp(-dt / .07); if (!same) this.rate.rpm = this.rate.low = 0; else { this.rate.rpm += ((s.rpm - this.rpmWas) / dt - this.rate.rpm) * k; this.rate.low += ((low - this.lowWas) / dt - this.rate.low) * k; } this.rate.steer += ((steer - this.in1[0]) / dt - this.rate.steer) * k; this.rate.pull += (s.ax - this.rate.pull) * (1 - Math.exp(-dt / .12)); this.rpmWas = s.rpm; this.lowWas = low;
    for (const a of this.asked) a.age += dt; this.asked = this.asked.filter(a => a.age < SWING.late); if (!this.busy && (s.shifting || s.gear !== this.gearWas)) this.asked.push({ dir: Math.abs(s.shifter) > .013 ? Math.sign(s.shifter) : s.gear !== this.gearWas ? Math.sign(s.gear - this.gearWas) : s.brake > .1 || s.throttle < .2 ? -1 : 1, age: 0 }); this.busy = s.shifting; this.gearWas = s.gear;
    // ---- right hand and levers
    g.t += dt; const there = this.decide(s, dt); if (!this.swing && this.asked.length && this.goal === LEVER && there) this.swing = { dir: this.asked.shift()!.dir, t: 0 };
    let lever = 0; if (this.swing) { const w = this.swing, out = w.dir > 0 ? SWING.out.up : SWING.out.down, back = out + SWING.held; w.t += dt; lever = w.dir * smooth(0, out, w.t) * (1 - smooth(back, back + SWING.back, w.t)); if (w.t > back + SWING.back) { this.swing = null; this.stay = Math.min(this.stay, .06); } }
    this.lever = lever * SWING.angle + .0011 * clamp(s.az, -9, 9); const pull = this.goal === BRAKE && there ? s.handbrake > .35 ? s.handbrake : this.tug ? 1 : 0 : 0;
    // ---- body, in small steps
    const n = Math.max(1, Math.ceil(dt / .004)), h = dt / n, F = this.forces(s), A = REACH[this.goal], P = this.pulled.x, shake = (f: number, o: number) => Math.sin(this.noise * f + o) * .6 + Math.sin(this.noise * f * 1.83 + o * 2.1) * .4, alive = .25 + .75 * clamp(Math.abs(s.speed) / 12), jolt = clamp(s.az / G, -1.6, 2.5);
    const chest: V = [F[0] + shake(1.9, 1) * .35 * alive - jolt * .5, F[1] + shake(1.3, 4) * .45 * alive, F[2] + shake(1.1, 2) * .3 * alive], lean = [0, 1, 2].map(i => A.chest[i] + PULL.lever.chest[i] * lever + PULL.brake.chest[i] * P) as V, arm = [0, 1, 2].map(i => A.shoulder[i] + PULL.lever.shoulder[i] * lever + PULL.brake.shoulder[i] * P) as V;
    const f = this.feet, clutch = Math.abs(s.speed) < 3 && s.clutch > .5, thrown = clamp(-s.ay / G * 3, -5, 5), work = clamp(this.rate.steer * .012, -5, 5);
    for (let i = 0; i < n; i++) { this.chest.step(chest, h); this.heave.step(-.0065 * jolt, h); this.lean.step(lean, h); this.arm.step(arm, h); this.elbows[0].step(thrown + work, h); this.elbows[1].step(-thrown - work, h); this.pulled.step(pull, h); f.gas.step(clamp(s.throttle), h); f.brake.step(clutch ? 0 : clamp(s.brake), h); f.clutch.step(clutch ? clamp(s.clutch) : 0, h); f.left.step(clutch ? 0 : 1, h); }
    this.handbrake = Math.max(0, this.pulled.x) * HANDBRAKE; this.was = this.at; this.in2 = this.in1; this.in1 = [steer, this.lever, this.handbrake]; this.gap = dt; this.pose(s);
  }

  /** The place of the right hand on its way. */
  private carried(s: CarState): Grip {
    const g = this.go, goal = this.grab(this.goal, s.steerWheel, this.lever, this.handbrake), x = clamp(g.t / g.T); if (x >= 1) return goal;
    // what is missing dies away without a jerk (5th degree: starts with the speed the hand had, ends at rest)
    const T = g.T, x2 = x * x, x3 = x2 * x, a = 1 - x3 * (10 - 15 * x + 6 * x2), b = (x - x3 * (6 - 8 * x + 3 * x2)) * T, l = 28.9 * x2 * (1 - x) ** 3, c = 28.9 * x3 * (1 - x) ** 2, w = add(add(add(goal.w, add(mul(g.p, a), g.pv, b)), g.lift, l), g.come, c), q = add(mul(g.q, a), g.qv, b);
    q[0] += (.16 * l - .14 * c) * (g.from === RIM || this.goal === RIM ? 1 : .5);                                    // the wrist goes ahead, the fingers follow
    return { r: times(spin(q), goal.r), w, rest: goal.rest.map((v, i) => v + g.rest[i] * a + (i ? 0 : 5 * l)) };
  }

  private pose(s: CarState | null) {
    const m = this.m, g = this.go, steer = s?.steerWheel ?? 0, x = clamp(g.t / g.T), hand = s ? this.carried(s) : this.at; this.at = hand;
    // ---- fingers: open, travel, close
    const shut = smooth(.70, 1.02, g.t / g.T), open = smooth(0, .30, x) * (1 - shut), want: V = [open, this.goal === LEVER ? shut : 0, this.goal === BRAKE ? shut : 0], old = 1 - smooth(0, .30, x); for (let k = 0; k < 3; k++) this.grip[k] = g.t > g.T * 1.1 ? want[k] : clamp(want[k] + g.mix[k] * old);
    // ---- trunk
    const L = this.lean.x, B = this.chest.x, C = about(spin([(L[0] + B[0]) * DEG, (L[1] + B[1]) * DEG, (L[2] + B[2]) * DEG]), m.pelvis, [0, 0, this.heave.x]), Cm = mirrored(C, m.centre), a = this.arm.x;
    // ---- arms: the shoulders go with the trunk, the hands stay where they hold
    const right = this.reach({ ...hand, rest: [hand.rest[0] + this.elbows[0].x, 0, 0, 0] }, point(C, add(m.shoulder, add(hand.rest.slice(1) as V, a)))), left = this.rim(-steer), other = this.reach({ ...left, rest: [left.rest[0] + this.elbows[1].x, 0, 0, 0] }, point(Cm, add(m.shoulder, left.rest.slice(1) as V))); this.putArm(0, right, C); this.putArm(1, other, Cm);
    // ---- head and what hangs on it: its turn belongs to the helmet (game/helmet.ts), its place to the trunk
    this.head = sub(point(C, m.neck), m.neck); const turn: Rigid = about(s ? spin3(s.headPitch, s.headRoll, -s.headYaw) : UNIT, m.neck, this.head); this.put(4, 0, STILL); this.put(4, 1, C); for (let i = 2; i < 8; i++) this.put(4, i, turn);
    // ---- feet: the heels stay on the floor
    const f = this.feet, p = this.pedals; p.gas = f.gas.x; p.brake = f.brake.x; p.clutch = f.clutch.x; this.putLeg(0, about(spin([-.21 * p.gas, 0, 0]), this.legs[0].heel)); const over = clamp(f.left.x), step: V = [.095 * over, -.018 * Math.sin(Math.PI * over), .030 * Math.sin(Math.PI * over)]; this.putLeg(1, about(spin([-.17 * p.brake - .24 * p.clutch, 0, 0]), this.legs[1].heel, step));
    // ---- what the clothes of the right arm show
    const off = this.goal === RIM ? 0 : 1; this.away = off + (g.away - off) * (1 - x * x * (3 - 2 * x)); this.sleeve = steer + (HANGING - steer) * this.away; this.hand = add(hand.w, turned(hand.r, [0, .062, -.022]));
  }
}
/** Steering angle whose sleeve fits the arm at the levers. */
const HANGING = -10;
/** the same turn as Car.pose makes of three angles */
const spin3 = (x: number, y: number, z: number): R => spin([x, y, z]);
