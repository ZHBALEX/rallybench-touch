/** From touches to damage: dents, loose and lost parts, broken panes and lamps, each with its time. Runs with the physics (480 steps a second), only listens to it and never changes the car. Always gives the same for the same drive: chance comes from a hash. */
import { displace, deepest } from './field.ts';
import { centreOf, HOLDS, INFO, infoOf, SITS_ON } from './parts.ts';
import { COUNT, FIRST_LAMP, FIRST_PANE, ID, newTouch, type Burst, type DamageState, type Dent, type Fate, type Launch, type Made, type Mover, type Star, type Touch } from './types.ts';
import type { CarEvent } from '../types.ts';

/** Speed that a contact takes away in one step without hurting anything: the car leans on something or lies there. */
const REST = .035;
/** Seconds without a touch after which the next one is a new blow; the longest that one blow lasts (a long scrape is many small ones); metres along the body after which a groove gets its next piece. */
const PAUSE = .15, LONG = .3, PIECE = .38;
/** Room for dents; the last ones are kept for hard blows. */
const MOST_DENTS = 160, SPARE = 50, MOST_BURSTS = 4000;
/** The windscreen never forgets a blow: what each one does to it (`torn`) adds up. So much of that each of its cracks needs; from CRAZED on they go from edge to edge, from OUT on it falls out at once. A pane that is cracked all over never falls by itself: it takes one more blow (AGAIN = speed that gets to it, m/s) or a hard landing (JOLT = speed upwards that the car gets in some hundredths of a second, m/s; the jump of the stage is 1.1 to 2.4, a hole in the road .7). */
const CRACKS = [.36, .9, 1.7, 2.7], CRAZED = 3.5, OUT = 14, AGAIN = .9, JOLT = 1.1, JOLT_FADES = Math.exp(-1 / 480 / .06), torn = (load: number) => (load / INFO.windscreen.loose) ** 2.5;
/** Light things that break away hardly slow the car down, but a lamp or a mirror that hits them feels this share of the speed. */
const SMASH: Record<string, number> = { fence: .12, sign: .1, board: .08, post: .03, pole: .02 };
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, gap = (x: number, a: number, b: number) => x < a ? a - x : x > b ? x - b : 0;
/** Depth of a dent for the speed that was lost there, and back. Real cars: about .3 m at 8 m/s against a tree. */
const START = .6, SCALE = .052, POWER = .72; export const crush = (dv: number) => dv <= START ? 0 : SCALE * Math.pow(dv - START, POWER), uncrush = (d: number) => d <= 0 ? 0 : START + Math.pow(d / SCALE, 1 / POWER);
const hash = (a: number, b: number) => { let x = Math.imul(a ^ 0x5bd1e995, 0x9E3779B1) ^ Math.imul(b + 77, 0x85EBCA6B); x = Math.imul(x ^ (x >>> 15), 0xC2B2AE35); x ^= x >>> 13; return (x >>> 0) / 4294967296; };

interface Press { dent: Dent | null; lean: Lean | null; /** corners that a deep dent has drawn in */ drawn: Dent[]; /** speed that this place had already borne */ base: number; /** depth that was there */ had: number; dv: number; rub: number; t0: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; w: number }
interface Open { solid: number; made: Made; last: number; press: Press | null; at: number; sum: number; px: number; py: number; pz: number }
/** Everything that touches the car within a short time, wherever it is: from when to when, speed of the car before it and what it has taken of that (world). */
interface Blow { t0: number; last: number; vx: number; vy: number; vz: number; x: number; y: number; z: number }
/** A sudden loss of speed: when, and what the car has lost in its own axes, m/s, away from the obstacle. */
export interface Jerk { t: number; x: number; y: number; z: number }
/** The car presses `depth` metres of bent metal against something that stands, from … to, and needs `up` seconds until it has it there; `end` = somebody has put it elsewhere. */
interface Lean { t0: number; t1: number; end: number; up: number; depth: number; nx: number; ny: number }
/** Sudden = within this time, s; less than so many m/s is not worth telling. */
const SUDDEN = .04, FELT = 1.2;
/** Seconds that it takes the car to come back from where it leaned. */
const BACK = .35;
/** Edges of the body, car space: middle, half length across and along the car. */
const EDGES = [...[-1, 1].flatMap(e => [[e * .86, -.36, .90, 0, 1.36], [e * .60, -.58, 1.42, 0, .70], [e * .80, 1.45, .74, 0, .45], [e * .86, 0, .27, 0, 1.2]]), [0, 1.93, .68, .75, 0], [0, .14, 1.42, .55, 0], [0, -1.32, 1.42, .55, 0], [0, -1.74, .92, .72, 0], [0, 1.97, .30, .72, 0], [0, -1.80, .33, .72, 0]];
const never = (seed: number): Fate => ({ loose: Infinity, gone: Infinity, side: 0, force: 0, x: 0, y: 0, z: 0, seed, off: null });
const MADE: Record<string, Made> = { tree: 'wood', stump: 'wood', log: 'wood', stack: 'wood', pole: 'wood', post: 'wood', fence: 'wood', board: 'wood', boulder: 'stone', culvert: 'stone', sign: 'metal' };

