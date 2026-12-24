/**
 * One session: the car in the wood behind the menu, the start, the stage against the clock, the finish, the replay.
 *
 *   const game = new Game(track, null, settings); game.input.attach(window, canvas);
 *   every frame: game.input.enabled = !ui.modal; game.update(seconds since the last frame); then draw game.car from game.view.matrix, play game.events, ui.update(game.hud)
 *
 * No DOM in here: everything also runs in Node, much faster than real time.
 */
import type { CameraMode, CarEvent, CarState, HudState, Phase, Settings, Weather } from '../types.ts';
import { DEFAULT_SETTINGS } from '../types.ts';
import { centrePoint, type Track } from '../world/track.ts';
import { Car, type Controls } from '../physics/car.ts';
import { Driver, newInput, type DriverMode } from '../physics/driver.ts';
import { Ai, PACE, Plan } from '../physics/ai.ts';
import { lerpCar, newCarState, turn } from '../physics/state.ts';
import { CAR, DT } from '../physics/params.ts';
import { Cameras, reach, lowest, LINE, MENU, POSTER, STOP, stopFor, type Shot, type View } from './cameras.ts';
import { Director } from './director.ts';
import { Helmet } from './helmet.ts';
import { Input } from './input.ts';
import { FINISH, newWeather, paceNotes, SPLITS, START, weatherAt, type Note } from './stage.ts';
import { fingerprint, Recorder, round, type Recorded } from './record.ts';
import { Ghost, loadBest, saveBest, Tape, TAPE_HZ, type Best } from './tape.ts';
import { clamp, sst } from './mat.ts';
import { Damage } from '../damage/model.ts';
import type { DamageNow } from '../damage/types.ts';
import { cos, hypot, sin } from '../physics/num.ts';

/** Seconds of the countdown, the first time and when somebody tries again; penalties for a reset and for cutting a corner. */
const COUNT = 5, AGAIN = 3, RESET = 5, CUT = 5;
/** Metres that somebody has to win beside the road before it counts as cutting. */
const GAIN = 8;
/** A car is stuck when it does not get this far away from its place with the throttle open: metres and seconds. The second pair is for one that rocks to and fro beside the road. */
const MOVED = 2.5, STUCK = 3.5, ROCKED = 8, ROCKING = 6.5;
/** After so many seconds in the forest nobody finds the road again. */
const LOST = 15;
const CYCLE: CameraMode[] = ['cockpit', 'bonnet', 'chase'], WATCH: CameraMode[] = ['trackside', 'cockpit', 'chase', 'free'];

export class Game {
  readonly track: Track; settings: Settings; readonly input = new Input();
  /** state of the car for this picture */
  readonly car: CarState = newCarState();
  /** what happened since the last picture */
  readonly events: CarEvent[] = [];
  readonly hud: HudState; readonly weather: Weather = newWeather(); readonly view: View; readonly notes: Note[];
  /** car of the best run at this moment, or null */
  ghost: CarState | null = null;
  /** how clearly the ghost may be seen, 0 … 1: nothing while it is as near as the own car */
  ghostShow = 0;
  /** posts, signs and tape that lie on the ground: 1 per index of track.solids */
  readonly broken: Uint8Array;
  /** what is bent and broken since the start, and the moment of it that belongs to this picture; only to be looked at, the car drives as before */
  readonly damage: DamageNow; private hurt: Damage;
  /** camera that the player has chosen; camera behind the menu; both may be set */
  camera: CameraMode = 'cockpit'; menuCamera: CameraMode = 'trackside';
  /** the simulation behind `car` */
  readonly body: Car; readonly driver: Driver; readonly ai: Ai;
  phase: Phase = 'menu';
  /** the computer drives, also during a stage (tests, pictures) */
  auto = false;
  /** Do the times count? false = nothing is read from the browser or kept there, no ghost (tests). */
  get counts() { return this.keep; }
  set counts(v: boolean) { this.keep = v; this.best = v ? loadBest() : null; this.hud.best = this.best?.time ?? null; if (!v) this.ghost = null; }
  /** seconds of the replay; speed of the replay, 0 = stands */
  playT = 0; playRate = 1;

