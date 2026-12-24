/** Crashes: what is heard when the car hits something, and what is broken on it afterwards.
 *
 *  The sounds are recordings (clips.ts), several versions of each: never the same one twice in a row, every time a little higher or lower. When they come:
 *    a blow          the thing that was hit and the metal that folds, both in three strengths; a blow that goes on gets louder or gives way to the next strength; afterwards the metal settles
 *    glass and parts break at once; what comes off lands after the time of the fall and hops, farther behind the faster the car drives on
 *    what lasts      loops: the body rubs along something, a loose bonnet, a bumper on the road, the radiator, wind through holes
 *
 *  The sound leaves this class in two versions: `inside` for the places in the cabin and `body` for a listener outside. While nothing is broken it does nothing at all. */
import { Biquad, clamp, clip01, db, design, FRAME, Rand, SR, sst, tanh } from './dsp.ts';
import { type Clips, Player, type Round } from './clips.ts';
import { C, EV, MADE, ROOF } from './controls.ts';
import { FIRST_LAMP, FIRST_PANE, ID } from '../damage/types.ts';

const DT = FRAME / SR, F = () => new Float32Array(FRAME);
/** Where something sounds: left and right side of the body, folding metal there, on the road, panes, in the cabin, at the ears of the driver. */
const LEFT = 0, RIGHT = 1, METAL = 2, ROAD = 4, PANE = 5, CABIN = 6, EARL = 7, EARR = 8, BUSES = 9;

// ---------------------------------------------------------------- how loud everything is
/** Loudness of a blow that takes away v m/s, dB against one of 25 m/s; the strengths soft, mid, hard were recorded that much below the hardest, and begin at these speeds. */
const loud = (v: number) => clamp(15.5 * Math.log(v / 25) / Math.log(25), -21, 2), BASE = [-9, -4, 0], FROM = [0, 3.2, 8];
/** the folding metal against the thing that was hit */ const FOLD = .62; /** everything together: outside, inside, the push in the seat */ const OUT = 2, IN = 2.7, PUSH = 1.8;

const three = (name: string) => [name + '_soft', name + '_mid', name + '_hard'], one = (name: string) => [name, name, name], CRUMPLE = three('crumple'), CRUSH = three('roof_crush');
/** What goes on, in the order of `last`. */
const LOOPS = ['scrape_wood', 'scrape_stone', 'scrape_ground', 'bonnet_flap', 'drag', 'steam', 'wind_side', 'wind_side', 'wind_front', 'wind_front'].map(n => 'loop_' + n);
/** What answers, by MADE. */
const HIT: Record<number, string[]> = { [MADE.earth]: three('hit_ground'), [MADE.road]: three('hit_asphalt'), [MADE.wood]: three('hit_tree'), [MADE.tree]: three('hit_tree'), [MADE.stone]: three('hit_stone'), [MADE.metal]: one('hit_sign'), [MADE.thin]: one('hit_post'), [MADE.soft]: one('hit_bush') };
/** Parts that come off: how they tear, how they land, how loud, from which height (m), how often they land again. */
const small = (g: number, h: number): Part => ['tear_small', 'bounce_small', g, h, 2]; type Part = [string, string, number, number, number]; const bumper = (h: number): Part => ['tear_bumper', 'bounce_bumper', 1, h, 1];
const PART: Record<number, Part> = { [ID.bumperF]: bumper(.35), [ID.bumperR]: bumper(.4), [ID.bonnet]: ['tear_bonnet', 'bounce_bonnet', 1, 1.1, 1], [ID.pod]: small(.8, .6), [ID.mirrorL]: small(.55, 1), [ID.mirrorR]: small(.55, 1), [ID.spoiler]: small(.8, 1.4), [ID.scoop]: small(.6, 1.5), [ID.skirtL]: small(.75, .2), [ID.skirtR]: small(.75, .2), [ID.flapFL]: small(.35, .2), [ID.flapFR]: small(.35, .2), [ID.flapRL]: small(.35, .2), [ID.flapRR]: small(.35, .2) };

/** Every recording that is played here (tests). */
export const SOUNDS = [...new Set([...Object.values(HIT).flat(), ...CRUMPLE, ...CRUSH, ...Object.values(PART).flatMap(p => [p[0], p[1]]), 'part_loose', 'settle', 'glass_lamp', 'glass_fall_road', 'glass_fall_cabin', 'window_crack', 'window_burst', 'windscreen_crack', 'windscreen_craze', 'windscreen_out', ...LOOPS])];