export class Damage implements DamageState {
  version = 1; readonly dents: Dent[] = []; readonly stars: Star[] = []; readonly bursts: Burst[] = []; readonly fate: Fate[] = []; steam = Infinity; leak = 0;
  readonly bent = [0, 1, 2, 3].map(() => ({ t: Infinity, camber: 0, toe: 0, back: 0 }));
  /** what shakes a camera on the car, in order of time */
  readonly jerks: Jerk[] = [];
  /** new noises for the ear */
  onEvent: ((e: CarEvent) => void) | null = null;
  private solids: ArrayLike<{ type: string; kind: string }>; private ground: (s: number, d: number) => number;
  private open = new Map<number, Open>(); private blow: Blow | null = null; private jerk: Jerk | null = null; private leans: Lean[] = []; /** what every part has to bear in this blow, and the squares of that in all blows that are over; wheels behind them */ private load = new Float64Array(COUNT + 4); private borne = new Float64Array(COUNT + 4);
  private held = new Float64Array(COUNT); /** when a part will leave the car, the first of these times, and the blow that does it (null = it falls off by itself) */ private due = new Float64Array(COUNT); private next = Infinity; private by: (Blow | null)[] = []; private wx = 0; private wy = 0; private wz = 0; private dragAt = 0; private tick = 0; /** the blow that cracked the windscreen all over; speed upwards that the car has got just now */ private crazedBy: Blow | null = null; private jolt = 0; private up = NaN; private tmp = [0, 0, 0]; private hurt = false;

  /** solids and height of the ground: those of the track */
  constructor(track: { solids: ArrayLike<{ type: string; kind: string }>; height(s: number, d: number): number }) { this.solids = track.solids; this.ground = (s, d) => track.height(s, d); this.clear(); }
  /** The car is new again. */
  clear() {
    this.dents.length = this.stars.length = this.bursts.length = this.fate.length = this.jerks.length = this.leans.length = 0; for (let i = 0; i < COUNT; i++) this.fate.push(never(hash(i, 3))); this.steam = Infinity; this.leak = 0; for (const b of this.bent) { b.t = Infinity; b.camber = b.toe = b.back = 0; }
    this.open.clear(); this.blow = this.jerk = null; this.load.fill(0); this.borne.fill(0); this.held.fill(0); this.due.fill(this.next = Infinity); this.by.length = 0; this.dragAt = this.jolt = 0; this.up = NaN; this.crazedBy = null; this.hurt = false; this.version++;
  }
  /** Is anything broken at all? */
  get any() { return this.hurt; }

  // ---------------------------------------------------------------- the car touches something
  touch(q: Touch, t: number, c: Mover) {
    const ground = q.solid < 0; if (!ground) q = this.edge(q); const key = ground ? -1 - (q.x > .3 ? 2 : q.x < -.3 ? 1 : 0) - 3 * (q.y > .9 ? 3 : q.y > 0 ? 2 : q.y > -.9 ? 1 : 0) - 12 * (q.z > .7 ? 1 : 0) : q.solid; let o = this.open.get(key);
    if (!o || t - o.last > PAUSE) { o = { solid: q.solid, made: ground ? 'earth' : MADE[this.solids[q.solid]?.type] ?? 'wood', last: t, press: null, at: -1, sum: 0, px: q.x, py: q.y, pz: q.z }; this.open.set(key, o); }
    let b = this.blow; if (!b || t - b.last > PAUSE || t - b.t0 > LONG) { for (let i = 0; i < this.load.length; i++) this.borne[i] += i === ID.windscreen ? torn(this.load[i]) : this.load[i] ** 2; this.load.fill(0); b = this.blow = { t0: t, last: t, vx: this.wx, vy: this.wy, vz: this.wz, x: 0, y: 0, z: 0 }; }
    const R = c.R, nx = R[0] * q.nx + R[3] * q.ny + R[6] * q.nz, ny = R[1] * q.nx + R[4] * q.ny + R[7] * q.nz, nz = R[2] * q.nx + R[5] * q.ny + R[8] * q.nz, dv = Math.max(0, q.dv - REST), slide = Math.hypot(q.sx, q.sy, q.sz), into = Math.max(0, -this.wx * nx - this.wy * ny - this.wz * nz), smash = ground ? 0 : (SMASH[this.solids[q.solid]?.type] ?? 0) * into;
    let j = this.jerk; if (!j || t - j.t > SUDDEN) j = this.jerk = { t, x: 0, y: 0, z: 0 }; const felt = j.x * j.x + j.y * j.y + j.z * j.z > FELT * FELT; j.x += q.nx * dv; j.y += q.ny * dv; j.z += q.nz * dv; if (!felt && j.x * j.x + j.y * j.y + j.z * j.z > FELT * FELT) this.jerks.push(j);
    o.last = b.last = t; o.sum += dv; b.x += nx * dv; b.y += ny * dv; b.z += nz * dv; this.pulse(o, q, t, c, slide, nx, ny, nz); const old = this.version; this.metal(o, q, t, dv, slide, ground); if (this.version !== old && this.fate[ID.windscreen].gone === Infinity) this.star(q, t, c, this.frame(t)); if (!ground) this.rest(o, t, into); if (dv > 0 || smash > 0) this.parts(o, q, t, c, dv, ground, smash); o.px = q.x; o.py = q.y; o.pz = q.z;
  }

