/** From the state of the car to what the synthesiser listens to. Runs in the page, once per picture: the result is one row of numbers and a list of events for the audio thread. No Web Audio in here. */
import type { CameraMode, CarEvent, CarState, Weather } from '../types.ts';
import { ID, type DamageNow, type PartName } from '../damage/types.ts';
import { clamp, clip01 } from './dsp.ts';

/** Where the ears are. The first four fields are enough. With the camera matrix every source is heard from its own place on the car. */
export interface AudioView {
  mode: CameraMode;
  /** metres from the camera to the car */
  distance: number;
  /** place of the car in the picture: −1 left … +1 right */
  pan: number;
  /** how fast the car comes closer, m/s (negative = it drives away) */
  relativeSpeed: number;
  /** camera to world, column-major, X right, Y up, −Z forward */
  matrix?: ArrayLike<number> | null;
  /** the wiper: 0 parked, 0 … .5 on the way out, .5 … 1 on the way back (`Wiper.phase` of src/rain/wiper.ts). Without it the wiper is heard at its own pace while it rains */
  wiperPhase?: number;
}

/** Columns of a row. */
export const C = {
  rpm: 0, throttle: 1, boost: 2, gear: 3, clutch: 4, limiter: 5, cut: 6, speed: 7, air: 8, scrub: 9, spin: 10, jolt: 11, rain: 12, wiper: 13, wiperUp: 14, open: 15,
  /** 1 = heard inside, 0 = outside */ inside: 16,
  /** listener in the frame of the car: place (right, forward, up), direction of his right hand (x, y) */ lx: 17, ly: 18, lz: 19, rx: 20, ry: 21,
  /** goes up with every cut of the camera; with every jump of the car (reset, restart) */ shot: 22, jump: 23,
  /** 0 = the camera rides with the car, 1 = it stands in the wood */ still: 24,
  master: 25, engine: 26, effects: 27,
  /** four wheels each: water thrown against the floor, wet road, loose dirt, soft ground, load (1 = standing car), contact, trembling of the load */
  pool: 28, wet: 32, dirt: 36, soft: 40, load: 44, touch: 48, shake: 52,
  /** speed of the pictures: 1, less in slow motion */ rate: 56,
  /** what is broken, 0 … 1: loose bonnet; a part that drags over the road, and on which side; holes for the wind left and right (rear window and windscreen: both); cracks in the windscreen (2 = it is out); steam from the radiator */
  flap: 57, drag: 58, dragSide: 59, holeL: 60, holeR: 61, cracks: 62, steam: 63,
  size: 64,
} as const;
/** Columns that jump instead of sliding from one row to the next. */
export const STEPS: readonly number[] = [C.gear, C.limiter, C.cut, C.shot, C.jump, C.inside, C.still, C.wiperUp];

/** Events for the synthesiser, four numbers each: type, strength, side, wheel. Instead of the wheel a blow (hit, scrape, crunch) has what was hit (MADE), glass and torn parts have the number of the part. */
export const EV = { shiftUp: 0, shiftDown: 1, splash: 2, bang: 3, land: 4, hit: 5, scrape: 6, backfire: 7, liftOff: 8, lever: 9, knock: 10, rattle: 11, flip: 12, crunch: 13, shatter: 14, torn: 15, beep: 20 } as const;
export const BEEPS = { count: 0, go: 1, split: 2, finish: 3 } as const;
/** What the car runs into. tree = wood that sheds its rain, thin = wood that breaks away, soft = twigs, leaves and tape. */
export const MADE = { earth: 0, wood: 1, stone: 2, metal: 3, thin: 4, tree: 5, soft: 6, road: 7 } as const; /** added to it: the roof or a pillar has been hit */ export const ROOF = 16;
const MADE_OF: Record<string, number> = { stump: MADE.wood, log: MADE.wood, stack: MADE.wood, boulder: MADE.stone, culvert: MADE.stone, sign: MADE.metal, post: MADE.thin, pole: MADE.thin, fence: MADE.thin, board: MADE.thin, bush: MADE.soft, tape: MADE.soft };

