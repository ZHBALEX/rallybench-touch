/**
 * Speed of the pictures. Three decisions, all with memory, so that nothing pumps:
 *
 *  - How often: every refresh of the display, or every second, third … one when the machine cannot do more. An even 60 looks better than an uneven 90.
 *  - `scale`, how fine the world is drawn in front of the anti-aliasing. It moves in small steps while somebody drives; the anti-aliasing keeps its memory, therefore a step of a few percent cannot be seen.
 *  - `size`, how fine everything else is (cabin, rain on the glass, lens, grain). A change builds all pictures anew, so it is chosen behind the loading screen and later changes only when nothing else helps, or when it is much too coarse for what the machine can do.
 *
 * Behind the loading screen App.calibrate() measures what the picture costs on this machine: time = fixed + output · size² + world · (size · scale)². The best pair for the time that one picture may take follows from that.
 * While driving, the measured time / the expected time tells how heavy the place is and how busy the machine is with other things. It may have been busy during the measurement too: when pictures out of the seat cost much less than they did there, the costs are corrected (relearn).
 */
import type { Quality } from '../types';

export interface Preset {
  /** smallest and largest size of the world picture / size of the output */
  scale: [number, number];
  /** smallest size of the output / size that the window has and the settings allow */
  size: number;
  /** > 1: plants change to coarser shapes earlier */
  lod: number;
  /** picture in the wet road: size / size of the world picture, plants in it like `lod`; steps through the beams of the sun; shape of the car that throws its shadow, 0 = the finest */
  mirror: number; mirrorLod: number; beams: number; shadowLod: number;
}
export const PRESETS: Record<Quality, Preset> = {
  low: { scale: [.5, .75], size: .4, lod: 1.8, mirror: .35, mirrorLod: 2.2, beams: 7, shadowLod: 1 },
  medium: { scale: [.55, .85], size: .45, lod: 1.3, mirror: .42, mirrorLod: 1.8, beams: 9, shadowLod: 1 },
  high: { scale: [.6, 1], size: .5, lod: 1, mirror: .5, mirrorLod: 1.5, beams: 12, shadowLod: 0 },
  ultra: { scale: [.75, 1], size: .65, lod: .75, mirror: .7, mirrorLod: 1, beams: 18, shadowLod: 0 },
};

/** What a picture costs, milliseconds. */
export interface Cost { fixed: number; output: number; world: number }
export const price = (c: Cost, size: number, scale: number) => c.fixed + (c.output + c.world * scale * scale) * size * size;
/** Three measured times → what they are made of. a = size Z and scale 1, b = size Z and scale lo, c = the small size and scale lo. Other programs disturb the three in different ways, so the shares are kept to what a graphics card can have: an eighth of the pixels is always much cheaper, and the world costs neither nothing nor far more than the rest. */
export function shares(a: number, b: number, c: number, Z: number, small: number, lo: number): Cost {
  const all = Z * Z, both = Math.max(.05, (b - Math.min(c, b * .75)) / (all - small * small)), k = clamp((a - b) / (1 - lo * lo) / all / both, .18, .85); return { fixed: Math.max(.1, b - both * all), output: both * (1 - k * lo * lo), world: both * k };
}

const STEP = .05, clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, down = (s: number) => Math.floor(s / STEP + 1e-6) * STEP;
/** Share of the time of one picture that stays free for the browser and other programs. */
const SPARE = .12;
/** Below this time between two refreshes there is no display that waits (tests without a window). */
const NO_DISPLAY = 3.2;
/** The heaviest places of the stage (low sun, haze, open wood) cost this much more than the start line, where the cost is measured. The size is chosen so that the smallest scale still holds there; the rate so that it holds in most places. */
const HEAVY = 1.3, MOST = 1.15;
/** The timer of the renderer is a running mean; the expected time goes through the same filter. */
const LAG = .08;
/** In the seat a picture never costs less than this share of the start line, unless the machine was busy with something else when it was measured. */
const LIGHT = .8;
/** The size grows during a drive by no more than this at once, so that every step is measured before the next one; smaller gains than GAIN wait for a quiet moment. */
const GROW = .25, GAIN = .1;
/** Where the picture is taken from. The costs are measured in the seat; from outside the cabin is missing and everything is cheaper, which says nothing about the drive that comes next. In the replay it counts. */
export type Place = 'seat' | 'outside' | 'replay';

