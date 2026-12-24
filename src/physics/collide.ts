/** The body against the world: trees, stones, timber and posts as upright cylinders, banks and ground as a height field.
 *
 * A contact takes away the speed into the obstacle at once (impulse) and rubs along it; what is left of an overlap is pushed out bit by bit. So a car cannot get stuck in anything, and no contact can add energy. */
import type { Solid, StagePoint } from '../world/track.ts';
import { newTouch, type Touch } from '../damage/types.ts';
import type { Car } from './car.ts';
import { DT } from './params.ts';
import { turn as turnTo } from './state.ts';
import { cos, exp, hypot, sin } from './num.ts';

/** Points of the body that can touch the ground, car space: bumpers, sills, sump, roof, shoulders. */
const POINTS = new Float64Array([-.72, 1.96, .33, .72, 1.96, .33, -.72, -1.80, .36, .72, -1.80, .36, -.80, .55, .245, .80, .55, .245, -.80, -.55, .245, .80, -.55, .245, 0, 1.35, .205, 0, -1.0, .225, -.58, .20, 1.43, .58, .20, 1.43, -.57, -1.28, 1.43, .57, -1.28, 1.43, -.82, 1.2, .74, .82, 1.2, .74, -.80, -1.3, .90, .80, -1.3, .90]);
/** Radius of the corners of the body seen from above. Sheet metal gives way, so a trunk that is hit by a corner lets the car slip past. */
const ROUND = .42;
/** What a tree, stone or stack does to the car. `share` below: 1 = it stands in front of the middle of the car, 0 = it only touches the side.
 * Corner: the metal gives way. It takes a part of the speed (`crush`, grows with the share), leads the car past (`lead`, tangent of the push to the side) and turns it by `turn` of what the bare numbers would give.
 * Middle: the car stops, is thrown back (`back` + `spring` · speed, m/s) and swings its nose to the free side (`swing` + `swingV` · speed, rad/s), so that it stands beside the tree and one can drive on.
 * Slow car that pushes against something: it slides off to the free side, `wedge` = tangent of that push, `creep` = how fast the nose goes past (m/s) and with how much force (`shove`, N). `out` = how quickly it is moved out of the wood, m per step. */
const TREE = { crush: 12, lead: 1.2, turn: .25, back: 1.0, spring: .10, swing: 1.0, swingV: .09, swingMax: 3, wedge: 1.1, creep: 1.1, shove: 9e3, out: .008, middle: .5, stun: .55 };
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;

/** Bushes and young trees: the car goes through. Bending the stems takes a constant push, throwing them aside grows with the square of the speed: m/s², times thin + thick · radius; and how much a bush at one side turns the car, rad per metre. */
const BUSH = { thin: .3, thick: 1.6, bend: 1.5, sweep: .011, turn: .2 };

export class Collider {
  private car: Car; private near: Solid[] = []; private nx = 1e9; private ny = 1e9; private sd: StagePoint = { s: 0, d: 0 };
  /** things that broke away: 1 per index of track.solids, and the list in the order in which it happened */
  readonly broken: Uint8Array; readonly brokenList: number[] = [];
  /** 0 … 1: branches against the body */
  brush = 0;
  /** velocity of the car before the contacts of this step, world */
  readonly before = new Float64Array(3);
  /** what push() works against: index in track.solids, −1 = the ground, −2 = something that breaks away and tells it by itself */
  private at = -1;
  /** Somebody who wants to know where the body touches something (the dents in the picture). It is only told: nothing of the drive depends on it, and it must not change the car. The object is used again for the next touch. */
  onTouch: ((q: Touch) => void) | null = null; private told: Touch = newTouch();

  constructor(car: Car) { this.car = car; this.broken = new Uint8Array(car.track.solids.length); }

  /** Everything stands again. */
  mend() { this.broken.fill(0); this.brokenList.length = 0; }
  /** The car was put somewhere else. */
  moved() { this.sideOf = -1; this.nx = this.ny = 1e9; this.wait.fill(0); this.brush = 0; }