/** What a blow lands on. Without a solid it is the ground: tarmac up to 3 m from the middle of the road, soil beside it (a car on its roof has no wheel that could tell). */
const madeOf = (e: CarEvent, d: number, solids: ArrayLike<{ type: string }> | null) => e.solid === undefined ? (Math.abs(d) < 3 ? MADE.road : MADE.earth) : MADE_OF[solids?.[e.solid]?.type ?? ''] ?? MADE.tree;

/** Load of a wheel at rest, N; half track and axles, m; sweep of the wiper, rad, and its highest speed, rad/s. */
const STATIC = 1090 * 9.81 / 4, HALF = .78, AXLE = 1.23, SWEEP = 2.4664, FASTEST = 1.272 * SWEEP / .54;
const turn = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** Way of the wiper 0 … 1 for a phase as in AudioView (law of the film). */
export function wiperWay(phase: number) { const s = phase < .5 ? 2 * phase : 2 - 2 * phase; return .5 * (1 - Math.cos(Math.PI * s) + .05 * (1 - Math.cos(3 * Math.PI * s))) / 1.05; }

export class Controls {
  readonly row = new Float32Array(C.size); /** four numbers per event */ readonly events: number[] = [];
  /** how open the wood is along the stage, one value every `openStep` metres; repair patches of the road, one bit per 25 × 12.5 cm */
  open: Float32Array | null = null; openStep = 10; patch: Uint8Array | null = null;
  /** the things beside the road, for `solid` of the events */ solids: ArrayLike<{ type: string }> | null = null;
  volumes = [.8, 1, 1];
  /** speed of the pictures, from the clock of the car: 1, less in the slow motion of a replay */ rate = 1; /** a replay is held or winds: nothing to be heard */ still = false; private odd = 0; private slow = 0; private ran = false;
  private x = 0; private y = 0; private z = 0; private mode = ''; private s = 0; private d = 0; private t = 0; private cx = 0; private cy = 0; private hand = 0; private phase = 0; private own = 0; private first = true; private shot = 0; private jump = 0; private bend = 0; private pass = 0; private up = true; private az = 0; private rat = [0, 0]; private mx = 0; private my = 0;
  private before = new Float32Array(4).fill(1); private last = new Float32Array(4).fill(1); private low = new Float32Array(4).fill(1); private rough = new Float32Array(4); private touch = new Uint8Array(4).fill(1); private onPatch = new Uint8Array(4); private quiet = new Float32Array(4);

  /** The next row starts without a past. */
  reset() { this.first = true; }

  /** A replay does not always run as fast as the clock on the wall: the car's own time tells. */
  private pace(t: number, dt: number) {
    const q = this.first ? 1 : (t - this.t) / dt, plays = q > .02 && q < 1.6; if (plays) this.ran = true; this.odd = plays ? 0 : this.odd + 1; this.still = this.ran && this.odd > 2;
    // a single long picture is no slow motion
    this.slow = plays && q < .97 && dt < .09 ? this.slow + 1 : 0; const want = this.slow > 2 ? Math.max(q, .25) : 1; this.rate += (want - this.rate) * (1 - Math.exp(-dt / .04)); if (want === 1 && this.rate > .99) this.rate = 1; return dt * this.rate;
  }

