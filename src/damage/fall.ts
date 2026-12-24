/** The way of a part that has come off the car: it leaves low and fast, turns once or twice, scrapes over the ground and comes to lie on its broad side. Worked out while the time goes on and kept, so that a replay can go back. */
import { ID, type Fate } from './types.ts';
import { infoOf } from './parts.ts';
import type { Solid, Track } from '../world/track.ts';

/** Steps per second, steps per stored picture; so many seconds after it was thrown everything lies. */
const HZ = 240, PER = 4, DT = 1 / HZ, G = 9.81, LONGEST = 9;
type V = number[];
const len = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z), clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

/** What a part is like. mid: middle of its mass seen from the middle of its box, far: how far the mass lies from there along the three axes (both measured in the mesh, m) · area: what the wind finds across the axes, m² · broad: axis across its broad side, face: which way that axis points when it lies well (0 = both) · bounce, rub: on tarmac · tip: how much the road trips it up, 1 = it rolls like a ball, 0 = it only slides */
interface Make { mid: V; far: V; area: V; broad: 0 | 1 | 2; face: number; bounce: number; rub: number; tip: number }
const mirror = (e: number): Make => ({ mid: [.018 * e, 0, 0], far: [.055, .023, .034], area: [.008, .018, .015], broad: 1, face: 0, bounce: .22, rub: .46, tip: .35 }), skirt = (e: number): Make => ({ mid: [.006 * e, 0, 0], far: [.012, .464, .023], area: [.10, .003, .06], broad: 0, face: 0, bounce: .15, rub: .50, tip: .15 }), flap: Make = { mid: [0, 0, 0], far: [.066, .012, .064], area: [.002, .05, .002], broad: 1, face: 0, bounce: .15, rub: .70, tip: .5 };
const MAKE: Record<number, Make> = {
  [ID.bumperF]: { mid: [0, .109, -.006], far: [.566, .093, .106], area: [.08, .45, .25], broad: 1, face: -1, bounce: .10, rub: .50, tip: .6 }, [ID.bumperR]: { mid: [0, -.068, .020], far: [.566, .058, .089], area: [.05, .42, .15], broad: 1, face: 1, bounce: .10, rub: .50, tip: .6 },
  [ID.bonnet]: { mid: [0, .017, .013], far: [.379, .311, .046], area: [.10, .15, 1.45], broad: 2, face: 0, bounce: .08, rub: .46, tip: .7 }, [ID.pod]: { mid: [0, .014, -.010], far: [.224, .024, .056], area: [.02, .11, .05], broad: 1, face: 0, bounce: .10, rub: .52, tip: .5 },
  [ID.spoiler]: { mid: [0, -.017, .015], far: [.360, .074, .022], area: [.03, .07, .33], broad: 2, face: 0, bounce: .14, rub: .48, tip: .55 }, [ID.scoop]: { mid: [0, .040, 0], far: [.088, .083, .017], area: [.012, .015, .09], broad: 2, face: 0, bounce: .18, rub: .46, tip: .45 },
  [ID.mirrorL]: mirror(-1), [ID.mirrorR]: mirror(1), [ID.skirtL]: skirt(-1), [ID.skirtR]: skirt(1), [ID.flapFL]: flap, [ID.flapFR]: flap, [ID.flapRL]: flap, [ID.flapRR]: flap,
};
/** Middle of the mass of a part on the whole car. */
export const middleOf = (id: number): V => { const i = infoOf(id); return [0, 1, 2].map(k => (i.lo[k] + i.hi[k]) / 2 + MAKE[id].mid[k]); };

/** Directions in which the farthest points of a part are looked for: all round, and closer together about its three axes, because sheet metal is nearly flat there and one of many places is the lowest. */
const ROUND: V[] = []; for (let i = 0; i < 16; i++) { const a = (i + .5) / 8 * Math.PI, x = Math.cos(a), y = Math.sin(a); ROUND.push([x, y, 0], [x, y, .55], [x, y, -.55]); } for (let k = 0; k < 3; k++) for (const e of [-1, 1]) { const put = (b: number, c: number) => { const o = [0, 0, 0]; o[k] = e; o[(k + 1) % 3] = b; o[(k + 2) % 3] = c; ROUND.push(o); }; put(0, 0); for (const r of [.03, .08, .16, .30]) for (let i = 0; i < 8; i++) put(r * Math.cos((i + r * 9) * Math.PI / 4), r * Math.sin((i + r * 9) * Math.PI / 4)); }
/** On which of its points (three numbers each) can a part come to lie? Returns their numbers. On uneven ground a big sheet touches with its middle too: so the lowest and the highest place of every hand's breadth count as well. */
export function outermost(id: number, xyz: ArrayLike<number>): number[] {
  const who = ROUND.map(e => { let best = -Infinity, w = -1; for (let o = 0; o < xyz.length; o += 3) { const d = xyz[o] * e[0] + xyz[o + 1] * e[1] + xyz[o + 2] * e[2]; if (d > best) { best = d; w = o / 3; } } return w; }), t = MAKE[id].broad, a = (t + 1) % 3, b = (t + 2) % 3, most = new Map<string, number>();
  for (let o = 0; o < xyz.length; o += 3) for (const e of [-1, 1]) { const k = `${Math.round(xyz[o + a] / .28)} ${Math.round(xyz[o + b] / .28)} ${e}`, w = most.get(k); if (w === undefined || xyz[o + t] * e > xyz[w * 3 + t] * e) most.set(k, o / 3); } return [...new Set([...who, ...most.values()])].filter(i => i >= 0);
}

/** Some vertices of every hand's breadth of a part (three numbers each): enough to know its shape, however it gets bent. Returns their numbers. */
export function spread(xyz: ArrayLike<number>): number[] {
  const most = new Map<string, number[]>(); for (let o = 0; o < xyz.length; o += 3) { const k = `${Math.round(xyz[o] / .07)} ${Math.round(xyz[o + 1] / .07)} ${Math.round(xyz[o + 2] / .07)}`, w = most.get(k); if (!w) { most.set(k, [o, o, o, o, o, o]); continue; } for (let j = 0; j < 3; j++) { if (xyz[o + j] < xyz[w[j] + j]) w[j] = o; if (xyz[o + j] > xyz[w[3 + j] + j]) w[3 + j] = o; } } return [...new Set([...most.values()].flat())].map(o => o / 3).sort((a, b) => a - b);
}