  /** Stop the movement of the body point r (car space, from the centre of mass) against the direction n (car space, away from the obstacle). most = largest impulse, N s; arm < 1 = the crumpled metal passes the push on nearer to the centre of mass, so it turns the car less. Returns the speed that was in it. */
  private push(rx: number, ry: number, rz: number, nx: number, ny: number, nz: number, bounce: number, rub: number, most = 1e9, arm = 1): number {
    const c = this.car, p = c.p, R = c.R, v = c.vel, w = c.rot, iM = 1 / (p.bodyMass + 4 * p.cornerMass), i0 = 1 / p.Ipitch, i1 = 1 / p.Iroll, i2 = 1 / p.Iyaw; rx *= arm; ry *= arm; rz *= arm; this.told.dv = 0;
    const vx = v[0] * R[0] + v[1] * R[1] + v[2] * R[2] + w[1] * rz - w[2] * ry, vy = v[0] * R[3] + v[1] * R[4] + v[2] * R[5] + w[2] * rx - w[0] * rz, vz = v[0] * R[6] + v[1] * R[7] + v[2] * R[8] + w[0] * ry - w[1] * rx, vn = vx * nx + vy * ny + vz * nz; if (vn >= 0) return 0;
    const a0 = ry * nz - rz * ny, a1 = rz * nx - rx * nz, a2 = rx * ny - ry * nx, J = Math.min(-vn * (1 + (vn < -1 ? bounce : 0)) / (iM + a0 * a0 * i0 + a1 * a1 * i1 + a2 * a2 * i2), most); let jx = J * nx, jy = J * ny, jz = J * nz;
    let tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz; const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (vt > 1e-4) { tx /= vt; ty /= vt; tz /= vt; const b0 = ry * tz - rz * ty, b1 = rz * tx - rx * tz, b2 = rx * ty - ry * tx, K = Math.min(rub * J, vt / (iM + b0 * b0 * i0 + b1 * b1 * i1 + b2 * b2 * i2)); jx -= K * tx; jy -= K * ty; jz -= K * tz; }
    const mx = jx * iM, my = jy * iM, mz = jz * iM; c.jolt[0] += mx; c.jolt[1] += my; c.jolt[2] += mz; v[0] += R[0] * mx + R[3] * my + R[6] * mz; v[1] += R[1] * mx + R[4] * my + R[7] * mz; v[2] += R[2] * mx + R[5] * my + R[8] * mz; w[0] += (ry * jz - rz * jy) * i0; w[1] += (rz * jx - rx * jz) * i1; w[2] += (rx * jy - ry * jx) * i2;
    if (vt > c.scrape) { c.scrape = vt; c.scrapeSolid = this.at === -2 ? -1 : this.at; } const took = J * iM, q = this.told; q.dv = took; q.sx = tx * vt; q.sy = ty * vt; q.sz = tz * vt; if (took > c.hit && this.at > -2) { c.hit = took; c.hitSolid = this.at; c.hitSide = clamp(rx / (.8 * arm), -1, 1); } return -vn;
  }

  /** After a push: r = place from the centre of mass, n = direction away from the obstacle, both in car space; top = height of the obstacle in car space. */
  private tell(solid: number, r: number, top: number, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number) {
    const q = this.told, f = this.onTouch; if (!f || q.dv <= 0) return; const p = this.car.p, R = this.car.R; q.solid = solid; q.r = r; q.top = top; q.x = rx; q.y = ry + p.cgY; q.z = rz + p.cgZ; q.nx = nx; q.ny = ny; q.nz = nz; q.ux = R[2]; q.uy = R[5]; q.uz = R[8]; f(q);
  }

  step() { this.before.set(this.car.vel); this.solids(); this.at = -1; this.ground(); }