  /** The physics knows the outline of the body half a metre above the ground. A car that hangs on its side or on its nose meets a trunk with another edge first: the one that reaches out farthest where the trunk goes past. */
  private edge(q: Touch): Touch {
    const { nx, ny, nz, ux, uy, uz } = q; if (nz * nz < .02) return q; const lx = uy * nz - uz * ny, ly = uz * nx - ux * nz, lz = ux * ny - uy * nx, o = this.tilted; let out = -.05;
    for (const [x, y, z, hx, hy] of EDGES) { let dx = x - q.x, dy = y - q.y; const dz = z - q.z, b = dx * lx + dy * ly + dz * lz, k = hx ? lx : ly, h = hx + hy, s = Math.abs(k) > .05 ? clamp(-b / k, -h, h) : 0; if (hx) dx += s; else dy += s; const a = dx * nx + dy * ny + dz * nz; if (a >= out || Math.abs(b + k * s) > q.r + .15 || dx * ux + dy * uy + dz * uz > q.top - q.z) continue; if (out === -.05) Object.assign(o, q); out = a; o.x = q.x + dx; o.y = q.y + dy; o.z = z; }
    return out < -.05 ? o : q;
  }
  private tilted = newTouch();
  /** Dents and scratches. */
  private metal(o: Open, q: Touch, t: number, dv: number, slide: number, ground: boolean) {
    if (ground && q.nz > .55 && q.z < .5 && Math.abs(q.y) < 1.5) return;                        // the belly: nobody sees it
    let p = o.press; const moved = p ? Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) : 0;
    if (!p || moved > PIECE || p.nx * q.nx + p.ny * q.ny + p.nz * q.nz < .72 * p.w) {
      const go = p !== null && moved < .7, x = go ? o.px : q.x, y = go ? o.py : q.y, z = go ? o.pz : q.z, d = displace(this.dents, t + 9, [x, y, z], this.tmp), had = Math.max(0, d[0] * q.nx + d[1] * q.ny + d[2] * q.nz); p = o.press = { dent: null, lean: null, drawn: [], base: uncrush(had), had, dv: 0, rub: 0, t0: t, x, y, z, nx: 0, ny: 0, nz: 0, w: 0 };
    }
    const w = q.dv + .002; p.dv += dv; p.rub += slide * w; p.nx += q.nx * w; p.ny += q.ny * w; p.nz += q.nz * w; p.w += w; const l = 1 / Math.max(Math.hypot(p.nx, p.ny, p.nz), 1e-9), nx = p.nx * l, ny = p.ny * l, nz = p.nz * l;
    const thin = ground ? nz < -.3 && p.z > 1.05 ? 1.9 /* the roof is thin sheet */ : .8 : 1.1 - .35 * Math.min(1, q.r / .5), all = Math.hypot(p.base, p.dv * thin), depth = Math.min(crush(all), deepest(p.x, p.y, nx, ny, nz) * (1 + .5 * sst(14, 38, all) * ny * ny + .5 * (1 - ny * ny) * sst(4, 18, all))), scratch = clamp(.12 * p.dv + .05 * p.rub + (slide > 1 ? .12 : 0), 0, 1); if (!p.dent) { if ((depth < p.had + .006 && scratch < .16) || this.dents.length >= MOST_DENTS - (depth < .03 ? SPARE : 0) || depth < p.had + .006 && this.dents.some(D => D.scratch >= scratch && (D.x - p.x) ** 2 + (D.y - p.y) ** 2 + (D.z - p.z) ** 2 < .02 && D.nx * nx + D.ny * ny + D.nz * nz > .9)) return; p.dent = { t0: p.t0, t1: t, x: p.x, y: p.y, z: p.z, depth: 0, nx, ny, nz, r: ground ? 1.2 : q.r, ux: 0, uy: 0, uz: 1, top: 0, sx: 0, sy: 0, sz: 0, scratch: 0 }; this.dents.push(p.dent); }
    const D = p.dent; if (depth <= D.depth + 2e-4 && scratch <= D.scratch + .01 && moved < .03) return; if (depth > D.depth + .004 || t - D.t0 < .08 || D.depth < .04) D.t1 = t; D.depth = Math.max(D.depth, depth, .002); D.scratch = Math.max(D.scratch, scratch); D.nx = nx; D.ny = ny; D.nz = nz; D.sx = q.x - p.x; D.sy = q.y - p.y; D.sz = q.z - p.z;
    // the axis of the obstacle, at right angles to the push; the ground has none
    let ux = q.ux, uy = q.uy, uz = q.uz; if (ground) { ux = 0; uy = Math.abs(ny) < .8 ? 1 : 0; uz = 1 - uy; } const k = ux * nx + uy * ny + uz * nz; ux -= nx * k; uy -= ny * k; uz -= nz * k; const m = 1 / Math.max(Math.hypot(ux, uy, uz), 1e-6); D.ux = ux * m; D.uy = uy * m; D.uz = uz * m; D.top = ground ? -1 : clamp(q.top - p.z, .02, 9); if (!ground && Math.abs(ny) > .8 && D.depth > .25) this.draw(p, D);
    this.hurt = true; this.version++;
    if (this.steam === Infinity || this.leak < 1) { const e = displace(this.dents, t + 9, [0, 1.84, .5], this.tmp), in_ = -e[1]; if (in_ > .13) { if (this.steam === Infinity) this.steam = t; this.leak = Math.max(this.leak, clamp((in_ - .08) / .2, .25, 1)); } }
  }

  /** The physics stops the car where its body stood when it was new. In the picture it goes on until the bent metal touches the obstacle, see `lean`. */
  private rest(o: Open, t: number, into: number) {
    const p = o.press; if (!p) return; const depth = Math.max(p.had, p.dent?.depth ?? 0); if (depth < .03) return; let L = p.lean; if (!L) { if (this.solids[o.solid]?.kind !== 'fixed') return; this.leans.push(L = p.lean = { t0: t, t1: t, end: Infinity, up: 0, depth: 0, nx: 0, ny: 0 }); L.up = Math.min(.6, 2 * depth / Math.max(into, .5)); }
    const l = 1 / Math.max(Math.hypot(p.nx, p.ny, p.nz), 1e-9); L.t1 = t; L.depth = depth; L.up = Math.max(L.up, .05 + .12 * depth); L.nx = p.nx * l; L.ny = p.ny * l;
  }
  /** Metres to the right and ahead by which the car of the picture stands off the car of the physics at the time t. */
  lean(t: number): [number, number] {
    let x = 0, y = 0; for (let i = this.leans.length - 1; i >= 0; i--) { const L = this.leans[i]; if (t <= L.t0 || t >= L.end) continue; const free = t - Math.max(L.t1 + PAUSE, L.t0 + L.up); if (free > BACK) { if (t - L.t1 > 9) break; continue; } const g = 1 - Math.min(1, (t - L.t0) / L.up), m = L.depth * (1 - g * g) * (1 - sst(0, BACK, free)), c = Math.max(0, -x * L.nx - y * L.ny); if (m > c) { x -= L.nx * (m - c); y -= L.ny * (m - c); } } return [x, y];
  }
  /** The car is put somewhere else: there it leans on nothing. */
  lift(t: number) { this.up = NaN; this.jolt = 0; for (const L of this.leans) L.end = Math.min(L.end, t); }
  /** A nose or tail that is folded around a trunk draws its corners in: two dents without a touch. */
  private draw(p: Press, D: Dent) {
    for (const k of [0, 1]) { const e = k ? 1 : -1, end = D.ny < 0 ? 1 : -1; if (!p.drawn[k]) { if (this.dents.length >= MOST_DENTS) return; this.dents.push(p.drawn[k] = { ...D, x: e * .806, y: end > 0 ? 1.832 : -1.662, nx: -e * .8, ny: -end * .6, nz: 0, r: .4, ux: 0, uy: 0, uz: 1, top: 9, sx: 0, sy: 0, sz: 0, scratch: 0 }); } const q = p.drawn[k]; q.t1 = D.t1; q.depth = Math.max(q.depth === D.depth ? 0 : q.depth, .7 * (D.depth - .24) * (1 - .4 * Math.abs(D.x - q.x))); }
  }
  /** How much of a blow gets to a part: all of it where the metal is pressed in, nothing 40 cm further on. Lying on the ground the car also rests on everything that sticks out there. */
  private share(i: number, q: Touch, ground: boolean, deep: number): number {
    const { lo, hi } = infoOf(i), low = ground ? q.z : -9, high = ground ? q.z : Math.max(q.top, q.z), d = Math.hypot(gap(q.x, lo[0], hi[0]), gap(q.y, lo[1], hi[1]), high < lo[2] ? lo[2] - high : low > hi[2] ? low - hi[2] : 0), w = 1 - sst(.05, .40, d - deep); if (!ground || w === 1 || i >= ID.flapFL && i <= ID.flapRR) return w;
    const under = -Math.min(q.nx * (lo[0] - q.x), q.nx * (hi[0] - q.x)) - Math.min(q.ny * (lo[1] - q.y), q.ny * (hi[1] - q.y)) - Math.min(q.nz * (lo[2] - q.z), q.nz * (hi[2] - q.z)); return Math.max(w, sst(-.05, .03, under) * (1 - sst(.7, 2, d)));
  }
  /** What the parts have to bear. */
  private parts(o: Open, q: Touch, t: number, c: Mover, dv: number, ground: boolean, smash: number) {
    const depth = o.press?.dent?.depth ?? 0, front = Math.max(0, -q.ny), rear = Math.max(0, q.ny), side = Math.abs(q.nx), top = Math.max(0, -q.nz), tall = !ground && Math.max(q.top, q.z) > .8 ? 1 : .6;
    for (let i = 1; i < COUNT; i++) {
      const f = this.fate[i], pane = i >= FIRST_PANE, mirror = i === ID.mirrorL || i === ID.mirrorR; if (f.gone < Infinity || this.by[i]) continue; const I = infoOf(i); let w = this.share(i, q, ground, .6 * depth); if (I.from) w *= I.from === 'front' ? front : I.from === 'rear' ? rear : I.from === 'side' ? side : top;
      // a hard blow shakes the rest of the car as well
      const shock = i === ID.windscreen ? (.6 * front + (q.y > .1 && q.y < 1.1 ? .75 : .3) * side + .2 * rear) * tall : i === ID.rear ? (.55 * rear + .14 * (front + side)) * tall : pane ? .11 : i === ID.spoiler ? .35 * rear + .1 * front : i === ID.bonnet ? .3 * front : mirror ? .02 : 0; w = Math.max(w, shock); if (pane && top > .5) w *= i === ID.windscreen ? 3.4 : 2.4;
      let more = dv * w; if (smash > 0 && (mirror || i >= FIRST_LAMP && !pane)) more = Math.max(more, smash * (1 - sst(.06, .12, 1 - this.share(i, q, ground, 0)))); if (more <= .001) continue;
      this.load[i] += more; if (i === ID.windscreen) { this.star(q, t, c); continue; } const all = Math.sqrt(this.borne[i] + this.load[i] ** 2);
      if (all >= I.gone) this.lose(i, t, q, all / I.gone * .6); else if (all >= I.loose && f.loose === Infinity) this.loosen(i, t, c, q, all / I.gone);
    }
    // wheels
    if (!ground || q.nz < .5) for (let k = 0; k < 4; k++) {
      const x = k & 1 ? .78 : -.78, y = k < 2 ? 1.23 : -1.23, w = 1 - sst(.25, .62, Math.hypot(gap(q.x, x - .1, x + .1), gap(q.y, y - .33, y + .33)) - depth); if (w <= .01) continue; const i = COUNT + k, all = Math.sqrt(this.borne[i] + (this.load[i] += dv * w) ** 2), b = this.bent[k]; if (all < 4.5) continue; if (b.t === Infinity) b.t = t; const m = clamp((all - 4) / 10, 0, 1), s = hash(k, 11) - .5;
      b.camber = m * .13; b.toe = m * .09 * (s < 0 ? -1 : 1); b.back = m * .045 * (q.ny < 0 ? -1 : 1) * Math.abs(q.ny); this.version++;
    }
  }

  // ---------------------------------------------------------------- parts come off
  private loosen(i: number, t: number, c: Mover, q: Touch, force: number) {
    const f = this.fate[i]; f.loose = t; f.force = clamp(force, 0, 1); this.where(f, q, i); this.hurt = true; this.version++;
    if (i >= FIRST_PANE) this.leave(i, t + .012 + .05 * f.seed, null); else { this.burst(i, t, c, 'part', .3); this.ear('torn', t, .35, i); }
  }
  /** The blow tears it off, not everything in the same instant: lamps burst first, then goes what sits at the outside, the bonnet once the nose is pushed in. */
  private lose(i: number, t: number, q: Touch, force: number) {
    const f = this.fate[i], glass = i >= FIRST_LAMP; if (f.loose === Infinity) { f.loose = t; this.where(f, q, i); } f.force = Math.max(f.force, clamp(force, .3, 1)); this.leave(i, t + (i === ID.bonnet ? .06 : glass ? .003 : .015) + (i >= FIRST_PANE ? .04 : glass ? .015 : .045) * hash(i, 71), this.blow); this.hurt = true; this.version++;
  }
  private leave(i: number, t: number, by: Blow | null) { this.due[i] = Math.min(this.due[i], t); this.by[i] = by; this.next = Math.min(this.next, t); }
  private drop(i: number, t: number, c: Mover) {
    const f = this.fate[i]; if (f.gone < Infinity) return; f.gone = t; f.off = this.launch(c, this.by[i] ?? null, t); this.version++;
    if (i >= FIRST_PANE) { this.burst(i, t, c, 'glass', 1); this.ear('shatter', t, i >= ID.rear ? .9 : .75, i); } else if (i >= FIRST_LAMP) { this.burst(i, t, c, 'lens', 1); this.ear('shatter', t, .3, i); }
    else { this.burst(i, t, c, 'part', 1); this.ear('torn', t, clamp(.35 + infoOf(i).mass * .06, 0, 1), i); for (const k in SITS_ON) if (SITS_ON[k] === i) { const g = this.fate[+k]; if (g.gone === Infinity) { g.gone = t; g.loose = Math.min(g.loose, t); g.off = f.off; } } }
  }
  private where(f: Fate, q: Touch, i: number) { f.x = q.x; f.y = q.y; f.z = q.z; f.side = i === ID.skirtL || i === ID.skirtR ? Math.sign(q.y || 1) : Math.abs(q.x) > .12 ? Math.sign(q.x) : f.seed < .5 ? -1 : 1; }
  /** How far the upper edge of the frame round the windscreen is bent, metres. */
  private frame(t: number) { let far = 0; for (const x of [-.5, -.25, 0, .25, .5]) { const d = displace(this.dents, t + 9, [x, .21, 1.43], this.tmp); far = Math.max(far, Math.hypot(d[0], d[1], d[2])); } return far; }
  /** The windscreen: first single cracks, then the whole pane cracked, then it is out, all in the moment of a blow. The moment of the blow decides where and how: every crash looks different, the same drive always the same. It cannot follow a frame that folds: `frame` = metres. */
  private star(q: Touch, t: number, c: Mover, frame = 0) {
    const w = ID.windscreen, f = this.fate[w], k = this.borne[w] + torn(this.load[w]), n0 = this.stars.length, when = Math.round(t * 480); let n = n0; for (; n < CRACKS.length && (k >= CRACKS[n] || frame > .012 && n < 2); n++) { const [x, h] = this.spot(q, t, n); this.stars.push({ t, x, y: .79 - .58 * h, z: .87 + .56 * h, force: Math.min(1, .35 + this.load[w] / 14) * (n ? .75 : 1), seed: hash(when + n, 29) }); }
    const crazed = (k >= CRAZED || frame > .012) && f.loose === Infinity; if (crazed) { const s = this.stars[n - 1]; f.loose = t; f.x = s.x; f.y = s.y; f.z = s.z; f.force = 1; this.crazedBy = this.blow; } if (k >= OUT || frame > .03 || f.loose < Infinity && this.blow !== this.crazedBy && this.load[w] > AGAIN) this.leave(w, t + .02 + .04 * hash(when, 71), this.blow);
    if (n > n0 || crazed) { this.burst(w, t, c, 'glass', crazed ? .45 : .3); this.ear('shatter', t, crazed ? .6 : .45, w); this.hurt = true; this.version++; }
  }
  /** A place for the next star, side and height on the glass (0 … 1): the first one in the middle of the height on the side of the blow, the others as far from those that are there as chance allows. Never where the driver looks for the road, unless it is high up: a blow on the roof. */
  private spot(q: Touch, t: number, n: number): [number, number] {
    let best: [number, number] = [0, 0], most = -1; for (let i = 0; i < (n ? 6 : 1); i++) {
      const r = (k: number) => hash(Math.round(t * 480) + 97 * n + i, k), high = q.nz < -.5 || n > 0 && r(41) < .3, h = high ? .82 + .1 * r(31) : n ? .2 + .6 * r(31) : .35 + .4 * r(31), right = r(37) - .5 + 1.6 * q.x > 0, x = high ? clamp(q.x * .6 + r(43) - .5, -.48, .48) : right ? .34 + .16 * r(43) : -.21 - .28 * r(43), far = Math.min(9, ...this.stars.map(s => Math.hypot(s.x - x, (s.z - .87) / .56 * .8 - h * .8))); if (far > most) { most = far; best = [x, h]; }
    } return best;
  }

  // ---------------------------------------------------------------- once per step of the physics, after it
  step(t: number, c: Mover) {
    const w = ID.windscreen, up = c.vel[2] - this.up; this.up = c.vel[2]; this.jolt = this.jolt * JOLT_FADES + (up > 0 ? up : 0); if (this.jolt > JOLT && this.fate[w].loose < t - .5 && this.fate[w].gone === Infinity && !this.by[w]) this.leave(w, t + .02, null);
    this.wx = c.vel[0]; this.wy = c.vel[1]; this.wz = c.vel[2]; if (t >= this.next) { this.next = Infinity; for (let i = 1; i < COUNT; i++) if (this.fate[i].gone === Infinity) { if (t >= this.due[i]) this.drop(i, t, c); else this.next = Math.min(this.next, this.due[i]); } } if (!this.hurt || ++this.tick & 7) return; const dt = 8 / 480, v = c.vel[0] * c.R[3] + c.vel[1] * c.R[4] + c.vel[2] * c.R[5], a = Math.abs(v); let drags = -1;
    for (let i = 1; i < COUNT; i++) {
      const f = this.fate[i]; if (f.loose === Infinity || f.gone < Infinity) continue;
      const h = HOLDS[i]; if (!h) continue; const life = .55 + .9 * f.seed; if (h.wind) { const k = Math.max(0, v - h.wind); this.held[i] += k * k * dt / (300 * life * (1.4 - f.force)); } if (h.metres) { this.held[i] += a * dt / (h.metres * life * (1.4 - f.force)); if ((i === ID.bumperF || i === ID.bumperR || i === ID.skirtL || i === ID.skirtR) && t - f.loose > .1) drags = i; }
      if (this.held[i] >= 1) { f.force = Math.max(f.force, .5); this.drop(i, t, c); }
    }
    if (drags > 0 && a > 5 && c.R[8] > .7 && t > this.dragAt) { this.dragAt = t + .045 + .08 * hash(this.bursts.length, 5); this.burst(drags, t, c, 'drag', clamp(a / 30, .15, 1), a); }
  }

  // ---------------------------------------------------------------- what flies and what is heard
  private pulse(o: Open, q: Touch, t: number, c: Mover, slide: number, nx: number, ny: number, nz: number) {
    if (t - o.at < 1 / 60 && o.sum < 2) return; if (o.sum < .02 && slide < 1.5) return; const p = this.world(q.x, q.y, q.z, c), side = clamp(q.x / .8, -1, 1);
    this.put({ t, kind: 'touch', made: o.made, part: 0, x: p[0], y: p[1], z: p[2], nx, ny, nz, vx: this.wx, vy: this.wy, vz: this.wz, floor: this.ground(c.s + q.y, c.d + q.x), force: o.sum, slide, side, seed: hash(this.bursts.length, 7) }); if (o.sum > .7) this.ear('crunch', t, clamp(o.sum / 16, .05, 1), 0, side, o.solid, q.z > 1); o.at = t; o.sum = 0;
  }
  private burst(i: number, t: number, c: Mover, kind: Burst['kind'], force: number, slide = 0) {
    const m = centreOf(i), d = displace(this.dents, t + 9, m, this.tmp), f = this.fate[i], drag = kind === 'drag', x = drag && Math.abs(m[0]) < .1 ? f.side * .8 : m[0] + d[0], y = drag && Math.abs(m[1]) < .1 ? f.side * .8 : m[1] + d[1], L = this.lean(t), p = this.world(x + L[0], y + L[1], drag ? .08 : m[2] + d[2], c), R = c.R, out = i === ID.windscreen ? [0, .7, .71] : i === ID.rear || Math.abs(m[0]) < .3 || i < FIRST_PANE && Math.abs(m[0]) < .7 ? [0, Math.sign(m[1]), .2] : [Math.sign(m[0]), 0, .15];
    this.put({ t, kind, made: drag ? 'earth' : 'none', part: i, x: p[0], y: p[1], z: p[2], nx: drag ? 0 : R[0] * out[0] + R[3] * out[1] + R[6] * out[2], ny: drag ? 0 : R[1] * out[0] + R[4] * out[1] + R[7] * out[2], nz: drag ? 1 : R[2] * out[0] + R[5] * out[1] + R[8] * out[2], vx: this.wx, vy: this.wy, vz: this.wz, floor: this.ground(c.s + m[1], c.d + m[0]), force, slide, side: clamp(x / .8, -1, 1), seed: hash(this.bursts.length, 7) });
  }
  private put(b: Burst) { if (this.bursts.length < MOST_BURSTS) this.bursts.push(b); }
  private ear(type: 'crunch' | 'shatter' | 'torn', t: number, strength: number, part: number, side = part ? clamp(centreOf(part)[0] / .8, -1, 1) : 0, solid = -1, top = false) { this.onEvent?.({ type, t, strength, side, wheel: -1, part, ...(solid >= 0 ? { solid } : {}), ...(top ? { top } : {}) }); }
  private world(x: number, y: number, z: number, c: Mover): [number, number, number] { const R = c.R, a = x, b = y - c.p.cgY, h = z - c.p.cgZ; return [c.pos[0] + R[0] * a + R[3] * b + R[6] * h, c.pos[1] + R[1] * a + R[4] * b + R[7] * h, c.pos[2] + R[2] * a + R[5] * b + R[8] * h]; }
  private launch(c: Mover, by: Blow | null, t: number): Launch { const R = c.R, L = this.lean(t), o = this.world(L[0], L[1], 0, c), w = c.rot, turn = (k: number) => R[k] * w[0] + R[3 + k] * w[1] + R[6 + k] * w[2], hit = by ? Math.hypot(by.x, by.y, by.z) : 0, l = hit > 0 ? 1 / hit : 0, v = by ?? { vx: this.wx, vy: this.wy, vz: this.wz, x: 0, y: 0, z: 0 }; return { car: Float64Array.of(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, o[0], o[1], o[2], 1), vx: v.vx, vy: v.vy, vz: v.vz, wx: turn(0), wy: turn(1), wz: turn(2), kx: v.x * l, ky: v.y * l, kz: v.z * l, hit }; }

  // ---------------------------------------------------------------- tests and pictures
  /** Blows without a drive, all at the time t: "front:12", "front:9:.5" (half a metre to the right of the middle), "left:6:.3" (that far in front of the middle), "rear:8", "roof:3", "scrapeleft:2", "scraperight:3", several with a comma. Second number behind that: radius of the obstacle, third: its height. */
  strike(text: string, t: number, c: Mover) {
    for (const s of text.split(',')) {
      const [what, a, b, r0, h0] = s.split(':'), dv = Number(a) || 5, at = Number(b) || 0, r = Number(r0) || .16, top = Number(h0) || 6, q = newTouch(), rub = what.startsWith('scrape'), n = rub ? 96 : 1, name = what.replace('scrape', ''), x = name === 'left' ? -.89 : name === 'right' ? .89 : 0; this.blow = null; this.open.clear(); q.solid = name === 'roof' ? -1 : 1e6; q.r = r; q.top = top; if (name === 'roof') { q.top = 0; q.r = 0; }
      for (let k = 0; k < n; k++) {
        const y = rub ? 1.45 - 2.9 * k / (n - 1) : at; if (name === 'front') { q.x = at; q.y = Math.abs(at) > .47 ? 1.58 + Math.sqrt(Math.max(0, .1764 - (Math.abs(at) - .47) ** 2)) : 2; q.z = .5; const e = Math.max(0, Math.abs(at) - .47) / .42; q.nx = -Math.sign(at) * e; q.ny = -Math.sqrt(1 - e * e); q.nz = 0; } else if (name === 'rear') { q.x = at; q.y = -1.83; q.z = .5; q.nx = 0; q.ny = 1; q.nz = 0; } else if (name === 'roof') { q.x = at || .4; q.y = .2; q.z = 1.43; q.nx = 0; q.ny = 0; q.nz = -1; } else { q.x = x; q.y = y; q.z = .5; q.nx = -Math.sign(x); q.ny = q.nz = 0; }
        const R = c.R, back = rub ? 0 : dv; this.wx = -back * (R[0] * q.nx + R[3] * q.ny + R[6] * q.nz); this.wy = -back * (R[1] * q.nx + R[4] * q.ny + R[7] * q.nz); this.wz = -back * (R[2] * q.nx + R[5] * q.ny + R[8] * q.nz);      // as if it had come with this speed and stood now
        q.dv = (rub ? dv / n : dv) + REST; q.sy = rub ? -16 : 0; this.touch(q, t, c);
      }
    }
  }
}
