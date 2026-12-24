/** People made of code. They sit in front of the whole game (menu, countdown, stage, reset key) with a keyboard that knows only "pressed" and "not pressed". They see what the screen shows, a third of a second ago and not further than the next
 * bend or crest, aim badly, judge speed wrongly, brake too late, forget to lift and get into a panic. Nothing in here knows the forces on the tyres. Used by feel.ts to compare versions of the car. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { Game } from '../src/game/game.ts';
import { FINISH, START } from '../src/game/stage.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { centrePoint } from '../src/world/track.ts';
import * as P from '../src/physics/params.ts';

/** Other numbers for one test: "p.tarmac.mu:1.05,h.rate:3", p = CAR, h = HANDS of params.ts. */
export function change(text = '') {
  for (const q of text.split(',').filter(Boolean)) { const [path, v] = q.split(':'), k = path.split('.'); let o: any = { p: P.CAR, h: P.HANDS }; while (k.length > 1 && o) o = o[k.shift()!]; if (!o || !(k[0] in o)) throw new Error('no such number: ' + path); o[k[0]] = +v; }
}

/** A pair [a, b] is drawn for every run: some people are quicker than others. */
export interface Level {
  name: string;
  /** seconds from the picture to the finger; share of the movement in that time that is thought ahead */
  delay: [number, number]; foresee: [number, number];
  /** seconds between two decisions; a finger cannot press a key for a shorter time than `tap` */
  beat: [number, number]; tap: number;
  /** seconds ahead where the eyes are */
  sight: [number, number];
  /** aim: wanders by so many metres; steers by the nose of the car (1) or by the way it really goes (0) */
  aim: [number, number]; nose: [number, number];
  /** idea of what the key does, factor: 1 = right, 2 = believes the car turns twice as well */
  idea: [number, number];
  /** how much of the racing line is driven, 0 = middle of the road */
  line: number;
  /** speed on a straight, m/s; side acceleration that feels safe, braking that is expected, m/s² */
  top: [number, number]; dare: [number, number]; stop: [number, number];
  /** a bend is judged wrongly by this share (one sigma); chance that it is overlooked until the car is in it; share of people who understand the pace notes */
  judge: number; forget: number; notes: number;
  /** steers against a slide, 0 … 1; what happens after a fright: chance of a panic */
  counter: [number, number]; panic: number;
  /** seconds until somebody who holds the key and still runs wide takes the foot off the throttle */
  wide: [number, number];
  /** handbrake at the hairpin */
  hand: number;
  /** seconds until somebody who stands in the wood tries something; seconds until R */
  patience: [number, number]; giveUp: [number, number];
}
export const LEVELS: Level[] = [
  { name: 'never', delay: [.27, .36], foresee: [.1, .45], beat: [.26, .38], tap: .09, sight: [.85, 1.25], aim: [.35, .75], nose: [.6, 1], idea: [.55, 1.35], line: 0, top: [22, 34], dare: [3.8, 6.6], stop: [5.5, 10], judge: .26, forget: .07, notes: .15, counter: [0, .35], panic: .65, wide: [.5, 1.3], hand: 0, patience: [.7, 1.8], giveUp: [3, 6] },
  { name: 'sometimes', delay: [.22, .29], foresee: [.4, .7], beat: [.17, .26], tap: .07, sight: [.8, 1.1], aim: [.2, .42], nose: [.3, .7], idea: [.75, 1.25], line: .4, top: [30, 38], dare: [5.2, 6.8], stop: [5.0, 7.5], judge: .14, forget: .02, notes: .6, counter: [.3, .8], panic: .25, wide: [.25, .6], hand: .15, patience: [.5, 1.1], giveUp: [2, 4] },
  { name: 'good', delay: [.18, .23], foresee: [.7, .95], beat: [.09, .15], tap: .05, sight: [.65, .9], aim: [.08, .2], nose: [.05, .35], idea: [.9, 1.1], line: .85, top: [38, 45], dare: [6.3, 7.4], stop: [5.2, 6.6], judge: .06, forget: 0, notes: 1, counter: [.8, 1], panic: 0, wide: [.12, .3], hand: .6, patience: [.3, .7], giveUp: [1.5, 3] },
];

