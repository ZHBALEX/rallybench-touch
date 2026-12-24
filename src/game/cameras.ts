/** Cameras. The main one is the camera of the film: on the roll cage behind the driver's right shoulder, with the same small tremble. */
import type { CameraMode, CarState, Settings } from '../types.ts';
import { centrePoint, type Solid, type StagePoint, type Track } from '../world/track.ts';
import { turn } from '../physics/state.ts';
import type { Jerk } from '../damage/model.ts';
import { FINISH, START } from './stage.ts';
import { carMatrix, clamp, lookAt, m4, mul, nudge, sst, vnoise, type M4 } from './mat.ts';

export interface View {
  mode: CameraMode;
  /** camera to world, column-major, X right, Y up, −Z forward */
  matrix: M4;
  /** horizontal field of view in degrees for a 16 : 9 picture, as in the settings and in the film; other shapes keep the height: tan(v / 2) = tan(fov / 2) · 9 / 16 */
  fov: number;
  /** camera in car space when it is fixed to the car, else null */
  inCar: M4 | null;
  /** car to world of this frame */
  car: M4;
  /** true for one frame after a jump of the camera or the car: throw away everything that remembers the last picture */
  cut: boolean;
  /** distance to the car, m */
  distance: number;
  /** name of the trackside camera */
  shot: string;
}

/** Where the player looks, rad: to the right, up. */
export interface Look { yaw: number; pitch: number; back: boolean; zoom: number }

/** hardpoints.py: CAM_HERO; the other one stands in front of the windscreen, 17 cm from the glass, over the rear edge of the bonnet */
const HERO = { p: [.250, -1.000, 1.240], t: [-.170, .685, .972] }, BONNET = { p: [0, .80, 1.04], t: [0, 8, .66] };
/** How far the head may turn in the cockpit, rad to the left and to the right: farther to the left the cabin has no walls. */
const SEEN = [-.61, 1.22] as const, AROUND = [-.8, .8] as const, ALL = [-Infinity, Infinity] as const;
/** How far the player may turn the view, rad to the left and to the right. From outside all the way round. */
export const reach = (mode: CameraMode): readonly [number, number] => mode === 'cockpit' ? SEEN : mode === 'bonnet' ? AROUND : ALL;
/** In the cockpit the picture ends 65 degrees below the horizon of the car: under the seats the cabin has no floor. The camera itself looks 8.8 degrees down. */
const FLOOR = 65 * Math.PI / 180, DOWN = .153;
/** How far down the player may look, rad. open = tangent of half the height of the picture: with a wide lens the lower edge of the picture reaches the floor sooner. */
export const lowest = (mode: CameraMode, open: number): number => mode === 'cockpit' ? Math.min(DOWN + Math.atan(open) - FLOOR, -.1) : mode === 'bonnet' ? -.9 : -1.35;
const base = (c: { p: number[]; t: number[] }) => lookAt(c.p[0], c.p[1], c.p[2], c.t[0], c.t[1], c.t[2], 0, m4());