/** A sound that is still to come: v = speed of the thing when it left the car, far = how far it is behind by now, again = how many times more, every `gap` seconds. */
interface Later { on: boolean; wait: number; name: string; g: number; step: number; bus: number; v: number; far: number; again: number; gap: number }

export class Crash {
  /** what a listener outside hears, one metre away */ readonly body = F();
  /** what reaches the cabin, by the place where it enters; `left`, `right`: straight to the ears; `deep`: felt in the seat, no microphone is between */ readonly inside = { floor: F(), fl: F(), fr: F(), glass: F(), belt: F(), left: F(), right: F(), deep: F() };
  /** Everything else steps back by the factor `duck`, and the recorder in the car gets louder by `lift`, at the start and at the end of the frame. */ duck0 = 1; duck1 = 1; lift0 = 1; lift1 = 1;
  private r = new Rand(303); private bus = Array.from({ length: BUSES }, F); private play = new Player(this.bus, this.r); private later: Later[] = Array.from({ length: 24 }, () => ({ on: false, wait: 0, name: '', g: 0, step: 1, bus: 0, v: 0, far: 0, again: 0, gap: 0 }));
  /** speed lost in this contact so far / 16 m/s; since when nothing has been struck; side of the last blow; how far the rest steps back and for how long */ private load = 0; private quiet = 9; private side = 0; private back = 0; private hold = 0; private speed = 0; /** ground under the car: 0 tarmac … 1 moss */ private soil = 0;
  /** the blow of this picture: speed lost and at least lost / 16 m/s, strongest part of it */ private now = { lost: 0, least: 0, top: 0, side: 0, what: 0, roof: false }; /** the blow that is heard: what was hit, its strength 0 … 2, its sounds, how loud the metal is against the thing */ private what = -1; private tier = 0; private hit = 0; private fold = 0; private more = 0; private settle = 0; private lamps = 0; private panes = 0; private brush = 0;
  private rub = 0; private rubSide = 0; private rubOn: number = MADE.wood; private gust = 0; private loops = LOOPS.map((name): Round => ({ name, p: 0, g: 0, y: 0 }));
  private dull = [new Biquad(design.lp2(2300)), new Biquad(design.lp2(2300))]; private away = new Biquad(design.lp2(1100)); private low = new Biquad(design.lp2(105)); private thin = [new Biquad(design.hp2(150)), new Biquad(design.hp2(150))]; private t = F();

  /** The recordings; until they are there, a crash is silent. */
  give(c: Clips) { this.play.give(c); for (let k = 0; k < 90; k++) { if (k % 30 === 0) { this.event(EV.crunch, .8, 0, MADE.tree); this.event(EV.torn, .8, 0, ID.bumperF); } this.frame(new Float64Array(C.size)); } this.clear(); }
  /** sounds that had to end for a new one, and those that are heard now (tests) */ get cut() { return this.play.dropped; } get voices() { return this.play.active; }
  clear() { this.play.clear(); for (const q of this.later) q.on = false; for (const q of this.loops) q.g = q.y = 0; this.load = this.back = this.hold = this.rub = this.settle = this.lamps = this.panes = this.brush = this.now.lost = this.now.least = this.now.top = 0; this.duck0 = this.duck1 = this.lift0 = this.lift1 = 1; this.quiet = 9; this.what = -1; for (const b of [...this.dull, ...this.thin, this.away, this.low]) b.reset(); }