export const random = (seed: number) => { let a = (seed * 0x9E3779B1) >>> 0; const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; f(); return f; };
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What can be seen of the road from the middle of it: metres until a crest, the trees of a bend or the fog hide it. */
export class Road {
  readonly step = 2; readonly n: number; readonly k: Float64Array; readonly line: Float64Array; readonly head: Float64Array; readonly sight: Float64Array; readonly bend: Int16Array; readonly bends: { a: number; b: number; k: number }[] = [];
  constructor(track: any) {
    const D = this.step, n = this.n = Math.floor(track.length / D) + 1, P = centrePoint(), X = [], Y = [], Z = [], K = []; this.k = new Float64Array(n); this.line = new Float64Array(n); this.head = new Float64Array(n); this.sight = new Float64Array(n); this.bend = new Int16Array(n).fill(-1);
    for (let i = 0; i < n; i++) { track.sample(i * D, P); X.push(P.x); Y.push(P.y); Z.push(P.z); K.push(P.curvature); this.line[i] = P.lineD; this.head[i] = P.heading; }
    for (let i = 0; i < n; i++) { let m = 0, c = 0; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) { m += K[j]; c++; } this.k[i] = m / c; }
    for (let i = 0; i < n; i++) { let best = 12; for (let j = i + 6; j < n && (j - i) * D <= 130; j++) { const dx = X[j] - X[i], dy = Y[j] - Y[i], l = Math.hypot(dx, dy); let free = true; for (let m = i + 1; m < j; m++) { const ex = X[m] - X[i], ey = Y[m] - Y[i], u = (ex * dx + ey * dy) / (l * l), side = Math.abs(ex * dy - ey * dx) / l; if (side > 6 || Z[m] > Z[i] + 1.25 + (Z[j] + .2 - Z[i] - 1.25) * u) { free = false; break; } } if (free) best = (j - i) * D; else if ((j - i) * D > best + 24) break; } this.sight[i] = best; }
    for (let i = 0; i < n; i++) if (Math.abs(this.k[i]) > .0055) { const a = i, s = Math.sign(this.k[i]); let top = 0; while (i < n && this.k[i] * s > .0045) { top = Math.max(top, Math.abs(this.k[i])); i++; } this.bends.push({ a: a * D, b: i * D, k: top * s }); for (let j = Math.max(0, a - 5); j < Math.min(n, i + 3); j++) this.bend[j] = this.bends.length - 1; }
  }
  at(a: Float64Array | Int16Array, s: number) { return a[clamp(Math.round(s / this.step), 0, this.n - 1)]; }
}

/** Keys that go through the same door as those of a real keyboard. */
export class Keyboard {
  readonly door = new EventTarget(); readonly down = new Set<string>();
  set(code: string, on: boolean) { if (on === this.down.has(code)) return; if (on) this.down.add(code); else this.down.delete(code); const e: any = new Event(on ? 'keydown' : 'keyup', { cancelable: true }); e.code = code; e.repeat = false; this.door.dispatchEvent(e); }
  tap(code: string) { this.set(code, true); this.set(code, false); }
}

/** Eyes, head and fingers. */
export class Person {
  readonly L: Level; readonly rnd: () => number; readonly road: Road; readonly keys: Keyboard; readonly game: Game;
  /** what was drawn for this person */
  readonly me: Record<string, number> = {};
  private seen: number[][] = []; private t = 0; private wander = 0; private next = 0; private steerOff = 0; private steer = 0; private gas = false; private brake = false; private want: number; private judged: number[]; private missed: boolean[]; private gps = 0; private fright = 0; private frightKind = 0; private calm = 0; private frights = 0; private stand = 0; private backT = 0; private tries = 0; private turned = 0; private last = 0; private startAt: number; private left = 0; private pressing = 0; private shifted = 0; private fines = 0; private put = 0;
  private sd = { s: 0, d: 0 }; private aim = { x: 0, y: 0, z: 0 };

