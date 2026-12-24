/** The wiper: when it runs, how it moves (motion law of the film), where its parts are. Angles in radians, 0 = straight up, negative = towards the driver. */
import { SURFACE } from './surface';
import { mat4, type Mat4 } from '../core/math';

const W = SURFACE.wiper, SPAN = W.end - W.park, PEAK = Math.abs(SPAN) * 1.3;
export type WiperMode = 'off' | 'interval' | 'slow' | 'fast';
/** seconds per stroke and pause in the parked position */
const LAW: Record<WiperMode, [number, number]> = { off: [W.stroke * 1.35, 1e9], interval: [W.stroke * 1.35, 1.9], slow: [W.stroke * 1.3, .32], fast: [W.stroke, W.pause] };

/** Way of the arm 0 … 1 during a stroke; the third harmonic flattens the speed in the middle. */
const way = (s: number) => .5 * (1 - Math.cos(Math.PI * s) + W.flat / 3 * (1 - Math.cos(3 * Math.PI * s))) / (1 + W.flat / 3);
const slope = (s: number) => .5 * Math.PI * (Math.sin(Math.PI * s) + W.flat * Math.sin(3 * Math.PI * s)) / (1 + W.flat / 3);

/** hinge, z, pitch: turn of the spring arm, height and tilt of the blade (see wiperFrames). bend, lip: weights of the two shapes of the blade in glass.pack. */
export interface WiperPose { angle: number; hinge: number; z: number; pitch: number; bend: number; lip: number }

export class Wiper {
  /** angle at which the rubber touches the glass and its speed, rad/s */
  angle: number = W.park; speed = 0;
  /** 0 parked, 0 … 0.5 on the way to the passenger side, 0.5 … 1 on the way back */
  phase = 0;
  /** strokes since the start (two per cycle); goes up at each turning point */
  strokes = 0;
  mode: WiperMode = 'off';
  /** seconds since the last turning point */
  sinceTurn = 1; private t = 0; private clock = 0; private law = LAW.fast; private going = false; private wish = false;

  /** Parked, as at the start. */
  reset() { this.angle = W.park; this.speed = this.phase = this.strokes = this.t = this.clock = 0; this.sinceTurn = 1; this.going = this.wish = false; this.mode = 'off'; }

  /** Mode for an amount of rain, with some hysteresis. */
  choose(rain: number): WiperMode {
    const up = { off: .03, interval: .14, slow: .30, fast: 9 }, down = { off: -1, interval: .015, slow: .09, fast: .22 }, order: WiperMode[] = ['off', 'interval', 'slow', 'fast']; let i = order.indexOf(this.mode);
    while (i < 3 && rain > up[order[i]]) i++; while (i > 0 && rain < down[order[i]]) i--; return order[i];
  }
  /** One wipe at once, for example after a splash. */
  flick() { this.wish = true; }

  /** Goes on by h seconds; speed of the car in m/s makes the blade flutter. A stroke that has begun is always finished. */
  step(h: number, carSpeed: number) {
    const old = this.angle; this.clock += h; this.t += h; this.sinceTurn += h;
    if (!this.going) { const next = LAW[this.mode]; if (this.mode !== 'off' && this.t >= next[1] || this.wish) { this.going = true; this.wish = false; this.law = this.mode === 'off' ? LAW.fast : next; this.t = this.mode === 'off' ? 0 : Math.min(this.t - next[1], h); this.sinceTurn = this.t; this.strokes++; } }
    let arm: number = W.park, omega = 0; const T = this.law[0];
    if (this.going) {
      if (this.t >= 2 * T) { this.t -= 2 * T; this.going = false; this.phase = 0; this.sinceTurn = this.t; }
      else { const back = this.t >= T, s = back ? 2 - this.t / T : this.t / T; if (back && this.phase < .5) { this.strokes++; this.sinceTurn = this.t - T; } this.phase = this.t / (2 * T); arm = W.park + SPAN * way(s); omega = SPAN * slope(s) / T * (back ? -1 : 1); }
    }
    // friction holds the blade back, wind and friction make it flutter
    const k = Math.abs(omega) / (PEAK / W.stroke), c = this.clock * 2 * Math.PI, flutter = .0011 * (.5 + carSpeed / 40) * (Math.sin(23.7 * c) + .6 * Math.sin(37.1 * c + 1.3)) * k ** .7;
    this.angle = arm - W.lag * Math.tanh(omega / 1.6) * (.65 + .35 * k) + flutter; this.speed = h > 1e-6 ? (this.angle - old) / h : 0;
  }
  /** Direction of the running stroke: +1 to the passenger side, −1 back, 0 parked. */
  get direction() { return !this.going ? 0 : this.phase < .5 ? 1 : -1; }

  /** Values of the moving parts for an angle. The rubber lip leans away from the motion and flips over at the turning points. */
  pose(angle = this.angle): WiperPose {
    const p = W.poses, x = Math.min(Math.max((angle - p.angle0) / p.step, 0), p.z.length - 1.001), i = Math.floor(x), f = x - i, g = (a: number[]) => a[i] + (a[i + 1] - a[i]) * f, turn = Math.min(this.sinceTurn / .05, 1), k = 2 * turn * turn * (3 - 2 * turn) - 1;
    return { angle, hinge: g(p.hinge), z: g(p.z), pitch: g(p.pitch), bend: g(p.bend), lip: this.direction ? this.direction * k : -1 };
  }
}

const root = (() => { const m = mat4.create(), c = [W.up, W.right, W.axis]; for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) m[k * 4 + i] = c[k][i]; m[12] = W.pivot[0]; m[13] = W.pivot[1]; m[14] = W.pivot[2]; return m; })();
const R_HINGE = .060, Z_HINGE = .0270, R_PIN = .400;
/** Frames of the parts in car space: arm (turns about the pivot), hinge (spring arm), blade. */
export function wiperFrames(p: { angle: number; hinge: number; z: number; pitch: number }): { arm: Mat4; hinge: Mat4; blade: Mat4 } {
  const arm = mat4.create(), hinge = mat4.create(), blade = mat4.create(), t = mat4.create();
  mat4.axisAngle(t, 0, 0, 1, p.angle); mat4.mul(arm, root, t);
  mat4.axisAngle(t, 0, 1, 0, p.hinge); t[12] = R_HINGE; t[14] = Z_HINGE; mat4.mul(hinge, arm, t);
  mat4.axisAngle(t, 0, 1, 0, p.pitch); t[12] = R_PIN; t[14] = p.z; mat4.mul(blade, arm, t); return { arm, hinge, blade };
}