/** One camera beside the road or on another vehicle, valid while the car is between from and to. */
export interface Shot { name: string; from: number; to: number; kind: 'stand' | 'ride' | 'track' | 'drone' | 'clamp' | 'cockpit' | 'chase' | 'line' | 'poster'; s?: number; d?: number; h?: number; d2?: number; h2?: number; lead?: number; lead2?: number; x?: number; y?: number; z?: number; fov: number; fov2?: number; near?: number; lag?: number; aim?: [number, number, number] }
/** The cuts of the replay along the stage. Most places are those of the film (ext_a.py, ext_b.py). */
export const SHOTS: Shot[] = [
  { name: 'start', kind: 'stand', from: -99, to: 46, s: 3.4, d: 3.0, h: .62, fov: 24, fov2: 54, near: 9 },
  { name: 'chase', kind: 'ride', from: 46, to: 122, lead: -7.6, x: -.5, z: .95, fov: 46 },
  { name: 'bend', kind: 'stand', from: 122, to: 214, s: 190, d: -3.4, h: 1.2, fov: 22, fov2: 44, near: 12 },
  { name: 'cabin', kind: 'cockpit', from: 214, to: 300, fov: 66 },
  { name: 'front', kind: 'ride', from: 300, to: 395, lead: 12.6, lead2: 9, x: 1.4, y: -1.6, z: .46, fov: 30, aim: [0, 1.6, .74] },
  { name: 'rear', kind: 'ride', from: 395, to: 452, lead: -8.2, lead2: -7.3, x: .6, y: 2, z: .66, fov: 42, aim: [.1, -1.5, .8] },
  { name: 'left three', kind: 'stand', from: 452, to: 535, s: 497, d: 3.5, h: 1.15, fov: 26, fov2: 50, near: 10 },
  { name: 'side', kind: 'track', from: 535, to: 632, lead: 1.8, lead2: -1.2, d: 4.9, h: .68, fov: 50, aim: [.5, .4, .62] },
  { name: 'wheel', kind: 'clamp', from: 632, to: 690, x: 1.66, y: .02, z: .56, fov: 62, aim: [.86, 1.34, .33] },
  { name: 'right four', kind: 'stand', from: 690, to: 782, s: 741, d: -3.6, h: 1.6, fov: 24, fov2: 46, near: 12 },
  { name: 'hairpin', kind: 'stand', from: 782, to: 868, s: 843, d: 9, h: 1.55, fov: 29, fov2: 40, near: 9 },
  { name: 'drone', kind: 'drone', from: 868, to: 1035, lead: -12.5, lead2: -48, h: 6.5, h2: 24, fov: 58 },
  { name: 'cabin', kind: 'cockpit', from: 1035, to: 1128, fov: 66 },
  { name: 'final', kind: 'stand', from: 1128, to: 1222, s: 1196, d: -3.2, h: .6, fov: 33, fov2: 40, near: 8 },
  { name: 'jump', kind: 'stand', from: 1222, to: 1296, s: 1272, d: 3.3, h: .55, fov: 23, fov2: 40, near: 13 },
  { name: 'side', kind: 'track', from: 1296, to: 1382, lead: 2.6, lead2: -2.6, d: -4.6, h: .8, fov: 46, aim: [-.3, .2, .62] },
  { name: 'left five', kind: 'stand', from: 1382, to: 1470, s: 1443, d: 4.1, h: 1.3, fov: 22, fov2: 46, near: 12 },
  { name: 'finish', kind: 'stand', from: 1470, to: 1538, s: 1549, d: -3.3, h: 1.5, fov: 20, fov2: 42, near: 14 },
];
/** The car comes to rest in front of this one; s = 16 m behind the place where that happens (stopFor). */
export const STOP: Shot = { name: 'stop', kind: 'stand', from: 1538, to: 9999, s: 1592, d: 2.7, h: .85, fov: 20, fov2: 34, near: 12 };
/** The last camera for somebody who crosses the finish line at v m/s. */
export const stopFor = (v: number): Shot => ({ ...STOP, s: clamp(FINISH + 18 + v * v / 16.8, STOP.s!, 1603) });
/** Cameras that fit everywhere, and the slow look at the car on the start line: x, y, z in car space, moving by d2, lead2, h2 in two seconds. It looks ahead: behind the start the land ends. */
export const CHASE: Shot = { name: 'chase', kind: 'chase', from: 0, to: 0, fov: 60 }, CABIN: Shot = { name: 'cabin', kind: 'cockpit', from: 0, to: 0, fov: 66 }, LINE: Shot = { name: 'line', kind: 'line', from: 0, to: 0, x: 2.5, y: -5.0, z: .58, d2: -.5, h2: .18, lead2: 1.5, fov: 46, aim: [-.15, 1.0, .72] };

/** Behind the menu: the car stands in the dark wood, its lamps shine on the wet road and into the mist. Place of the car (s, d) and how far its front wheels are turned (-1 ... 1). */
export const MENU = { s: 388, d: .25, steer: -.45 };
/** The camera of the menu: x, y, z = middle of its slow way, and aim, in car space. */
export const POSTER: Shot = { name: 'poster', kind: 'poster', from: 0, to: 0, x: -3.6, y: 8.4, z: .62, fov: 40, aim: [0, .4, .66] };

/** Place of the camera of a shot while the car is at s, d. Shots that are fixed to the car are not meant. The director of the replay uses it to look ahead. */
export function shotPlace(T: Track, q: Shot, s: number, d: number, o: { x: number; y: number; z: number }) {
  const a = Math.max(q.from, START), u = clamp((s - a) / Math.max(Math.min(q.to, FINISH + 60) - a, 1), 0, 1), e = sst(0, 1, u), mix = (p: number, r: number | undefined, t: number) => r === undefined ? p : p + (r - p) * t;
  if (q.kind === 'stand') { T.toWorld(q.s!, q.d!, o); o.z += q.h!; }
  else if (q.kind === 'drone') { const at = Math.max(s + mix(q.lead!, q.lead2, e), 1); T.toWorld(at, .3 + 1.7 * e, o); o.z = T.profile(at) + mix(q.h!, q.h2, e); }
  else if (q.kind === 'track') { const at = s + mix(q.lead!, q.lead2, u); T.toWorld(at, q.d!, o); o.z = T.profile(at) + q.h!; }
  else { const at = clamp(s + mix(q.lead!, q.lead2, u), 1, T.length - 1); T.toWorld(at, clamp(d * .6 + (q.x ?? 0) * (1 - 1.6 * u), -2.3, 2.3), o); o.z = T.profile(at) + q.z!; }
}

