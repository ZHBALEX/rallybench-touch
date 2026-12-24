/** The car: one rigid body with six degrees of freedom and four wheels that move on their springs and spin, on the measured ground of the stage.
 *
 * World: X east, Y north, Z up. Car space: X right, Y forward, Z up, origin on the ground between the axles. Fixed step of 1/480 s, semi-implicit Euler, no memory is allocated while driving, the same input always gives the same drive. */
import type { CarEvent, CarEventType, CarState } from '../types.ts';
import { centrePoint, surfacePoint, type CentrePoint, type StagePoint, type Track } from '../world/track.ts';
import { CAR, DT, G, type CarParams } from './params.ts';
import { Rim, rimAngle } from './hands.ts';
import { Grip, mixGrip, tyreForce } from './tyre.ts';
import { Powertrain } from './powertrain.ts';
import { Collider } from './collide.ts';
import { asin, atan2, cos, exp, pow, sin } from './num.ts';

/** What reaches the car after the driving help. */
export interface Controls {
  /** angle of the front wheels, rad, + = right */
  steer: number;
  throttle: number; brake: number; handbrake: number;
  /** what the rear brakes get of `brake`; 1 = all */
  rear: number;
  /** 1 = pressed */
  clutch: number;
}
export const newControls = (): Controls => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, rear: 1, clutch: 0 });

const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
const sst = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const F4 = () => new Float64Array(4);
/** Half size of the footprint over which the ground below a tyre is averaged: a wheel does not fall into every crack. */
const FOOT_S = .09, FOOT_D = .07;
/** Slow wheels dig through the wet moss down to something firm: so much more grip in soft ground at walking speed. Gets a car out of a ditch. */
const DIG = .6;
/** A car that lies on its side is brought back on its wheels: lever arm of its weight, m. */
const RIGHT = .5;

export class Car {
  readonly p: CarParams; readonly track: Track; readonly drive: Powertrain; readonly body: Collider;
  /** centre of mass in the world, velocity in the world, turning speed in car space (about X, Y, Z), attitude (x, y, z, w) and its matrix (columns: right, forward, up) */
  readonly pos = new Float64Array(3); readonly vel = new Float64Array(3); readonly rot = new Float64Array(3); readonly q = new Float64Array([0, 0, 0, 1]); readonly R = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  /** acceleration of the body in car space (right, forward, up), without gravity, smoothed */
  readonly acc = new Float64Array(3);
  // ---- wheels: front left, front right, rear left, rear right
  readonly wx = F4(); readonly wy = F4();
  readonly heave = F4(); readonly heaveV = F4(); readonly spin = F4(); readonly spinV = F4(); readonly steer = F4(); readonly load = F4(); readonly slipX = F4(); readonly slipY = F4(); readonly water = F4(); readonly dirt = F4(); readonly soft = F4(); readonly ws = F4(); readonly wd = F4(); readonly cx = F4(); readonly cy = F4(); readonly cz = F4();
  /** how far the rubber is bent along / across, metres */
  readonly bendX = F4(); readonly bendY = F4();
  /** how much of its grip a wheel uses (1 = at the peak, more = sliding): together, along (+ = driving) and across (+ = pushes to the right), for the driving help */
  readonly use = F4(); readonly useX = F4(); readonly useY = F4();
  /** place on the stage and the centre line there */
  s = 0; d = 0; readonly road: CentrePoint = centrePoint();
  t = 0; steerNow = 0; /** the steering wheel as one sees it */ readonly rim = new Rim(); private inp: Controls = newControls();
  events: CarEvent[] = [];
  /** seconds in the air; seconds since the last hit; hardest hit and scrape of the last step in m/s and the side of it */
  air = 0; sinceHit = 9; hit = 0; hitSide = 0; hitSolid = -1; scrape = 0; scrapeSolid = -1; /** change of speed by the contacts of this step, car space, m/s */ readonly jolt = new Float64Array(3);
  // ---- work space
  private grip = new Grip(); private sd: StagePoint = { s: 0, d: 0 }; private f2 = new Float64Array(2); private sf = surfacePoint(); private rest = F4(); private free = F4(); private roadT = F4(); private brakeT = F4(); private wet = F4(); private bang = F4(); private scrapeT = 0; private lifted = false; private fz = F4(); private fs = F4(); private fall = 0;