/** Directions all round, and which of them are next to each other. */
const SPHERE: V[] = []; for (let i = 0; i < 200; i++) { const z = 1 - (i + .5) / 100, r = Math.sqrt(1 - z * z), a = i * 2.39996; SPHERE.push([r * Math.cos(a), r * Math.sin(a), z]); }
const BESIDE = SPHERE.map((a, i) => SPHERE.map((_, j) => j).filter(j => j !== i && a[0] * SPHERE[j][0] + a[1] * SPHERE[j][1] + a[2] * SPHERE[j][2] > .9));
/** Which side of a part can be down when it lies (directions seen from the part). points: the outermost ones, seen from the middle of the mass. The broad side, the better the lower; an edge only when the part has been bent round so far that it lies much lower there: nobody believes one that stands as it sat on the car. */
function beds(make: Make, points: readonly V[]): V[] {
  const high = SPHERE.map(n => { let most = 0; for (const p of points) most = Math.max(most, p[0] * n[0] + p[1] * n[1] + p[2] * n[2]); return most; }), lows = high.map((_, i) => i).filter(i => BESIDE[i].every(j => high[j] >= high[i])), broad = (i: number) => { const a = SPHERE[i][make.broad]; return (make.face ? -make.face * a : Math.abs(a)) > .5; }, best = Math.min(...lows.filter(broad).map(i => high[i]));
  return lows.filter(i => high[i] < (broad(i) ? Math.max(1.7 * best, best + .06) : .8 * best)).map(i => SPHERE[i]);
}

/** What a part can fall on. */
export interface Floor { /** the next places lie around this one */ near(x: number, y: number): void; height(x: number, y: number): number; /** the same without the help of near() */ exact(x: number, y: number): number; /** 0 = tarmac … 1 = moss and earth */ soft: number; /** trunks and stones that it can run into */ solids: readonly Solid[] }
/** The stage. Where a place lies along the road is worked out once and taken as straight for a metre around it: that is far cheaper than asking for every point. */
export class StageFloor implements Floor {
  soft = 0; solids: Solid[] = []; readonly track: Track; private x = Infinity; private y = 0; private s = NaN; private d = 0; private sx = 0; private sy = 0; private dx = 0; private dy = 0;
  constructor(track: Track) { this.track = track; }
  near(x: number, y: number) {
    const X = x - this.x, Y = y - this.y, T = this.track, e = .3; if (X * X + Y * Y < .16) return; const o = T.project(x, y, this.s), a = T.project(x + e, y, o.s), b = T.project(x, y + e, o.s); this.x = x; this.y = y; this.s = o.s; this.d = o.d; this.sx = (a.s - o.s) / e; this.sy = (b.s - o.s) / e; this.dx = (a.d - o.d) / e; this.dy = (b.d - o.d) / e;
    this.soft = T.surface(o.s, o.d).soft; this.solids = T.solidsNear(x, y, 1.8).filter(q => q.kind === 'fixed');
  }
  exact(x: number, y: number) { const o = this.track.project(x, y, this.s); return this.track.height(o.s, o.d); }
  height(x: number, y: number) { x -= this.x; y -= this.y; return this.track.height(this.s + this.sx * x + this.sy * y, this.d + this.dx * x + this.dy * y); }
}

/** Speed that the part gets on top of that of the car, seen from the car (right, ahead, up; m/s), and its turning (rad/s, right-handed about the same axes). side: −1 left … 1 right, the end that was hit; e: 0 … 1, how hard; v: how fast the car goes on; a, b, c: chance, −1 … 1. */
function kick(id: number, side: number, e: number, v: number, a: number, b: number, c: number): [V, V] {
  const out = id === ID.mirrorL || id === ID.skirtL || id === ID.flapFL || id === ID.flapRL ? -1 : 1, fast = clamp(v, 0, 30);
  switch (id) {
    // the end that was hit stays behind and the other one swings round it: so the bumper is out of the way before the car comes
    case ID.bumperF: return [[side * (1.0 + 1.0 * e + .13 * fast) + .3 * a, 1.0 + .8 * e + .07 * fast, .5 + .5 * e + .2 * b], [-1.6 - 1.8 * e + 1.2 * b, side * (.9 + .8 * e + .4 * c), -side * (.9 + .7 * e + .15 * fast)]];
    case ID.bumperR: return [[side * (.5 + .7 * e) + .3 * a, -.8 - .9 * e, .4 + .4 * e + .2 * b], [1.8 + 1.6 * e + b, side * (1 + .5 * c), side * (.8 + .8 * e)]];
    case ID.bonnet: { const to = Math.abs(a) > .25 ? Math.sign(a) : side; return [[to * (1.5 + .5 * e), .5 + .3 * b, 2.6 + .7 * e + .04 * fast], [2.7 + .7 * c, to * (.9 + .4 * b), .5 * c]]; }
    case ID.pod: return [[side * (1.4 + .8 * e + .13 * fast) + .4 * a, 1.0 + .6 * e + .06 * fast, .7 + .6 * e], [-2.4 + 1.6 * b, side * (2 + c), -side * (2 + 1.5 * a)]];
    case ID.spoiler: return [[.6 * a, -1.5 - .5 * e, 1.6 + .5 * b], [3.4 + 1.2 * c, 1.1 * a, .8 * b]];
    case ID.scoop: return [[.7 * a, -.9, 1.3 + .3 * b], [6 + 2 * c, 2 * a, 1.5 * b]];
    case ID.skirtL: case ID.skirtR: return [[out * (.9 + .5 * e), .25 * a, .15 + .3 * e], [.5 * b, out * (1.6 + .6 * c), .5 * a]];
    case ID.mirrorL: case ID.mirrorR: return [[out * (.9 + .7 * e), -(.6 + .16 * fast) + .5 * a, .5 + .5 * e], [4 * a, 5 * b, out * (6 + 3 * c)]];
    default: return [[out * .5, -.4 - .08 * fast + .3 * a, .3 + .4 * e], [4 * a, 2 * b, 3 * c]];
  }
}

