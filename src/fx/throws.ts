/** What a blow throws around. Every burst of the damage model becomes a few throws, once: so many bits of one kind that leave one place. Where these bits are at a moment is worked out in render/wgsl/bits.wgsl from their number and the age of the throw alone.
 * Runs without a graphics card. Always gives the same for the same bursts; everything lives in arrays of a fixed size. */
import { centreOf, infoOf } from '../damage/parts.ts';
import { FIRST_LAMP, FIRST_PANE, ID, type Burst, type DamageState } from '../damage/types.ts';
import { centrePoint, surfacePoint, type Solid, type Track } from '../world/track.ts';

/** Numbers as in bits.wgsl. */
export const KIND = { spark: 0, crumb: 1, shard: 2, paint: 3, plastic: 4, splinter: 5, bark: 6, clod: 7, chip: 8, leaf: 9, drop: 10 };
/** Numbers per throw; places of a survey of the ground along the way of the car and across it; numbers of one survey. */
export const THROW = 32, LAND_U = 40, LAND_V = 22, SURVEY = (2 + LAND_U * LAND_V) * 4;
/** Room for the bursts of a whole stage; what comes after that throws nothing. */
export const MOST_THROWS = 6000;
const MOST_SITES = 600, SITE = 8, BEHIND = 3.2;
type Three = readonly [number, number, number];
/** Shares of white, blue (of what is painted, the rest is red) and black in flakes of paint: front, below the bumper, sides, rear, red parts. More than half of the shards are black all through: inner sides, grille, brackets. */
const FRONT: Three = [.76, .13, .04], LIP: Three = [.15, .72, .12], SIDE: Three = [.56, .28, .04], REAR: Three = [.07, .82, .08], RED: Three = [.02, .02, .10], ASH: Three = [0, 0, 1], shell = (p: Three): Three => [p[0], p[1], .55];
const SHELL = new Map([FRONT, LIP, SIDE, REAR, RED, ASH].map(p => [p, p === ASH ? ASH : shell(p)]));
/** Colours of lamp glass. */
const CLEAR: Three = [.57, .62, .585], ORANGE: Three = [.95, .30, .03], RUBY: Three = [.72, .03, .02];
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

export class Throws {
  /** one after the other as in the shader (struct Throw); when, how many bits, which survey (−1 = none) */
  readonly f = new Float32Array(MOST_THROWS * THROW); private u = new Uint32Array(this.f.buffer); readonly time = new Float64Array(MOST_THROWS); readonly bits = new Uint16Array(MOST_THROWS); readonly site = new Int16Array(MOST_THROWS); readonly kind = new Uint8Array(MOST_THROWS); length = 0; /** goes up when everything starts again */ life = 0;
  /** surveys: corner x y, axis x y, steps along and across, height, place on the stage */
  private sites = new Float64Array(MOST_SITES * SITE); private count = 0;
  private track: Track; private done = 0; private last: Burst | null = null; private rest = new Float64Array(11); private hint = NaN; private at = { s: 0, d: 0 }; private c = centrePoint(); private surface = surfacePoint(); private near: Solid[] = []; private slope = { x: 0, y: 0, z: 1 }; private ax = 1; private ay = 0;

  constructor(track: Track) { this.track = track; }
  clear() { this.life++; this.length = this.done = this.count = 0; this.last = null; this.rest.fill(0); }

  /** Whatever is new. When the car has been repaired everything starts again. */
  follow(state: DamageState) {
    const b = state.bursts; if (b.length < this.done || (this.done && b[this.done - 1] !== this.last)) this.clear();
    while (this.done < b.length) { this.last = b[this.done++]; this.burst(this.last, state); }
  }

  private burst(b: Burst, state: DamageState) {
    const T = this.track; T.project(b.x, b.y, this.hint, this.at); this.hint = this.at.s;
    // level direction along the body: forwards, or towards the nose for a car that stands
    const level = Math.hypot(b.nx, b.ny), speed = Math.hypot(b.vx, b.vy), wall = level > .3; let x = wall ? -b.ny / level : speed > 1 ? b.vx / speed : 1, y = wall ? b.nx / level : speed > 1 ? b.vy / speed : 0; if ((speed > 1 ? x * b.vx + y * b.vy : -b.side) < 0) { x = -x; y = -y; } this.ax = x; this.ay = y;
    if (b.kind === 'touch') this.touch(b, state);
    else if (b.kind === 'drag') this.some(KIND.spark, 3 + 75 * b.force * b.seed * b.seed, b, .12, 0, 0, .07);       // it jumps and scrapes by turns
    else if (b.kind === 'glass') this.glass(b);
    else if (b.kind === 'lens') this.lamp(b);
    else this.part(b);
  }