export class Pace {
  /** milliseconds between two refreshes of the display; one picture every `every` refreshes */
  period = 1000 / 60;
  frameLimit: 0 | 30 | 60 = 0;
  private interval = 1;
  // Count refreshes instead of sleeping. A 120 Hz display can present 60
  // evenly spaced frames. Preserve any slower interval chosen by the GPU.
  private get floor() {
    if (!this.frameLimit || !this.live) return 1;
    return Math.max(1, Math.ceil(1000 / (this.period * this.frameLimit) - .06));
  }
  get every() { return Math.max(this.interval, this.floor); }
  set every(n: number) { this.interval = n; }
  scale = 1; size = 1;
  /** set for tests: scale and size stay */
  fixed: number | null = null;
  /** set for tests: refreshes per second of a display that does not exist */
  hz: number | null = null;
  /** why the last change was made, how many there were, the first hundred of them: for the statistics */
  note = ''; changes = 0; readonly history: string[] = [];
  /** what a picture costs on this machine, null = not measured; measured / expected time at this place */
  cost: Cost | null = null; load = 1;
  /** milliseconds between two pictures, mean of the last ones */
  mean = 0;
  private range: [number, number] = [.6, 1]; private least = 1; private expect = 0; private slowLoad = 1; private planSize = 1; private planScale = 1;
  private last = 0; private turn = 0; private gaps = new Float64Array(90); private gapAt = 0; private gapN = 0; private sorted = new Float64Array(90); private debt = 0; private due = 0;
  private since = 0; private calm = 0; private late = 0; private over = 0; private under = 0; private sizeAt = -1e9; private rateAt = -1e9; private rateWait = 20e3; /** after a change of the size it may grow again during a drive when this time is over, ms: longer whenever a growth had to be taken back */ private sizeWait = 2500; private grownAt = -1e9; private roomy = 0; private light = 0; private at: Place = 'seat'; /** load and slowLoad of the places that are not on the screen now */ private loads: Record<Place, [number, number]> = { seat: [1, 1], outside: [1, 1], replay: [1, 1] };

  // ---------------------------------------------------------------- settings and measurement
  /** Preset of the settings. gently = during a drive: the picture grows step by step from what it is. */
  use(p: Preset, gently = false) {
    this.range = p.scale; this.least = p.size; this.rateAt = -1e9; this.rateWait = 20e3; if (this.fixed !== null) { this.scale = this.fixed; this.size = 1; } else if (gently) { this.size = Math.max(this.size, p.size); this.scale = clamp(this.scale, p.scale[0], p.scale[1]); } else if (this.cost) this.plan(this.load); else this.scale = clamp(this.scale, p.scale[0], p.scale[1]); this.fresh();
  }
  /** Result of the measurement: choose rate, size and scale for it. */
  learn(c: Cost) { this.cost = c; this.load = this.slowLoad = 1; for (const p in this.loads) this.loads[p as Place] = [1, 1]; if (this.fixed === null) { this.every = this.rate(1.04); this.plan(1.04); } this.fresh(); }
  /** The machine was busy with something else when it was measured: for some seconds pictures out of the seat have cost much less than expected. The costs follow. True: they have changed, a finer preset may fit now. */
  relearn(): boolean {
    const c = this.cost, k = Math.min(this.slowLoad, this.load * 1.05); if (!c || this.light < 2000) return false; this.cost = { fixed: c.fixed * k, output: c.output * k, world: c.world * k }; this.expect *= k; this.load /= k; this.slowLoad = 1; for (const p in this.loads) for (const n of [0, 1]) this.loads[p as Place][n] /= k; this.light = 0; return true;
  }
  /** Would this preset reach 60 pictures a second here with at least this size? spare = how much more than measured it may cost, grow = longer side of the picture / that of the measurement. */
  fits(p: Preset, size: number, spare = 1, grow = 1): boolean {
    const r = this.range, l = this.least, c = this.cost; if (!c) return true; this.range = p.scale; this.least = Math.max(p.size, size); this.cost = { fixed: c.fixed, output: c.output * grow * grow, world: c.world * grow * grow }; const T = this.live ? Math.max(this.period, Math.floor(1000 / 58 / this.period) * this.period) : 1000 / 60, ok = this.best(T * (1 - SPARE) * .94, spare); this.range = r; this.least = l; this.cost = c; return ok;
  }
  /** After a pause, a change of the window, a jump: forget what was measured. */
  fresh() { this.since = 0; this.calm = 0; this.late = 0; this.over = this.under = this.roomy = this.light = 0; this.last = 0; this.debt = 0; this.expect = 0; }

