/** The steering wheel that one sees, with the hands and arms on it. The front wheels answer a key at once, hands cannot: they start softly, never turn the rim faster than `speed` and make small corrections slowly.
 * Only for the picture: the car never reads it, so nothing here delays the steering. */
import { DT } from './params.ts';

export const RIM = {
  /** largest angle, degrees; how far the rim turns for one degree of the front wheels around the middle */
  most: 108, ratio: 9,
  /** fastest turn, °/s, and how quickly that speed may change, °/s² */
  speed: 330, push: 2400,
  /** share of the missing angle that is made up per second: for a small correction and for a large turn; what counts as small and large, degrees */
  calm: 5.5, quick: 9, small: 10, large: 60,
};

const DEG = 180 / Math.PI;
/** Angle of the rim for an angle of the front wheels, rad → degrees: `ratio` around the middle, less and less towards the lock. */
export function rimAngle(steer: number, steerMax: number): number { const x = Math.min(1, Math.abs(steer) / steerMax), k = RIM.ratio * steerMax * DEG / RIM.most; return Math.sign(steer) * RIM.most * (1 - (1 - x) ** k); }

export class Rim {
  /** degrees, + = right, and degrees per second */
  x = 0; v = 0;
  /** The car was put somewhere else. */
  set(x = 0) { this.x = x; this.v = 0; }
  /** One step of the physics; goal in degrees. */
  step(goal: number) {
    const miss = goal - this.x, far = Math.abs(miss), t = Math.min(1, Math.max(0, (far - RIM.small) / (RIM.large - RIM.small))), rate = RIM.calm + (RIM.quick - RIM.calm) * t * t * (3 - 2 * t);
    // not faster than what can be stopped again before the goal
    const want = Math.sign(miss) * Math.min(RIM.speed, far * rate, Math.sqrt(1.4 * RIM.push * far)), most = RIM.push * DT; this.v += Math.min(most, Math.max(-most, want - this.v)); this.x += this.v * DT; return this.x;
  }
}
