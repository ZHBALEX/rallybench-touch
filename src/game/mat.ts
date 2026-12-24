/** Small matrix helpers of the cameras. 4 x 4, column-major, 64 bit. Camera space: X right, Y up, −Z forward. */
export type M4 = Float64Array;
export const m4 = (): M4 => { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
export function mul(a: M4, b: M4, o: M4): M4 { for (let c = 0; c < 16; c += 4) { const x = b[c], y = b[c + 1], z = b[c + 2], w = b[c + 3]; for (let r = 0; r < 4; r++) T[c + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w; } o.set(T); return o; }
const T = new Float64Array(16);

/** Car to world: T(x, y, z) · Rz(−yaw) · Rx(pitch) · Ry(roll). */
export function carMatrix(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, o: M4): M4 {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch), sr = Math.sin(roll), cr = Math.cos(roll);
  o[0] = cy * cr + sy * sr * sp; o[1] = -sy * cr + cy * sr * sp; o[2] = -sr * cp; o[3] = 0; o[4] = sy * cp; o[5] = cy * cp; o[6] = sp; o[7] = 0; o[8] = cy * sr - sy * cr * sp; o[9] = -sy * sr - cy * cr * sp; o[10] = cr * cp; o[11] = 0; o[12] = x; o[13] = y; o[14] = z; o[15] = 1; return o;
}

/** Camera at p that looks at t; roll in rad, + = the picture leans to the right. */
export function lookAt(px: number, py: number, pz: number, tx: number, ty: number, tz: number, roll: number, o: M4): M4 {
  let zx = px - tx, zy = py - ty, zz = pz - tz; const l = 1 / Math.max(Math.hypot(zx, zy, zz), 1e-9); zx *= l; zy *= l; zz *= l; let xx = -zy, xy = zx; const h = 1 / Math.max(Math.hypot(xx, xy), 1e-9); xx *= h; xy *= h; const yx = -zz * xy, yy = zz * xx, yz = zx * xy - zy * xx, c = Math.cos(roll), s = Math.sin(roll);
  o[0] = xx * c + yx * s; o[1] = xy * c + yy * s; o[2] = yz * s; o[3] = 0; o[4] = yx * c - xx * s; o[5] = yy * c - xy * s; o[6] = yz * c; o[7] = 0; o[8] = zx; o[9] = zy; o[10] = zz; o[11] = 0; o[12] = px; o[13] = py; o[14] = pz; o[15] = 1; return o;
}

/** m = m · T(x, y, z) · Rx(a) · Ry(b) · Rz(c) */
export function nudge(m: M4, x: number, y: number, z: number, a: number, b: number, c: number): M4 {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  Q[0] = cb * cc; Q[1] = ca * sc + sa * sb * cc; Q[2] = sa * sc - ca * sb * cc; Q[3] = 0; Q[4] = -cb * sc; Q[5] = ca * cc - sa * sb * sc; Q[6] = sa * cc + ca * sb * sc; Q[7] = 0; Q[8] = sb; Q[9] = -sa * cb; Q[10] = ca * cb; Q[11] = 0; Q[12] = x; Q[13] = y; Q[14] = z; Q[15] = 1; return mul(m, Q, m);
}
const Q = new Float64Array(16);

/** Value noise of the film (route.py: vnoise), −1 … 1. The same numbers come out, so the camera trembles like in the film. */
export function vnoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return (hash(ix, iy, seed) * (1 - fx) + hash(ix + 1, iy, seed) * fx) * (1 - fy) + (hash(ix, iy + 1, seed) * (1 - fx) + hash(ix + 1, iy + 1, seed) * fx) * fy;
}
function hash(a: number, b: number, seed: number) { let q = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 2246822519 | 0)) >>> 0; q = Math.imul(q ^ (q >>> 13), 1274126177) >>> 0; return ((q ^ (q >>> 16)) >>> 0) / 4294967295 * 2 - 1; }

export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
export const sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Piecewise linear curve through [x, y] points. */
export function curve(k: readonly (readonly [number, number])[], x: number): number { if (x <= k[0][0]) return k[0][1]; for (let i = 1; i < k.length; i++) if (x <= k[i][0]) { const [a, p] = k[i - 1], [b, q] = k[i]; return p + (q - p) * (x - a) / (b - a); } return k[k.length - 1][1]; }