  update(car: CarState, events: readonly CarEvent[], weather: Weather, view: AudioView, dt: number, damage: DamageNow | null = null) {
    const r = this.row, ev = this.events, v = Math.hypot(car.vx, car.vy) || Math.abs(car.speed); const wound = this.still; dt = this.pace(car.t, clamp(dt, 1e-3, .25)); dt = clamp(dt, 5e-4, .1); r[C.rate] = this.rate;
    // a car that is suddenly somewhere else was put there: no sound of the way
    const jumped = this.first || (wound && !this.still) || car.t < this.t - 1e-6 || Math.hypot(car.x - this.cx, car.y - this.cy) > v * dt * 6 + 3; if (jumped) { this.jump = (this.jump + 1) & 1023; this.rough.fill(0); for (let i = 0; i < 4; i++) this.before[i] = this.last[i] = this.low[i] = clamp(car.wheels[i].load / STATIC, 0, 8); this.az = car.az; this.touch.fill(1); this.quiet.fill(.1); }
    r[C.jump] = this.jump; r[C.rpm] = clamp(car.rpm, 0, 9500); r[C.throttle] = clip01(car.throttle); r[C.boost] = clamp(car.boost, 0, 1.1); r[C.gear] = car.gear; r[C.clutch] = clip01(car.clutch); r[C.limiter] = car.limiter ? 1 : 0; r[C.speed] = v;
    this.wheels(car, v, dt, jumped);
    // the spark is cut while a higher gear goes in
    for (const e of events) if (e.type === 'shiftUp') this.up = true; else if (e.type === 'shiftDown') this.up = false; r[C.cut] = car.shifting && this.up ? 1 : 0;
    // loose things in the car answer to the jolts of the body
    const jolt = Math.max(Math.abs(car.az) / 7, Math.abs(car.az - this.az) / dt / 200); if (this.rat[0] > .62 && this.rat[0] >= this.rat[1] && this.rat[0] > jolt) ev.push(EV.rattle, Math.min(this.rat[0], 2.2), 0, -1); this.rat[1] = this.rat[0]; this.rat[0] = jumped ? 0 : jolt; this.az = car.az; r[C.jolt] = clamp(car.az, -12, 14);
    r[C.rain] = clip01(weather.rain); this.wiper(view.wiperPhase ?? (weather as Weather & { wiperPhase?: number }).wiperPhase, weather.rain, dt);
    if (this.open) { const q = clamp(car.s / this.openStep, 0, this.open.length - 1.001), i = q | 0; r[C.open] = this.open[i] + (this.open[i + 1] - this.open[i]) * (q - i); } else r[C.open] = .3;
    this.broken(damage); this.listener(car, view, dt); r[C.master] = this.volumes[0]; r[C.engine] = this.volumes[1]; r[C.effects] = this.volumes[2];
    for (const e of events) { const k = EV[e.type]; if (k === undefined) continue; if (e.type === 'bang' && e.wheel >= 0) this.quiet[e.wheel] = .07; const blow = k === EV.hit || k === EV.scrape || k === EV.crunch; ev.push(k, clamp(k === EV.crunch && e.strength >= 1 ? this.lost(e.t, damage) : e.strength, 0, 2), clamp(e.side, -1, 1), blow ? madeOf(e, car.d, this.solids) + (e.top ? ROOF : 0) : e.part ?? e.wheel); }
    if (car.handbrake > .3 && this.hand <= .3) ev.push(EV.lever, .7, 0, -1); this.hand = car.handbrake; this.t = car.t; this.cx = car.x; this.cy = car.y; this.s = car.s; this.d = car.d; this.first = false;
  }

  /** What stays broken and is heard for the rest of the drive. */
  private broken(now: DamageNow | null) {
    const r = this.row; r.fill(0, C.flap, C.size); if (!now) return; const { fate, stars, steam, leak } = now.state, t = now.t, hangs = (n: PartName) => (t >= fate[ID[n]].loose && t < fate[ID[n]].gone ? 1 : 0), gone = (n: PartName) => (t >= fate[ID[n]].gone ? 1 : 0);
    r[C.flap] = hangs('bonnet') * (.6 + .4 * fate[ID.bonnet].force); const l = .6 * hangs('skirtL'), q = .6 * hangs('skirtR'), f = hangs('bumperF'), b = .8 * hangs('bumperR'), all = f + b + l + q; r[C.drag] = Math.min(all, 1.4); r[C.dragSide] = all ? clamp((f * fate[ID.bumperF].side * .7 + b * fate[ID.bumperR].side * .7 + q - l) / all, -1, 1) : 0;
    const rear = .5 * gone('rear') + .8 * gone('windscreen'); r[C.holeL] = Math.min(gone('doorL') + .4 * gone('quarterL') + rear, 1.4); r[C.holeR] = Math.min(gone('doorR') + .4 * gone('quarterR') + rear, 1.4); if (gone('windscreen')) r[C.cracks] = 2; else for (const s of stars) if (s.t <= t) r[C.cracks] += .25;
    // the pressure falls: loud for some seconds, a whisper for the next minutes
    if (t >= steam) { const age = t - steam; r[C.steam] = leak * Math.min(1, age / .4) * (.35 * Math.exp(-age / 6) + .5 * Math.exp(-age / 35) + .15 * Math.exp(-age / 150)); }
  }
  /** The event ends at 1 = 16 m/s; how much harder it was is written beside it. */
  private lost(t: number, now: DamageNow | null) { let f = 16; if (now) for (const b of now.state.bursts) if (b.t === t && b.kind === 'touch') f = Math.max(f, b.force); return f / 16; }