  constructor(game: Game, road: Road, L: Level, seed: number, keys: Keyboard) {
    this.game = game; this.road = road; this.L = L; this.keys = keys; const r = this.rnd = random(seed), pick = (q: [number, number]) => q[0] + (q[1] - q[0]) * r();
    for (const k of ['delay', 'foresee', 'beat', 'sight', 'aim', 'nose', 'idea', 'top', 'dare', 'stop', 'counter', 'patience', 'giveUp', 'wide'] as const) this.me[k] = pick(L[k]); this.judged = road.bends.map(() => Math.exp(L.judge * this.gauss())); this.missed = road.bends.map(() => r() < L.forget); this.me.notes = r() < L.notes ? 1 : 0; this.startAt = r() < .5 ? .5 + 4 * r() : -(.15 + .5 * r()); this.want = this.me.top;
  }
  private gauss() { return Math.sqrt(-2 * Math.log(1 - this.rnd())) * Math.cos(6.2832 * this.rnd()); }

  /** One picture: look at it, think, move the fingers. */
  look(dt: number) {
    const G = this.game, c = G.car, me = this.me, L = this.L, R = this.road, K = this.keys; this.t += dt; const now = this.t;
    if (G.hud.phase === 'countdown') { if (this.startAt > 0 && G.hud.countdown < this.startAt) this.press('ArrowUp', true); this.seen.length = 0; this.last = now; return; } if (G.hud.phase !== 'drive') return; if (this.gps === 0) this.gps = now; if (this.startAt < 0 && now - this.gps < -this.startAt) return;
    this.seen.push([now, c.x, c.y, c.vx, c.vy, c.yaw, c.yawRate, c.s, c.d, c.speed]); while (this.seen.length > 2 && this.seen[1][0] <= now - me.delay) this.seen.shift(); const o = this.seen[0], ago = Math.min(now - o[0], me.delay + dt) * me.foresee;
    // ---- the picture of a third of a second ago, moved on in the head
    const V = Math.hypot(o[3], o[4]), by = o[6] * ago, cs = Math.cos(by), sn = Math.sin(by), vx = o[3] * cs + o[4] * sn, vy = -o[3] * sn + o[4] * cs, x = o[1] + (o[3] + vx) * .5 * ago, y = o[2] + (o[4] + vy) * .5 * ago, yaw = o[5] + by; G.track.project(x, y, o[7], this.sd); const s = this.sd.s, d = this.sd.d, course = V > 2.5 ? Math.atan2(vx, vy) : yaw, slide = wrap(yaw - course), facing = wrap(yaw - R.at(R.head, s));
    this.wander += (-this.wander / 1.4) * dt + me.aim * Math.sqrt(2 * dt / 1.4) * this.gauss();

    // ---- frights: a big slide, off the road, a hit. Beginners do something silly for a moment, others only get slower
    const bad = V > 5 && (Math.abs(slide) > .42 || Math.abs(d) > 3.1); if (bad) { if (this.calm <= 0) { this.frights++; if (this.rnd() < L.panic) { this.fright = .3 + .6 * this.rnd(); this.frightKind = this.rnd(); } } this.calm = 1.5; } else this.calm -= dt; this.fright -= dt;

    // ---- the game itself has put the car back on the road: noticed after the reaction time, then everything starts anew. (Without this they press R once more a second later.)
    if (G.hud.penalties > this.fines && Math.abs(c.speed) < 1) this.put = now; this.fines = G.hud.penalties; if (this.put && now - this.put > me.delay) { this.put = 0; this.backT = 0; this.brake = false; this.anew(now); return; }
    // ---- stands somewhere it should not stand: backwards, then R
    const v = o[9]; if (Math.abs(v) < 1.1 && now - this.gps > 2.5) this.stand += dt; else if (Math.abs(v) > 3) { if (this.backT <= 0) this.stand = Math.max(0, this.stand - 2 * dt); if (v > 7) { this.stand = 0; this.tries = 0; } }
    this.turned = Math.abs(facing) > 1.75 && this.backT <= 0 ? this.turned + dt : 0;
    if (this.backT > 0) { this.backT -= dt; const e = wrap(R.at(R.head, s + 8) - yaw); K.set('ArrowUp', false); K.set('ArrowDown', true); K.set('ArrowLeft', e > .12); K.set('ArrowRight', e < -.12); this.gas = false; this.brake = true; if (this.backT <= 0 || v < -4.2) { this.backT = 0; this.next = 0; this.brake = false; } return; }
    if (this.stand > me.patience && this.tries < 2) { this.tries++; this.stand = me.patience * .3; this.backT = 1.1 + .9 * this.rnd(); return; }
    if (this.stand > me.giveUp || this.turned > me.giveUp * .8 || (this.tries >= 2 && this.stand > 1)) { K.tap('KeyR'); this.anew(now); return; }

    // ---- fingers that are still busy with the last decision
    this.left -= dt; if (this.steer && this.left <= 0) this.steer = 0;
    if (now >= this.next) { this.next = now + me.beat * (.8 + .4 * this.rnd()); this.pedals(s, V, d); this.hands(s, V, yaw, course, slide, x, y); }
    if (this.fright > 0) { const home = d > 0 ? -1 : 1; if (this.frightKind < .35) { this.gas = false; this.brake = true; this.steer = Math.abs(d) > 2 ? home : this.steer; this.left = .1; } else if (this.frightKind < .65) { this.gas = false; } else if (this.frightKind < .85) { this.steer = home; this.left = .1; } /* else: freezes, all keys stay */ }
    this.press('ArrowLeft', this.steer < 0); this.press('ArrowRight', this.steer > 0); this.press('ArrowUp', this.gas); this.press('ArrowDown', this.brake); K.set('Space', L.hand > 0 && me.dare > 0 && this.handbrake(s, V)); if (this.game.settings.gearbox === 'manual') this.gears(dt);
  }
  /** The manual gearbox goes by ear: up when the engine screams, down when it labours. */
  private gears(dt: number) { const c = this.game.car; if ((this.shifted -= dt) > 0) return; const up = c.rpm > 7000 && c.gear > 0 && c.gear < 6 && this.gas, down = c.gear > 1 && c.rpm < (this.brake ? 4600 : 3600); if (up || down) { this.keys.tap(up ? 'KeyE' : 'KeyQ'); this.shifted = this.me.delay + .1; } }
  /** Back on the road, nothing of what was before counts. */
  private anew(now: number) { this.stand = this.turned = this.tries = 0; this.fright = this.calm = 0; this.seen.length = 0; this.next = 0; this.gps = now - 1; }
  private press(k: string, on: boolean) { this.keys.set(k, on); }
  private handbrake(s: number, V: number) { const i = this.road.at(this.road.bend, s), b = this.road.bends[i]; if (!b || Math.abs(b.k) < .02 || V < 13) return false; if (this.me.pull === undefined) this.me.pull = this.rnd() < this.L.hand ? 1 : 0; return this.me.pull > 0 && s > b.a + 4 && s < b.a + 4 + V * .3; }