  /** false: the browser runs as fast as it can */
  get live() { return this.period >= NO_DISPLAY; }
  /** milliseconds that one picture may take */
  get target() { return this.live ? this.period * this.every : 1000 / 60; }
  private get room() { return this.target * (1 - SPARE); }
  /** The coarsest picture is still too slow for 45 pictures a second. */
  get struggling() { return this.fixed === null && this.scale <= this.range[0] + 1e-3 && this.size <= this.least + .051 && (this.target > 22.3 || this.mean > 22.3); }

  /** The finest pair for `room` ms at this load: sharpness of the cabin (size) and of the world (size · scale) count alike. A size is good when its smallest scale still holds in the heaviest places. false = nothing does, then it is the coarsest pair. */
  private best(room: number, load: number, heavy = HEAVY, slow = this.slowLoad): boolean {
    const c = this.cost!, [lo, hi] = this.range, worst = Math.max(heavy * Math.min(1, slow), load * 1.04), w = Math.max(c.world, .01); let top = -1e9; this.planSize = this.least; this.planScale = lo;
    for (let k = 0; ; k++) { const z = 1 - k * STEP, zz = z * z; if (z < this.least - 1e-3) break; if (c.fixed + (c.output + w * lo * lo) * zz > room / worst) continue; const s = Math.min(hi, Math.max(lo, down(Math.sqrt(Math.max(room / load - c.fixed - c.output * zz, 0) / (w * zz))))), q = 2 * Math.log(z) + Math.log(s); if (q > top + 1e-4) { top = q; this.planSize = z; this.planScale = s; } }
    this.quality = top; return top > -1e8;
  }
  private quality = 0;
  private plan(load: number) { const ok = this.best(this.room * .94, load); this.size = this.planSize; this.scale = this.planScale; return ok; }
  /** Refreshes per picture: 60 pictures a second as fine as possible, more of them when that costs hardly any sharpness, fewer when nothing else helps. */
  private rate(load: number): number {
    if (!this.live) return 1; const p = this.period, slow = Math.max(1, Math.floor(1000 / 58 / p)), can = (e: number, heavy: number) => this.best(p * e * (1 - SPARE) * .92, load, heavy); if (!can(slow, MOST)) { let e = slow + 1; while (p * e < 40 && !can(e, MOST)) e++; return e; }
    const q = this.quality; for (let e = 1; e < slow; e++) if (can(e, HEAVY) && this.quality > q - .25) return e; return slow;
  }

  // ---------------------------------------------------------------- when
  /** Call it at every refresh with its time. True: draw a picture now. flying = pictures that the graphics card has not finished yet: when it is behind, no more are sent. A queue of old pictures would answer late to the wheel, and when it is full the browser stands still for half a second. */
  refresh(now: number, flying = 0): boolean {
    const full = flying > (this.period < 12 ? 2 : 1);
    if (this.hz) { this.period = 1000 / this.hz; if (now < this.due - .5 || full) return false; this.due = Math.max(this.due + this.period, now - this.period); if (++this.turn < this.every) return false; this.turn = 0; return true; }
    if (this.last > 0) { const gap = now - this.last; if (gap > .3 && gap < 60) { this.gaps[this.gapAt] = gap; this.gapAt = (this.gapAt + 1) % this.gaps.length; this.gapN = Math.min(this.gapN + 1, this.gaps.length); if (this.gapN >= 30 && this.gapAt % 30 === 0) this.measure(); } }
    this.last = now; if (++this.turn < this.every || full) return false; this.turn = 0; return true;
  }
  /** The time between two refreshes is what the shorter ones of the gaps have in common: late pictures only make them longer. */
  private measure() {
    const n = this.gapN, a = this.sorted.subarray(0, n); a.set(this.gaps.subarray(0, n)); a.sort(); const p = a[Math.floor(n * .25)], old = this.period; if (Math.abs(p - old) < old * .02) return;
    this.period = p; if (Math.abs(p - old) > old * .15) { this.every = p < NO_DISPLAY ? 1 : this.cost ? this.rate(this.load) : Math.max(1, Math.floor(1000 / 58 / p)); this.since = 0; this.calm = 0; this.late = 0; }
  }

