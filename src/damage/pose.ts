/** How a part hangs that has come loose: turned about the place that still holds it, as far down as that or the road lets it, trembling in the wind. A function of the time, so the replay can run any way. */
import type { Floor } from './fall.ts';
import { displace } from './field.ts';
import { ID, type Dent, type Fate } from './types.ts';

/** What a loose part has around it at a moment, all in car space. v: speed of the car, m/s · up: 1 = the car stands on its wheels, −1 = on its roof · road: height of the ground below a place · bent: how far the metal has been pushed at a place · points: the outermost ones of the part, bent as they are */
export interface Around { v: number; up: number; road(x: number, y: number): number; bent(q: readonly number[]): ArrayLike<number>; points: readonly ArrayLike<number>[] }
/** Places of the whole car as they are after these dents. */
export const bend = (points: readonly number[][], dents: readonly Dent[]) => points.map(q => displace(dents, Infinity, q).map((x, k) => x + q[k]));
/** car: where the car is at the time t, car space → world. */
export function around(points: readonly ArrayLike<number>[], dents: readonly Dent[], t: number, v: number, car: ArrayLike<number>, floor: Floor): Around {
  const at = (x: number, y: number, k: number) => car[k] * x + car[4 + k] * y + car[12 + k]; let x = 0, y = 0; for (const q of points) { x += q[0] / points.length; y += q[1] / points.length; } floor.near(at(x, y, 0), at(x, y, 1));
  return { v, up: car[10], points, bent: q => displace(dents, t, q), road: (x, y) => (floor.height(at(x, y, 0), at(x, y, 1)) - at(x, y, 2)) / car[10] };
}

/** 0 … 1, always the same for the same two numbers. */
const chance = (i: number, k: number) => { let x = Math.imul(i ^ 0x2545f491, 0x9e3779b1) ^ Math.imul(k + 31, 0x85ebca6b); x = Math.imul(x ^ (x >>> 15), 0xc2b2ae35); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
/** Wanders between −1 and 1, with a new aim at every whole x. */
const wander = (x: number, k: number) => { const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10); return 2 * (chance(i, k) * (1 - u) + chance(i + 1, k) * u) - 1; };
/** Trembling in the wind: gusts, and in them swings of several lengths that never repeat. */
const tremble = (t: number, hz: number, k: number) => (.7 + .5 * wander(t * 1.7, k + 400)) * (.62 * wander(t * hz * 2, k) + .3 * wander(t * hz * 4.7, k + 800) + .14 * wander(t * hz * 10.3, k + 1200));
/** Let go at x = 0, T seconds later at its stop: it falls, jumps up again once or twice and lies. How far down it is, 0 … 1. */
function drop(x: number, T: number, bounce: number): number {
  if (x <= 0) return 0; if (x < T) return (x / T) ** 2; x -= T; for (let e = bounce; e > .04; e *= bounce) { const d = 2 * T * e; if (x < d) return 1 - 4 * e * e * (x / d) * (1 - x / d); x -= d; } return 1;
}
/** A loose end that scrapes over the road is thrown up by it again and again, mostly a little, and falls back: height, m; most: less than .05. */
function hop(t: number, most: number, k: number): number { const T = .21, i = Math.floor(t / T), h = most * chance(i, k) ** 2.5, d = Math.sqrt(8 * h / 9.81), u = t - i * T - (T - d) * chance(i, k + 50); return u > 0 && u < d ? 4 * h * (u / d) * (1 - u / d) : 0; }

/** Turn what m does by the vector (x, y, z) about the place p. */
function turn(m: Float64Array | number[], p: ArrayLike<number>, x: number, y: number, z: number) {
  const l = Math.sqrt(x * x + y * y + z * z); if (l < 1e-9) return; x /= l; y /= l; z /= l; const c = Math.cos(l), q = Math.sin(l), u = 1 - c, a = u * x * x + c, b = u * x * y - q * z, d = u * x * z + q * y, e = u * x * y + q * z, f = u * y * y + c, g = u * y * z - q * x, h = u * x * z - q * y, i = u * y * z + q * x, j = u * z * z + c;
  for (let k = 0; k < 16; k += 4) { const w = k === 12 ? 1 : 0, X = m[k] - w * p[0], Y = m[k + 1] - w * p[1], Z = m[k + 2] - w * p[2]; m[k] = a * X + b * Y + d * Z + w * p[0]; m[k + 1] = e * X + f * Y + g * Z + w * p[1]; m[k + 2] = h * X + i * Y + j * Z + w * p[2]; }
}