  private keep = true; private cams: Cameras; private director: Director; /** the slow look at the car before the first start */ private intro = false; /** the camera in front of which the car stops */ private last: Shot = STOP; private anchorX = 0; private anchorY = 0; private rockX = 0; private rockY = 0; private rocking = 0; private rest = 0; private helmet = new Helmet(); private a = newCarState(); private b = newCarState(); private left = 0; /** 60 states of the car a second, from the countdown to the stop behind the finish */ readonly tape = new Tape(); private record = new Recorder(); private tick = 0; private best: Best | null; private ghostCar = newCarState(); private mode: DriverMode = { analogSteer: false, analogPedals: false, help: .5, gearbox: 'auto' }; private inp = newInput();
  private clock = 0; private count = 0; private before: Phase = 'drive'; private counting = false; private t0 = 0; private pen = 0; /** times at the splits with the penalties, to compare with the best run */ private totals: number[] = []; private nextSplit = 0; private top = 0; private lastS = 0; private wrong = 0; /** metres driven and seconds spent beside the road, and where it was left */ private out = 0; private away = 0; private outS = 0; private flip = 0; private stuck = 0; private watch: CameraMode = 'trackside'; private noteAt = 0; private P = centrePoint(); private fps = 60; private evAt = 0; private brAt = 0; private endT = 0;

  /** `run` is not needed any more (the track knows the run of the film) and may be null. */
  constructor(track: Track, run: unknown = null, settings: Settings = DEFAULT_SETTINGS) {
    void run; this.track = track; this.settings = { ...settings }; this.body = new Car(track); this.body.events = this.events; const hurt = this.hurt = new Damage(track); this.damage = { state: hurt, t: 0 }; hurt.onEvent = e => { this.events.push(e); }; this.body.body.onTouch = q => { if (this.phase !== 'menu') hurt.touch(q, this.tick / 480, this.body); }; this.broken = this.body.body.broken; this.driver = new Driver(this.body); this.ai = new Ai(this.body, new Plan(track, PACE, FINISH + 74)); this.cams = new Cameras(track); this.director = new Director(track); this.view = this.cams.view; this.notes = paceNotes(track); this.best = loadBest();
    this.hud = { phase: 'menu', countdown: COUNT, time: 0, speed: 0, gear: 1, rpm: 0, progress: 0, toGo: FINISH - START, splits: [], best: this.best?.time ?? null, note: null, wrongWay: false, offRoad: false, result: null, fps: 60, penalties: 0 }; this.toMenu(); this.update(0);
  }