  // ---------------------------------------------------------------- what has happened
  /** what = number of the part for glass and torn parts, else MADE: the thing that was hit (+ ROOF: with the roof or a pillar). */
  event(type: number, s: number, side: number, what: number) {
    const N = this.now, roof = type === EV.crunch && what >= ROOF; if (roof) what -= ROOF; if (type === EV.crunch || (type === EV.hit && what !== MADE.thin && what !== MADE.metal && what !== MADE.soft)) {
      // one picture may tell of several places that give way, and the same blow again as `hit` (strength 1 = 9 m/s): all of it is one blow
      if (type === EV.crunch) N.lost += s; else N.least = Math.max(N.least, s * 9 / 16); if (s > N.top || type === EV.crunch && !N.lost) { N.top = Math.max(s, N.top); N.side = side; N.what = what; } if (type === EV.crunch) N.roof = roof;
    } else if ((type === EV.hit || type === EV.scrape) && what === MADE.soft) { if (this.brush <= 0) { this.at('hit_bush', .35 + .5 * s, 0, side); this.brush = this.r.range(.14, .3); } }
    else if (type === EV.hit) { this.side = side; this.at(HIT[what][0], .45 + .75 * Math.min(s, 1), 0, side); } else if (type === EV.scrape) { this.rub = Math.max(this.rub, s); this.rubSide = side; this.rubOn = what; } else if (type === EV.shatter) this.shatter(what, s, side); else if (type === EV.torn) this.torn(what, s, side);
  }
  /** One sound on the body, more on the side where it happened. */
  private at(name: string, g: number, late: number, side = this.side, step = 1, bus = LEFT) { return this.play.play(name, g, late, step * this.r.lognormal(0, .045), bus, Math.sqrt(.5 - .4 * side), bus + 1, Math.sqrt(.5 + .4 * side)); }

  /** Metal gives way. s = speed that was lost / 16 m/s; a long contact tells it many times. */
  private press(s: number, side: number, what: number, roof: boolean) {
    const r = this.r, all = this.load = Math.min(this.load + s, 2.4); if (s < .01) return; const v = 16 * all, k = v < FROM[1] ? 0 : v < FROM[2] ? 1 : 2, g = db(loud(v) - BASE[k]), m = FOLD * sst(.4, 5, v), fresh = this.quiet > .12 || what !== this.what, P = this.play; this.quiet = 0; this.side = side;
    if (fresh || k > this.tier) {
      // the harder, the deeper; the metal starts a moment after the thing
      const deep = 1.05 - .10 * Math.min(all, 1.5); if (fresh) this.more = 0; else { P.turn(this.hit, 0, .03); P.turn(this.fold, 0, .05); } this.what = what; this.tier = k; this.hit = this.at(HIT[what][k], g, 0, side, deep); this.fold = this.at((roof ? CRUSH : CRUMPLE)[k], g * m, r.range(.001, .010) * SR, side, deep, METAL); P.turn(this.fold, .35 * g * m, 1.1);
      if (fresh && what === MADE.tree && v > 2) this.at('hit_bush', .5 * g, r.range(.02, .06) * SR, 0);
    } else { P.turn(this.hit, g, .012); P.turn(this.fold, .8 * g * m, .02); }
    // what is behind the bumper follows: longer and heavier the more speed there was
    if (v > 10 && !this.more) this.more = this.at(CRUMPLE[2], .6 * db(loud(v)) * sst(8, 20, v), r.range(.07, .13) * SR, .4 * side, .78, METAL);
    if (all > .2) this.settle = r.range(.7, 1.1); this.hold = Math.max(this.hold, .08 + .34 * Math.min(all, 1)); this.back = Math.max(this.back, .82 * sst(.10, .9, all));
  }
  /** In a light touch the pieces do not fly far: glass and parts are quieter than in a crash. */
  private get hard() { return .35 + .65 * clip01((this.load + this.now.lost) / .7); }
  private pane(name: string, g: number, late: number, side: number) { this.play.play(name, g / (1 + .9 * this.panes++), late, this.r.lognormal(0, .04), PANE, 1, side < 0 ? LEFT : RIGHT, .35); }
  private soon(name: string, g: number, wait: number, bus = ROAD, again = 0, gap = 0) { let q = this.later[0]; for (const o of this.later) { if (!o.on) { q = o; break; } if (o.g < q.g) q = o; } q.on = true; q.name = name; q.g = g; q.wait = wait; q.bus = bus; q.step = this.r.lognormal(0, .06); q.v = this.speed; q.far = 0; q.again = again; q.gap = gap; }
  private shatter(part: number, s: number, side: number) {
    const r = this.r, late = r.range(.004, .03) * SR;
    if (part === ID.windscreen) { if (s >= .8) { this.pane('windscreen_out', .62, late, side); this.soon('glass_fall_cabin', .8, r.range(.16, .28), CABIN); this.soon('glass_fall_road', .5, r.range(.30, .42)); } else this.pane(s > .5 ? 'windscreen_craze' : 'windscreen_crack', .75, late, side); }
    else if (part >= FIRST_PANE) { if (s > .5) { this.pane('window_burst', .7, late, side); if (this.panes < 2) { this.soon('glass_fall_road', .8, r.range(.32, .45)); this.soon('glass_fall_cabin', .6, r.range(.22, .34), CABIN); } } else this.pane('window_crack', .7, late, side); }
    // a nose full of lamps, all windows at once: each one more adds less
    else if (part >= FIRST_LAMP) { const g = this.hard / (1 + .9 * this.lamps); if (this.lamps < 3.5) this.at('glass_lamp', .9 * g, late + .02 * this.lamps * SR, side); if (this.lamps < 1.5) this.soon('glass_fall_road', .5 * g, r.range(.26, .36)); this.lamps++; }
  }
  private torn(part: number, s: number, side: number) {
    const P = PART[part]; if (!P) return; const r = this.r, [tear, land, size, height, again] = P, late = r.range(.004, .04) * SR, g = size * this.hard; if (s < .4) { this.at('part_loose', .85 * g, late, side); return; } this.at(tear, g, late, side); this.soon(land, .95 * g, Math.sqrt(2 * height / 9.81) * r.range(.8, 1.4) + .06, ROAD, again, land === 'bounce_small' ? .42 : .85);
  }