  private solids() {
    const c = this.car, R = c.R, pos = c.pos, p = c.p; this.brush *= exp(-DT * 9);
    if ((pos[0] - this.nx) ** 2 + (pos[1] - this.ny) ** 2 > 1) { this.nx = pos[0]; this.ny = pos[1]; c.track.solidsNear(pos[0], pos[1], 4.2, this.near); }                      // the list holds for a metre
    const low = R[8] > 0 ? -R[8] * (p.cgZ - .19) : R[8] * .95, floor = p.cgZ - .19, hx = p.halfW - ROUND, y0 = p.tail + ROUND - p.cgY, y1 = p.nose - ROUND - p.cgY;
    for (let k = 0; k < this.near.length; k++) {
      const o = this.near[k]; if (this.broken[o.index]) continue; const dx = o.x - pos[0], dy = o.y - pos[1]; if (dx * dx + dy * dy > (2.4 + o.r) ** 2) continue;
      // the trunk in car space at the height of the bumper; the body is a rectangle with round corners
      const lx = dx * R[0] + dy * R[1], ly = dx * R[3] + dy * R[4], qx = lx < -hx ? -hx : lx > hx ? hx : lx, qy = ly < y0 ? y0 : ly > y1 ? y1 : ly; let ex = lx - qx, ey = ly - qy; const e = Math.sqrt(ex * ex + ey * ey); let deep: number;
      const up = o.top - (pos[2] + R[2] * qx + R[5] * qy + low); if (up < .02 || o.top - (o.r > .1 ? 5 : 3) * 9 > pos[2] + 2) continue;                                          // lower than the floor of the car
      if (e > 1e-6) { deep = o.r + ROUND - e; if (deep <= 0) continue; ex /= e; ey /= e; } else { const a = hx - Math.abs(lx), b = Math.min(ly - y0, y1 - ly); if (a < b) { ex = lx < 0 ? -1 : 1; ey = 0; deep = a + ROUND + o.r; } else { ex = 0; ey = ly - y0 < y1 - ly ? -1 : 1; deep = b + ROUND + o.r; } }
      // the obstacle stands upright: it pushes horizontally in the world, whatever the attitude of the car
      let wx = -(R[0] * ex + R[3] * ey), wy = -(R[1] * ex + R[4] * ey); const l = 1 / Math.max(hypot(wx, wy), 1e-6); wx *= l; wy *= l; const nx = R[0] * wx + R[1] * wy, ny = R[3] * wx + R[4] * wy, nz = R[6] * wx + R[7] * wy;
      const rz = clamp(up - floor - .05, .24 - p.cgZ, .02), rx = qx + ex * ROUND, ry = qy + ey * ROUND; this.at = o.kind === 'breaks' ? -2 : o.index;
      if (o.kind === 'fixed') {
        if (up < .34) {
          // a low stone or pipe: the car bumps over it, the sheet metal below the bumper takes a knock; a slow car shoves it out of the way
          if (deep < .5) { const k = up / .34, slow = clamp((hypot(c.vel[0], c.vel[1]) - 2) / 4, 0, 1); this.push(rx, ry, rz, nx * .9, ny * .9, nz * .9 + .44, 0, .3, (5e3 + 47e3 * slow) * k * k * DT, .77); this.tell(o.index, o.r, up + .19, rx, ry, rz, nx, ny, nz); } continue;
        }
        this.trunk(o, lx, ey, rx, ry, rz, wx, wy, deep); this.tell(o.index, o.r, up + .19, rx, ry, rz, nx, ny, nz);
      } else if (o.kind === 'breaks') {
        const v = c.vel, sp = hypot(v[0], v[1]), hit = this.push(rx, ry, rz, nx, ny, nz, 0, .2, (o.mass * 1.6 * sp + 6) * .5, .77); this.tell(o.index, o.r, up + .19, rx, ry, rz, nx, ny, nz); if (hit > .8 || deep > .12) { this.broken[o.index] = 1; this.brokenList.push(o.index); c.emitHit(Math.min(.5, .05 + o.mass * sp * .0016), rx / .8, o.index); }
      } else {
        const v = c.vel, sp = hypot(v[0], v[1]), a = Math.min(1, deep / .4) * (BUSH.thin + BUSH.thick * o.r) * (BUSH.bend + BUSH.sweep * sp * sp) * DT, k2 = Math.min(a, .2 * sp) / Math.max(sp, 1); v[0] -= v[0] * k2; v[1] -= v[1] * k2; c.rot[2] += (rx > 0 ? -1 : 1) * k2 * sp * BUSH.turn; this.brush = Math.max(this.brush, Math.min(1, deep / .4) * Math.min(1, sp / 14)); if (this.brush * 2 > c.scrape) { c.scrape = this.brush * 2; c.scrapeSolid = o.index; } c.hitSide = clamp(rx / .8, -1, 1);
      }
    }
  }

  /** Which way is free: −1 = to the left of the obstacle, +1 = to the right. The side on which most of the car already is; straight in front of the middle the side of the road, and it stays until the car is away. */
  private side = 0; private sideOf = -1;
  private free(o: Solid, lx: number): number {
    const c = this.car; if (this.sideOf === o.index && Math.abs(lx) < .45) return this.side; const off = turnTo(c.road.heading - Math.sign(c.d) * .9, c.yaw); this.sideOf = o.index; return this.side = Math.abs(lx) > .16 ? -Math.sign(lx) : off < 0 ? -1 : 1;
  }