  private touch(b: Burst, state: DamageState) {
    // whoever only brushes past something loses hardly anything
    const hard = Math.max(0, b.force - .8), rub = clamp(b.slide - 1.5, 0, 14) * (.2 + .8 * Math.min(1, b.force / .15)), high = b.z - b.floor; let place = 0; for (let k = state.dents.length - 1; k >= 0; k--) { const d = state.dents[k]; if (b.t > d.t0 - .05 && b.t < d.t1 + .05) { place = d.y; break; } }
    const paint = place > 1.3 ? high < .34 ? LIP : FRONT : place < -.9 ? REAR : SIDE, wide = .10 + .02 * hard;
    this.some(KIND.paint, 6 * hard + .12 * rub, b, wide * 1.6, .16, .03, .03, paint); this.some(KIND.plastic, (high < .62 || place > 1.3 ? 16 : 5) * hard + .03 * rub, b, wide * 1.6, .12, .04, .03, SHELL.get(paint));
    // a hard blow shakes the dirt out of the wheel arches and off the nose
    if (hard > 1.2) { this.some(KIND.clod, 15 * hard, b, .75, .10, .5, .12, ASH, 1); if (b.made !== 'earth') this.some(KIND.clod, 12 * hard, b, wide * 1.6, .16, .05, .05); }
    // and the water off everything, when it is wet (bits.wgsl)
    this.some(KIND.drop, 16 * hard, b, wide * 1.8, .22, .05, .05);
    if (b.made === 'wood') { this.some(KIND.spark, Math.min(4 * hard - 8, 40), b, .24, .12, 0, .05); this.some(KIND.splinter, 20 * hard + .2 * rub, b, wide, .30, .02, .03); this.some(KIND.bark, 14 * hard + .3 * rub, b, wide, .34, .02, .05); if (hard > 1.5) this.shake(b, hard); }
    else if (b.made === 'stone') { this.some(KIND.spark, Math.min(14 * hard, 170) + .6 * rub, b, .22, .10, 0, .05); this.some(KIND.chip, 7 * hard + .22 * rub, b, wide, .10, .02, .03); }
    else if (b.made === 'metal') this.some(KIND.spark, Math.min(14 * hard, 170) + .5 * rub, b, .22, .10, 0, .05);
    else if (b.made === 'earth') this.some(KIND.clod, 16 * hard + .45 * rub, b, .30, .08, .1, .05);
  }
  /** Leaves come down from a tree that has been hit; posts and fences have none. */
  private shake(b: Burst, hard: number) {
    let tree: Solid | null = null; for (const q of this.track.solidsNear(b.x, b.y, .7, this.near)) if (q.type === 'tree') tree = q; if (!tree) return; const top = Math.min(tree.top - b.floor, 7); if (top < 3) return;
    this.some(KIND.leaf, 7 * hard, b, 1.9, top * .22, 0, 1.1, ASH, 0, tree.x, tree.y, b.floor + top * .7);
  }
  private glass(b: Burst) {
    const i = infoOf(b.part), wide = (b.part >= ID.rear ? i.hi[0] - i.lo[0] : i.hi[1] - i.lo[1]) * .46, high = (i.hi[2] - i.lo[2]) * .46;
    if (b.part === ID.windscreen && b.force < 1) this.add(KIND.shard, b.force > .4 ? 40 : 12, b, .06, .06, .02, .02, CLEAR); else if (b.force < .5) this.add(KIND.crumb, 16, b, wide, high, 0, .5); else this.add(KIND.crumb, Math.round(850 * wide * high * 4), b, wide, high, 0, .20);
  }
  private lamp(b: Burst) {
    const p = b.part, tail = p === ID.tailL || p === ID.tailR, corner = p === ID.cornerL || p === ID.cornerR, i = infoOf(p), wide = (i.hi[0] - i.lo[0]) * .5, high = (i.hi[2] - i.lo[2]) * .5;
    if (tail) { this.add(KIND.shard, 38, b, wide, high, .02, .02, RUBY); this.add(KIND.shard, 9, b, wide, high, .02, .02, ORANGE); } else this.add(KIND.shard, corner ? 26 : p === ID.fog ? 16 : 52, b, wide, high, .02, .02, corner ? ORANGE : CLEAR); this.add(KIND.plastic, 4, b, wide, high, .03, .02, ASH);
  }
  private part(b: Burst) {
    const p = b.part, i = infoOf(p), long = Math.max(i.hi[0] - i.lo[0], i.hi[1] - i.lo[1]) * .45, rubber = p >= ID.flapFL && p <= ID.flapRR, share = b.force < .5 ? .3 : 1, mirror = p === ID.mirrorL || p === ID.mirrorR;
    const paint = mirror || p === ID.spoiler ? RED : p === ID.bumperF || p === ID.scoop || p === ID.bonnet ? FRONT : p === ID.bumperR ? REAR : p === ID.pod || rubber ? ASH : SIDE; if (rubber) return;
    this.add(KIND.plastic, Math.round((6 + 5 * Math.sqrt(i.mass)) * share), b, long, .05, .04, .04, SHELL.get(paint)); this.add(KIND.paint, Math.round((5 + 4 * Math.sqrt(i.mass)) * share), b, long, .05, .04, .04, paint); if (mirror && share === 1) this.add(KIND.shard, 14, b, .07, .05, .02, .02, CLEAR);
  }