  /** How fast? The road is seen as far as the next bend or crest; a bend that is not noticed is not there. */
  private pedals(s: number, V: number, d: number) {
    const R = this.road, me = this.me, seen = Math.min(R.at(R.sight, s), 110), far = me.notes ? Math.max(seen, Math.min(V * 4, 110)) : seen; let goal = me.top;
    for (let x = 0; x < far; x += 4) { const i = R.at(R.bend, s + x); if (i < 0) continue; if (this.missed[i] && s < R.bends[i].a + 14) continue; const k = Math.abs(R.at(R.k, s + x)) * this.judged[i]; if (k < .002) continue; goal = Math.min(goal, Math.sqrt(me.dare / k + 2 * me.stop * x)); }
    // the edge of what can be seen: nobody drives flat out into nothing
    if (!me.notes) goal = Math.min(goal, Math.sqrt(12 * 12 + 2 * me.stop * seen)); if (Math.abs(d) > 3) goal = Math.min(goal, 13);
    const over = V - goal * (1 + .03 * this.gauss()); if (over > Math.max(1.6, .07 * V)) { this.brake = true; this.gas = false; } else if (over > .4) { this.gas = false; this.brake = this.brake && over > 1; } else { this.gas = true; this.brake = false; } if (this.pressing > me.wide && V > 12) this.gas = false; if (V < 5) { this.gas = true; this.brake = false; }
  }

