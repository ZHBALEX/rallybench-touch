/** From the state of the game to everything that one picture depends on (FrameInput). Nothing is allocated while driving. */
import type { CameraMode, CarEvent, CarState, Settings, Weather } from '../types';
import { bodyMatrix, mat4, type Mat4 } from '../core/math';
import type { DamageNow } from '../damage/types';
import type { FrameInput } from '../render/parts';
import { FINAL, HERO, OUTSIDE, mixLooks, type FilmLook } from '../render/post/looks';
import { centrePoint, type StagePoint, type Track, type Vec3 as Point } from '../world/track';

const RAD = Math.PI / 180;
/** Exposure time of the film camera in seconds: half of a picture (1/30 s) in the car, .3 of it outside. The length of the blur per second of movement stays that of the film at every frame rate. */
export const SHUTTER = { inside: .5 / 30, outside: .3 / 30 };
/** The two holes in the clouds: irradiance of the sun at normal incidence and strength of the haze in front of it (cockpit shot, last shot). */
const SUNS = [[3.4, 3.4 * .72, 3.4 * .44], [3.6, 3.6 * .67, 3.6 * .37]] as const, HAZE = [.8, .45], HAZE_FROM = 520, HAZE_TO = 1172;
/** Heading that lies between the two suns. */
const SECOND_SUN = -58 * RAD;
/** Mean wind of the film (its rain drifts with it), m/s. */
const WIND = [1.4, .5];

export interface Lens { tanX: number; tanY: number }
/**
 * Opening of the lens for a window of any shape. `fov` is the horizontal angle at 16 : 9 as in the film. The height of the picture stays the same, wide windows show more on both sides (up to about 113°),
 * tall ones more above and below, so that road and dash never leave the picture.
 */
export function lensFor(fov: number, aspect: number, out: Lens = { tanX: 0, tanY: 0 }): Lens {
  let y = Math.tan(Math.min(Math.max(fov, 5), 120) * RAD / 2) * 9 / 16, x = y * aspect; const least = y * 1.25;
  if (x < least) { x = least; y = x / aspect; } if (x > 1.5) { x = 1.5; y = x / aspect; } if (y > 1.2) { y = 1.2; x = y * aspect; }
  out.tanX = x; out.tanY = y; return out;
}

/**
 * The last shot of the film is exposed for the sun that shines into the lens. Its exposure lies on the curve of the other shots from outside (2.48 stops at the metered level −5.5, −.1 at −1.5) if that curve may go on for more than the usual 1.5 stops.
 * So only the colours belong to the sun; the exposure follows the light, and where the wood hides the sun the picture opens by itself.
 */
const LOW_SUN: Readonly<FilmLook> = { ...FINAL, ev: OUTSIDE.ev, key: OUTSIDE.key, auto: OUTSIDE.auto, close: OUTSIDE.close }, RANGE = 4;
/** In the car the same: driving into the second sun the exposure has to follow for more than 1.5 stops. The shots of the film stay as they are. */
const INSIDE = { ...HERO, exposureRange: RANGE };

/** Smooth noise over the time, −1 … 1. */
function drift(t: number, seed: number) { const i = Math.floor(t), f = t - i, u = f * f * f * (f * (f * 6 - 15) + 10), h = (k: number) => { let x = Math.imul(k ^ Math.imul(seed, 0x9E3779B1), 0x85EBCA6B); x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35); return ((x ^ (x >>> 16)) >>> 0) / 2147483647.5 - 1; }; return h(i) * (1 - u) + h(i + 1) * u; }

/** The plane that lies best in the road which a camera sees: least squares through the surface from 3 to 26 m in front of it. The places move evenly with the camera, so the plane never jumps. */
export class RoadPlane {
  readonly plane: [number, number, number, number] = [0, 0, 1, 0]; private at: StagePoint = { s: 0, d: 0 }; private p: Point = { x: 0, y: 0, z: 0 }; private c = centrePoint(); private hint = NaN;
  constructor(private track: Track) {}
  /** m = camera to world; s = place of the car, tells which part of the road is meant. */
  update(m: ArrayLike<number>, s: number) {
    const T = this.track, fx = -m[8], fy = -m[9], l = Math.hypot(fx, fy) || 1; T.project(m[12], m[13], Math.abs(s - this.hint) < 60 ? this.hint : s, this.at); this.hint = this.at.s; T.sample(this.at.s, this.c);
    const along = (fx * Math.sin(this.c.heading) + fy * Math.cos(this.c.heading)) / l, mid = this.at.s + along * 14.5, span = 11.5, ox = m[12], oy = m[13];
    let w = 0, x = 0, y = 0, z = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
    for (let i = 0; i < 12; i++) { const q = mid + ((i + .5) / 6 - 1) * span, dist = Math.abs(q - this.at.s), k = 1 / (5 + dist); for (let j = 0; j < 4; j++) { T.toWorld(q, -1.8 + j * 1.2, this.p); const px = this.p.x - ox, py = this.p.y - oy, pz = this.p.z; w += k; x += k * px; y += k * py; z += k * pz; xx += k * px * px; xy += k * px * py; yy += k * py * py; xz += k * px * pz; yz += k * py * pz; } }
    x /= w; y /= w; z /= w; xx = xx / w - x * x; xy = xy / w - x * y; yy = yy / w - y * y; xz = xz / w - x * z; yz = yz / w - y * z; const det = xx * yy - xy * xy, a = Math.abs(det) > 1e-6 ? (xz * yy - yz * xy) / det : 0, b = Math.abs(det) > 1e-6 ? (yz * xx - xz * xy) / det : 0, h = z - a * x - b * y, n = 1 / Math.hypot(a, b, 1), o = this.plane;
    o[0] = -a * n; o[1] = -b * n; o[2] = n; o[3] = -(o[0] * ox + o[1] * oy + o[2] * h); return o;
  }
}