  // ---------------------------------------------------------------- one frame
  /** x = the row of controls at the end of the frame. Returns whether there is anything to hear. */
  frame(x: Float64Array): boolean {
    const v = this.speed = Math.max(x[C.speed], 0), r = this.r, N = this.now, P = this.play; if (x[C.air] < 1) this.soil = Math.max(x[C.soft], x[C.soft + 1], x[C.soft + 2], x[C.soft + 3]); if (N.top > 0) { this.press(Math.max(N.lost, N.least - this.load), N.side, N.what, N.roof); N.lost = N.least = N.top = 0; N.roof = false; }
    this.quiet += DT; this.load *= Math.exp(-DT / .25); if (this.load < 1e-3) this.load = 0; this.lamps *= Math.exp(-DT / .25); this.panes *= Math.exp(-DT / .4); this.brush -= DT; let busy = P.active > 0 || this.load > 0;
    if (this.settle > 0 && (this.settle -= DT) <= 0) { this.at('settle', r.range(.5, .9), 0, .5 * this.side); busy = true; } else if (this.settle > 0) busy = true;
    for (const q of this.later) if (q.on) {
      busy = true; q.wait -= DT; q.far += Math.max(0, v - q.v) * DT; q.v *= Math.exp(-DT / .6); if (q.wait > 0) continue; const road = q.bus === ROAD ? 1 : 0; P.play(q.name, q.g * (1 - .45 * road * this.soil) / (1 + road * q.far / 5), r.next() * FRAME, q.step * r.lognormal(0, .03) * (1 - .1 * road * this.soil), q.bus, 1, CABIN, road ? 0 : .3, 1 - .8 * road * this.soil);
      if (q.again > 0) { q.again--; q.wait = q.gap * r.range(.8, 1.25); q.gap *= .8; q.g *= r.range(.35, .55); } else q.on = false;
    }
    for (const b of this.bus) b.fill(0); P.run(); if (this.last(x, v)) busy = true;
    if (this.hold > 0) this.hold -= DT; else { this.back *= Math.exp(-DT / (.15 + .35 * this.back)); if (this.back < 1e-3) this.back = 0; } this.duck0 = this.duck1; this.duck1 += (1 - this.back - this.duck1) * (1 - this.back < this.duck1 ? .85 : 1); if (this.back === 0) this.duck1 = 1; this.lift0 = this.lift1; this.lift1 = 1 + .85 * (1 - this.duck1);
    if (!busy && this.back === 0) return false; this.mix(); return true;
  }