  /** Where to? A place on the road ahead; how long must the key be held until the car goes there? */
  private hands(s: number, V: number, yaw: number, course: number, slide: number, x: number, y: number) {
    const R = this.road, me = this.me, L = this.L, seen = R.at(R.sight, s), far = clamp(4 + V * me.sight, 7, Math.max(seen, 14)), to = clamp(R.at(R.line, s + far) * L.line + this.wander, -1.5, 1.5); this.game.track.toWorld(s + far, to, this.aim); const ref = course + slide * me.nose, e = wrap(Math.atan2(this.aim.x - x, this.aim.y - y) - ref);
    // curve that is needed against the curve that a pressed key makes
    const full = Math.min(8.4 / Math.max(V * V, 30), .13) * me.idea, u = 2 * Math.sin(clamp(e, -1.5, 1.5)) / far / full - (V > 6 ? me.counter * 2.6 * Math.sign(slide) * Math.max(0, Math.abs(slide) - .16) : 0), a = Math.abs(u), hold = a > .85 ? me.beat * 1.6 : a * me.beat * (1 + .15 * this.gauss());
    this.pressing = a > 1.1 && Math.sign(u) === this.steer ? this.pressing + me.beat : 0; if (hold < L.tap * .55) { this.steer = 0; return; } this.steer = Math.sign(u); this.left = Math.max(hold, L.tap);
  }
}

export interface Run {
  level: string; seed: number; done: boolean; time: number; resets: number; hits: number; hard: number; off: number; spins: number; free: number; stuck: number; stuckAt: number; stuckD: number; lock: number; scrub: number; flips: number; caught: number; lost: number; slide: number; top: number; frights: number; where: string[]; me: Record<string, number>;
}
export interface Setup { help?: number; fps?: number; /** pictures of uneven length, share */ jitter?: number; gearbox?: 'auto' | 'manual'; camera?: string; limit?: number; watch?: (p: Person, g: Game, t: number) => void }