/** Follows x like something with weight. */
class Follow { x = 0; v = 0; set(x: number) { this.x = x; this.v = 0; } step(goal: number, hz: number, damp: number, dt: number) { const w = 2 * Math.PI * hz, n = Math.max(1, Math.ceil(dt * hz * 12)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (w * w * (goal - this.x) - 2 * damp * w * this.v) * h; this.x += this.v * h; } return this.x; } }

export class Cameras {
  readonly view: View = { mode: 'cockpit', matrix: m4(), fov: 66, inCar: m4(), car: m4(), cut: true, distance: 1, shot: '' };
  private track: Track; private hero = base(HERO); private bonnet = base(BONNET); private inCar = m4(); private last = ''; private P = centrePoint(); private sd: StagePoint = { s: 0, d: 0 }; private near: Solid[] = []; private hintS = 0; private w = { x: 0, y: 0, z: 0 };
  // slow movements
  private lookYaw = new Follow(); private lookPitch = new Follow(); private leanX = new Follow(); private leanY = new Follow(); private leanZ = new Follow(); private dir = new Follow(); private cz = new Follow(); private dist = new Follow(); private aimA = new Follow(); private aimE = new Follow(); private zoom = 1; private az = 0; private time = 0; private hold = 0; private shotTime = 0; private free = { x: 0, y: 0, z: 0, on: false }; private shock = 0;

  /** camera for 'trackside' that somebody else has chosen (replay, start line), else the one of the place on the stage */
  shot: Shot | null = null;
  /** tangent of half the height of the last picture, set by whoever draws it: the shape of the window has a say in it */
  open = .365;
  /** where the car stands in the pictures from outside: −1 left edge … 0 middle … +1 right edge. Menus leave room on one side only. */
  side = 0;
  /** no pictures out of the car (menu: the cockpit is kept for the drive) */
  outside = false;
  /** the second, farther place behind the car */
  far = false;
  /** what has shaken the car, and the time of this picture on the same clock */
  jerks: readonly Jerk[] = []; now = 0;
  /** where a hit throws a camera at this moment, 1 = as far as it goes: to the right, ahead and up in the car */
  private thrown = [0, 0, 0];
  private sideNow = 0;

  constructor(track: Track) { this.track = track; }

  /** Next picture starts from scratch (new run, reset, replay). */
  jump() { this.last = ''; }

  /** A hit stops the car, and the camera on it goes on: one hard movement, then its mount pulls it back and it swings once or twice, all within .4 s. The more speed the car has lost the farther. Only a matter of the time, so the replay shows the same at every speed. */
  private hit() {
    const o = this.thrown; o[0] = o[1] = o[2] = 0; for (let i = this.jerks.length - 1; i >= 0; i--) { const q = this.jerks[i], a = this.now - q.t; if (a <= 0) continue; if (a > .5) break; const v = Math.hypot(q.x, q.y, q.z), k = 1.6 * (1 - Math.exp(-(v - 1) / 8)) * Math.exp(-10 * a) * Math.sin(28 * a) / v; o[0] -= q.x * k; o[1] -= q.y * k; o[2] -= q.z * k; }
  }