  /** What goes on: rubbing, and what hangs loose or is open. That is heard for minutes, so it stays behind the engine and comes and goes with the gusts. */
  private last(x: Float64Array, v: number): boolean {
    const [wood, stone, ground, flap, drag, steam, windL, windR, frontL, frontR] = this.loops, P = this.play; let any = false;
    { const e = this.rub * Math.min(1, .25 + v / 15), on = this.rubOn, k = on === MADE.stone || on === MADE.metal ? 1 : on === MADE.earth || on === MADE.road ? 2 : 0, l = Math.sqrt(.5 - .4 * this.rubSide), q = Math.sqrt(.5 + .4 * this.rubSide), step = .85 + .3 * Math.min(v / 20, 1.2), g = .95 * Math.pow(e, .7); any = P.round(wood, k === 0 ? g : 0, step, LEFT, l, RIGHT, q) || any; any = P.round(stone, k === 1 ? g : 0, step, LEFT, l, RIGHT, q) || any; any = P.round(ground, k === 2 ? g : 0, step, LEFT, l, RIGHT, q, 1 - .6 * this.soil) || any; this.rub *= Math.exp(-DT / .10); if (this.rub < .01) this.rub = 0; }
    const open = clip01(x[C.cracks] - 1), all = x[C.steam] + x[C.holeL] + x[C.holeR] + open + x[C.flap] + x[C.drag]; if (all > 0) this.gust += (this.r.normal() - this.gust * .09) * .12; const gust = clamp(1 + .45 * this.gust, .3, 1.8), wind = (v / 28) ** 2;
    // the bonnet: the wind lifts it, it falls back on its catch; on a bad road it jumps by itself
    let shake = 0; for (let i = 0; i < 4; i++) shake += x[C.shake + i]; const lift = x[C.flap] * (.8 * Math.min(wind, 1.4) ** 1.25 * gust + .12 * Math.min(shake, 2) * clip01(v / 6)); any = P.round(flap, .34 * lift, .85 + .25 * Math.min(wind, 1.3), LEFT, .7, RIGHT, .7) || any;
    // bumper or skirt on the road
    const rub = x[C.drag] * clip01((v - 1) / 4) * Math.min(1.2, (v / 20) ** .7) * (1 - x[C.air]) * (.6 + .4 * gust), side = x[C.dragSide]; any = P.round(drag, .32 * rub, .8 + .3 * Math.min(v / 20, 1.4), ROAD, 1, side < 0 ? LEFT : RIGHT, .2 * Math.abs(side), 1 - .6 * this.soil) || any;
    // wind through holes: each ear has its own place in the loop
    any = P.round(steam, .36 * x[C.steam], 1, LEFT, .5, RIGHT, .5) || any; const w = (v / 28) ** 1.8 * clamp(1 + .2 * this.gust, .5, 1.5), wide = (a: number) => w * a / (.5 + .65 * a), a = Math.max(0, x[C.holeL] - .8 * open), b = Math.max(0, x[C.holeR] - .8 * open);
    any = P.round(windL, .32 * wide(a + .3 * b), 1, EARL) || any; any = P.round(windR, .32 * wide(b + .3 * a), 1.03, EARR) || any; any = P.round(frontL, .30 * w * open, 1, EARL) || any; any = P.round(frontR, .30 * w * open, .97, EARR) || any; return any;
  }

  /** From the buses to the two listeners. */
  private mix() {
    const [L, R, ML, MR, road, pane, cab, earL, earR] = this.bus, I = this.inside, out = this.body, t = this.t; this.thin[0].run(ML, ML, FRAME); this.thin[1].run(MR, MR, FRAME);     // the thing that was hit gives the bass, not the sheet metal
    for (let i = 0; i < FRAME; i++) { L[i] += ML[i]; R[i] += MR[i]; out[i] = 1.2 * tanh(OUT * (L[i] + R[i] + road[i] + .8 * pane[i] + .3 * cab[i]) / 1.2); t[i] = L[i] + R[i]; }
    // the lowest tones come by the push in the seat alone: they would drive the small microphone into its limit. The rest comes through the sheet metal a metre away: duller, but near
    this.low.run(t, I.deep, FRAME); this.dull[0].run(L, I.fl, FRAME); this.dull[1].run(R, I.fr, FRAME); this.away.run(road, I.floor, FRAME);
    for (let i = 0; i < FRAME; i++) { const l = .35 * I.fl[i] + .65 * L[i], r = .35 * I.fr[i] + .65 * R[i], m = .75 * pane[i] + .8 * cab[i] + .25 * road[i]; I.left[i] = 1.1 * tanh(IN / 1.1 * (.85 * l + .5 * r + m)) + earL[i]; I.right[i] = 1.1 * tanh(IN / 1.1 * (.5 * l + .85 * r + m)) + earR[i]; I.fl[i] *= .8; I.fr[i] *= .8; I.glass[i] = .3 * pane[i]; I.belt[i] = .3 * cab[i]; I.deep[i] *= PUSH; }
  }
}