  /** What the four tyres roll over, how they slip, and the knocks that their springs pass on. */
  private wheels(car: CarState, v: number, dt: number, jumped: boolean) {
    const r = this.row, ev = this.events; let air = 0, slip = 0, spin = 0;
    // angle between car and road, from the course of the car and its drift across the road: gives the place of each wheel on the stage
    if (v > 4 && !jumped) { const ds = car.s - this.s, dd = car.d - this.d; if (ds > .02) this.bend += (clamp(turn(car.yaw - Math.atan2(car.vx, car.vy)), -.6, .6) + Math.atan(dd / ds) - this.bend) * .3; } const cb = Math.cos(this.bend), sb = Math.sin(this.bend);
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], load = clamp(w.load / STATIC, 0, 8), touch = w.contact ? clip01(w.load / 500) : 0; r[C.load + i] = Math.min(load, 2.4); r[C.touch + i] = touch; r[C.dirt + i] = clip01(w.dirt); r[C.soft + i] = clip01(w.soft); r[C.wet + i] = clamp(w.water, 0, .05);
      // water that stands in the ruts is quiet; from 6 mm on the tyre throws it against the floor (fitted to the pools of the film)
      r[C.pool + i] = clamp((w.water - .006) / .023, 0, 1.4) ** .75 * touch * (1 - .5 * r[C.soft + i]); if (touch < .1) air += .25;
      const a = Math.abs(w.slipLat); slip += .25 * touch * clip01((a / Math.max(v, 4) - .045) / .17) * clip01(a / 1.2); spin += .25 * touch * clip01((Math.abs(w.slipLong) - 1.2) / 6);
      // the load trembles much faster than the pictures come: what counts is how strongly. Slow part out, mean size of the rest
      this.low[i] += (load - this.low[i]) * (1 - Math.exp(-dt / .045)); const q = Math.abs(load - this.low[i]); this.rough[i] += (q - this.rough[i]) * (1 - Math.exp(-dt / (q > this.rough[i] ? .012 : .055))); r[C.shake + i] = Math.min(this.rough[i], 1.5);
      // knocks: a peak of the load, a wheel dropping back on the road, the edge of a repair patch
      let k = 0; const p = this.last[i]; if (p > 1.7 && p >= this.before[i] && p > load) k = Math.min(p * 1.04 - 1.35, 6); if (touch > .5 && !this.touch[i]) k = Math.max(k, .55); this.touch[i] = touch > .5 ? 1 : 0;
      const wx = i & 1 ? HALF : -HALF, wy = i < 2 ? AXLE : -AXLE, on = this.patched(car.s + wy * cb - wx * sb, car.d + wx * cb + wy * sb); if (on !== this.onPatch[i]) { this.onPatch[i] = on; if (v > 3) k = Math.max(k, .30 * touch * v / 27); }
      this.quiet[i] -= dt; if (k > .03 && this.quiet[i] <= 0 && !jumped) { ev.push(EV.knock, k, i & 1 ? 1 : -1, i); this.quiet[i] = k > .4 ? .055 : .02; } this.before[i] = p; this.last[i] = load;
    }
    r[C.air] = air; r[C.scrub] = Math.min(1.35, slip + .35 * clip01((Math.abs(car.ay) - 4.5) / 2.2) * (1 - air)) * clip01(v / 3); r[C.spin] = spin;
  }
  private patched(s: number, d: number) { const p = this.patch, i = Math.floor(s * 4), j = Math.floor((d + 2.5) * 8); return p && i >= 0 && j >= 0 && j < 40 && i * 5 + 4 < p.length ? (p[i * 5 + (j >> 3)] >> (j & 7)) & 1 : 0; }

  private wiper(phase: number | undefined, rain: number, dt: number) {
    const r = this.row, ev = this.events; if (phase === undefined || !Number.isFinite(phase)) { if (this.own > 0 || rain > .06) { this.own += dt; if (this.own > 1.18) this.own = rain > .06 ? this.own - 1.18 + 1e-4 : 0; } phase = this.own < 1.08 ? this.own / 1.08 : 0; }
    const p = clamp(phase, 0, 1) % 1, old = this.phase; this.phase = p; if (this.first || (Math.abs(p - old) > .4 && !(p < .3 && old > .5))) { r[C.wiper] = 0; return; }
    const w = (wiperWay(p) - wiperWay(old)) * SWEEP / dt; r[C.wiper] = clip01(Math.abs(w) / FASTEST); if (Math.abs(w) > .05) r[C.wiperUp] = w > 0 ? 1 : 0;
    if (old < .5 && old > 0 && p >= .5) ev.push(EV.flip, .8, 0, -1); if (old > .5 && p < .3) ev.push(EV.flip, 1, 0, -1); if (old === 0 && p > 0) ev.push(EV.flip, .35, 0, -1);
  }

  /** Place and direction of the ears in the frame of the car. A jump of the camera is a cut: the synthesiser blends from the old place to the new one. */
  private listener(car: CarState, view: AudioView, dt: number) {
    const r = this.row, c = Math.cos(car.yaw), n = Math.sin(car.yaw), still = view.mode === 'trackside' || view.mode === 'free', v = Math.hypot(car.vx, car.vy), m = view.matrix; let x: number, y: number, z: number, rx = 1, ry = 0; r[C.inside] = view.mode === 'cockpit' ? 1 : 0;
    if (m && m.length >= 16) { const dx = m[12] - car.x, dy = m[13] - car.y; x = dx * c - dy * n; y = dx * n + dy * c; z = m[14] - car.z; rx = m[0] * c - m[1] * n; ry = m[0] * n + m[1] * c; const q = Math.hypot(rx, ry) || 1; rx /= q; ry /= q; }
    else if (view.mode === 'bonnet') { x = 0; y = .75; z = 1.05; }
    else {
      // only a distance: for a camera that stands, the speed of the car tells from which side it sees the car
      const d = clamp(view.distance, .8, 500), side = view.pan < 0 ? 1 : -1; let a = Math.PI; if (still && v > 1) { a = Math.acos(clamp(view.relativeSpeed / v, -1, 1)); this.pass += (a - this.pass) * (1 - Math.exp(-dt / .12)); a = this.pass; } x = Math.sin(a) * d * side; y = Math.cos(a) * d; z = 1.4;
      const t = clamp(view.pan, -1, 1) * .6, fx = -x / d, fy = -y / d, ux = fx * Math.cos(t) - fy * Math.sin(t), uy = fx * Math.sin(t) + fy * Math.cos(t); rx = uy; ry = -ux;
    }
    const cut = this.mode !== view.mode || Math.hypot(x - this.x, y - this.y, z - this.z) > (v + 30) * dt + 1.5; if (cut) this.shot = (this.shot + 1) & 1023;
    // does the camera stand, or does it ride along? In the picture after a cut nobody knows
    if (m && m.length >= 16) { const go = Math.hypot(m[12] - this.mx, m[13] - this.my) / dt; r[C.still] = cut || this.first ? (still ? 1 : 0) : go < .35 * v ? 1 : 0; this.mx = m[12]; this.my = m[13]; } else r[C.still] = still ? 1 : 0;
    this.x = x; this.y = y; this.z = z; this.mode = view.mode; r[C.lx] = x; r[C.ly] = y; r[C.lz] = z; r[C.rx] = rx; r[C.ry] = ry; r[C.shot] = this.shot;
  }
}

/** Distance, pan and relative speed of the car as seen by a camera (matrix as in AudioView): makes a complete `view` for GameAudio.update. */
export class Ears {
  readonly view: AudioView = { mode: 'cockpit', distance: 0, pan: 0, relativeSpeed: 0, matrix: null };
  look(mode: CameraMode, matrix: ArrayLike<number>, car: CarState, dt: number, wiperPhase?: number): AudioView {
    const o = this.view, x = car.x - matrix[12], y = car.y - matrix[13], z = car.z + .5 - matrix[14], d = Math.hypot(x, y, z); o.relativeSpeed = o.mode === mode && dt > 0 ? clamp((o.distance - d) / dt, -80, 80) : 0; o.mode = mode; o.distance = d; o.pan = clamp((x * matrix[0] + y * matrix[1] + z * matrix[2]) / Math.max(d, .1), -1, 1); o.matrix = matrix; o.wiperPhase = wiperPhase; return o;
  }
}