  // ---------------------------------------------------------------- commands
  /** Go to the start line; the clock begins to count down. */
  start() { this.auto = false; this.line(COUNT); this.intro = true; }
  /** Once more, with a shorter countdown. */
  restart() { this.line(AGAIN); }
  /** The computer drives the stage with clock and instruments, from the place `s` at full speed or from the start line. */
  demo(s = START) { this.line(COUNT); this.auto = true; if (s > START) { this.count = 0; this.phase = 'drive'; this.put(s, this.ai.plan.offset(s), this.ai.plan.speed(s)); this.clock = 0; this.nextSplit = SPLITS.filter(q => q * this.track.length < s).length; } this.update(0); }
  /** The car stands in the wood behind the menu. */
  menuPosition = MENU.s;
  toMenu() { this.phase = 'menu'; this.auto = false; this.ghost = null; this.clear(); this.body.body.mend(); this.count = 0; this.put(this.menuPosition, MENU.d, 0); }
  pause() { if (this.phase === 'drive' || this.phase === 'countdown') { this.before = this.phase; this.phase = 'pause'; this.input.clear(); } }
  resume() { if (this.phase === 'pause') { this.phase = this.before; this.input.clear(); } }
  /** Watch the last run. */
  replay() { if (this.tape.n < 30) return; this.director.plan(this.tape, this.t0, this.last); this.phase = 'replay'; this.playT = this.director.first; this.playRate = 1; this.evAt = this.brAt = 0; this.broken.fill(0); this.watch = 'trackside'; this.ghost = null; this.cams.jump(); this.input.clear(); }
  /** Back to the time card. */
  endReplay() { if (this.phase !== 'replay') return; this.phase = 'finish'; for (const q of this.tape.broken) this.broken[q.index] = 1; this.cams.jump(); }
  /** Tests and pictures: blows without a drive, see Damage.strike(). The next picture tells of them, so they are heard as well. */
  strike(text: string) { const n = this.events.length; this.hurt.strike(text, this.tick / 480, this.body); this.struck.push(...this.events.splice(n)); }
  private struck: CarEvent[] = [];
  setSettings(s: Settings) { this.settings = { ...s }; }
  /** Put the car back on the road (key R): where it left the road, not where it came to rest. Costs five seconds. */
  reset() { if (this.driving) this.record.back(); this.back(); }
  private back() {
    const on = this.driving, at = this.body.s, s = clamp((on ? Math.min(at, this.outS) : at) - 4, START, on ? FINISH - 12 : FINISH + 60), d = this.track.sample(s, this.P).lineD * .6; this.put(s, d, 0); if (on) this.fine(RESET);
  }
  /** The clock runs and somebody drives. (`phase` changes with the picture, this with the step of the physics.) */
  private get driving() { return this.phase === 'drive' || (this.phase === 'countdown' && this.count <= 0); }
  /** Drive a written run again, as fast as the machine can; afterwards the game stands in front of its time card, or in the drive when the run never came to the finish. See check.ts. */
  again(r: Recorded) {
    this.auto = false; this.line(r.countdown * DT > (COUNT + AGAIN) / 2 ? COUNT : AGAIN); const i = this.inp, m = this.mode, set = (help: number, flags: number) => { m.help = help / 100; m.gearbox = flags & 1 ? 'manual' : 'auto'; m.analogSteer = !!(flags & 2); m.analogPedals = !!(flags & 4); }; Object.assign(m, r.mode); i.steer = i.throttle = i.brake = i.handbrake = 0; i.shiftUp = i.shiftDown = false;
    for (const c of r.changes) { for (let n = c.after; n > 0 && this.phase !== 'finish'; n -= 8) { this.events.length = 0; this.steps(Math.min(n, 8), false); } if (this.phase === 'finish') break; if (c.back && this.driving) this.back(); i.steer = c.steer / 127; i.throttle = c.gas / 255; i.brake = c.brake / 255; i.handbrake = c.hand / 255; i.shiftUp = c.up; i.shiftDown = c.down; set(c.help, c.flags); }
    this.events.length = 0; this.input.clear(); this.show();
  }
  /** Tangent of half the height of the picture, told by whoever draws it: the view out of the cockpit may go down only as far as there is a floor. */
  set open(x: number) { this.cams.open = x; }
  /** How fast the world runs: 1, less in the slow motion of the replay, 0 while it is held. Rain, wind and spray should follow. */
  get flow() { return this.phase === 'replay' ? Math.min(1, Math.abs(this.playRate)) : 1; }