  /** So many bits on average: a long scrape has many small bursts, and what is too little for a throw waits for the next one. */
  private some(kind: number, n: number, b: Burst, sx: number, sy: number, sz: number, late: number, tint: Three = ASH, own = 0, x = b.x, y = b.y, z = b.z) { if (n <= 0) return; const all = this.rest[kind] + n, k = Math.floor(all); if (k < 3) { this.rest[kind] = all; return; } this.rest[kind] = all - k; this.add(kind, k, b, sx, sy, sz, late, tint, own, x, y, z); }
  private add(kind: number, n: number, b: Burst, sx: number, sy: number, sz: number, late: number, tint: Three = ASH, own = 0, x = b.x, y = b.y, z = b.z) {
    const k = this.length; if (k >= MOST_THROWS || n < 1) return; const f = this.f, u = this.u, o = k * THROW, T = this.track, at = this.at, h = T.sample(at.s, this.c).heading, g = T.normal(at.s, at.d, this.slope, .3);
    f[o] = x; f[o + 1] = y; f[o + 2] = z; f[o + 3] = b.force; f[o + 4] = b.vx; f[o + 5] = b.vy; f[o + 6] = b.vz; f[o + 7] = b.slide; f[o + 8] = b.nx; f[o + 9] = b.ny; f[o + 10] = b.nz; u[o + 11] = kind; f[o + 12] = this.ax; f[o + 13] = this.ay; f[o + 14] = 0; u[o + 15] = Math.imul(Math.floor(b.seed * 4294967295) ^ k, 0x9E3779B1) >>> 0;
    f[o + 16] = sx; f[o + 17] = sy; f[o + 18] = sz; f[o + 19] = late; f[o + 20] = tint[0]; f[o + 21] = tint[1]; f[o + 22] = tint[2]; f[o + 23] = own; f[o + 24] = b.floor - z; f[o + 25] = -g.x / g.z; f[o + 26] = -g.y / g.z; f[o + 27] = b.made === 'wood' || b.made === 'metal' ? 1 : 0; f[o + 28] = at.s; f[o + 29] = at.d; f[o + 30] = Math.sin(h); f[o + 31] = Math.cos(h);
    this.time[k] = b.t; this.bits[k] = Math.min(n, 1200); this.kind[k] = kind; this.site[k] = kind === KIND.spark ? -1 : this.place(b); this.length++;
  }

  /** The survey that shows the ground where these bits come down: the last one if they stay on it, else a new one along the way of the car. */
  private place(b: Burst): number {
    const S = this.sites, speed = Math.hypot(b.vx, b.vy), reach = clamp(speed * .8, 3, 13), n = this.count, o = (n - 1) * SITE;
    if (n) { const dx = b.x - S[o], dy = b.y - S[o + 1], u = dx * S[o + 2] + dy * S[o + 3], v = dx * S[o + 3] - dy * S[o + 2], wide = S[o + 5] * (LAND_V - 1); if (u > BEHIND - .7 && u + reach * .85 < S[o + 4] * (LAND_U - 1) && Math.abs(v - wide / 2) < 1.5 && (speed < 2 || (b.vx * S[o + 2] + b.vy * S[o + 3]) > .85 * speed)) return n - 1; }
    if (n >= MOST_SITES) return n - 1; const q = n * SITE, ux = speed > 2 ? b.vx / speed : this.ax, uy = speed > 2 ? b.vy / speed : this.ay, wide = 7 + .12 * speed; S[q] = b.x - ux * BEHIND - uy * wide / 2; S[q + 1] = b.y - uy * BEHIND + ux * wide / 2; S[q + 2] = ux; S[q + 3] = uy; S[q + 4] = (BEHIND + reach + 1.5) / (LAND_U - 1); S[q + 5] = wide / (LAND_V - 1); S[q + 6] = b.floor; S[q + 7] = this.at.s; this.count++; return n;
  }
  /** Height, place on the stage and softness of the ground, for the shader. */
  survey(site: number, out: Float32Array, at: number) {
    const S = this.sites, T = this.track, o = site * SITE, ux = S[o + 2], uy = S[o + 3], du = S[o + 4], dv = S[o + 5], z0 = S[o + 6], p = this.at; out[at] = S[o]; out[at + 1] = S[o + 1]; out[at + 2] = ux; out[at + 3] = uy; out[at + 4] = z0; out[at + 5] = 1 / du; out[at + 6] = 1 / dv; out[at + 7] = 0; let k = at + 8, row = S[o + 7];
    for (let j = 0; j < LAND_V; j++) { let hint = row; for (let i = 0; i < LAND_U; i++) { const x = S[o] + ux * i * du + uy * j * dv, y = S[o + 1] + uy * i * du - ux * j * dv; T.project(x, y, hint, p); hint = p.s; if (!i) row = p.s; out[k++] = T.height(p.s, p.d) - z0; out[k++] = p.s; out[k++] = p.d; out[k++] = T.surface(p.s, p.d, this.surface).soft; } }
  }
}