  constructor(track: Track, p: CarParams = CAR) {
    this.track = track; this.p = p; this.drive = new Powertrain(p); this.body = new Collider(this);
    const a = p.yFront - p.cgY, b = p.cgY - p.yRear, W = p.bodyMass * G; for (let i = 0; i < 4; i++) { this.wx[i] = i & 1 ? p.trackHalf : -p.trackHalf; this.wy[i] = i < 2 ? p.yFront : p.yRear; this.rest[i] = W * (i < 2 ? b : a) / (a + b) / 2; this.free[i] = p.tyreR + (this.rest[i] + p.cornerMass * G) / p.tyreRate; }
  }

  /** Put the car on the road, standing (or rolling with speed v). */
  place(s: number, d: number, headOff = 0, v = 0) {
    const g = this.track, r = g.sample(s, this.road), cs = cos(r.heading), sn = sin(r.heading), x = r.x + cs * d, y = r.y - sn * d, yaw = r.heading + headOff, c = cos(yaw), q = sin(yaw), z: number[] = [];
    for (let i = 0; i < 4; i++) { const px = x + this.wx[i] * c + this.wy[i] * q, py = y - this.wx[i] * q + this.wy[i] * c; g.project(px, py, s, this.sd); const a = this.ws[i] = this.sd.s, b = this.wd[i] = this.sd.d; z.push((g.height(a + FOOT_S, b + FOOT_D) + g.height(a + FOOT_S, b - FOOT_D) + g.height(a - FOOT_S, b + FOOT_D) + g.height(a - FOOT_S, b - FOOT_D)) / 4); }
    const pitch = atan2((z[0] + z[1] - z[2] - z[3]) / 2, this.p.yFront - this.p.yRear), roll = atan2((z[0] + z[2] - z[1] - z[3]) / 2, 2 * this.p.trackHalf); this.attitude(yaw, pitch, roll);
    const R = this.R, zb = (z[0] + z[1] + z[2] + z[3]) / 4, cy = this.p.cgY, cz = this.p.cgZ; this.pos[0] = x + R[3] * cy + R[6] * cz; this.pos[1] = y + R[4] * cy + R[7] * cz; this.pos[2] = zb + R[5] * cy + R[8] * cz;
    for (let k = 0; k < 3; k++) { this.vel[k] = R[3 + k] * v; this.rot[k] = 0; this.acc[k] = 0; } for (const a of [this.heave, this.heaveV, this.bendX, this.bendY, this.slipX, this.slipY, this.wet, this.bang, this.use, this.useX, this.useY]) a.fill(0); this.spinV.fill(v / this.p.tyreR); for (let i = 0; i < 4; i++) this.load[i] = this.rest[i] + this.p.cornerMass * G;
    { const D = this.drive; let gear = 1; while (gear < 6 && v / this.p.top[gear - 1] > .84) gear++; D.reset(Math.max(1050, v * D.ratioOf(gear) / this.p.tyreR * 30 / Math.PI), gear); } this.s = s; this.d = d; this.steerNow = 0; this.rim.set(); this.steer.fill(0); this.air = 0; this.lifted = false; this.fall = 0; this.sinceHit = 9; this.hit = 0; this.scrape = 0; this.body.moved();
  }

  /** Attitude = Rz(−yaw) · Rx(pitch) · Ry(roll). */
  attitude(yaw: number, pitch: number, roll: number) {
    const a = -yaw / 2, b = pitch / 2, c = roll / 2, sa = sin(a), ca = cos(a), sb = sin(b), cb = cos(b), sc = sin(c), cc = cos(c), x = ca * sb, y = sa * sb, z = sa * cb, w = ca * cb;
    this.q[0] = x * cc - z * sc; this.q[1] = y * cc + w * sc; this.q[2] = z * cc + x * sc; this.q[3] = w * cc - y * sc; this.matrix();
  }