  private fine(sec: number) { this.pen += sec; }
  private clear() { this.clock = 0; this.pen = 0; this.totals = []; this.nextSplit = 0; this.top = 0; this.counting = false; this.tape.clear(); this.hurt.clear(); this.tick = 0; this.wrong = this.out = this.flip = this.stuck = this.rest = this.rocking = 0; this.noteAt = 0; const h = this.hud; h.splits = []; h.result = null; h.wrongWay = h.offRoad = false; h.note = null; h.penalties = 0; h.time = 0; }
  private line(count: number) { this.phase = 'countdown'; this.count = count; this.intro = false; this.clear(); this.body.body.mend(); this.put(START, 0, 0); this.cams.jump(); this.input.clear(); this.inp.shiftUp = this.inp.shiftDown = false; this.listen(); this.record.start(Math.round(count / DT), this.mode, fingerprint(this.track)); if (this.keep) this.best ??= loadBest(); this.hud.best = this.best?.time ?? null; }
  private put(s: number, d: number, v: number) { this.body.place(s, d, 0, v); this.driver.reset(); this.ai.reset(); this.helmet.reset(); this.body.write(this.a); this.body.write(this.b); this.left = 0; this.lastS = s; this.flip = this.stuck = this.out = this.away = this.wrong = 0; this.outS = s; this.anchorX = this.anchorY = this.rockX = this.rockY = 1e9; this.tape.jump(); this.hurt.lift(this.tick / 480); this.cams.jump(); }

  // ---------------------------------------------------------------- one picture
  update(realDt: number) {
    const dt = clamp(realDt, 0, .1), I = this.input; this.events.length = 0; this.events.push(...this.struck.splice(0)); if (realDt > 0) this.fps += (1 / Math.max(realDt, 1e-3) - this.fps) * .05; const G = this.car; I.moving = this.phase !== 'countdown' && Math.hypot(G.vx, G.vy) > 1.6; I.reach = reach(this.view.mode); I.low = lowest(this.view.mode, this.cams.open); I.poll(dt); this.commands();
    if (this.phase === 'replay') this.play(dt); else if (this.phase !== 'pause') this.simulate(dt);
    const c = this.car; weatherAt(c.s, this.weather); const ph = this.phase, film = ph === 'replay', line = this.intro && ph === 'countdown' && this.count > COUNT - 2, watch = film ? this.watch : ph === 'menu' ? this.menuCamera : line || (ph === 'finish' && this.endT > 1.6) ? 'trackside' : this.camera, V = this.cams; V.shot = ph === 'menu' ? POSTER : line ? LINE : film ? this.director.at(this.playT).shot : ph === 'finish' && c.s > STOP.from ? this.last : this.director.shotAt(c.s); V.side = ph === 'menu' ? .3 : ph === 'finish' ? -.14 : 0; V.outside = ph === 'menu'; I.keep = watch === 'free'; V.jerks = this.hurt.jerks; V.now = film ? this.playT : this.tick / 480;
    if (this.phase !== 'pause' || realDt === 0) this.cams.update(c, watch, this.settings, I.look, dt, this.phase === 'pause', film ? this.playRate : 1); this.show(); if (this.phase === 'drive' || this.phase === 'countdown') this.shake(dt);
  }

  private commands() {
    const A = this.input.actions, ph = this.phase; if (!A.size) return;
    if (A.has('away')) this.pause(); if (A.has('pause')) { if (ph === 'replay') this.endReplay(); else if (ph === 'pause') this.resume(); else this.pause(); }
    if (A.has('camera')) { if (ph === 'replay') this.watch = WATCH[(WATCH.indexOf(this.watch) + 1) % WATCH.length]; else if (ph === 'drive' || ph === 'countdown') { this.intro = false; if (this.camera === 'chase' && !this.cams.far) this.cams.far = true; else { this.cams.far = false; this.camera = CYCLE[(CYCLE.indexOf(this.camera) + 1) % CYCLE.length]; } } }
    if (A.has('restart') && (ph === 'drive' || ph === 'countdown')) this.restart(); else if (A.has('reset') && ph === 'drive') this.reset();
  }