  /** One frame. mode 'trackside' chooses the shots by itself, or takes `shot`. rate = speed of the pictures in the replay: 1, slow motion, winding. */
  update(c: CarState, mode: CameraMode, st: Settings, look: Look, dt: number, still = false, rate = 1) {
    // whoever looks back out of the car sees it from in front: the cabin has no picture behind the seats
    if (look.back && (mode === 'cockpit' || mode === 'bonnet')) mode = 'chase';
    const V = this.view, k = st.cameraShake; this.time += dt; V.mode = mode; V.cut = false; carMatrix(c.x, c.y, c.z, c.yaw, c.pitch, c.roll, V.car); this.zoom += (look.zoom - this.zoom) * (1 - Math.exp(-dt * 8)); let shot: Shot | null = null;
    if (mode === 'trackside') { shot = this.shot ?? SHOTS.find(q => c.s >= q.from && c.s < q.to) ?? STOP; if (shot.kind === 'cockpit' && this.outside) shot = CHASE; if (shot.kind === 'cockpit' || shot.kind === 'chase') mode = shot.kind; }
    const name = shot ? shot.kind + shot.name + shot.from + '/' + (shot.s ?? 0) : mode, fresh = name !== this.last; if (fresh) { this.last = name; V.cut = true; this.shotTime = 0; } this.hit(); this.shotTime += dt; V.shot = shot?.name ?? ''; V.inCar = null;
    if (mode === 'cockpit' || mode === 'bonnet') this.onCar(c, mode, st, look, dt, fresh, k); else if (mode === 'chase') this.chase(c, st, look, dt, fresh, k); else if (mode === 'free') this.orbit(c, st, look, dt, fresh); else if (shot) this.trackside(c, shot, dt * Math.abs(rate), fresh, k, still, Math.sign(rate));
    if (fresh) this.sideNow = this.side; this.sideNow += (this.side - this.sideNow) * (1 - Math.exp(-dt * 3)); if (this.sideNow && shot && !V.inCar) nudge(V.matrix, 0, 0, 0, 0, Math.atan(this.sideNow * Math.tan(V.fov * Math.PI / 360)), 0);
    V.distance = Math.hypot(V.matrix[12] - c.x, V.matrix[13] - c.y, V.matrix[14] - c.z);
  }

  /** Cockpit and bonnet: fixed to the body, so the horizon shows its roll and pitch. The head there has weight: braking throws it forward and down, a bend to the outside while the eyes stay a little more upright than the car, and in a slide it looks where the car goes, not where the nose points. */
  private onCar(c: CarState, mode: CameraMode, st: Settings, look: Look, dt: number, fresh: boolean, k: number) {
    const V = this.view, o = this.inCar, t = c.t, az = c.az, hit = Math.min(Math.abs(az), 14) / 14, n = (f: number, s: number) => vnoise(t * f, s * 3.1, s);
    // the head turns a little into the corner; with the tail out it looks to where the car really goes. Only to the right, up to 13 degrees: to the left the camera looks already, and the helmet of the driver would hide the road
    const head = mode === 'cockpit' ? 1 : .45, sp = Math.hypot(c.vx, c.vy), slide = sp > 2 && c.speed > 0 ? turn(c.yaw, Math.atan2(c.vx, c.vy)) : 0, out = sst(.05, .17, Math.abs(slide)), there = slide > 0 ? Math.min(slide * .72, .23) : mode === 'cockpit' ? 0 : Math.max(slide * .72, -.23), into = (clamp(c.yawRate * .11 + c.steerWheel * .00055, -.10, .10) * (1 - out) + there * out * (mode === 'cockpit' ? 1 : .7)) * sst(2, 9, Math.abs(c.speed)), round = look.yaw + into * k, wantY = mode === 'cockpit' ? clamp(round, SEEN[0], SEEN[1]) : round, wantP = Math.max(look.pitch, lowest(mode, this.open)); if (fresh) { this.lookYaw.set(wantY); this.lookPitch.set(wantP); this.leanX.set(0); this.leanY.set(0); this.leanZ.set(0); }
    const yaw = this.lookYaw.step(wantY, Math.abs(this.lookYaw.x) > 1.2 ? 3 : 1.3, .95, dt), pitch = this.lookPitch.step(wantP, 2.4, .9, dt); const tip = this.leanX.step(clamp(-c.ay, -11, 11) * .0026 * head, 1.4, .75, dt), lx = tip < 0 && mode === 'cockpit' ? tip * .5 : tip, ly = this.leanY.step(clamp(-c.ax, -11, 11) * .0036 * head, 1.6, .75, dt), lz = this.leanZ.step(clamp(-az, -16, 16) * .0006, 3.2, .5, dt);
    o.set(mode === 'cockpit' ? this.hero : this.bonnet);
    // turning the head: about the neck behind the lens, not about the lens
    if (yaw || pitch) { const s = Math.sin(yaw), q = Math.cos(yaw), p0 = o[12], p1 = o[13]; for (let i = 0; i < 12; i += 4) { const x = o[i], y = o[i + 1]; o[i] = x * q + y * s; o[i + 1] = -x * s + y * q; } o[12] = p0 + .10 * s; o[13] = p1 - .10 * (1 - q); nudge(o, 0, 0, 0, pitch, 0, 0); }
    const [hx, hy, hz] = this.thrown; o[12] += (lx + .045 * hx) * k; o[13] += (ly + .06 * hy) * k; o[14] += (lz + .035 * hz) * k;
    // shot.py: cam_hero – the mount gives way a little and trembles, more on bumps
    const a = .0008 + .0011 * hit, r = (.0012 + .0046 * hit) * k, g = 600 * a * k; nudge(o, .0016 * n(7, 1) * g, .0022 * n(9, 2) * g - .0009 * clamp(az, -12, 12) / 12 * k, 0, r * n(11, 3) - (.075 * hy - .03 * hz + ly * .45) * k, r * .8 * n(10, 4) + .025 * hx * k, r * .8 * n(8, 5) + (.06 * hx + tip) * k);
    mul(V.car, o, V.matrix); V.inCar = o; V.fov = (mode === 'cockpit' ? st.fov : st.fov + 4) * this.zoom;
  }