/** The car without its bumpers as the parts meet it, seen from the side: place along it and height of its upper edge. What lies lower than FLOOR goes under it. */
const HULL = [[1.90, .68], [1.80, .74], [.80, .88], [.18, 1.45], [-.5, 1.48], [-1.3, 1.45], [-1.6, 1.12], [-1.76, .92]], NOSE = 1.90, TAIL = -1.76, FLOOR = .14, N = [0, 0, 0];
/** How deep a place (car space) lies in the car, with the nearest way out in N; negative: outside. The nose pushes aside like a plough. */
function inside(x: number, y: number, z: number): number {
  const a = Math.abs(x), e = x < 0 ? -1 : 1, corner = clamp(a - .47, 0, .42), ahead = (y > 0 ? NOSE - y : y - TAIL) - .42 + Math.sqrt(.1764 - corner * corner), flank = (z < .86 ? .88 : .80 - (z - .86) * .24) - a; if (z < FLOOR || ahead <= 0 || flank <= 0) return -1;
  let i = 0; while (i < HULL.length - 2 && y < HULL[i + 1][0]) i++; const [a0, h0] = HULL[i], [a1, h1] = HULL[i + 1], slope = (h1 - h0) / (a0 - a1), m = 1 / len(1, slope), over = (h0 + slope * (a0 - y) - z) * m; if (over <= 0) return -1;
  if (over < ahead && over < flank) { const l = 1 / len(.25 * x, slope, 1); N[0] = .25 * x * l; N[1] = slope * l; N[2] = l; return over; } if (ahead < flank) { const w = .25 * e + .7 * x, l = 1 / len(1, w); N[0] = w * l; N[1] = (y > 0 ? 1 : -1) * l; N[2] = 0; return ahead; } N[0] = e; N[1] = N[2] = 0; return flank;
}

/** Where the car was, `t` seconds after the loss. */
interface Way { t: number; x: number; y: number; z: number; yaw: number }
const wayOf = (t: number, M: ArrayLike<number>): Way => ({ t, x: M[12], y: M[13], z: M[14], yaw: Math.atan2(M[4], M[5]) }), turned = (a: number, b: number) => { const d = (b - a) % (2 * Math.PI); return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d; };
/** One contact in Fall.hits: place, normal, speed of the surface, speed wanted along the normal, friction, impulse along the normal, impulse of the friction, mass that the point sets against the first, effect on the turning, gap, what it is (1 = ground), place where the friction attacks, mass there. */
const HIT = 25;

export class Fall {
  done = false; /** the way of the car as far as it is known */ readonly ways: Way[];
  /** outermost points seen from the middle of the mass; the same, turned as the part is */ private B = new Float64Array(0); private W = this.B; private n = 0; /** steps until the point can reach the ground */ private wait = new Int16Array(0); /** the point has been outside of the car since the loss */ private free = new Uint8Array(0);
  /** place of the middle, turn, speed, turning; rows of the turn and inverse inertia in the world */ private c: Float64Array; private q: Float64Array; private v: Float64Array; private w: Float64Array; private R = new Float64Array(9); private J = new Float64Array(9); private inv: V; private wind: V; private make: Make; private shape: readonly ArrayLike<number>[]; /** sides that can be down when it lies, seen from the part; how near it has come to one of them, for how long it has not come nearer */ private beds: V[]; private near1 = -2; private vain = 0; private reach = 0; /** the farthest that a point is from each of its three axes */ private arm = [0, 0, 0]; /** square of the distance in which one contact stands for all */ private close: number; private c0: V; private floor: Floor; private slope = [0, 0, 1];
  /** speed and turning of the car right after the blow, where it is now */ private go: V; private rate: number; private there = [0, 0, 0, 0, 0, 0, 0, 0]; private leg = 0; private hits = new Float64Array(48 * HIT); private used = 0; private step = 0; private from = 0; private still = 0; private met = -1; private toss: number; /** it leaves in front of the car, where the air goes along with it for a while */ private ahead: boolean; /** what the car has run into right behind the part, and the way back from there */ private wall: { of: Solid; x: number; y: number } | null = null; /** the bonnet still hangs on its hinges: angle, speed of the angle */ private hinge: { a: number; w: number } | null = null;
  /** seven numbers per picture: middle, turn. A run begins with the loss and whenever the car has run into the part again */ private f: V = []; private count = 0; private runs = [{ age: 0, first: 0 }]; private seen = 0;

