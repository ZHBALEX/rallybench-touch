/** Head of the driver: the helmet is a weight on a neck. The numbers are those of the film (drive.py), but here it follows the live forces. */
import type { Car } from '../physics/car.ts';
import { centrePoint } from '../world/track.ts';
import { turn } from '../physics/state.ts';
import { DT, G } from '../physics/params.ts';
import { clamp, sst, vnoise } from './mat.ts';

const RAD = Math.PI / 180;
class Mass { x = 0; v = 0; private k: number; private c: number; constructor(hz: number, damp: number) { const w = 2 * Math.PI * hz; this.k = w * w; this.c = 2 * damp * w; } step(goal: number) { this.v += (this.k * (goal - this.x) - this.c * this.v) * DT; this.x += this.v * DT; return this.x; } }

export class Helmet {
  /** rad: turned to the right, nods up, leans to the right */
  yaw = 0; pitch = 0; roll = 0;
  private a = new Mass(1.7, .42); private b = new Mass(2.6, .35); private c = new Mass(1.3, .8); private P = centrePoint(); private look = 0; private tick = 0;
  reset() { for (const m of [this.a, this.b, this.c]) m.x = m.v = 0; this.look = 0; this.tick = 0; }

  /** One step of the physics. */
  step(c: Car) {
    if (this.tick++ % 16 === 0) { const v = c.speed; if (v > 4) { const s = Math.min(c.s + 1.4 * Math.max(v, 8), c.track.length), p = c.track.sample(s, this.P), x = p.x + Math.cos(p.heading) * p.lineD, y = p.y - Math.sin(p.heading) * p.lineD; this.look = clamp(turn(c.yaw, Math.atan2(x - c.pos[0], y - c.pos[1])) * .85, -.62, .62) * sst(4, 9, v); } else this.look *= .9; }
    // a hit throws the head against the belts
    const J = c.jolt; if (J[0] || J[1]) { this.a.v -= clamp(J[0], -6, 6) * .6; this.b.v += clamp(J[1], -6, 6) * .9; }
    const t = c.t; this.roll = this.a.step(-c.acc[0] / G * 6.5 * RAD + .5 * RAD * vnoise(t * 1.1, 3.1, 21) * sst(1, 12, Math.abs(c.speed))); this.pitch = this.b.step(-c.acc[1] / G * 7.5 * RAD - clamp(c.acc[2], -14, 14) / G * 2.6 * RAD); this.yaw = this.c.step(this.look + 1.2 * RAD * vnoise(t * .7, 6.2, 22));
  }
}
