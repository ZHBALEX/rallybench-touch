/** Any moment of the film as a state of the game: camera, car and light of a frame of one of its shots. For comparison with the original (/?film=150). */
import type { CarState, HudState } from '../types';
import { bodyMatrix, mat4 } from '../core/math';
import { newCarState } from '../physics/state';
import { CAR } from '../physics/params';
import { newWeather } from '../game/stage';
import { runPoint, type ShotMeta, type Track } from '../world/track';
import type { Moment } from './frame';

const RAD = Math.PI / 180, clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

export class FilmMoment implements Moment {
  readonly car: CarState = newCarState(); readonly events = []; readonly weather = newWeather(); readonly view = { mode: 'cockpit' as Moment['view']['mode'], matrix: mat4.create(), fov: 66, inCar: mat4.create() as Float64Array | null, car: mat4.create(), cut: true, shot: '' };
  /** for the display on the steering wheel */
  readonly hud: HudState = { phase: 'drive', countdown: 0, time: 0, penalties: 0, speed: 0, gear: 5, rpm: 0, progress: 0, toGo: 0, splits: [], best: null, note: null, wrongWay: false, offRoad: false, result: null, fps: 30 };
  readonly shot: ShotMeta; private r = runPoint(); private shifts: { t: number; up: boolean }[] = [];

  constructor(private track: Track, readonly name = 'hero') {
    const shots = track.runMeta?.shots ?? {}; if (!shots[name]) throw new Error(`the film has no shot "${name}", only ${Object.keys(shots).join(', ')}`); this.shot = shots[name];
    let g = 0; for (let k = 0; k < track.runMeta!.n; k++) { const t = k / track.runMeta!.hz, n = track.runAt(t, this.r).gear; if (k && n !== g) this.shifts.push({ t, up: n > g }); g = n; }
  }
  get frames() { return this.shot.n; }

  /** frame 1 … n as in the film, fractions are allowed */
  set(frame: number): this {
    const sh = this.shot, f = clamp(frame, 1, sh.n), t = sh.t0 + (f - 1) / sh.fps, r = this.track.runAt(t, this.r), c = this.car, v = this.view, w = this.weather;
    c.t = t; c.s = r.s; c.d = r.d; c.x = r.x; c.y = r.y; c.z = r.z; c.yaw = r.yaw; c.pitch = r.pitch; c.roll = r.roll; c.speed = r.v; c.vx = r.v * Math.sin(r.yaw + r.slide); c.vy = r.v * Math.cos(r.yaw + r.slide); c.ax = r.ax; c.ay = r.ay; c.az = r.acz; c.yawRate = r.yawRate;
    c.steerWheel = clamp(r.wheel, -108, 108); c.gear = r.gear; c.rpm = r.rpm; c.throttle = r.ax > -1 ? .8 : 0; c.brake = r.ax < -2.2 ? .6 : 0; c.headYaw = r.headYaw; c.headPitch = r.headPitch; c.headRoll = r.headRoll;
    let lever = 0; for (const s of this.shifts) lever += (s.up ? 1 : -1) * Math.exp(-(((t - s.t) / .045) ** 2)); c.shifter = 7.5 * RAD * lever + .0011 * clamp(r.acz, -9, 9);
    for (let k = 0; k < 4; k++) { const q = c.wheels[k], x = k & 1 ? CAR.trackHalf : -CAR.trackHalf, y = k < 2 ? 1.18 : -1.28; q.spin = k < 2 ? r.spinF : r.spinR; q.spinVel = r.v / CAR.tyreR; q.steer = k < 2 ? r.steer : 0; q.heave = clamp(r.wz[k] - (r.z + y * r.pitch - x * r.roll), -.11, .13); q.z = r.wz[k]; }
    // ---- light: closed clouds, or the sun of this shot with its keys
    const S = sh.sun; let k = 0; if (S) { const K = S.keys; k = K[K.length - 1].k; if (f <= K[0].frame) k = K[0].k; else for (let i = 1; i < K.length; i++) if (f <= K[i].frame) { k = K[i - 1].k + (K[i].k - K[i - 1].k) * (f - K[i - 1].frame) / (K[i].frame - K[i - 1].frame); break; } }
    w.sun = k; w.sunAzimuth = (S?.azimuth ?? -41) * RAD; w.sunElevation = (S?.elevation ?? 9) * RAD; w.fog = 1; w.sky = 1; w.rain = this.name === 'final' ? 0 : r.rain;   // the last shot is the evening after the rain
    // ---- camera: between two frames of the film the matrix is blended, they are close together
    const i = Math.min(Math.floor(f), sh.n - 1) || 1, u = f - i, a = this.track.filmCamera(this.name, i), b = this.track.filmCamera(this.name, Math.min(i + 1, sh.n)), m = v.matrix; for (let q = 0; q < 16; q++) m[q] = a[q] + (b[q] - a[q]) * u;
    for (let q = 0; q < 12; q += 4) { const l = 1 / Math.hypot(m[q], m[q + 1], m[q + 2]); m[q] *= l; m[q + 1] *= l; m[q + 2] *= l; }
    v.fov = this.track.filmFov(this.name, Math.round(f)); v.mode = sh.inside ? 'cockpit' : 'trackside'; bodyMatrix(v.car, r.x, r.y, r.z, r.yaw, r.pitch, r.roll); if (sh.inside) { v.inCar ??= mat4.create(); mat4.invRigid(v.inCar, v.car); mat4.mul(v.inCar, v.inCar, m); } else v.inCar = null;
    const h = this.hud; h.time = t; h.speed = r.v; h.gear = r.gear; h.rpm = r.rpm; h.progress = r.s / this.track.length; h.toGo = this.track.length - r.s; return this;
  }
}
