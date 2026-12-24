/** A camera as the shaders need it. Everything is relative to the camera position, so 32 bit floats are enough far away from the origin. */
import { mat4, type Mat4 } from '../core/math';
import { VIEW_BYTES } from './layouts';

export type ViewKind = 0 | 1 | 2 | 3;      // main, mirror, cube, shadow
export interface Lens { tanX: number; tanY: number; near: number }

export class ViewData {
  readonly f = new Float32Array(VIEW_BYTES / 4); readonly camera = mat4.create(); readonly pos = new Float64Array(3); readonly forward = new Float64Array(3); lens: Lens = { tanX: 1, tanY: 1, near: .1 }; readonly still = mat4.create(); private rot = mat4.create(); private proj = mat4.create(); private vp = mat4.create(); private inv = mat4.create();
  private prevStill: Mat4 | null = null; private prevPos = new Float64Array(3); private jitter = [0, 0]; jumped = true;

  /** Next frame: camera matrix (camera to world, looks along -Z), opening of the lens, size of the picture, shift in pixels. */
  set(camera: ArrayLike<number>, lens: Lens, w: number, h: number, jx: number, jy: number, kind: ViewKind, lodScale: number, clip: ArrayLike<number> | null = null, custom: Mat4 | null = null) {
    const f = this.f, had = this.prevStill !== null; if (had) { mat4.copy(this.prevStill!, this.still); this.prevPos.set(this.pos); } const pj = this.jitter;
    mat4.copy(this.camera, camera); this.pos.set([camera[12], camera[13], camera[14]]); this.lens = lens; mat4.copy(this.rot, camera); this.rot[12] = this.rot[13] = this.rot[14] = 0; const back = mat4.create(); mat4.invert(back, this.rot);
    if (custom) { mat4.copy(this.still, custom); mat4.copy(this.vp, custom); } else { mat4.mul(this.still, mat4.perspective(this.proj, lens.tanX, lens.tanY, lens.near), back); mat4.mul(this.vp, mat4.perspective(this.proj, lens.tanX, lens.tanY, lens.near, jx * 2 / w, -jy * 2 / h), back); }
    if (!had) { this.prevStill = mat4.copy(mat4.create(), this.still); this.prevPos.set(this.pos); } this.jumped = !had || Math.hypot(this.pos[0] - this.prevPos[0], this.pos[1] - this.prevPos[1], this.pos[2] - this.prevPos[2]) > 8;
    // the far plane lies at infinity: the inverse of the projection exists all the same
    mat4.invert(this.inv, this.vp); f.set(this.vp, 0); f.set(this.still, 16); f.set(this.prevStill!, 32); f.set(this.inv, 48);
    f[64] = this.pos[0]; f[65] = this.pos[1]; f[66] = this.pos[2]; f[67] = lens.near; f[68] = this.pos[0] - this.prevPos[0]; f[69] = this.pos[1] - this.prevPos[1]; f[70] = this.pos[2] - this.prevPos[2]; f[71] = kind;
    f.set([camera[0], camera[1], camera[2], lens.tanX, camera[4], camera[5], camera[6], lens.tanY, -camera[8], -camera[9], -camera[10], lodScale, w, h, 1 / w, 1 / h, jx / w, jy / h, pj[0], pj[1]], 72); this.forward.set([-camera[8], -camera[9], -camera[10]]); this.jitter = [jx / w, jy / h];
    // planes from the still matrix: left, right, bottom, top, near, (none)
    const m = this.still, row = (i: number) => [m[i], m[4 + i], m[8 + i], m[12 + i]], r0 = row(0), r1 = row(1), r2 = row(2), r3 = row(3), pl = custom ? [r3.map((v, i) => v + r0[i]), r3.map((v, i) => v - r0[i]), r3.map((v, i) => v + r1[i]), r3.map((v, i) => v - r1[i]), r2, r2] : [r3.map((v, i) => v + r0[i]), r3.map((v, i) => v - r0[i]), r3.map((v, i) => v + r1[i]), r3.map((v, i) => v - r1[i]), r3, r3];
    pl.forEach((p, i) => { const l = Math.hypot(p[0], p[1], p[2]) || 1; f.set([p[0] / l, p[1] / l, p[2] / l, p[3] / l], 92 + i * 4); }); f.set(clip ?? [0, 0, 0, 0], 116);
  }
  reset() { this.prevStill = null; }
}