  /** Something that stands: lx = how far it is to the right of the middle of the car, w = direction out of it in the world, r = place of the contact in car space. */
  private trunk(o: Solid, lx: number, ey: number, rx: number, ry: number, rz: number, wx: number, wy: number, deep: number) {
    const c = this.car, p = c.p, R = c.R, v = c.vel, pos = c.pos, sp = hypot(v[0], v[1]), along = sp > 1 ? Math.abs(v[0] * R[3] + v[1] * R[4]) / sp : 1, front = Math.abs(ey) * clamp((along - .6) / .3, 0, 1) * (R[8] > .5 ? 1 : 0), share = clamp((p.halfW + o.r - Math.abs(lx)) / p.halfW, 0, 1), fast = clamp((sp - 3) / 6, 0, 1), side = this.free(o, lx);
    // the push: straight out of the obstacle, with a part to the free side
    const q = front * (fast * TREE.lead * clamp((1 - share) / .25, 0, 1) + (1 - fast) * TREE.wedge), tx = R[0] * side, ty = R[1] * side, l = 1 / Math.max(hypot(wx + tx * q, wy + ty * q), 1e-6), ux = (wx + tx * q) * l, uy = (wy + ty * q) * l, nx = R[0] * ux + R[1] * uy, ny = R[3] * ux + R[4] * uy, nz = R[6] * ux + R[7] * uy;
    const h = clamp((share - TREE.middle) / .2, 0, 1), middle = front * fast * h * h * (3 - 2 * h), soft = front * (1 - middle), over = Math.max(0, share - .6), mass = p.bodyMass + 4 * p.cornerMass, most = soft > .02 ? (60e3 + 340e3 * share * share + sp * sp * (TREE.crush * share * share + 40 * over * over) * mass) * DT / soft : 1e9;
    const into = -(v[0] * ux + v[1] * uy), bounce = into > 5 ? middle * (TREE.spring + TREE.back / into) + (1 - middle) * .10 * share : .10 * share, vn = this.push(rx, ry * (1 - (1 - TREE.turn) * fast * front), rz, nx, ny, nz, bounce, .2, most, .74);
    if (middle > .02 && vn > 4) { c.rot[2] += (-side * Math.min(TREE.swing + TREE.swingV * vn, TREE.swingMax) - c.rot[2]) * middle; for (let i = 0; i < 4; i++) c.spinV[i] *= 1 - .85 * middle; c.drive.stun(TREE.stun * middle * Math.min(1, vn / 12)); }
    if (soft > 0 && vn > .6) { const k = vn * Math.min(1, .1 + share); if (k > c.hit) { c.hit = k; c.hitSolid = o.index; c.hitSide = clamp(rx / .6, -1, 1); } }
    // a car that stands against it with the foot down: the nose creeps past on the free side
    if (sp < 3 && Math.abs(ey) > .5 && c.drive.throttle > .15 && R[8] > .5) { const w = c.rot, iM = 1 / mass, i2 = 1 / p.Iyaw, vx = v[0] * R[0] + v[1] * R[1] + v[2] * R[2] - w[2] * ry, j = clamp((side * TREE.creep - vx) * side / (iM + ry * ry * i2), 0, TREE.shove * DT) * side; v[0] += R[0] * j * iM; v[1] += R[1] * j * iM; w[2] -= ry * j * i2; }
    const m = Math.min(deep * .22, .02 - (.02 - TREE.out) * front * fast * (1 - middle)); pos[0] += (wx + (ux - wx) * fast) * m; pos[1] += (wy + (uy - wy) * fast) * m;
  }

  /** steps until a point has to be looked at again: one that is high above the ground can wait */
  private wait = new Int32Array(POINTS.length / 3);
  private ground() {
    const c = this.car, R = c.R, pos = c.pos, p = c.p, g = c.track, close = 1 / ((Math.sqrt(c.vel[0] * c.vel[0] + c.vel[1] * c.vel[1] + c.vel[2] * c.vel[2]) * .7 + 2 * Math.abs(c.rot[0]) + Math.abs(c.rot[1]) + 2) * DT);
    for (let k = 0; k < POINTS.length; k += 3) {
      if (--this.wait[k / 3] > 0) continue; const rx = POINTS[k], ry = POINTS[k + 1] - p.cgY, rz = POINTS[k + 2] - p.cgZ, x = pos[0] + R[0] * rx + R[3] * ry + R[6] * rz, y = pos[1] + R[1] * rx + R[4] * ry + R[7] * rz, z = pos[2] + R[2] * rx + R[5] * ry + R[8] * rz;
      g.project(x, y, c.s + ry, this.sd); const s = this.sd.s, d = this.sd.d, h = g.height(s, d); if (z > h) { this.wait[k / 3] = Math.min((z - h) * close, 12); continue; }
      const e = .12, gs = (g.height(s + e, d) - g.height(s - e, d)) / (2 * e), gd = (g.height(s, d + e) - g.height(s, d - e)) / (2 * e), hd = c.road.heading + c.road.curvature * (s - c.s), sh = sin(hd), ch = cos(hd); let nx = -gs * sh - gd * ch, ny = -gs * ch + gd * sh; const nz = 1 / Math.sqrt(1 + nx * nx + ny * ny); nx *= nz; ny *= nz;
      const deep = (h - z) * nz, ax = nx * R[0] + ny * R[1] + nz * R[2], ay = nx * R[3] + ny * R[4] + nz * R[5], az = nx * R[6] + ny * R[7] + nz * R[8]; this.push(rx, ry, rz, ax, ay, az, 0, .45); this.tell(-1, 0, 0, rx, ry, rz, ax, ay, az); const m = Math.min(deep * .12, .02); pos[0] += nx * m; pos[1] += ny * m; pos[2] += nz * m;
    }
  }
}
