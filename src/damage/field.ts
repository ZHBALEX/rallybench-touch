/** How far a dent moves a point of the car. The same formula stands in render/wgsl/dent.wgsl: change both. */
import type { Dent } from './types.ts';

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** How deep the metal behind the place gives way (metres along the push): long in front of the engine, short in front of a wheel. */
export function reach(x: number, z: number, nx: number, ny: number, nz: number): number {
  const wheel = sst(.42, .62, Math.abs(x)) * (1 - sst(.64, .84, z)), long = ny < 0 ? 1.15 - .69 * wheel : .75 - .45 * wheel; return long * ny * ny + .42 * nx * nx + .5 * nz * nz;
}
/** The deepest dent that one blow leaves at this place; several add up until `gives()` ends it. */
export function deepest(x: number, y: number, nx: number, ny: number, nz: number): number {
  const a = Math.abs(x), wheel = 1 - sst(.30, .52, Math.min(Math.abs(y - 1.23), Math.abs(y + 1.23))), front = .44 - .15 * sst(.35, .75, a), rear = .34 - .16 * sst(.4, .8, a), side = .17 - .10 * wheel; return (ny < 0 ? front : rear) * ny * ny + side * nx * nx + (nz < 0 ? .19 : .03) * nz * nz;
}
/** Metres that the point q (at rest) is pushed along n by this dent when it is `depth` deep. */
export function press(D: Dent, depth: number, qx: number, qy: number, qz: number): number {
  let wx = qx - D.x, wy = qy - D.y, wz = qz - D.z; const { nx, ny, nz, ux, uy, uz } = D; let lx = uy * nz - uz * ny, ly = uz * nx - ux * nz, lz = ux * ny - uy * nx; const ll = 1 / Math.max(Math.hypot(lx, ly, lz), 1e-6); lx *= ll; ly *= ll; lz *= ll;
  // the obstacle has moved along the body from the place to place + s: take the nearest point of that way
  const ss = D.sx * D.sx + D.sy * D.sy + D.sz * D.sz; if (ss > 1e-6) { const k = clamp((wx * D.sx + wy * D.sy + wz * D.sz) / ss, 0, 1); wx -= D.sx * k; wy -= D.sy * k; wz -= D.sz * k; }
  const a = wx * nx + wy * ny + wz * nz; let b = Math.abs(wx * lx + wy * ly + wz * lz); const h = wx * ux + wy * uy + wz * uz, round = D.top < 0; if (round) b = Math.hypot(b, h);
  const r = D.r, W = .30 + .95 * depth + .35 * Math.min(r, .6), f = 1 - Math.min(b / W, 1), wrap = depth * f * Math.sqrt(Math.sqrt(f)), cyl = b < r ? depth - r + Math.sqrt(r * r - b * b) : 0; let T = Math.max(wrap, cyl); if (!round) T *= 1 - sst(0, .10 + .5 * depth, h - D.top); if (T <= 0) return 0;
  if (a <= 0) return T - .85 * a * Math.min(1, T / .03); const S = reach(qx, qz, nx, ny, nz), k = 1 - a / S; return k <= 0 ? 0 : T * Math.pow(k, 1.15);
}
/** Growth of a dent over the time, 0 … 1. */
export function grown(D: Dent, t: number): number { if (t < D.t0) return 0; const T = Math.max(D.t1 - D.t0, .05 + .12 * D.depth), g = Math.min(1, (t - D.t0) / T); return 1 - (1 - g) * (1 - g); }
/** How far the car gives way at this place at most, whatever hits it, seen from outside: roof and pillars fold by a foot, the doors nearly as far. The picture has it per vertex, with tyres and driver: `room` in hurt.pack, cage() in pipeline/car/hurt.py. */
export function gives(x: number, y: number, z: number): number { const side = .19 + .08 * sst(.45, .7, z), low = side + (.51 - side) * Math.max(sst(.8, 1.3, y), sst(1.2, 1.55, -y)); return low + (.3 - low) * sst(.8, .98, z); }
/** Displacement of a point by all dents of a list at the time t. A second dent in the same direction only makes the first one deeper, one from another side comes on top. */
export function displace(list: readonly Dent[], t: number, q: readonly number[], out: number[] = [0, 0, 0]): number[] {
  out[0] = out[1] = out[2] = 0; for (const D of list) { const g = grown(D, t); if (g <= 0) continue; const m = press(D, D.depth * g, q[0], q[1], q[2]), c = Math.max(0, out[0] * D.nx + out[1] * D.ny + out[2] * D.nz); if (m > c) { out[0] += D.nx * (m - c); out[1] += D.ny * (m - c); out[2] += D.nz * (m - c); } } const l = Math.hypot(out[0], out[1], out[2]); if (l > .01) { const k = Math.pow(1 + (l / gives(q[0], q[1], q[2])) ** 4, -.25); out[0] *= k; out[1] *= k; out[2] *= k; } return out;
}