  /** Behind the car, near or `far`. The place is always worked out from the car and from the line of the road, never kept in the world: so the car cannot tremble in the picture, whatever the frame rate.
   *  Direction: the way of travel a moment ago, not the nose: in a slide one sees the side of the car, in a spin the car turns in the picture and not the world; the view turns into the next corner. Height: the road carries the camera, not the body of the car: the horizon stays calm over bumps, and a car that jumps rises in the picture.
   *  Distance: the camera has weight, it comes closer when the car brakes and falls back when it pulls away. */
  private chase(c: CarState, st: Settings, look: Look, dt: number, fresh: boolean, k: number) {
    const V = this.view, T = this.track, P = this.P, sp = Math.hypot(c.vx, c.vy), moves = sp > 2 && c.speed > 0, slip = moves || (sp > 2 && c.gear > 0) ? turn(c.yaw, Math.atan2(c.vx, c.vy)) : 0, back = 3 * sst(1.2, 1.9, Math.abs(slip)), want = c.yaw + slip * .94 * sst(2 + back, 9 + back, sp), off = sst(2.9, 5.5, Math.abs(c.d));
    // the profile of the road without its small bumps
    const road = (s: number) => (T.profile(s - 2.5) + 2 * T.profile(s) + T.profile(s + 2.5)) / 4, over = clamp(c.z - road(c.s), -2.5, 2.5);
    if (fresh) { this.dir.set(want); this.dist.set(0); this.cz.set(over); this.farther.set(this.far ? 1 : 0); this.into.set(0); this.rise.set(0); this.pushX = this.pushY = 0; } if (look.back !== this.wasBack) { this.wasBack = look.back; V.cut = true; }
    const far = this.farther.step(this.far ? 1 : 0, .9, 1, dt), turned = look.back || Math.abs(look.yaw) > .01 ? 1 - sst(.15, .8, look.back ? 9 : Math.abs(look.yaw)) : 1, dir = this.dir.step(this.dir.x + turn(this.dir.x, want), 1.2, .92, dt), a = dir + look.yaw + (look.back ? Math.PI : 0), lift = this.cz.step(over, 1.9, .8, dt) * .7;
    const r = 7.0 + 3.7 * far + .02 * sp + this.dist.step(.085 * clamp(c.ax, -9, 7), 1.0, .8, dt), high = 1.04 + 1.05 * far, e0 = Math.asin(high / 7.0 / (1 + .5 * far)), e = clamp(e0 - look.pitch, .02, 1.35), over0 = .86;
    this.clear(c, c.x - Math.sin(a) * r * Math.cos(e), c.y - Math.cos(a) * r * Math.cos(e), dt, fresh, look.back ? 0 : sst(.12, .6, Math.abs(look.yaw))); const px = this.w.x, py = this.w.y, s = this.sd.s, under = road(clamp(s, 1, T.length)), flat = Math.max(Math.hypot(c.x - px, c.y - py), 1);
    // over the ground, over the bushes beside the road, and over a bank that would hide the car
    let need = 0; for (let i = 0; i < 3; i++) { const t = i / 3, q = T.project(px + (c.x - px) * t, py + (c.y - py) * t, s, this.sd), h = T.height(q.s, q.d) + (i ? .30 : .75), z = under + over0 + lift + r * Math.sin(e); need = Math.max(need, (h - (z + (c.z + .9 - z) * t)) / (1 - t)); }
    const pz = under + over0 + lift + r * Math.sin(e) + this.rise.step(Math.max(need, .75 * off), 1.6, 1, dt); if (fresh) this.rise.set(Math.max(need, .75 * off));
    // aim: the car a little below the middle; half of a jump is followed; the bend ahead pulls the view
    const slope = (road(Math.min(c.s + 7, T.length)) - under) / (7 + flat) * (look.back ? -1 : 1), usual = -e + slope, seen = Math.atan2(c.z + over0 - pz, flat), E = -e + .066 * Math.cos(e) * turned + .8 * slope + .5 * clamp(seen - usual, -.5, .5);
    const ax = c.x + Math.sin(c.yaw) * .9 * turned, ay = c.y + Math.cos(c.yaw) * .9 * turned, A = Math.atan2(ax - px, ay - py); T.sample(Math.min(c.s + 9 + .62 * sp, T.length), P); const with_ = moves ? sst(.3, .8, Math.cos(turn(P.heading, Math.atan2(c.vx, c.vy)))) : 0, bend = turn(A, Math.atan2(P.x - px, P.y - py)), into = this.into.step(clamp(bend * .36, -.17, .17) * (1 - off) * with_, .95, 1, dt) * turned;
    const q = (f: number, n: number) => vnoise(this.time * f, n * 3.1, n) * k * (.0012 + .0028 * Math.min(Math.abs(c.az), 14) / 14) * sst(3, 25, sp), yaw = A + into; lookAt(px, py, pz, px + Math.sin(yaw) * Math.cos(E), py + Math.cos(yaw) * Math.cos(E), pz + Math.sin(E), clamp(-c.yawRate * .020, -.032, .032) * k * turned, V.matrix);
    const [hx, hy, hz] = this.thrown, wx = hx * Math.cos(c.yaw) + hy * Math.sin(c.yaw), wy = hy * Math.cos(c.yaw) - hx * Math.sin(c.yaw), on = (wx * Math.sin(yaw) + wy * Math.cos(yaw)) * k, side = (wx * Math.cos(yaw) - wy * Math.sin(yaw)) * k;      // what goes on after a hit, seen by this camera
    nudge(V.matrix, .3 * side, .12 * hz * k, -.6 * on, q(7, 41) - .032 * on + .012 * hz * k, q(6, 42) + .014 * side, .03 * side); V.fov = (st.fov - 7 - 2 * far + 6.5 * sst(10, 40, sp)) * this.zoom;
  }
  private farther = new Follow(); private into = new Follow(); private rise = new Follow(); private pushX = 0; private pushY = 0; private wasBack = false;