  /** shape: points all over the part in car space, bent as they were; middle: that of its mass; pose: how it hung on the car at that moment (16 numbers, car space); ways: what another Fall of the same part has learned about the car. */
  constructor(id: number, fate: Fate, shape: readonly ArrayLike<number>[], middle: V, pose: ArrayLike<number>, floor: Floor, ways?: Way[]) {
    const o = fate.off!, M = o.car, make = this.make = MAKE[id], mass = infoOf(id).mass, put = (m: ArrayLike<number>, p: ArrayLike<number>, w: number) => [0, 1, 2].map(k => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + w * m[12 + k]), c = this.c = Float64Array.from(put(M, put(pose, middle, 1), 1)); this.floor = floor; this.c0 = middle; floor.near(c[0], c[1]);
    // `hit` is what the obstacle has taken in the whole blow, the speed is that of the last moment: only what is left can still be taken
    const into = -(o.vx * o.kx + o.vy * o.ky + o.vz * o.kz), taken = o.hit > 0 && into > 0 ? Math.min(.85 * o.hit, into + Math.min(1, .1 * into + .3)) : 0, after = [o.vx + o.kx * taken, o.vy + o.ky * taken, o.vz + Math.max(0, o.kz * taken) * .4], ahead = after[0] * M[4] + after[1] * M[5];
    const chance = fate.seed + fate.gone * 1.618, r = (k: number) => 2 * ((chance * k) % 1) - 1, way = fate.side || 1, [dv, turn] = kick(id, id === ID.pod ? -way : way /* not where the bumper goes */, clamp(o.hit / 12, 0, 1), ahead, r(17.31), r(41.7), r(83.9)), add = put(M, dv, 0), spin = put(M, turn, 0), who = new Set(outermost(id, shape.flatMap(p => [p[0], p[1], p[2]])));
    // between the car and what it has run into there is no room: the part comes back with the car and drops at the foot of the tree. The points that lie against the tree count as well
    const flat = len(o.kx, o.ky), kx = o.kx / flat, ky = o.ky / flat; if (o.hit > 0 && flat > .5 && after[0] * kx + after[1] * ky > -1.5) { const reach = Math.max(...shape.map(p => len(p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]))); let best = Infinity; for (const q of floor.solids) { const X = q.x - c[0], Y = q.y - c[1], a = -X * kx - Y * ky, b = Math.abs(X * ky - Y * kx); if (a > -.3 && b < reach + q.r && a + b < best) { best = a + b; this.wall = { of: q, x: kx, y: ky }; } } }
    if (this.wall) {
      const a = add[0] * kx + add[1] * ky, b = add[1] * kx - add[0] * ky, { of: q } = this.wall, first = new Map<string, [number, number]>(); add[0] = Math.max(.25, a) * kx - .4 * b * ky; add[1] = Math.max(.25, a) * ky + .4 * b * kx; spin[2] *= .3;
      shape.forEach((p, i) => { const P = put(M, put(pose, p, 1), 1), X = P[0] - q.x, Y = P[1] - q.y, side = X * ky - Y * kx, d = X * kx + Y * ky, k = `${Math.round(side / .05)} ${Math.round(P[2] / .15)}`, was = first.get(k); if (Math.abs(side) < q.r + .1 && (!was || d < was[0])) first.set(k, [d, i]); }); for (const [, i] of first.values()) who.add(i);
    }
    this.shape = shape; const points = [...who].map(i => [0, 1, 2].map(k => shape[i][k] - middle[k])); this.add([[0, 0, 0], ...points]); this.beds = beds(make, points); const size = [0, 1, 2].map(k => Math.max(...points.map(p => p[k])) - Math.min(...points.map(p => p[k]))).sort((a, b) => a - b); this.close = Math.min(.2 * this.reach, .5 * size[1]) ** 2;
    const X = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(e => put(M, put(pose, e, 0), 0)), [x, y, z] = make.far; this.q = quaternion([X[0][0], X[1][0], X[2][0], X[0][1], X[1][1], X[2][1], X[0][2], X[1][2], X[2][2]]); this.inv = [1 / (y * y + z * z), 1 / (x * x + z * z), 1 / (x * x + y * y)]; this.wind = make.area.map(s => .6 * 1.15 * s / mass);
    this.v = Float64Array.from(after, (x, k) => x + add[k]); this.w = Float64Array.from(spin); this.go = after; this.rate = -o.wz * .7; this.toss = r(29.3) < 0 ? -1 : 1; this.ahead = id === ID.bumperF || id === ID.pod;
    if (id === ID.bonnet && o.hit === 0 && ahead > 9) this.hinge = { a: Math.asin(clamp(pose[6], 0, 1)), w: .5 };
    this.ways = ways ?? [wayOf(0, M)]; this.frame(); this.keep();
  }

  /** More points that can touch something, seen from the middle of the mass. The first of all is the middle itself, which nothing may pass through. */
  private add(points: readonly V[]) {
    const n = this.n + points.length, B = new Float64Array(n * 3), free = new Uint8Array(n); B.set(this.B); free.set(this.free); points.forEach((p, i) => { B.set(p, (this.n + i) * 3); this.reach = Math.max(this.reach, len(p[0], p[1], p[2])); for (let k = 0; k < 3; k++) this.arm[k] = Math.max(this.arm[k], len(p[(k + 1) % 3], p[(k + 2) % 3])); }); this.B = B; this.W = new Float64Array(n * 3); this.wait = new Int16Array(n); this.free = free; this.n = n;
  }

  // ---------------------------------------------------------------- forces
  /** What depends on the turn. */
  private frame() {
    const [x, y, z, w] = this.q, R = this.R, J = this.J, [a, b, c] = this.inv; R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y); R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x); R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
    for (let i = 0; i < 3; i++) for (let j = i; j < 3; j++) J[i * 3 + j] = J[j * 3 + i] = R[i * 3] * a * R[j * 3] + R[i * 3 + 1] * b * R[j * 3 + 1] + R[i * 3 + 2] * c * R[j * 3 + 2];
  }
  private spin(x: number, y: number, z: number) { const h = DT / 2, q = this.q, [a, b, c, s] = q; q[0] += h * (x * s + y * c - z * b); q[1] += h * (y * s + z * a - x * c); q[2] += h * (z * s + x * b - y * a); q[3] -= h * (x * a + y * b + z * c); const l = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); for (let i = 0; i < 4; i++) q[i] *= l; }
  /** The wind presses on every side by its size. On a sheet it attacks in front of the middle: that is why a bonnet tumbles and does not sail. */
  private air(age: number) {
    const { v, w, R, J, wind } = this, lee = this.ahead ? Math.min(1, (age - this.from) * 2.5) : 1, speed = len(v[0], v[1], v[2]) * lee, t = this.make.broad; if (speed > .3) {
      let f = 0, u = 0; for (let k = 0; k < 3; k++) { const x = R[k], y = R[3 + k], z = R[6 + k], along = v[0] * x + v[1] * y + v[2] * z, d = along * Math.min(wind[k] * speed * DT, .5); v[0] -= x * d; v[1] -= y * d; v[2] -= z * d; if (k === t) { f = -d; u = along; } }
      const x = R[t], y = R[3 + t], z = R[6 + t], arm = .4 * this.make.far[t ? 0 : 1] / speed, px = (v[0] - x * u) * arm, py = (v[1] - y * u) * arm, pz = (v[2] - z * u) * arm, a = (py * z - pz * y) * f, b = (pz * x - px * z) * f, c = (px * y - py * x) * f; w[0] += J[0] * a + J[1] * b + J[2] * c; w[1] += J[3] * a + J[4] * b + J[5] * c; w[2] += J[6] * a + J[7] * b + J[8] * c;
    }
    const slow = Math.exp(-(.15 + 1.6 * Math.max(wind[0], wind[1], wind[2]) * (speed + .3 * len(w[0], w[1], w[2]))) * DT); for (let i = 0; i < 3; i++) w[i] *= slow; v[2] -= G * DT;
    // nothing turns evenly about any axis but its own: it staggers
    const I = this.inv, a = R[0] * w[0] + R[3] * w[1] + R[6] * w[2], b = R[1] * w[0] + R[4] * w[1] + R[7] * w[2], c = R[2] * w[0] + R[5] * w[1] + R[8] * w[2], da = I[0] * b * c * (1 / I[1] - 1 / I[2]) * DT, db = I[1] * c * a * (1 / I[2] - 1 / I[0]) * DT, dc = I[2] * a * b * (1 / I[0] - 1 / I[1]) * DT, m = Math.min(1, .2 / (len(da, db, dc) + 1e-9)); for (let i = 0; i < 3; i++) w[i] += (R[i * 3] * da + R[i * 3 + 1] * db + R[i * 3 + 2] * dc) * m;
  }

  // ---------------------------------------------------------------- contacts
  /** Point i lies `gap` in front of a surface (negative: behind it) with the normal x, y, z that moves with a, b, c. */
  private meet(i: number, gap: number, x: number, y: number, z: number, a: number, b: number, c: number, bounce: number, rub: number, ground: number) {
    const K = this.hits, W = this.W, J = this.J, { v, w } = this, p = i * 3; let rx = W[p], ry = W[p + 1], rz = W[p + 2], o = 0;
    // of points close together only the deepest counts
    for (; o < this.used; o += HIT) if (K[o + 20] === ground && (K[o] - rx) ** 2 + (K[o + 1] - ry) ** 2 + (K[o + 2] - rz) ** 2 < this.close) { if (gap >= K[o + 19]) return; break; } if (o + HIT > K.length) return; if (o === this.used) this.used = o + HIT;
    const tx = ry * z - rz * y, ty = rz * x - rx * z, tz = rx * y - ry * x, ax = J[0] * tx + J[1] * ty + J[2] * tz, ay = J[3] * tx + J[4] * ty + J[5] * tz, az = J[6] * tx + J[7] * ty + J[8] * tz, s = (v[0] + w[1] * rz - w[2] * ry - a) * x + (v[1] + w[2] * rx - w[0] * rz - b) * y + (v[2] + w[0] * ry - w[1] * rx - c) * z;
    K[o] = rx; K[o + 1] = ry; K[o + 2] = rz; K[o + 3] = x; K[o + 4] = y; K[o + 5] = z; K[o + 6] = a; K[o + 7] = b; K[o + 8] = c; K[o + 9] = s < -1 ? -s * bounce : gap > 0 ? -gap / DT : 0; K[o + 10] = rub; K[o + 11] = K[o + 12] = K[o + 13] = K[o + 14] = 0; K[o + 15] = 1 / (1 + tx * ax + ty * ay + tz * az); K[o + 16] = ax; K[o + 17] = ay; K[o + 18] = az; K[o + 19] = gap; K[o + 20] = ground;
    // friction attacks a little higher than the point itself: sheet metal scrapes along more than it rolls
    const h = (rx * x + ry * y + rz * z) * (1 - this.make.tip); rx -= x * h; ry -= y * h; rz -= z * h; K[o + 21] = rx; K[o + 22] = ry; K[o + 23] = rz; const d = v[0] + w[1] * rz - w[2] * ry - a, e = v[1] + w[2] * rx - w[0] * rz - b, f = v[2] + w[0] * ry - w[1] * rx - c, g = d * x + e * y + f * z, l = 1 / (len(d - x * g, e - y * g, f - z * g) + 1e-9), X = (ry * (f - z * g) - rz * (e - y * g)) * l, Y = (rz * (d - x * g) - rx * (f - z * g)) * l, Z = (rx * (e - y * g) - ry * (d - x * g)) * l; K[o + 24] = 1 / (1 + X * (J[0] * X + J[1] * Y + J[2] * Z) + Y * (J[3] * X + J[4] * Y + J[5] * Z) + Z * (J[6] * X + J[7] * Y + J[8] * Z));
  }
  /** Impulses that keep all touching points out of what they touch, and the friction there. */
  private solve() {
    const K = this.hits, J = this.J, end = this.used, V = this.v, U = this.w; let vx = V[0], vy = V[1], vz = V[2], wx = U[0], wy = U[1], wz = U[2]; for (let turn = 0; turn < 5; turn++) for (let o = 0; o < end; o += HIT) {
      let x = K[o], y = K[o + 1], z = K[o + 2]; const nx = K[o + 3], ny = K[o + 4], nz = K[o + 5], sx = K[o + 6], sy = K[o + 7], sz = K[o + 8], was = K[o + 11], now = Math.max(0, was + (K[o + 9] - (vx + wy * z - wz * y - sx) * nx - (vy + wz * x - wx * z - sy) * ny - (vz + wx * y - wy * x - sz) * nz) * K[o + 15]), d = now - was; K[o + 11] = now; vx += nx * d; vy += ny * d; vz += nz * d; wx += K[o + 16] * d; wy += K[o + 17] * d; wz += K[o + 18] * d;
      x = K[o + 21]; y = K[o + 22]; z = K[o + 23]; const a = vx + wy * z - wz * y - sx, b = vy + wz * x - wx * z - sy, c = vz + wx * y - wy * x - sz, s = a * nx + b * ny + c * nz, k = K[o + 24], px = K[o + 12], py = K[o + 13], pz = K[o + 14]; let fx = px - (a - nx * s) * k, fy = py - (b - ny * s) * k, fz = pz - (c - nz * s) * k; const f = Math.sqrt(fx * fx + fy * fy + fz * fz), most = K[o + 10] * now; if (f > most) { const g = most / f; fx *= g; fy *= g; fz *= g; } K[o + 12] = fx; K[o + 13] = fy; K[o + 14] = fz;
      fx -= px; fy -= py; fz -= pz; vx += fx; vy += fy; vz += fz; const X = y * fz - z * fy, Y = z * fx - x * fz, Z = x * fy - y * fx; wx += J[0] * X + J[1] * Y + J[2] * Z; wy += J[3] * X + J[4] * Y + J[5] * Z; wz += J[6] * X + J[7] * Y + J[8] * Z;
    } V[0] = vx; V[1] = vy; V[2] = vz; U[0] = wx; U[1] = wy; U[2] = wz;
  }
  /** Take out what has sunk in, without giving it speed. */
  private lift() {
    const K = this.hits, c = this.c; for (let o = 0; o < this.used; o += HIT) { const deep = -K[o + 19] - .002; if (deep <= 0) continue; const j = Math.min(deep * .22, .012) * K[o + 15], h = j / DT; c[0] += K[o + 3] * j; c[1] += K[o + 4] * j; c[2] += K[o + 5] * j; this.spin(K[o + 16] * h, K[o + 17] * h, K[o + 18] * h); }
  }

  /** Where the car is at this age, how fast it goes and turns: into `there`. false = far away or unknown. */
  private car(age: number): boolean {
    const L = this.ways, o = this.there; while (this.leg < L.length - 1 && L[this.leg + 1].t <= age) this.leg++; const A = L[this.leg], B = L[this.leg + 1], P = L[this.leg - 1]; let vx = this.go[0], vy = this.go[1], vz = 0, r = this.rate;
    const speed = (a: Way, b: Way) => { const h = 1 / (b.t - a.t); vx = (b.x - a.x) * h; vy = (b.y - a.y) * h; vz = (b.z - a.z) * h; r = turned(a.yaw, b.yaw) * h; }; if (B && B.t - A.t < .3) speed(A, B); else if (P && A.t - P.t < .3 && age > .08) { if (age - A.t > .3) return false; speed(P, A); } else if (age - A.t > 1.5) return false;
    const t = age - A.t; o[0] = A.x + vx * t; o[1] = A.y + vy * t; o[2] = A.z + vz * t; o[3] = A.yaw + r * t; o[4] = vx; o[5] = vy; o[6] = vz; o[7] = r; return true;
  }
  /** Depth of a place of the world in the car that stands `there`. */
  private inCar(x: number, y: number, z: number, sn: number, cs: number) { const C = this.there; x -= C[0]; y -= C[1]; return inside(x * cs - y * sn, x * sn + y * cs, z - C[2]); }
  /** Can any point of the part be in that car? */
  private near(sn: number, cs: number) { const C = this.there, X = this.c[0] - C[0], Y = this.c[1] - C[1], y = X * sn + Y * cs, r = this.reach; return Math.abs(X * cs - Y * sn) < .88 + r && y < NOSE + r && y > TAIL - r && this.c[2] - C[2] < 1.48 + r; }
  /** Everything that the part touches now. Returns whether it is on the ground. */
  private touch(age: number): boolean {
    const { B, W, R, c, v, w, floor, make, wait, free, slope } = this, C = this.there, run = age - this.from, known = this.car(age), sn = Math.sin(C[3]), cs = Math.cos(C[3]), near = known && this.near(sn, cs), hard = floor.solids.some(q => (q.x - c[0]) ** 2 + (q.y - c[1]) ** 2 < (this.reach + q.r) ** 2), all = near || hard; this.used = 0; let down = false;
    if (this.step % PER === 1 || run === 0) { const e = .25, [x, y] = c; floor.near(x, y); const a = floor.height(x + e, y) - floor.height(x - e, y), b = floor.height(x, y + e) - floor.height(x, y - e), l = 1 / len(a, b, 2 * e); slope[0] = -a * l; slope[1] = -b * l; slope[2] = 2 * e * l; }
    const soft = floor.soft, bounce = make.bounce * (1 - .8 * soft), rub = make.rub + .22 * soft + Math.min(.3, .012 * len(v[0], v[1])) + Math.max(0, .1 * (run - 5)), high = c[2] - this.reach > floor.height(c[0], c[1]) + .8, quick = (1.5 * (len(v[0], v[1], v[2]) + this.reach * len(w[0], w[1], w[2])) + .6) * DT;
    for (let i = 0; i < this.n; i++) {
      if (!all && (high || --wait[i] > 0)) continue; const p = i * 3, a = B[p], b = B[p + 1], d = B[p + 2], x = c[0] + (W[p] = R[0] * a + R[1] * b + R[2] * d), y = c[1] + (W[p + 1] = R[3] * a + R[4] * b + R[5] * d), z = c[2] + (W[p + 2] = R[6] * a + R[7] * b + R[8] * d);
      if (i && !high && (!all || --wait[i] <= 0)) { const gap = (z - floor.height(x, y)) * slope[2]; if (gap < .003) { this.meet(i, gap, slope[0], slope[1], slope[2], 0, 0, 0, bounce, rub, 1); down = true; } wait[i] = Math.min(24, Math.floor(gap / quick)); }
      if (near) { const deep = this.inCar(x, y, z, sn, cs), out = free[i]; if (deep <= 0) free[i] = 1; else if (out || run > .22) { const nx = N[0] * cs + N[1] * sn, ny = N[1] * cs - N[0] * sn, push = out ? 0 : .8; this.meet(i, -Math.min(deep, .06), nx, ny, N[2], C[4] + C[7] * (y - C[1]) + nx * push, C[5] - C[7] * (x - C[0]) + ny * push, C[6], .1, .12, 0); } }
      if (hard) for (const q of floor.solids) {
        const X = x - q.x, Y = y - q.y, far = len(X, Y), wall = this.wall; if (z > q.top) continue; if (q !== wall?.of || run > 1.2) { if (far < q.r) this.meet(i, Math.max(far - q.r, -.06), X / far, Y / far, 0, 0, 0, 0, .12, .35, 0); continue; }
        // the metal was bent round it: it can only leave it the way it came, never go through
        const d = X * wall.x + Y * wall.y, side = X * wall.y - Y * wall.x, e = q.r * q.r - side * side, gap = e > 0 ? d - Math.sqrt(e) : 1; if (gap < 0 && gap > -.4 - q.r) this.meet(i, Math.max(gap, -.06), wall.x, wall.y, 0, 0, 0, 0, .1, .2, 0);
      }
    }
    return down;
  }

  // ---------------------------------------------------------------- one step
  private advance() {
    const age = this.step++ * DT; if (this.hinge) { this.swing(age); return; } const { v, w, c } = this; this.air(age); const down = this.touch(age); if (this.used) { this.solve(); const most = down ? 1.1 + 6 * this.make.bounce : 4.2; if (v[2] > most) v[2] = most + .25 * (v[2] - most); } if (down) this.lie(age); for (let i = 0; i < 3; i++) c[i] += v[i] * DT; this.spin(w[0], w[1], w[2]); this.lift(); this.frame(); if (age - this.from > LONGEST) this.done = true;
  }
  /** On the ground: nothing rolls for long, nothing stays on an edge (but at the foot of a tree there may be no room to fall over, until the car has pushed it away), and what hardly moves and is well supported lies. */
  private lie(age: number) {
    const { v, w, R } = this; if (this.met < 0) this.met = age; const since = age - this.met, speed = len(v[0], v[1], v[2]), fast = [0, 1, 2].reduce((sum, k) => sum + this.arm[k] * Math.abs(R[k] * w[0] + R[3 + k] * w[1] + R[6 + k] * w[2]), speed), slow = Math.exp(-(1.6 + 1.2 * since + 5 * Math.min(1, speed / 3)) * DT), tired = Math.exp(-3 * Math.max(0, since - 3) * DT); for (let i = 0; i < 3; i++) { w[i] *= slow * tired; v[i] *= tired; }
    if (speed < 5 && since < 4 && (!this.wall || this.runs.length > 1) && this.topple(speed < 2.5)) { this.still = 0; return; } if (fast > .30 && since < 4.5) { this.still = 0; return; } const held = this.held(), a = Math.exp(-(held ? 14 : 4) * DT); for (let i = 0; i < 3; i++) { v[i] *= a; w[i] *= a; }
    this.still = held || fast < .08 || since > 4.5 ? this.still + DT : 0; if (this.still > .22 && this.settle()) this.done = true;
  }
  /** What stands on an edge is about to fall over: just as much push as it takes to tip it, so that it looks as if it had never stood firmly. Returns whether it still has to. Where that does not help it stays as it is. */
  private topple(slow: boolean): boolean {
    const { hits, w, R, J, slope } = this, down = [0, 1, 2].map(k => -R[k] * slope[0] - R[3 + k] * slope[1] - R[6 + k] * slope[2]), t = [0, 1, 2].map(k => R[k] * w[0] + R[3 + k] * w[1] + R[6 + k] * w[2]), soon = [0, 1, 2].map(k => { const i = (k + 1) % 3, j = (k + 2) % 3; return down[k] + .12 * (down[i] * t[j] - down[j] * t[i]); }); let bed = down, best = -9; for (const b of this.beds) { const d = b[0] * soon[0] + b[1] * soon[1] + b[2] * soon[2]; if (d > best) { best = d; bed = b; } }
    const now = bed[0] * down[0] + bed[1] * down[1] + bed[2] * down[2]; if (now > .85) return false; if (now > this.near1 + .02) { this.near1 = now; this.vain = 0; } else if (slow && (this.vain += DT) > .35) return false;
    // about a level axis, the shortest way round; what lies upside down rolls about its long side
    const [nx, ny, nz] = slope, turned = (b: V) => [0, 3, 6].map(o => R[o] * b[0] + R[o + 1] * b[1] + R[o + 2] * b[2]), g = turned(bed); let a = [ny * g[2] - nz * g[1], nz * g[0] - nx * g[2], nx * g[1] - ny * g[0]], l = len(a[0], a[1], a[2]); if (l < .15) { a = turned([0, 1, 2].map(k => k === this.arm.indexOf(Math.min(...this.arm)) ? this.toss : 0)); const o = a[0] * nx + a[1] * ny + a[2] * nz; a = [a[0] - nx * o, a[1] - ny * o, a[2] - nz * o]; l = len(a[0], a[1], a[2]) + 1e-9; } a = a.map(x => x / l);
    const ux = a[1] * nz - a[2] * ny, uy = a[2] * nx - a[0] * nz, uz = a[0] * ny - a[1] * nx; let edge = 0, high = 0, n = 0; for (let o = 0; o < this.used; o += HIT) if (hits[o + 20]) { edge = Math.max(edge, hits[o] * ux + hits[o + 1] * uy + hits[o + 2] * uz); high -= hits[o] * nx + hits[o + 1] * ny + hits[o + 2] * nz; n++; } high /= n;
    const ease = a[0] * (J[0] * a[0] + J[1] * a[1] + J[2] * a[2]) + a[1] * (J[3] * a[0] + J[4] * a[1] + J[5] * a[2]) + a[2] * (J[6] * a[0] + J[7] * a[1] + J[8] * a[2]), push = (G * edge + 8 * (1 / ease + edge * edge + high * high)) * ease * DT; if (a[0] * w[0] + a[1] * w[1] + a[2] * w[2] < 2.5) for (let i = 0; i < 3; i++) w[i] += a[i] * push; return true;
  }
  /** Is the middle well inside of the points it lies on? */
  private held() {
    const K = this.hits, room = Math.min(.03, .12 * this.reach); for (let k = 0; k < 16; k++) { const a = k / 8 * Math.PI, x = Math.cos(a), y = Math.sin(a); let most = -9; for (let o = 0; o < this.used; o += HIT) if (K[o + 20]) most = Math.max(most, K[o] * x + K[o + 1] * y); if (most < room) return false; } return true;
  }
  /** It lies: the last few millimetres, so that the lowest point ends just in the ground. Returns false when a place that did not count so far is in it: then it counts from now on, and the part has not come to rest yet. */
  private settle(): boolean {
    const { c, R, W, c0, floor } = this, more: V[] = []; floor.near(c[0], c[1]); if (this.n < 200) for (const p of this.shape) { const x = p[0] - c0[0], y = p[1] - c0[1], z = p[2] - c0[2], X = c[0] + R[0] * x + R[1] * y + R[2] * z, Y = c[1] + R[3] * x + R[4] * y + R[5] * z, deep = floor.height(X, Y) - c[2] - R[6] * x - R[7] * y - R[8] * z; if (deep < .010) continue; const i = more.findIndex(q => (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2 < .02); if (i < 0) more.push([x, y, z, deep]); else if (more[i][3] < deep) more[i] = [x, y, z, deep]; }
    if (more.length) { this.add(more.map(p => p.slice(0, 3))); this.still = .12; return false; }
    this.turn(); let gap = 9; for (let i = 1; i < this.n; i++) gap = Math.min(gap, c[2] + W[i * 3 + 2] - floor.exact(c[0] + W[i * 3], c[1] + W[i * 3 + 1])); c[2] -= gap + .003; return true;
  }
  /** All points turned as the part is. */
  private turn() { const { B, W, R } = this; for (let p = 0; p < W.length; p += 3) for (let k = 0; k < 3; k++) W[p + k] = R[k * 3] * B[p] + R[k * 3 + 1] * B[p + 1] + R[k * 3 + 2] * B[p + 2]; }

  /** The wind tears the bonnet up about its hinges; when it stands they break and it goes over the roof. */
  private swing(age: number) {
    const H = this.hinge!, C = this.there; this.car(age); const sn = Math.sin(C[3]), cs = Math.cos(C[3]), speed = C[4] * sn + C[5] * cs, lift = Math.min(1.2, .15 + 4 * Math.sin(H.a)); H.w = Math.min(H.w + (speed * speed * .107 * lift - 12.5 * Math.cos(H.a)) * DT, 11); H.a = Math.max(.02, H.a + H.w * DT);
    const y = Math.cos(H.a), z = Math.sin(H.a), L = this.c0[1] - .80, U = this.c0[2] - .855, ahead = .80 + L * y - U * z; this.c = Float64Array.of(C[0] + ahead * sn, C[1] + ahead * cs, C[2] + .855 + L * z + U * y); this.q = quaternion([cs, sn * y, -sn * z, -sn, cs * y, -cs * z, 0, z, y]); this.frame(); this.v = Float64Array.of(C[4] - H.w * L * z * sn, C[5] - H.w * L * z * cs, C[6] + H.w * L * y); this.w = Float64Array.of(cs * H.w, -sn * H.w, 0);
    if (H.a > 1.45) { const e = .8 * this.toss; this.hinge = null; this.v[0] += cs * e; this.v[1] -= sn * e; this.v[2] += 2.6; for (let i = 0; i < 2; i++) this.w[i] *= .75; this.w[2] += e; }
  }

  // ---------------------------------------------------------------- pictures
  private keep() { const { c, q, f } = this, o = f.length - 7, s = o >= 0 && f[o + 3] * q[0] + f[o + 4] * q[1] + f[o + 5] * q[2] + f[o + 6] * q[3] < 0 ? -1 : 1; f.push(c[0], c[1], c[2], q[0] * s, q[1] * s, q[2] * s, q[3] * s); this.count++; }
  /** The car comes back and runs into what lies there: it is thrown again. */
  private wake(age: number) {
    if (!this.car(age) || len(this.there[4], this.there[5]) < .3) return; const { W, c } = this, sn = Math.sin(this.there[3]), cs = Math.cos(this.there[3]); if (!this.near(sn, cs)) return; this.turn(); let hit = false; for (let i = 0; i < this.n && !hit; i++) hit = this.inCar(c[0] + W[i * 3], c[1] + W[i * 3 + 1], c[2] + W[i * 3 + 2], sn, cs) > 0; if (!hit) return;
    // with a tree right behind it there is no place where it could go
    const [, , , , vx, vy] = this.there, l = len(vx, vy); this.floor.near(c[0], c[1]); if (this.floor.solids.some(q => { const X = q.x - c[0], Y = q.y - c[1], a = (X * vx + Y * vy) / l; return a > 0 && a < q.r + .8 && Math.abs(X * vy - Y * vx) / l < q.r + .6 * this.reach; })) return;
    this.done = false; this.still = this.vain = 0; this.near1 = -2; this.step = Math.round(age * HZ); this.from = this.step * DT; this.met = this.from; this.free.fill(1); this.wait.fill(0); this.v.fill(0); this.w.fill(0); this.runs.push({ age: this.from, first: this.count }); this.keep();
  }
  /** Matrix (16 numbers, column by column) from car space at the moment of the loss to the world, `age` seconds later; car: where the car is then, if anybody knows. Returns true while it still moves. */
  at(age: number, m: Float64Array, car?: ArrayLike<number>): boolean {
    const L = this.ways, last = L[L.length - 1]; age = Math.max(0, age); if (car && age > last.t + .002 && (!this.done || (car[12] - this.c[0]) ** 2 + (car[13] - this.c[1]) ** 2 < 25)) { L.push(wayOf(age, car)); if (this.done) { L.splice(0, L.length - 2); this.leg = 0; if (age > this.seen) this.wake(age); } } this.seen = Math.max(this.seen, age);
    let k = this.runs.length - 1; while (k > 0 && this.runs[k].age > age) k--; const { age: from, first } = this.runs[k], t = first + (age - from) * HZ / PER; if (k === this.runs.length - 1) while (!this.done && this.count < Math.floor(t) + 2) { for (let j = 0; j < PER && !this.done; j++) this.advance(); this.keep(); }
    const end = (this.runs[k + 1]?.first ?? this.count) - 1, x = Math.min(t, end), i = Math.floor(x), u = x - i, f = this.f, a = i * 7, b = Math.min(i + 1, end) * 7, g = (j: number) => f[a + j] * (1 - u) + f[b + j] * u, q = [g(3), g(4), g(5), g(6)], l = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]), [X, Y, Z, S] = q.map(e => e * l), c = this.c0;
    m[0] = 1 - 2 * (Y * Y + Z * Z); m[1] = 2 * (X * Y + S * Z); m[2] = 2 * (X * Z - S * Y); m[4] = 2 * (X * Y - S * Z); m[5] = 1 - 2 * (X * X + Z * Z); m[6] = 2 * (Y * Z + S * X); m[8] = 2 * (X * Z + S * Y); m[9] = 2 * (Y * Z - S * X); m[10] = 1 - 2 * (X * X + Y * Y); m[3] = m[7] = m[11] = 0; m[15] = 1; for (let j = 0; j < 3; j++) m[12 + j] = g(j) - m[j] * c[0] - m[4 + j] * c[1] - m[8 + j] * c[2]; return !this.done || t < end;
  }
}
/** From the rows of a turn. */
function quaternion(R: V): Float64Array { const t = R[0] + R[4] + R[8]; if (t > 0) { const s = Math.sqrt(t + 1) * 2; return Float64Array.of((R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s, s / 4); } const i = R[0] > R[4] && R[0] > R[8] ? 0 : R[4] > R[8] ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = Math.sqrt(Math.max(1e-9, 1 + R[i * 4] - R[j * 4] - R[k * 4])) * 2, q = new Float64Array(4); q[i] = s / 4; q[j] = (R[j * 3 + i] + R[i * 3 + j]) / s; q[k] = (R[k * 3 + i] + R[i * 3 + k]) / s; q[3] = (R[k * 3 + j] - R[j * 3 + k]) / s; return q; }
