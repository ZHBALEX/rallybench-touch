/** Column-major 4 x 4 matrices (WGSL order) and small vectors. Doubles on the CPU, floats go to the GPU. */
export type Mat4 = Float64Array;
export type Vec3 = [number, number, number];

export const clamp = (x: number, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const DEG = Math.PI / 180;

export const mat4 = {
  create(): Mat4 { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  copy(o: Mat4, a: ArrayLike<number>) { for (let i = 0; i < 16; i++) o[i] = a[i]; return o; },
  mul(o: Mat4, a: ArrayLike<number>, b: ArrayLike<number>): Mat4 {
    const r = TMP; for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) r[c * 4 + i] = a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3];
    for (let i = 0; i < 16; i++) o[i] = r[i]; return o;
  },
  /** Inverse of a rotation + translation (no scale). */
  invRigid(o: Mat4, a: ArrayLike<number>): Mat4 {
    const x = a[12], y = a[13], z = a[14], r = [a[0], a[4], a[8], a[1], a[5], a[9], a[2], a[6], a[10]];
    o[0] = r[0]; o[1] = r[1]; o[2] = r[2]; o[3] = 0; o[4] = r[3]; o[5] = r[4]; o[6] = r[5]; o[7] = 0; o[8] = r[6]; o[9] = r[7]; o[10] = r[8]; o[11] = 0;
    // rows of a are the columns of the inverse
    o[0] = r[0]; o[4] = r[3]; o[8] = r[6]; o[1] = r[1]; o[5] = r[4]; o[9] = r[7]; o[2] = r[2]; o[6] = r[5]; o[10] = r[8];
    o[12] = -(o[0] * x + o[4] * y + o[8] * z); o[13] = -(o[1] * x + o[5] * y + o[9] * z); o[14] = -(o[2] * x + o[6] * y + o[10] * z); o[15] = 1; return o;
  },
  invert(o: Mat4, m: ArrayLike<number>): Mat4 {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7], a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d; return o;
  },
  /** Reversed depth with the far plane at infinity: z = near / distance. tanX, tanY = half extents at distance 1; jx, jy = shift in NDC units. */
  perspective(o: Mat4, tanX: number, tanY: number, near: number, jx = 0, jy = 0): Mat4 { o.fill(0); o[0] = 1 / tanX; o[5] = 1 / tanY; o[8] = -jx; o[9] = -jy; o[11] = -1; o[14] = near; return o; },
  /** Orthographic, reversed depth: z = 1 at `near`, 0 at `far` (distances along -Z). */
  ortho(o: Mat4, l: number, r: number, b: number, t: number, near: number, far: number): Mat4 { o.fill(0); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = 1 / (far - near); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = far / (far - near); o[15] = 1; return o; },
  translation(o: Mat4, x: number, y: number, z: number): Mat4 { o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; o[12] = x; o[13] = y; o[14] = z; return o; },
  /** Rotation about a unit axis. */
  axisAngle(o: Mat4, ax: number, ay: number, az: number, a: number): Mat4 {
    const s = Math.sin(a), c = Math.cos(a), t = 1 - c; o.fill(0); o[0] = t * ax * ax + c; o[1] = t * ax * ay + s * az; o[2] = t * ax * az - s * ay; o[4] = t * ax * ay - s * az; o[5] = t * ay * ay + c; o[6] = t * ay * az + s * ax; o[8] = t * ax * az + s * ay; o[9] = t * ay * az - s * ax; o[10] = t * az * az + c; o[15] = 1; return o;
  },
  /** Camera to world matrix from position, view direction and up. Looks along -Z. */
  lookAlong(o: Mat4, eye: Vec3, dir: Vec3, up: Vec3): Mat4 { const f = norm(dir), r = norm(cross(f, up)), u = cross(r, f); o[0] = r[0]; o[1] = r[1]; o[2] = r[2]; o[3] = 0; o[4] = u[0]; o[5] = u[1]; o[6] = u[2]; o[7] = 0; o[8] = -f[0]; o[9] = -f[1]; o[10] = -f[2]; o[11] = 0; o[12] = eye[0]; o[13] = eye[1]; o[14] = eye[2]; o[15] = 1; return o; },
};
const TMP = new Float64Array(16);

export const cross = (a: ArrayLike<number>, b: ArrayLike<number>): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: ArrayLike<number>): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const transformPoint = (m: ArrayLike<number>, p: ArrayLike<number>): Vec3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
export const transformDir = (m: ArrayLike<number>, p: ArrayLike<number>): Vec3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]];

/** Car space to world: T(x, y, z) · Rz(-yaw) · Rx(pitch) · Ry(roll). */
export function bodyMatrix(o: Mat4, x: number, y: number, z: number, yaw: number, pitch: number, roll: number): Mat4 {
  const c = Math.cos(-yaw), s = Math.sin(-yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // Rx(pitch) · Ry(roll) by columns, then turned about Z
  const m = [cr, sp * sr, -cp * sr, 0, cp, sp, sr, -sp * cr, cp * cr];
  for (let i = 0; i < 3; i++) { const a = m[i * 3], b = m[i * 3 + 1]; o[i * 4] = c * a - s * b; o[i * 4 + 1] = s * a + c * b; o[i * 4 + 2] = m[i * 3 + 2]; o[i * 4 + 3] = 0; }
  o[12] = x; o[13] = y; o[14] = z; o[15] = 1; return o;
}

/** Halton sequence for the sub-pixel jitter. */
export function halton(i: number, base: number) { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; }