  private matrix() { const q = this.q, x = q[0], y = q[1], z = q[2], w = q[3], R = this.R; R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y + w * z); R[2] = 2 * (x * z - w * y); R[3] = 2 * (x * y - w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z + w * x); R[6] = 2 * (x * z + w * y); R[7] = 2 * (y * z - w * x); R[8] = 1 - 2 * (x * x + y * y); }

  get yaw() { return atan2(this.R[3], this.R[4]); }
  get pitch() { return asin(clamp(this.R[5], -1, 1)); }
  get roll() { return atan2(-this.R[2], this.R[8]); }
  /** speed along the car */
  get speed() { return this.vel[0] * this.R[3] + this.vel[1] * this.R[4] + this.vel[2] * this.R[5]; }
  /** speed to the right */
  get sideSpeed() { return this.vel[0] * this.R[0] + this.vel[1] * this.R[1] + this.vel[2] * this.R[2]; }

  emit(type: CarEventType, strength: number, side = 0, wheel = -1) { this.events.push({ type, t: this.t, strength: clamp(strength, 0, 1), side: clamp(side, -1, 1), wheel }); }
  /** Something was hit: solid = index in track.solids, or −1 for the ground. Comes in the very step of the hit, with the velocity before it. */
  emitHit(strength: number, side: number, solid: number) { const v = this.body.before, e: CarEvent = { type: 'hit', t: this.t, strength: clamp(strength, 0, 1), side: clamp(side, -1, 1), wheel: -1, vx: v[0], vy: v[1], vz: v[2] }; if (solid >= 0) e.solid = solid; this.events.push(e); }

  step(c: Controls) {
    const p = this.p, g = this.track, R = this.R, pos = this.pos, vel = this.vel, rot = this.rot, rx0 = R[0], ry0 = R[1], rz0 = R[2], fx0 = R[3], fy0 = R[4], fz0 = R[5], ux = R[6], uy = R[7], uz = R[8]; this.inp = c; this.t += DT; if (this.drive.shiftTime === 0) this.emit(this.drive.shiftDir > 0 ? 'shiftUp' : 'shiftDown', .35 + .65 * this.drive.boost);
    const ox = rx0 * rot[0] + fx0 * rot[1] + ux * rot[2], oy = ry0 * rot[0] + fy0 * rot[1] + uy * rot[2], oz = rz0 * rot[0] + fz0 * rot[1] + uz * rot[2];                 // turning speed in the world
    const vfwd = vel[0] * fx0 + vel[1] * fy0 + vel[2] * fz0, speed = Math.sqrt(vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2]);
    g.sample(this.s, this.road); const head = this.road.heading, curv = this.road.curvature;
    // ---- steering: the wheel inside the bend turns further
    { const st = this.steerNow = clamp(c.steer, -p.steerMax, p.steerMax), k = p.ackermann * st * st * p.trackHalf / p.wheelbase; this.steer[0] = st - k; this.steer[1] = st + k; }
    this.rim.step(rimAngle(this.steerNow, p.steerMax));

    let Fx = 0, Fy = 0, Fz = 0, Mx = 0, My = 0, Mz = 0, sumLoad = 0; const gx = -G * rz0, gy = -G * fz0, gz = -G * uz, rear = (p as { rearGrip?: number }).rearGrip ?? 1;
    for (let i = 0; i < 4; i++) {
      const lx = this.wx[i], ly = this.wy[i] - p.cgY, lz = p.tyreR + this.heave[i] - p.cgZ, hx = rx0 * lx + fx0 * ly + ux * lz, hy = ry0 * lx + fy0 * ly + uy * lz, hz = rz0 * lx + fz0 * ly + uz * lz, wxp = pos[0] + hx, wyp = pos[1] + hy, wzp = pos[2] + hz;
      g.project(wxp, wyp, this.ws[i], this.sd); const s = this.sd.s, d = this.sd.d; this.ws[i] = s; this.wd[i] = d;
      // ground plane below the tyre from four taps
      const h1 = g.height(s + FOOT_S, d + FOOT_D), h2 = g.height(s + FOOT_S, d - FOOT_D), h3 = g.height(s - FOOT_S, d + FOOT_D), h4 = g.height(s - FOOT_S, d - FOOT_D), hh = (h1 + h2 + h3 + h4) * .25, gs = clamp((h1 + h2 - h3 - h4) / (4 * FOOT_S), -1.6, 1.6), gd = clamp((h1 - h2 + h3 - h4) / (4 * FOOT_D), -1.6, 1.6), hs = head + curv * (s - this.s), sh = sin(hs), ch = cos(hs);
      let nx = -gs * sh - gd * ch, ny = -gs * ch + gd * sh; const nz = 1 / Math.sqrt(1 + nx * nx + ny * ny); nx *= nz; ny *= nz;
      // axle, distance to the plane, how much the tyre is pressed in
      const st = this.steer[i], cst = cos(st), sst = sin(st), ax = rx0 * cst - fx0 * sst, ay = ry0 * cst - fy0 * sst, az = rz0 * cst - fz0 * sst, na = nx * ax + ny * ay + nz * az, cs = Math.sqrt(Math.max(1 - na * na, 0)), dist = (wzp - hh) * nz, press = cs > .45 ? this.free[i] - dist / cs : 0;
      const hvx = vel[0] + oy * hz - oz * hy + ux * this.heaveV[i], hvy = vel[1] + oz * hx - ox * hz + uy * this.heaveV[i], hvz = vel[2] + ox * hy - oy * hx + uz * this.heaveV[i], vn = hvx * nx + hvy * ny + hvz * nz;
      let N = 0; if (press > 0) { N = p.tyreRate * press - p.tyreDamp * vn * Math.min(1, press * 100); if (press > p.rimGap) N += (press - p.rimGap) * p.rimRate * (vn < 0 ? 1 : .15); if (press > .025 && vn > 0) N *= 1 - (1 - p.tyreReturn) * Math.min(1, (press - .025) * 40) * Math.min(1, vn * 5); N = clamp(N, 0, p.loadMax); }
      this.cx[i] = wxp - nx * dist; this.cy[i] = wyp - ny * dist; this.cz[i] = wzp - nz * dist; let slipX = 0, slipY = 0; const U = this.spinV[i] * p.tyreR;
      if (N > 0) {
        const G_ = g.surface(s, d, this.sf); this.water[i] = G_.water; this.dirt[i] = G_.dirt; this.soft[i] = G_.soft; mixGrip(p, G_.water, G_.dirt, G_.soft, G_.patch, speed, this.grip); if (i > 1) this.grip.mu *= rear; if (speed < 6 && G_.soft > 0) this.grip.mu *= 1 + DIG * G_.soft * (1 - speed / 6);
        // directions in the road plane: forward = normal × axle, side = forward × normal
        let tx = ny * az - nz * ay, ty = nz * ax - nx * az, tz = nx * ay - ny * ax; const tl = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz); tx *= tl; ty *= tl; tz *= tl; const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
        const qx = hx - nx * dist, qy = hy - ny * dist, qz = hz - nz * dist, cvx = vel[0] + oy * qz - oz * qy, cvy = vel[1] + oz * qx - ox * qz, cvz = vel[2] + ox * qy - oy * qx, Vx = cvx * tx + cvy * ty + cvz * tz, Vy = cvx * bx + cvy * by + cvz * bz;
        slipX = U - Vx; slipY = Vy; const Vt = Math.sqrt(Math.max(Vx * Vx, U * U) + Vy * Vy);
        // the rubber bends until it slides: the force follows after some rolled distance, and a standing car leans on its tyres like on springs
        const X = this.bendX[i] = (this.bendX[i] + DT * slipX) / (1 + DT * Vt / p.relaxX), Y = this.bendY[i] = (this.bendY[i] - DT * Vy) / (1 + DT * Vt / p.relaxY), sx = X / p.relaxX, sy = Y / p.relaxY;
        tyreForce(p, this.grip, sx, sy, N, this.f2); let F1 = this.f2[0], F2 = this.f2[1]; const ax_ = this.useX[i] = sx / this.grip.peakX, ay_ = this.useY[i] = sy / this.grip.peakY; this.use[i] = Math.sqrt(ax_ * ax_ + ay_ * ay_);
        if (Vt < 4) { const k = 1 - Vt / 4, lim = this.grip.mu * N; F1 = clamp(F1 + 1500 * slipX * k, -lim, lim); F2 = clamp(F2 - 5000 * Vy * k, -lim, lim); }                  // inner friction of the rubber, matters only when standing
        this.roadT[i] = -F1 * p.tyreR;
        // rolling through mud and water: a push against the movement at the contact
        const V2 = Math.sqrt(Vx * Vx + Vy * Vy); if (V2 > .05) { const wash = 62 * G_.water * Vx * Vx + G_.soft * N * .10 * Math.min(1, V2 * .5) + G_.soft * G_.soft * (p.brush * V2 + 260 * Math.abs(Vy)), k = -Math.min(wash, N * .8 + 1200 * G_.soft) / V2; F1 += k * Vx; F2 += k * Vy; }
        this.brakeT[i] = this.grip.roll * N * p.tyreR + 3;
        const Tx = N * nx + F1 * tx + F2 * bx, Ty = N * ny + F1 * ty + F2 * by, Tz = N * nz + F1 * tz + F2 * bz, px = Tx * rx0 + Ty * ry0 + Tz * rz0, py = Tx * fx0 + Ty * fy0 + Tz * fz0, kx = qx * rx0 + qy * ry0 + qz * rz0, ky = qx * fx0 + qy * fy0 + qz * fz0, kz = qx * ux + qy * uy + qz * uz;
        Fx += px; Fy += py; Mx -= kz * py; My += kz * px; Mz += kx * py - ky * px; this.fz[i] = Tx * ux + Ty * uy + Tz * uz;
        // a wheel dives into standing water
        const w = Math.max(0, G_.water - .006) / .02; if (w > this.wet[i] + .25 && speed > 5) { const k = Math.min(w, 1) * pow(Math.min(speed / 28, 1.2), 1.6); if (k > .06) this.emit('splash', k, lx > 0 ? 1 : -1, i); this.wet[i] = Math.max(w, 1); } else if (this.wet[i] > 0) this.wet[i] = Math.max(0, this.wet[i] - DT * 5, Math.min(w, this.wet[i]));
      } else { this.bendX[i] *= .9; this.bendY[i] *= .9; this.roadT[i] = 0; this.brakeT[i] = 1; this.fz[i] = 0; this.use[i] = this.useX[i] = this.useY[i] = 0; this.water[i] = this.dirt[i] = this.soft[i] = 0; }
      this.load[i] = N; sumLoad += N; this.slipX[i] = slipX; this.slipY[i] = slipY; this.brakeT[i] += c.brake * (i < 2 ? p.brakeFront : p.brakeRear * c.rear) + (i < 2 ? 0 : c.handbrake * p.handbrakeRear);
      // spring, damper, rubber stops; the anti-roll bars follow below
      const h = this.heave[i], hv = this.heaveV[i], a = i < 2 ? 0 : 1, deep = clamp((h - .015) / .065, 0, 1); let S = this.rest[i] + p.spring[a] * h + (hv > 0 ? p.damperBump[a] * (1 + p.bumpDeep * deep) : p.damperRebound[a] * (1 + p.reboundDeep * deep)) * hv / (1 + Math.abs(hv) * .25);
      if (h > p.bumpStop) { S += (h - p.bumpStop) * p.bumpRate * (hv > 0 ? 1 : p.stopReturn) + Math.max(0, hv) * p.bumpDamp; if (hv > .5 && this.bang[i] <= 0) { this.emit('bang', hv / 3, lx > 0 ? 1 : -1, i); this.bang[i] = .25; } } else if (h < -p.droopStop) S += (h + p.droopStop) * p.droopRate; this.bang[i] -= DT; this.fs[i] = S;
    }
    { const f = this.fs, a = (this.heave[1] - this.heave[0]) * p.bar[0], b = (this.heave[3] - this.heave[2]) * p.bar[1]; f[0] -= a; f[1] += a; f[2] -= b; f[3] += b; }
    for (let i = 0; i < 4; i++) { const S = this.fs[i]; Fz += S; Mx += (this.wy[i] - p.cgY) * S; My -= this.wx[i] * S; }
    // ---- air
    { const k = p.drag * speed, X = -k * 1.6 * (vel[0] * rx0 + vel[1] * ry0 + vel[2] * rz0), Y = -k * vfwd, Z = -k * 2 * (vel[0] * ux + vel[1] * uy + vel[2] * uz), q = vfwd * vfwd; Fx += X; Fy += Y; Fz += Z - (p.liftFront + p.liftRear) * q; Mx += (p.airY - p.cgY) * Z - (p.airZ - p.cgZ) * Y - p.liftFront * q * (p.yFront - p.cgY) - p.liftRear * q * (p.yRear - p.cgY); My += (p.airZ - p.cgZ) * X; Mz -= 180 * rot[2] * Math.min(1, speed / 20); }
    // ---- far over to one side: the car falls back on its wheels, unless it is already on its roof
    if (uz < .82 && uz > -.35) { const k = sst(.82, .62, uz) * sst(-.35, -.10, uz); My -= k * ((rz0 < 0 ? 1 : -1) * RIGHT * p.bodyMass * G + 700 * rot[1]); }

    // ---- clutch, gears, differentials, brakes; the wheels push back on the body when they speed up or are stopped (nose up or down in the air)
    const v4 = this.spinV, before = v4[0] + v4[1] + v4[2] + v4[3]; this.drive.step(c.throttle, c.clutch, v4, this.roadT, this.brakeT, c.handbrake, clamp(1 - sumLoad / 5000, 0, 1)); Mx += p.wheelInertia * (v4[0] + v4[1] + v4[2] + v4[3] - before) / DT;
    if (this.drive.pop > 0) { this.emit('backfire', this.drive.pop); this.drive.pop = 0; }

    // ---- accelerations of the body
    const mass = p.bodyMass + 4 * p.cornerMass, aX = Fx / mass + gx, aY = Fy / mass + gy, aZ = Fz / p.bodyMass + gz, w0 = rot[0], w1 = rot[1], w2 = rot[2], I0 = p.Ipitch, I1 = p.Iroll, I2 = p.Iyaw, b0 = (Mx - (I2 - I1) * w1 * w2) / I0, b1 = (My - (I0 - I2) * w2 * w0) / I1, b2 = (Mz - (I1 - I0) * w0 * w1) / I2;
    vel[0] += (rx0 * aX + fx0 * aY + ux * aZ) * DT; vel[1] += (ry0 * aX + fy0 * aY + uy * aZ) * DT; vel[2] += (rz0 * aX + fz0 * aY + uz * aZ) * DT; rot[0] += b0 * DT; rot[1] += b1 * DT; rot[2] += b2 * DT;
    // ---- wheels on their springs
    for (let i = 0; i < 4; i++) {
      const lx = this.wx[i], ly = this.wy[i] - p.cgY, lz = p.tyreR + this.heave[i] - p.cgZ, base = aZ + b0 * ly - b1 * lx + w2 * (w0 * lx + w1 * ly) - (w0 * w0 + w1 * w1) * lz, a = (this.fz[i] - this.fs[i]) / p.cornerMass + gz - base;
      let v = clamp(this.heaveV[i] + a * DT, -12, 12), h = this.heave[i] + v * DT; if (h > .13) { h = .13; v = Math.min(v, 0); } else if (h < -.115) { h = -.115; v = Math.max(v, 0); } this.heave[i] = h; this.heaveV[i] = v; this.spin[i] += v4[i] * DT;
    }

    // ---- body against trees, stones, banks
    this.hit = 0; this.hitSolid = this.scrapeSolid = -1; this.scrape = 0; this.jolt.fill(0); this.body.step(); this.sinceHit += DT; this.scrapeT -= DT;
    if (this.hit > .6) { if (this.sinceHit > .12) this.emitHit(this.hit / 9, this.hitSide, this.hitSolid); this.sinceHit = 0; } else if (this.scrape > .3 && this.scrapeT <= 0) { this.emit('scrape', this.scrape / 12, this.hitSide); if (this.scrapeSolid >= 0) this.events[this.events.length - 1].solid = this.scrapeSolid; this.scrapeT = .09; }

    // nobody can follow a car that turns faster than this
    for (let k = 0; k < 3; k++) { const w = rot[k]; if (w > 5) rot[k] = Math.min(5 + (w - 5) * .97, 9); else if (w < -5) rot[k] = Math.max(-5 + (w + 5) * .97, -9); }

    // ---- move
    pos[0] += vel[0] * DT; pos[1] += vel[1] * DT; pos[2] += vel[2] * DT;
    { const q = this.q, h = DT / 2, x = q[0], y = q[1], z = q[2], w = q[3], a = rot[0] * h, b = rot[1] * h, e = rot[2] * h, X = x + w * a + y * e - z * b, Y = y + w * b + z * a - x * e, Z = z + w * e + x * b - y * a, W = w - x * a - y * b - z * e, n = 1 / Math.sqrt(X * X + Y * Y + Z * Z + W * W); q[0] = X * n; q[1] = Y * n; q[2] = Z * n; q[3] = W * n; } this.matrix();
    g.project(pos[0], pos[1], this.s, this.sd); this.s = this.sd.s; this.d = this.sd.d;
    { const k = 1 - exp(-DT * 2 * Math.PI * 14), A = this.acc; A[0] += (clamp(aX, -60, 60) - A[0]) * k; A[1] += (clamp(aY, -60, 60) - A[1]) * k; A[2] += (clamp(aZ, -60, 60) - A[2]) * k; }

    // ---- in the air?
    if (sumLoad < 400) { this.air += DT; if (this.air > .06 && !this.lifted) { this.lifted = true; this.emit('liftOff', speed / 30); } this.fall = Math.min(this.fall, vel[2]); } else { if (this.lifted) this.emit('land', -this.fall / 3.5); this.air = 0; this.lifted = false; this.fall = vel[2]; }
  }

  /** Fill the shared state. */
  write(o: CarState) {
    const p = this.p, R = this.R, D = this.drive, c = this.inp, cy = -p.cgY, cz = -p.cgZ; o.t = this.t; o.s = this.s; o.d = this.d; o.x = this.pos[0] + R[3] * cy + R[6] * cz; o.y = this.pos[1] + R[4] * cy + R[7] * cz; o.z = this.pos[2] + R[5] * cy + R[8] * cz; o.yaw = this.yaw; o.pitch = this.pitch; o.roll = this.roll; o.vx = this.vel[0]; o.vy = this.vel[1]; o.vz = this.vel[2];
    o.yawRate = -this.rot[2]; o.pitchRate = this.rot[0]; o.rollRate = this.rot[1]; o.speed = this.speed; o.ax = this.acc[1]; o.ay = this.acc[0]; o.az = this.acc[2]; o.steerWheel = this.rim.x; o.throttle = D.throttle; o.brake = c.brake; o.handbrake = c.handbrake; o.clutch = D.clutch; o.gear = D.gear; o.rpm = D.rpm; o.boost = D.boost; o.limiter = D.limiter; o.shifting = D.shifting;
    { const u = (D.shiftTime - (D.shiftDir > 0 ? .045 : .075)) / .045; o.shifter = D.shiftDir * .131 * exp(-u * u) + .0011 * clamp(this.acc[2], -9, 9); }
    for (let i = 0; i < 4; i++) { const w = o.wheels[i]; w.spin = this.spin[i]; w.spinVel = this.spinV[i]; w.steer = this.steer[i]; w.heave = this.heave[i]; w.x = this.cx[i]; w.y = this.cy[i]; w.z = this.cz[i]; w.contact = this.load[i] > 0; w.load = this.load[i]; w.slipLong = this.slipX[i]; w.slipLat = this.slipY[i]; w.water = this.water[i]; w.dirt = this.dirt[i]; w.soft = this.soft[i]; }
  }
}