  /** What the person does and how it is to be understood, rounded like in the record. */
  private listen() {
    const I = this.input, m = this.mode, i = this.inp, k = I.drive; m.analogSteer = I.analogSteer; m.analogPedals = I.analogPedals; m.help = this.settings.steeringHelp; m.gearbox = this.settings.gearbox; i.steer = k.steer; i.throttle = k.throttle; i.brake = k.brake; i.handbrake = k.handbrake; i.shiftUp ||= k.shiftUp; i.shiftDown ||= k.shiftDown; round(i, m);
  }

  private simulate(dt: number) {
    const computer = this.phase === 'menu' || this.phase === 'finish' || this.auto, T = this.tape; this.listen();
    this.left += dt; const n = Math.floor(this.left / DT + 1e-6); this.left = Math.max(0, this.left - n * DT); if (!computer) this.record.add(n, this.inp, this.mode);
    const rec = this.steps(n, computer); if (n > 0) this.save(this.b); lerpCar(this.a, this.b, clamp(this.left / DT, 0, 1), this.car); this.lean(this.tick / 480); if (!rec) return; const t = T.seconds, L = this.body.body.brokenList; for (const e of this.events) T.events.push({ t, e }); while (T.broken.length < L.length) T.broken.push({ t, index: L[T.broken.length] });
  }

  /** The car of the picture goes on until its bent metal touches what it has hit. */
  private lean(t: number) { const c = this.car, [x, y] = this.hurt.lean(t), sn = sin(c.yaw), cs = cos(c.yaw); c.x += x * cs + y * sn; c.y += y * cs - x * sn; }

  /** n steps of the physics with the input as it stands. Returns whether they are on the tape. */
  private steps(n: number, computer: boolean): boolean {
    const B = this.body, m = this.mode, inp = this.inp;
    // the tape runs until the car stands behind the finish
    const T = this.tape, rec = this.phase !== 'menu' && !(this.phase === 'finish' && (this.endT > 16 || this.rest > 2));
    for (let i = 0; i < n; i++) {
      if (i === n - 1) this.save(this.a); let c: Controls;
      if (computer) { c = this.ai.step(); if (this.count > 0) { c.clutch = 1; c.brake = 1; c.steer = 0; c.throttle = clamp((4700 - B.drive.rpm) / 500, 0, 1); this.ai.hold(); } else if (this.phase === 'menu') { c.clutch = 1; c.brake = 1; c.throttle = 0; c.steer = MENU.steer * CAR.steerMax; this.ai.hold(); } }
      else { inp.clutch = this.count > 0 ? 1 : 0; c = this.driver.step(inp, m); if (this.count > 0) c.brake = 1; inp.shiftUp = inp.shiftDown = false; }
      B.step(c); this.hurt.step(this.tick / 480, B); this.helmet.step(B); this.rules(); if (this.tick++ % (480 / TAPE_HZ) === 0 && rec) { this.save(this.b); T.add(this.b); }
    }
    return rec;
  }
  private save(o: CarState) { this.body.write(o); o.headYaw = this.helmet.yaw; o.headPitch = this.helmet.pitch; o.headRoll = this.helmet.roll; }