/** Matrix (car space to car space, column by column) of part `id` at the time t. Returns false while nothing is loose. */
export function hang(id: number, f: Fate, t: number, A: Around, m: Float64Array | number[]): boolean {
  const a = t - f.loose; for (let i = 0; i < 16; i++) m[i] = i % 5 ? 0 : 1; if (!(a >= 0)) return false;
  const s = f.side || 1, wind = Math.min(1.3, (A.v / 28) ** 2), key = id * 7, shake = (hz: number, by: number, n = 0) => wind * by * tremble(t, hz, key + n), at = (x: number, y: number, z: number) => { const d = A.bent([x, y, z]); return [x + d[0], y + d[1], z + d[2]]; };
  switch (id) {
    // it hangs on the other wing: the loose end falls until it meets the road or what still holds stops it, and the tyre behind it keeps it outside
    case ID.bumperF: case ID.bumperR: {
      const e = id === ID.bumperF ? 1 : -1, k = drop(a, .19, .34), p = at(-s * .80, e * 1.66, .49), tip = -.05 * e, gap = .004 + hop(t, .045 * Math.min(1, wind), key); let low = .13 + .10 * f.force, out = .03;
      for (const q of A.points) { const d = (q[0] - p[0]) * s; if (d < .5) continue; if (A.up > .3) low = Math.min(low, (q[2] + tip * (q[1] - p[1]) - A.road(q[0], q[1]) - gap) / d); if (Math.abs(q[0]) > .64 && q[2] < .72) out = Math.max(out, (1.585 - e * q[1]) / d); }
      turn(m, p, tip * k, s * Math.max(low, -.05) * k * Math.max(0, A.up), e * s * (Math.min(out, .3) * k + shake(4.3, .006))); break;
    }
    case ID.skirtL: case ID.skirtR: {
      const e = id === ID.skirtL ? -1 : 1, k = drop(a, .18, .3), p = at(e * .80, -s * .82, .26), gap = .004 + hop(t, .04 * Math.min(1, wind), key); let low = .12 + .08 * f.force; if (A.up > .3) for (const q of A.points) { const d = (q[1] - p[1]) * s; if (d > .5) low = Math.min(low, (q[2] - A.road(q[0], q[1]) - gap) / d); }
      turn(m, p, -s * Math.max(low, -.04) * k * Math.max(0, A.up), 0, -e * s * (.045 * k + shake(5.1, .005))); break;
    }
    // without its lock it springs up, falls back on it and rattles there; the wind keeps it a hand's width open, no more
    case ID.bonnet: {
      const low = .032 + .014 * f.force, top = low + .045 + .035 * f.force, up = Math.sqrt(top / 6.4), rest = low + .042 * Math.min(1, wind), open = a < up ? top * (1 - (1 - a / up) ** 2) : top + (rest - top) * drop(a - up, Math.sqrt((top - low) / 6.4), .32), skew = s * (.005 + .008 * f.force) * Math.min(1, a / .1) + shake(3.7, .005, 1);
      turn(m, at(0, .80, .855), open + shake(4.6, .010) + wind * .010 * Math.max(0, wander(t * 2.3, key + 2)), skew, 0); m[14] += .65 * Math.abs(skew); break;
    }
    // one bracket is broken: that end slips over the edge of the bumper and hangs there, the lamps look at the road
    case ID.pod: { const k = a <= 0 ? 0 : 1 - Math.exp(-6 * a) * Math.cos(14.5 * a); turn(m, at(-s * .34, 1.97, .545), -.34 * k + shake(6.5, .028), s * .12 * k + shake(5.2, .012, 1), s * (.15 + .08 * f.seed) * k + shake(4.1, .012, 2)); m[14] += .012 * k; break; }
    // folded back against the window, and it droops
    case ID.mirrorL: case ID.mirrorR: { const e = id === ID.mirrorL ? -1 : 1, k = drop(a, .13, .32), p = at(e * .765, .55, .97); turn(m, p, 0, 0, -e * ((.85 + .45 * f.seed) * k + shake(7.3, .05))); turn(m, p, (.20 + .25 * f.force) * k + shake(5.9, .045, 1), 0, 0); m[12] += e * .025 * k; break; }
    // one foot is torn off
    case ID.spoiler: { const k = drop(a, .09, .3); turn(m, at(-s * .18, -1.29, 1.44), -(.02 + .03 * wind) * k + shake(9.2, .016), s * .034 * k + shake(8.1, .010, 1), -s * .085 * k + shake(5.3, .008, 2)); break; }
    case ID.scoop: { const k = drop(a, .08, .35); turn(m, at(0, -.285, 1.472), (.05 + .04 * f.force + .11 * Math.min(1, wind)) * k + shake(9.7, .035), s * .03 * k + shake(6.7, .012, 1), 0); m[14] += .005 * k; break; }
    default: return false;
  }
  return true;
}
