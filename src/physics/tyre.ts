/** Grip of a tyre: one curve over the combined slip, so braking or wheelspin takes away side force and the other way round. */
import type { CarParams, GripSet } from './params.ts';
import { atan, sin, tan } from './num.ts';

/** Values of the ground below a wheel, mixed from tarmac, loose dirt and soft ground. */
export class Grip { mu = 1; peakX = .1; peakY = .15; shape = 1.4; stiff = 2; roll = .015; }

export function mixGrip(p: CarParams, water: number, dirt: number, soft: number, patch: number, speed: number, o: Grip) {
  const s = soft, d = dirt * (1 - s), t = 1 - s - d, T: GripSet = p.tarmac, D: GripSet = p.dirt, S: GripSet = p.soft;
  // water deeper than the tread carries a fast tyre: it swims up
  const swim = Math.min(1, Math.max(0, (water - .004) / .020)) * Math.min(1, Math.max(0, (speed - 9) / 20));
  o.mu = (T.mu * (1 - .05 * patch) * t + D.mu * d + S.mu * s) * (1 - .62 * swim); o.peakX = T.peakX * t + D.peakX * d + S.peakX * s; o.peakY = T.peakY * t + D.peakY * d + S.peakY * s; o.shape = T.shape * t + D.shape * d + S.shape * s; o.roll = T.roll * t + D.roll * d + S.roll * s; o.stiff = tan(Math.PI / 2 / o.shape);
}

/** Force along (out[0]) and across (out[1]) for slips sx, sy (0 … about 1) at the load N. */
export function tyreForce(p: CarParams, g: Grip, sx: number, sy: number, N: number, out: Float64Array) {
  const over = N / p.loadRef - 1, mu = g.mu * (1 - p.loadFade * Math.min(over, 4)), grow = 1 + .10 * Math.min(Math.max(over, -.8), 2); let px = g.peakX * grow, py = g.peakY * grow, a = sx / px, b = sy / py, r = Math.sqrt(a * a + b * b); if (r < 1e-9) { out[0] = out[1] = 0; return; }
  if (r > 1) { const k = Math.min(1, (r - 1) * .35), m = (px + py) * .5; px += (m - px) * k; py += (m - py) * k; a = sx / px; b = sy / py; r = Math.sqrt(a * a + b * b); }          // a sliding tyre pushes straight against its movement
  const F = mu * N * sin(g.shape * atan(g.stiff * r)) / r; out[0] = F * a; out[1] = F * b;
}