  /** Clock, splits, finish, wrong way, automatic reset; once per step of the physics. */
  private rules() {
    if (this.phase === 'menu') return; const B = this.body, s = B.s, v = B.speed; if (this.count > 0) { this.count -= DT; if (this.count <= 0) { this.count = 0; this.counting = true; this.t0 = this.tape.seconds; } }
    else if (this.driving) this.counting = true; const on = this.driving; if (this.phase === 'finish') { this.endT += DT; this.rest = Math.abs(v) < .5 ? this.rest + DT : 0; }
    if (this.counting && this.phase !== 'finish') {
      this.clock += DT; this.top = Math.max(this.top, v);
      if (this.nextSplit < SPLITS.length && s >= SPLITS[this.nextSplit] * this.track.length) { const total = this.clock + this.pen, i = this.nextSplit++, old = this.best?.splits[i]; this.totals.push(total); this.hud.splits.push({ at: SPLITS[i], time: this.clock, delta: old ? total - old : null }); }
      if (s >= FINISH && this.lastS < FINISH) this.finish(this.clock - DT * (s - FINISH) / Math.max(s - this.lastS, 1e-6));
    } this.lastS = s;
    // ---- lost: far away, on the roof, or the wheels turn and the car stays where it is
    const T = this.track, computer = !on || this.auto, far = Math.abs(B.d) > 25 || s < -20 || s > T.length + 110, dx = B.pos[0] - this.anchorX, dy = B.pos[1] - this.anchorY, k = this.inp, wants = computer || k.throttle > .4 || (k.brake > .4 && (this.mode.gearbox === 'auto' || B.drive.gear < 0)); this.flip = B.R[8] < .35 ? this.flip + DT : 0;
    if (dx * dx + dy * dy > MOVED * MOVED || this.count > 0) { this.anchorX = B.pos[0]; this.anchorY = B.pos[1]; this.stuck = 0; }
    else if (this.phase !== 'finish') { if (wants && (computer || Math.abs(B.d) > 2.6 || (k.handbrake < .3 && Math.min(k.throttle, k.brake) < .3))) this.stuck += Math.abs(v) < .7 ? DT * 1.5 : DT; }
    const rx = B.pos[0] - this.rockX, ry = B.pos[1] - this.rockY; if (rx * rx + ry * ry > ROCKED * ROCKED || Math.abs(B.d) < 2.6 || this.phase === 'finish' || this.count > 0) { this.rockX = B.pos[0]; this.rockY = B.pos[1]; this.rocking = 0; } else if (wants) this.rocking += DT;
    if (far || this.flip > 1.6 || this.stuck > STUCK || this.rocking > ROCKING || this.away > LOST) this.back();
    if (on) {
      const P = T.sample(clamp(s, 0, T.length), this.P), away = Math.abs(turn(P.heading, B.yaw)) > 1.9; this.wrong = away && (v > 2 || hypot(B.vel[0], B.vel[1]) < 2) ? this.wrong + DT : 0; this.hud.wrongWay = this.wrong > 1.2; const off = B.d < -P.edgeL - .4 || B.d > P.edgeR + .4; if (off) { this.out += hypot(B.vel[0], B.vel[1]) * DT; this.away += DT; } else { if (this.out > 0 && s - this.outS - this.out > GAIN) this.fine(CUT); this.out = this.away = 0; this.outS = s; } this.hud.offRoad = off;
    }
  }

  private finish(time: number) {
    const total = time + this.pen, splits = this.hud.splits.map(q => q.time), player = !this.auto && this.keep, old = player ? this.best : null, best = player && (!old || total < old.time); this.phase = 'finish'; this.last = stopFor(this.body.speed); this.endT = 0; this.counting = false; this.clock = time; this.hud.wrongWay = this.hud.offRoad = false; this.hud.result = { time: total, splits, penalties: this.pen, best, previousBest: old?.time ?? null, topSpeed: this.top, driver: player ? 'player' : 'computer' }; this.record.stop(); if (!this.auto) this.hud.result.record = this.record.text();
    const d = this.driver.out, a = this.ai.out; if (!this.auto) { this.ai.reset(); a.steer = d.steer; a.throttle = 0; a.brake = d.brake; } if (best) { this.best = { time: total, splits: this.totals, ghost: Ghost.from(this.tape, this.t0, this.tape.seconds) }; saveBest(this.best); }
  }