/** What a picture needs from the game; `view` is that of src/game/cameras.ts. */
export interface Moment { car: CarState; events: readonly CarEvent[]; weather: Weather; view: { mode: CameraMode; matrix: ArrayLike<number>; fov: number; inCar: ArrayLike<number> | null; car: ArrayLike<number>; cut: boolean; shot?: string }; damage?: DamageNow | null; /** car of the best run, and how clearly it may be seen */ ghost?: CarState | null; ghostShow?: number }
/** Values that win over those of the stage (tests). */
export interface Overrides { sun?: number | null; rain?: number | null; fog?: number | null; mb?: number | null; lod?: number | null; grain?: number | null }

export class FrameBuilder {
  /** how fast the world runs, less than 1 in slow motion: the shutter is then shorter too, like that of a fast camera */
  flow = 1;
  readonly plane: RoadPlane; private look: Partial<FilmLook> & { exposureRange: number } = { exposureRange: RANGE }; private lens: Lens = { tanX: 1, tanY: 1 }; private inside = true; private ghost = { car: mat4.create(), state: null as unknown as CarState, show: 0 };
  readonly input: FrameInput = {
    time: 0, dt: 0, camera: mat4.create(), tanX: 1, tanY: 1, sun: 0, sunDir: [0, 1, 0], sunColor: [3.4, 2.4, 1.5], sky: 1, fog: 1, rain: 0, haze: .8, wind: [0, 0, 0], car: mat4.create(), speed: 0, sd: [0, 0], road: [0, 0, 1, 0], cockpit: true, shutter: SHUTTER.inside, lodScale: 1, state: null, events: [], cut: true, look: HERO, grain: 1, autoExposure: 1, lamps: { head: 1, aux: 1, tail: 1 },
  };
  constructor(track: Track, private over: Overrides = {}) { this.plane = new RoadPlane(track); }

  /** time = seconds of the picture (wind, water, grain), dt = since the last one, aspect = width / height, lod = coarseness of the plants. */
  build(g: Moment, st: Settings, time: number, dt: number, aspect: number, lod: number, calm = false): FrameInput {
    const i = this.input, c = g.car, w = g.weather, v = g.view, o = this.over, late = w.sunAzimuth < SECOND_SUN ? 1 : 0, S = SUNS[late], ce = Math.cos(w.sunElevation);
    i.time = time; i.dt = dt; mat4.copy(i.camera as Mat4, v.matrix); lensFor(v.fov, aspect, this.lens); i.tanX = this.lens.tanX; i.tanY = this.lens.tanY;
    i.sun = o.sun ?? w.sun; i.sunDir[0] = Math.sin(w.sunAzimuth) * ce; i.sunDir[1] = Math.cos(w.sunAzimuth) * ce; i.sunDir[2] = Math.sin(w.sunElevation); i.sunColor[0] = S[0]; i.sunColor[1] = S[1]; i.sunColor[2] = S[2]; i.haze = Math.round((HAZE[0] + (HAZE[1] - HAZE[0]) * Math.min(Math.max((c.s - HAZE_FROM) / (HAZE_TO - HAZE_FROM), 0), 1)) * 100) / 100; i.sky = w.sky; i.fog = o.fog ?? w.fog; i.rain = o.rain ?? w.rain;
    // gusts: the plants bend and tremble with the wind, in the still pictures of the film they stand still
    const gust = calm ? 0 : Math.max(.15, .62 + .34 * drift(time * .21, 1) + .22 * drift(time * .67, 2)), turn = calm ? 0 : .35 * drift(time * .13, 3); i.wind[0] = gust * (WIND[0] * Math.cos(turn) - WIND[1] * Math.sin(turn)); i.wind[1] = gust * (WIND[0] * Math.sin(turn) + WIND[1] * Math.cos(turn));
    mat4.copy(i.car, v.car); i.speed = c.speed; i.sd[0] = c.s; i.sd[1] = c.d; i.road = this.plane.update(v.matrix, c.s);
    // the cameras on the bonnet and at the wheel are fixed to the body too, but they see the car from outside
    const inside = i.cockpit = v.mode === 'cockpit' || (v.mode === 'trackside' && v.shot === 'cabin'); i.shutter = (inside || v.mode === 'bonnet' ? SHUTTER.inside : SHUTTER.outside) * (o.mb ?? st.motionBlur) * this.flow; i.lodScale = o.lod ?? lod * Math.min(1, Math.tan(v.fov * Math.PI / 360) / .649);     // a long lens brings far plants near: finer levels for them
    i.near = v.mode === 'chase' ? .9 : undefined;     // twigs that brush the lens are cut away; car and ground are never that near
    i.state = c; i.events = g.events; i.damage = g.damage ?? null; const b = st.ghost ? g.ghost : null, B = this.ghost; if (b) { bodyMatrix(B.car, b.x, b.y, b.z, b.yaw, b.pitch, b.roll); B.state = b; B.show = g.ghostShow ?? 1; } i.ghost = b ? B : null; i.cut = v.cut || inside !== this.inside; this.inside = inside; i.grain = o.grain ?? st.grain; i.look = inside ? INSIDE : late && i.sun > 0 ? mixLooks(OUTSIDE, LOW_SUN, i.sun, this.look) : OUTSIDE; return i;
  }
}