  /** Real time since the last picture → time of the game: whole numbers of refreshes where the clock of the browser trembles. What is cut off is given back slowly, so both clocks stay together. */
  smooth(ms: number): number {
    const p = this.period, k = Math.round(ms / p); if (!this.live || k < 1 || Math.abs(ms - k * p) > .2 * p) { this.debt = 0; return ms; } const back = clamp(this.debt * .05, -.2, .2), out = k * p + back; this.debt += ms - out; return out;
  }

  // ---------------------------------------------------------------- how fine
  /**
   * After every picture: time of the graphics card (running mean in ms, 0 = unknown), real time since the last picture. quiet = nobody is driving, a change of the size does not matter. True: scale or size has changed.
   */
  step(gpu: number, ms: number, now: number, quiet = false, at: Place = 'seat'): boolean {
    this.mean += (Math.min(ms, 200) - this.mean) * .05; if (this.fixed !== null) { const other = this.scale !== this.fixed; this.scale = this.fixed; return other; }
    const T = this.target, live = this.live, [lo, hi] = this.range, c = this.cost, known = gpu > .2 && c !== null; this.since++; if (live && ms > T * 1.45) { this.late++; this.calm = 0; } else this.calm += Math.min(ms, 50);
    if (!known) return this.blind();
    // from outside a picture costs something else: every place has its own load
    if (at !== this.at) { this.loads[this.at] = [this.load, this.slowLoad]; [this.load, this.slowLoad] = this.loads[at]; this.at = at; this.since = 0; this.over = this.under = this.roomy = this.light = 0; }
    const want = price(c, this.size, this.scale); this.expect = this.expect ? this.expect + (want - this.expect) * LAG : want; if (this.since < 8) return false;
    const L = gpu / this.expect; this.load += (L - this.load) * .06; this.slowLoad += (L - this.slowLoad) * (this.light ? .03 : .008); if (this.since < 26) return false; const room = this.room, need = want * this.load; this.light = at === 'seat' && this.slowLoad < LIGHT && this.load < LIGHT ? this.light + ms : 0;
    // ---- the scale that fits here
    const left = room * .95 / this.load - c.fixed - c.output * this.size ** 2, fits = Math.min(hi, down(Math.sqrt(Math.max(left, 0) / (Math.max(c.world, .01) * this.size ** 2)) + .012));
    if (need > room) {
      this.under = this.roomy = 0; this.over += ms; if (this.over < (need > room * 1.2 ? 120 : 350)) return false;
      if (this.scale > lo + 1e-3) return this.change(this.size, clamp(fits, Math.max(lo, this.scale - .2), this.scale - STEP), `${need.toFixed(1)} ms > ${room.toFixed(1)}`);
      // smallest scale and still too slow: a smaller picture, and only when the smallest one does not hold either, fewer ones, but even ones
      if (this.over < 1000) return false; this.best(room * .92, this.load);
      if (this.size > this.least + 1e-3) { if (now - this.grownAt < 30e3) this.sizeWait = Math.min(Math.max(20e3, this.sizeWait * 3), 300e3); this.sizeAt = now; return this.change(Math.min(this.planSize, this.size - STEP), this.planScale, `size ${this.planSize.toFixed(2)}`); }
      if (live && T < 40 && need > room * 1.12 && this.over > 2500) { this.every++; if (now - this.rateAt < 12e3) this.rateWait = Math.min(this.rateWait * 2, 300e3); this.rateAt = now; this.best(this.room * .92, this.load); return this.change(this.planSize, this.planScale, `every ${this.every}`); } return false;
    }
    this.over = 0;
    // ---- enough time: more pictures first
    if (live && this.every > this.floor && this.calm > 2500 && now - this.rateAt > this.rateWait) {
      this.rateAt = now - this.rateWait + 3000; const e = this.rate(Math.max(this.load, this.slowLoad, 1) * 1.04); if (e < this.every) { this.every = e; this.rateAt = now; this.best(this.room * .92, Math.max(this.load, this.slowLoad)); return this.change(this.planSize, this.planScale, `every ${this.every}`); }
    }
    // ---- a finer one: the whole picture at once when it is much too coarse, the world soon, small gains of the whole picture only when nobody looks
    const slow = at === 'outside' ? Math.max(this.slowLoad, 1) : this.slowLoad, load = Math.max(this.load, slow);
    if (!quiet && this.size < 1 - GAIN + 1e-3 && now - this.sizeAt > this.sizeWait && (!live || this.every <= Math.max(this.floor, Math.floor(1000 / 58 / this.period)))) {
      if (this.best(room * .9, load, HEAVY, slow) && this.planSize > this.size + GAIN - 1e-3) {
        this.roomy += ms; if (this.roomy > 1500) { const z = Math.min(this.planSize, this.size + GROW), zz = z * z, s = z === this.planSize ? this.planScale : clamp(down(Math.sqrt(Math.max(room * .9 / load - c.fixed - c.output * zz, 0) / (Math.max(c.world, .01) * zz))), lo, hi); this.sizeAt = this.grownAt = now; return this.change(z, s, `size ${z.toFixed(2)}, much room`); }
      } else this.roomy = 0;
    }
    if (fits > this.scale + 1e-3) { this.under += ms; if (this.under > (fits > this.scale + .16 ? 1500 : fits > this.scale + .06 ? 3500 : 8000)) return this.change(this.size, Math.min(fits, this.scale + .1), `${need.toFixed(1)} ms < ${room.toFixed(1)}`); return false; } this.under = 0;
    if (quiet && this.size < 1 - 1e-3 && now - this.sizeAt > 20e3 && this.best(room * .9, load, HEAVY, slow) && this.planSize > this.size + .06) { this.sizeAt = now; return this.change(this.planSize, this.planScale, `size ${this.planSize.toFixed(2)}`); }
    return false;
  }
  /** Without a timer in the graphics card only pictures that come too late can be counted. So something finer or quicker is tried after some calm seconds, soon until it fails for the first time, and taken back when it brings late pictures. */
  private blind(): boolean {
    if (this.since < 30) return false; const [lo, hi] = this.range;
    if (this.late > 4) {
      this.late = 0; this.rateWait = Math.min(this.rateWait * 1.5, 300e3); if (this.tried) { const [z, s, e] = this.tried; this.tried = null; this.rateWait = Math.min(this.rateWait * (e > this.every ? 3 : 1), 300e3); this.every = e; return this.change(z, s, 'taken back'); }
      if (this.scale > lo + 1e-3) return this.change(this.size, Math.max(lo, this.scale - .1), 'late'); if (this.size > this.least + 1e-3) return this.change(Math.max(this.least, this.size - .15), this.scale, 'late'); if (this.live && this.target < 40) { this.every++; return this.change(this.size, this.scale, `every ${this.every}`); } return false;
    }
    if (this.calm > 3000) { this.late = 0; this.tried = null; } if (this.calm < (this.rateWait > 20e3 ? this.rateWait * .4 : 4000)) return false; const now: [number, number, number] = [this.size, this.scale, this.every];
    if (this.live && this.every > Math.max(this.floor, Math.floor(1000 / 58 / this.period))) { this.tried = now; this.every--; return this.change(this.size, this.scale, `every ${this.every}`); }
    if (this.scale < hi - 1e-3) { this.tried = now; return this.change(this.size, Math.min(hi, this.scale + 2 * STEP), 'calm'); }
    if (this.size < 1 - 1e-3) { this.tried = now; return this.change(Math.min(1, this.size + 2 * STEP), Math.max(lo, hi - 2 * STEP), 'calm'); } return false;
  }
  private tried: [number, number, number] | null = null;
  private change(size: number, scale: number, why: string) { const other = Math.abs(scale - this.scale) > 1e-3 || Math.abs(size - this.size) > 1e-3; this.scale = Math.round(scale / STEP) * STEP; this.size = Math.round(size / STEP) * STEP; this.note = why; this.changes++; if (this.history.length < 100) this.history.push(`${(performance.now() / 1000).toFixed(1)} s: ${this.size.toFixed(2)} · ${this.scale.toFixed(2)} (${why})`); this.since = 0; this.calm = 0; this.late = 0; this.over = this.under = this.roomy = 0; return other; }
}