  private play(dt: number) {
    const T = this.tape, D = this.director, k = this.input.drive, old = this.playT, rate = k.steer > .3 ? 4 : k.steer < -.3 ? -4 : k.handbrake > .5 ? 0 : this.watch === 'trackside' ? D.rate(old) : 1, want = clamp(old + dt * rate, D.first, D.end), t = this.playT = clamp(D.skip(want, rate < 0), D.first, D.end); this.playRate = rate; T.at(t, this.car); this.lean(t); if (t !== want || T.jumped(old, t)) this.cams.jump(); if (rate < 0) { while (this.evAt > 0 && T.events[this.evAt - 1].t > this.playT) this.evAt--; while (this.brAt > 0 && T.broken[this.brAt - 1].t > this.playT) this.broken[T.broken[--this.brAt].index] = 0; }
    while (this.evAt < T.events.length && T.events[this.evAt].t <= this.playT) { const q = T.events[this.evAt++]; if (rate > 0 && rate <= 1 && q.t > t - .1) this.events.push(q.e); } while (this.brAt < T.broken.length && T.broken[this.brAt].t <= this.playT) this.broken[T.broken[this.brAt++].index] = 1;
    if (t >= D.end && rate > 0) this.endReplay();
  }

  // ---------------------------------------------------------------- interface
  private show() {
    this.damage.t = this.phase === 'replay' ? this.playT : this.tick / 480; const h = this.hud, c = this.car, replay = this.phase === 'replay'; if (this.phase === 'countdown' && this.count <= 0 && h.countdown <= 0) this.phase = 'drive'; h.phase = this.phase; h.countdown = this.count; h.time = replay ? clamp(this.playT - this.t0, 0, this.clock) : this.clock; h.speed = Math.abs(c.speed); h.gear = c.gear; h.rpm = c.rpm; h.progress = clamp(c.s / this.track.length, 0, 1); h.toGo = Math.max(0, FINISH - c.s); h.penalties = this.pen; h.fps = this.fps; this.note(c, h);
    const at = this.phase === 'pause' ? this.before : this.phase; if ((at === 'drive' || (at === 'countdown' && this.count <= 0)) && this.best?.ghost && !this.auto) { this.ghost = this.clock < this.best.ghost.seconds ? this.ghostCar : null; if (this.ghost) { this.best.ghost.at(this.clock, this.ghost); this.ghostShow = sst(4.5, 11, hypot(this.ghost.x - c.x, this.ghost.y - c.y)); } } else this.ghost = null;
  }

  /** The co-driver reads the corner that comes next; a corner stays until its second half. */
  private note(c: CarState, h: HudState) {
    const L = this.notes; while (this.noteAt > 0 && c.s < L[this.noteAt - 1].s0 - 5) this.noteAt--; while (this.noteAt < L.length && c.s > L[this.noteAt].s0 + (L[this.noteAt].s1 - L[this.noteAt].s0) * .55) this.noteAt++;
    const n = L[this.noteAt], far = n ? n.s0 - c.s : 1e9; if (!n || far > clamp(Math.abs(c.speed) * 5.5, 90, 170)) { h.note = null; return; } if (!h.note) h.note = { distance: 0, grade: 0, side: 0, text: '' }; h.note.distance = Math.max(0, far); h.note.grade = n.grade; h.note.side = n.side; h.note.text = n.text;
  }

  private shake(dt: number) {
    let strong = 0, weak = 0; for (const e of this.events) { if (e.type === 'hit' || e.type === 'crunch' || e.type === 'land') strong = Math.max(strong, .25 + .75 * e.strength); if (e.type === 'bang') strong = Math.max(strong, .5 * e.strength); if (e.type === 'splash') weak = Math.max(weak, .6 * e.strength); if (e.type === 'scrape') weak = Math.max(weak, .8 * e.strength); }
    const c = this.car, w = c.wheels, v = Math.abs(c.speed); let slip = 0, soft = 0; for (let i = 0; i < 4; i++) { if (w[i].contact) slip = Math.max(slip, hypot(w[i].slipLong, w[i].slipLat)); soft = Math.max(soft, w[i].soft); } weak = Math.max(weak, clamp((slip - 1.5) / 10, 0, .4), soft * clamp(v / 25, 0, .5), c.limiter ? .25 : 0); this.input.rumble(strong, weak, dt);
  }
}