  /** Free camera around the car (photo mode): look.yaw / pitch turn it, zoom changes the distance. */
  private orbit(c: CarState, st: Settings, look: Look, dt: number, fresh: boolean) {
    if (fresh) this.dir.set(c.yaw); const T = this.track, a = this.dir.x + look.yaw, e = clamp(.2 - look.pitch, -.05, 1.35), r = 5.5 * this.zoom, h = c.z + .8; this.clear(c, c.x - Math.sin(a) * r * Math.cos(e), c.y - Math.cos(a) * r * Math.cos(e), dt, fresh); const z = Math.max(h + r * Math.sin(e), T.height(this.sd.s, this.sd.d) + .35); lookAt(this.w.x, this.w.y, z, c.x, c.y, h, 0, this.view.matrix); this.view.fov = st.fov - 14;
  }

  /** Moves a camera place out of the trunks; as long as the car is on the road it keeps to the strip where nothing grows. The push comes quickly and goes slowly, so that a row of trees does not shake the picture. Result in w.x, w.y and sd. */
  private clear(c: CarState, x: number, y: number, dt: number, fresh: boolean, free = 0) {
    const w = this.w, T = this.track, x0 = x, y0 = y; let gx = 0, gy = 0; if (free > 0) { const k = this.arm(c, x, y); gx = c.x + (x - c.x) * k; gy = c.y + (y - c.y) * k; }
    T.project(x, y, c.s, this.sd); const d = this.sd.d, m = 3.1 + 1.4 * Math.max(0, Math.abs(c.d) - 2.4); if (Math.abs(d) > m) {
      // not nearer to the car for that: along the road instead, at the same distance
      const r = Math.hypot(x - c.x, y - c.y), e = Math.sign(d) * m, along = Math.sqrt(Math.max(r * r - (e - c.d) ** 2, 0)), way = this.sd.s - c.s; T.toWorld(clamp(c.s + (way > .5 ? along : -along), 0, T.length), e, w); x = w.x; y = w.y;
    }
    const z = c.z + .9; T.solidsNear(x, y, .6, this.near); for (const q of this.near) { if (q.kind !== 'fixed' || q.top < z) continue; const dx = x - q.x, dy = y - q.y, l = Math.hypot(dx, dy) || 1, u = q.r + .6 - l; if (u > 0) { x += dx / l * u; y += dy / l * u; } }
    if (free > 0) { x += (gx - x) * free; y += (gy - y) * free; }
    const px = x - x0, py = y - y0, more = Math.hypot(px, py) > Math.hypot(this.pushX, this.pushY), f = fresh ? 1 : 1 - Math.exp(-dt / (more ? .07 : .3)); this.pushX += (px - this.pushX) * f; this.pushY += (py - this.pushY) * f; w.x = x0 + this.pushX; w.y = y0 + this.pushY;
    // never into the car, not even for a moment: an oval 1.2 m outside of its body
    const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), ex = w.x - c.x, ey = w.y - c.y, side = (ex * cs - ey * sn) / 2.9, ahead = (ex * sn + ey * cs) / 4.1, near = Math.hypot(side, ahead); if (near < 1) { const g = near > .05 ? 1 / near : 0; w.x = g ? c.x + ex * g : c.x - sn * 4.1; w.y = g ? c.y + ey * g : c.y - cs * 4.1; }
    for (const q of T.solidsNear(w.x, w.y, .25, this.near)) { if (q.kind !== 'fixed' || q.top < z) continue; const dx = w.x - q.x, dy = w.y - q.y, l = Math.hypot(dx, dy) || 1, u = (q.r + .25) / l; w.x = q.x + dx * u; w.y = q.y + dy * u; } T.project(w.x, w.y, c.s, this.sd);
  }

  /** The free look: how much of the way from the car to the place x, y is open, 0 … 1. The camera comes closer in front of a trunk instead of going around it, and softly, because it feels the trunk 90 cm beside its way. */
  private arm(c: CarState, x: number, y: number): number {
    const T = this.track, dx = x - c.x, dy = y - c.y, l = Math.hypot(dx, dy) || 1, z = c.z + .9; let k = 1;
    for (const q of T.solidsNear(c.x + dx / 2, c.y + dy / 2, l / 2 + 1.4, this.near)) { if (q.kind !== 'fixed' || q.top < z) continue; const ex = q.x - c.x, ey = q.y - c.y, t = (ex * dx + ey * dy) / l, side = Math.abs(ex * dy - ey * dx) / l, wide = q.r + .45; if (t < 2 || side > wide + .9) continue; const hit = Math.min((t - wide) / l, 1); k = Math.min(k, hit + (1 - hit) * sst(wide, wide + .9, side)); }
    return clamp(k, 2.6 / l, 1);
  }

  private trackside(c: CarState, q: Shot, dt: number, fresh: boolean, k: number, still: boolean, way: number) {
    const V = this.view, C = V.car, u = clamp((c.s - Math.max(q.from, START)) / (Math.min(q.to, FINISH + 60) - Math.max(q.from, START)), 0, 1), e = sst(0, 1, u), on = (x: number, y: number, z: number) => { const w = this.w; w.x = C[0] * x + C[4] * y + C[8] * z + C[12]; w.y = C[1] * x + C[5] * y + C[9] * z + C[13]; w.z = C[2] * x + C[6] * y + C[10] * z + C[14]; }, n = (f: number, s: number) => vnoise(this.time * f, s * 3.7, 60 + s), T = this.track, mixN = (a: number, b: number | undefined, t: number) => b === undefined ? a : a + (b - a) * t;
    if (q.kind === 'clamp') { const o = this.inCar; lookAt(q.x!, q.y!, q.z!, q.aim![0], q.aim![1], q.aim![2], 0, o); const h = 1 + 1.6 * Math.min(Math.abs(c.az), 16) / 16; nudge(o, .0012 * n(9, 1) * h, .0010 * n(8, 2) * h, .0022 * n(11, 3) * h, .0030 * n(12, 4) * h, .0022 * n(10, 6) * h + .025 * this.thrown[0] * k, .0030 * n(9, 7) * h - .05 * this.thrown[1] * k); mul(C, o, V.matrix); V.inCar = o; V.fov = q.fov; return; }
    if (q.kind === 'poster') {
      // to and fro on an arc around the car, never the same way twice, so slowly that one hardly sees it move
      const t = this.shotTime, a = Math.atan2(q.x!, q.y!) + .10 * Math.sin(t * .097), r = Math.hypot(q.x!, q.y!) + .55 * Math.sin(t * .071 + 1.3), h = q.z! + .14 * Math.sin(t * .083 + .6); on(Math.sin(a) * r, Math.cos(a) * r, h); const { x, y } = this.w; T.project(x, y, c.s, this.sd); const z = Math.max(this.w.z, T.height(this.sd.s, this.sd.d) + .35);
      on(q.aim![0], q.aim![1], q.aim![2]); lookAt(x, y, z, this.w.x, this.w.y, this.w.z, 0, V.matrix); nudge(V.matrix, 0, 0, 0, .0010 * n(.31, 1), .0010 * n(.27, 4), 0); V.fov = q.fov; return;
    }
    if (q.kind === 'line') { const e = this.shotTime / 2; on(q.x! + q.d2! * e, q.y! + q.lead2! * e, q.z! + q.h2! * e); const { x, y, z } = this.w; on(q.aim![0], q.aim![1], q.aim![2]); lookAt(x, y, z, this.w.x, this.w.y, this.w.z, 0, V.matrix); nudge(V.matrix, 0, 0, 0, .0012 * n(.9, 1), .0012 * n(.8, 4), 0); V.fov = q.fov; return; }
    shotPlace(T, q, c.s, c.d, this.w); let { x, y, z } = this.w;
    // a car that slides towards the tripod: the operator steps aside in time, further when it comes sideways
    if (q.kind === 'stand') {
      const sp = Math.hypot(c.vx, c.vy), vx = c.vx * way / Math.max(sp, .1), vy = c.vy * way / Math.max(sp, .1), rx = x - c.x, ry = y - c.y, ahead = rx * vx + ry * vy, side = rx * vy - ry * vx, broad = Math.abs(Math.sin(turn(c.yaw, Math.atan2(vx, vy)))), need = 1.65 + 1.35 * broad;
      const push = sp > 2 ? Math.max(need - Math.abs(side), 0) * (ahead > 0 ? 1 - sst(.3, 1.2, (ahead - 2.4) / sp) : 1 - sst(3, 7, -ahead)) : 0; this.aside = fresh ? push : Math.max(push, this.aside * Math.exp(-dt * 1.2));
      if (this.aside > .001) { const to = this.aside * (side < 0 ? -1 : 1); x += vy * to; y -= vx * to; const h = z - T.height(T.project(this.w.x, this.w.y, q.s ?? c.s, this.sd).s, this.sd.d); T.project(x, y, this.sd.s, this.sd); z = T.height(this.sd.s, this.sd.d) + h; }
    }
    // moving cameras have weight, all of them have an operator who is a little late; the one on a tripod aims ahead of the car for that
    const S = this.smooth; if (q.kind !== 'stand') { if (fresh) { S.x = x; S.y = y; S.z = z; } const a = 1 - Math.exp(-dt / (q.kind === 'drone' ? .28 : .06)), b = 1 - Math.exp(-dt / .12); S.x += (x - S.x) * a + c.vx * dt * way * (1 - a); S.y += (y - S.y) * a + c.vy * dt * way * (1 - a); S.z += (z - S.z) * b; x = S.x; y = S.y; z = S.z + .012 * n(1.3, 9); }
    if (q.aim) on(q.aim[0], q.aim[1], q.aim[2]); else on(0, .5, .62); const lead = q.kind === 'stand' ? .10 : 0; let ax = this.w.x + c.vx * lead, ay = this.w.y + c.vy * lead, az = this.w.z; if (q.kind === 'drone') { const s = Math.min(c.s + 6 + 22 * e, T.length); T.toWorld(s, 0, this.w); ax = ax * .4 + this.w.x * .6; ay = ay * .4 + this.w.y * .6; az = az * .4 + this.w.z * .6; }
    const dx = ax - x, dy = ay - y, dz = az - z, h = Math.hypot(dx, dy), A = Math.atan2(dx, dy), E = Math.atan2(dz, h), near = Math.hypot(h, dz); if (fresh) { this.aimA.set(A); this.aimE.set(E); this.shock = 0; } const hz = (q.kind === 'stand' ? 2.3 : 3.2) * (near < 9 ? 1 + 1.2 * (1 - near / 9) : 1), a = this.aimA.step(this.aimA.x + turn(this.aimA.x, A), hz, .85, dt), b = this.aimE.step(E, hz, .85, dt);
    if (still) this.shock *= Math.exp(-dt * 3); else this.shock = Math.exp(-((near / 5) ** 2)) * Math.min(Math.hypot(c.vx, c.vy) / 25, 1); const j = (.0022 + .0045 * this.shock) * (q.kind === 'stand' ? 1 : .6) * Math.max(k, .25), aa = a + j * (n(.7, 1) + .4 * n(1.9, 2) + .13 * n(4.3, 3)), bb = b + j * .8 * (n(.8, 4) + .4 * n(2.1, 5) + .13 * n(4.7, 6));
    lookAt(x, y, z, x + Math.sin(aa) * Math.cos(bb), y + Math.cos(aa) * Math.cos(bb), z + Math.sin(bb), j * .5 * n(.9, 7), V.matrix); V.fov = mixN(q.fov, q.fov2, q.fov2 === undefined ? 0 : sst((q.near ?? 10) * 3.2, q.near ?? 10, near));
  }
  private smooth = { x: 0, y: 0, z: 0 }; private aside = 0;
}