/** One person plays the stage once. */
export function play(track: any, road: Road, L: Level, seed: number, o: Setup = {}): Run {
  const g = new Game(track, null, { ...DEFAULT_SETTINGS, steeringHelp: o.help ?? DEFAULT_SETTINGS.steeringHelp, gearbox: o.gearbox ?? 'auto' }), K = new Keyboard(), p = new Person(g, road, L, seed, K), rnd = random(seed + 991), r: Run = { level: L.name, seed, done: false, time: 0, resets: 0, hits: 0, hard: 0, off: 0, spins: 0, free: 0, stuck: 0, stuckAt: 0, stuckD: 0, lock: 0, scrub: 0, flips: 0, caught: 0, lost: 0, slide: 0, top: 0, frights: 0, where: [], me: p.me }; g.input.attach(K.door as any, null); g.start();
  const base = 1 / (o.fps ?? 60), B = g.body, limit = o.limit ?? 180; let t = 0, lastHit = -9, lastDir = 0, spin = false, sliding = 0, slideMax = 0, slideT = 0, pen = 0, driven = 0, fastT = 0, mistake = 9, moved: number[][] = [], prevS = B.s;
  while (t < limit + 6) {
    const dt = o.jitter ? base * (1 + o.jitter * (rnd() * 2 - 1)) * (rnd() < .01 ? 3 : 1) : base; p.look(dt); g.update(dt); t += dt; if (g.hud.phase === 'finish') { r.done = true; break; } if (g.hud.phase !== 'drive') continue; o.watch?.(p, g, t);
    const V = Math.hypot(B.vel[0], B.vel[1]), beta = Math.atan2(B.sideSpeed, Math.max(Math.abs(B.speed), .1) * Math.sign(B.speed || 1)), ab = Math.abs(beta), tail = Math.abs(Math.atan2(B.sideSpeed - B.rot[2] * (B.p.yRear - B.p.cgY), Math.max(Math.abs(B.speed), 3))); driven += dt; const jumped = Math.abs(B.s - prevS) > 5; prevS = B.s;
    if (g.hud.penalties > pen) { pen = g.hud.penalties; r.resets++; r.where.push(`R${B.s.toFixed(0)}`); sliding = 0; spin = false; moved = []; }
    // a mistake of the driver in the last two seconds: off the tarmac, a hit, the handbrake, far too fast for the bend
    const need = V * V * Math.abs(road.at(road.k, B.s)); let soft = 0; for (let i = 0; i < 4; i++) soft = Math.max(soft, B.soft[i]); mistake = soft > .3 || t - lastHit < .1 || K.down.has('Space') || need > 8.3 ? 0 : mistake + dt;
    for (const e of g.events) if (e.type === 'hit' && e.strength > .06) { if (t - lastHit > .4) { r.hits++; r.where.push(`h${B.s.toFixed(0)}:${e.strength.toFixed(1)}`); } r.hard = Math.max(r.hard, e.strength); lastHit = t; }
    if (Math.abs(B.d) > 2.75) r.off += V * dt; if (V > 5 && !jumped) { fastT += dt; if (Math.abs(p.game.input.drive.steer) > .9) r.lock += dt; if (Math.max(B.use[0], B.use[1]) > 1.35) r.scrub += dt; r.slide = Math.max(r.slide, Math.min(ab, 1.57)); }
    const dir = g.input.drive.steer; if (dir && dir !== lastDir) { if (lastDir) r.flips++; lastDir = dir; } r.top = Math.max(r.top, V);
    if (V > 4 && B.speed > -1 && ab > 1.2) { if (!spin) { spin = true; r.spins++; if (mistake > 2) r.free++; r.where.push(`s${B.s.toFixed(0)}${mistake > 2 ? '!' : ''}`); } } else if (ab < .4) spin = false;
    // a slide begins at ten degrees at the rear axle and ends caught (straight again) or lost (spin, hit, far off the road)
    if (!sliding) { if (V > 7 && B.speed > 0 && tail > .175) { sliding = 1; slideMax = tail; slideT = 0; } } else { slideMax = Math.max(slideMax, tail); slideT += dt; if (ab > 1.2 || lastHit > t - .05 || Math.abs(B.d) > 4.2 || V < 2.5) { r.lost++; sliding = 0; if (ab > .5) sliding = 0; } else if (tail < .07) { r.caught++; sliding = 0; } }
    // how long within the same four metres?
    moved.push([t, B.pos[0], B.pos[1]]); while (moved.length && Math.hypot(moved[0][1] - B.pos[0], moved[0][2] - B.pos[1]) > 4) moved.shift(); if (driven > 2.5 && moved.length && t - moved[0][0] > r.stuck) { r.stuck = t - moved[0][0]; r.stuckAt = B.s; r.stuckD = B.d; }
  }
  r.time = r.done ? g.hud.result!.time : limit; r.lock /= Math.max(fastT, 1); r.scrub /= Math.max(fastT, 1); r.flips /= Math.max(driven, 1); r.frights = p['frights']; return r;
}

export { FINISH, START };
