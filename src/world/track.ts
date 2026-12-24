/** The stage as numbers: centre line, the ground under the wheels, solid things beside the road, and the drive of the film.
 *  Plain TypeScript without WebGPU, runs in the browser and in Node. Data: stage/track.pack and stage/run.pack, see docs/ASSETS.md and docs/stage.md.
 *
 *    const track = await Track.load('assets/stage/');            // browser
 *    const track = await Track.from(trackPack, runPack);         // anywhere, with packs that are read already
 *
 *  Stage coordinates: s = metres along the centre line, d = metres to the right of it. World: X east, Y north, Z up; heading 0 = +Y, clockwise positive.
 *  Every function that returns an object takes a last argument `out` to write into; with it nothing is allocated.
 *
 *  Behind both ends the world goes on as its own mirror image (ends.ts): s < 0 and s > length are places like all others, for 300 m each. Only the drive of the film knows nothing of them. */
import type { Pack } from '../core/pack.ts';
import { endAt, foldS, reflect, reflectDir } from './ends.ts';
import { cos, sin } from '../physics/num.ts';

/** One place of the centre line. */
export interface CentrePoint {
  s: number;
  x: number; y: number; z: number;
  heading: number;
  /** dz/ds along the centre line, + = uphill */
  slope: number;
  /** 1/m, + = right turn */
  curvature: number;
  /** cross slope of the tarmac, + = falls to the right */
  bank: number;
  /** half width of the tarmac to the left and to the right, both positive */
  edgeL: number; edgeR: number;
  /** 0 = closed canopy … 1 = open sky */
  open: number;
  /** racing line of the film: offset d and speed in m/s */
  lineD: number; lineV: number;
}
export interface StagePoint { s: number; d: number }
export interface Vec3 { x: number; y: number; z: number }
/** What lies on the ground: standing water in metres, loose dirt 0…1, 0 = tarmac … 1 = soft ground, repair patch (> 0.5 = inside) */
export interface SurfacePoint { water: number; dirt: number; soft: number; patch: number }

export type SolidKind = 'fixed' | 'breaks' | 'bends';
/** An upright cylinder. `kind`: fixed = stops a car; breaks = posts, boards, signs, fence (mass in kg); bends = bushes and young trees, drag only. */
export interface Solid { index: number; x: number; y: number; r: number; /** world z of its top */ top: number; type: string; kind: SolidKind; mass: number }

/** A moment of the film's drive. Signs as in types.ts. */
export interface RunPoint {
  t: number; s: number; d: number;
  /** origin of the car space (z = "zb") */
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
  v: number; ax: number; ay: number; yawRate: number; slide: number;
  /** front wheels in rad, steering wheel in degrees */
  steer: number; wheel: number;
  gear: number; rpm: number;
  /** turned angle of the front and of the rear wheels, rad */
  spinF: number; spinR: number;
  headYaw: number; headPitch: number; headRoll: number;
  /** vertical acceleration of the body */
  acz: number;
  /** 0…1 on the windscreen */
  rain: number; spray: number;
  /** world height of the wheels' lowest points: front left, front right, rear left, rear right */
  wz: [number, number, number, number];
}

interface GridMeta { ds: number; d0: number; dd: number; unit: number; ns: number; nd: number }
export interface TrackMeta {
  length: number; ds: number; n: number; halfWidth: number; jump: number;
  road: GridMeta; land: GridMeta; surf: { ds: number; d0: number; dd: number; ns: number; nd: number; waterUnit: number };
  sdmap: { x0: number; y0: number; step: number; w: number; h: number; sUnit: number; dUnit: number };
  solidTypes: string[]; solidInfo: { name: string; kind: SolidKind; mass: number }[];
  pools: Table; wash: Table; patches: Table; segments: Table; zones: Table;
}
interface Table { columns: string[]; rows: number[][] }
export interface ShotMeta {
  t0: number; n: number; fps: number; s0: number; s1: number; inside: boolean; ev: number; pev?: number; fov: number; fstop: number; focus: number; shutter: number;
  sun?: { azimuth: number; elevation: number; power: number; haze: number; color: number[]; size: number; sky_gain: number; keys: { frame: number; t: number; s: number; k: number }[] };
}
export interface RunMeta { hz: number; n: number; duration: number; shots: Record<string, ShotMeta> }

const RUN = { t: 't', s: 's', d: 'd', x: 'x', y: 'y', z: 'zb', yaw: 'yaw', pitch: 'pitch', roll: 'roll', v: 'v', ax: 'ax', ay: 'ay', yawRate: 'yawrate', slide: 'slide', steer: 'steer', wheel: 'wheel', gear: 'gear', rpm: 'rpm', spinF: 'spinf', spinR: 'spinr', headYaw: 'hyaw', headPitch: 'hpitch', headRoll: 'hroll', acz: 'acz', rain: 'rain', spray: 'spray' } as const;
type RunKey = keyof typeof RUN;
const RUN_KEYS = Object.keys(RUN) as RunKey[];
/** Between these distances from the centre line the fine road grid (ruts, edge, ditch) goes over into the coarse grid of the land. */
const BLEND0 = 3.4, BLEND1 = 3.95, CELL = 4;

export const centrePoint = (): CentrePoint => ({ s: 0, x: 0, y: 0, z: 0, heading: 0, slope: 0, curvature: 0, bank: 0, edgeL: 0, edgeR: 0, open: 0, lineD: 0, lineV: 0 });
export const surfacePoint = (): SurfacePoint => ({ water: 0, dirt: 0, soft: 0, patch: 0 });
export const runPoint = (): RunPoint => ({ t: 0, s: 0, d: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, v: 0, ax: 0, ay: 0, yawRate: 0, slide: 0, steer: 0, wheel: 0, gear: 0, rpm: 0, spinF: 0, spinR: 0, headYaw: 0, headPitch: 0, headRoll: 0, acz: 0, rain: 0, spray: 0, wz: [0, 0, 0, 0] });
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export class Track {
  readonly meta: TrackMeta;
  /** null when only the road was loaded */
  readonly runMeta: RunMeta | null;
  /** length of the stage in metres */
  readonly length: number;
  readonly solids: Solid[] = [];
  /** seconds that the film's car needs for the stage */
  readonly runTime: number;
  /** the stage that was loaded last, for things that only need the height of the ground */
  static last: Track | null = null;

  private ds: number; private n: number;
  private X: Float32Array; private Y: Float32Array; private Z: Float32Array; private H: Float32Array; private K: Float32Array; private B: Float32Array;
  private EL: Float32Array; private ER: Float32Array; private OP: Float32Array; private LD: Float32Array; private LV: Float32Array;
  private road: Int16Array; private land: Int16Array; private surf: Uint8Array; private map: Int16Array;
  private run: Partial<Record<RunKey, Float32Array>> = {}; private wz: Float32Array | null = null; private hz = 120; private runN = 0;
  private cams: Record<string, Float32Array> = {};
  // solids in square cells: items[start[c] … start[c + 1]]
  private gx = 0; private gy = 0; private gw = 1; private gh = 1; private start = new Int32Array(2); private items = new Int32Array(0); private rMax = 0;

  constructor(meta: TrackMeta, a: Record<string, any>, runMeta: RunMeta | null, r: Record<string, any>) {
    this.meta = meta; this.length = meta.length; this.ds = meta.ds; this.n = a.x.length; this.X = a.x; this.Y = a.y; this.Z = a.z; this.H = a.head; this.K = a.k; this.B = a.bank; this.EL = a.edgeL; this.ER = a.edgeR; this.OP = a.open; this.LD = a.line_d; this.LV = a.line_v;
    this.road = a.h_road; this.land = a.h_land; this.surf = a.surf; this.map = a.sdmap; this.runMeta = runMeta; this.runTime = runMeta?.duration ?? 0;
    if (runMeta) { this.hz = runMeta.hz; this.runN = runMeta.n; this.wz = r.wz; for (const k of RUN_KEYS) this.run[k] = r[RUN[k]]; for (const k in r) if (/^(cam|fov|focus)_/.test(k)) this.cams[k] = r[k]; }
    this.indexSolids(a.solids); Track.last = this;
  }

  /** From packs that are read already (Node: read the files, then parsePack of core/pack.ts). Without the run, runAt and runAtS stay at zero. */
  static async from(track: Pack<TrackMeta>, run?: Pack<RunMeta>): Promise<Track> {
    const all = async (p: Pack<any>) => { const k = Object.keys(p.entries), v = await Promise.all(k.map(q => p.get(q))); return Object.fromEntries(k.map((q, i) => [q, v[i]])); };
    return new Track(track.meta, await all(track), run ? run.meta : null, run ? await all(run) : {});
  }

  /** From the asset folder. */
  static async load(base = 'assets/stage/', onProgress?: (loaded: number, total: number, url: string) => void): Promise<Track> {
    const { loadPack } = await import('../core/pack.ts'); const [t, r] = await Promise.all([loadPack<TrackMeta>(base + 'track.pack', onProgress), loadPack<RunMeta>(base + 'run.pack', onProgress)]); return Track.from(t, r);
  }

  // ---------------------------------------------------------------- centre line
  /** The centre line at s. */
  sample(s: number, out: CentrePoint = centrePoint()): CentrePoint {
    if (s < 0 || s > this.length) { const end = s < 0 ? 1 : 2; this.sample(clamp(foldS(s), 0, this.length), out); reflect(end, out); out.heading = 2 * this.H[end === 1 ? 0 : this.n - 1] - out.heading; out.slope = -out.slope; out.s = s; return out; }
    const f = clamp(s / this.ds, 0, this.n - 1.000001), i = Math.floor(f), u = f - i, w = 1 - u, j = i + 1;
    out.s = f * this.ds; out.x = this.X[i] * w + this.X[j] * u; out.y = this.Y[i] * w + this.Y[j] * u; out.z = this.Z[i] * w + this.Z[j] * u; out.heading = this.H[i] * w + this.H[j] * u; out.curvature = this.K[i] * w + this.K[j] * u; out.bank = this.B[i] * w + this.B[j] * u;
    out.edgeL = this.EL[i] * w + this.EL[j] * u; out.edgeR = this.ER[i] * w + this.ER[j] * u; out.open = this.OP[i] * w + this.OP[j] * u; out.lineD = this.LD[i] * w + this.LD[j] * u; out.lineV = this.LV[i] * w + this.LV[j] * u;
    const a = Math.max(i - 1, 0), b = Math.min(i + 2, this.n - 1), g0 = (this.Z[j] - this.Z[a]) / ((j - a) * this.ds), g1 = (this.Z[b] - this.Z[i]) / ((b - i) * this.ds); out.slope = g0 * w + g1 * u; return out;
  }

  /** Height of the centre line profile. */
  profile(s: number): number { const f = clamp(foldS(s) / this.ds, 0, this.n - 1.000001), i = Math.floor(f), u = f - i; return this.Z[i] * (1 - u) + this.Z[i + 1] * u; }

  /** World position of (s, d) on the ground. */
  toWorld(s: number, d: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    if (s < 0 || s > this.length) return reflect(s < 0 ? 1 : 2, this.toWorld(clamp(foldS(s), 0, this.length), d, out));
    const f = clamp(s / this.ds, 0, this.n - 1.000001), i = Math.floor(f), u = f - i, h = this.H[i] + (this.H[i + 1] - this.H[i]) * u, c = cos(h), q = sin(h);
    out.x = this.X[i] + (this.X[i + 1] - this.X[i]) * u + c * d; out.y = this.Y[i] + (this.Y[i + 1] - this.Y[i]) * u - q * d; out.z = this.height(s, d); return out;
  }

  /** Stage coordinates of a world position. hintS = s of the last call for the same thing (the car, a wheel): then the result is exact, continuous and costs two or three steps. Without it the place is looked up on a map of the stage.
   *  Behind the start s is negative, behind the finish it is larger than the length. */
  project(x: number, y: number, hintS = NaN, out: StagePoint = { s: 0, d: 0 }): StagePoint {
    const end = endAt(x, y); if (end) { const p = this.place; p.x = x; p.y = y; reflect(end, p); this.find(p.x, p.y, foldS(hintS), out); out.s = end === 1 ? -out.s : 2 * this.length - out.s; return out; }
    return this.find(x, y, foldS(hintS), out);
  }
  private place = { x: 0, y: 0 };
  private find(x: number, y: number, hintS: number, out: StagePoint): StagePoint {
    const m = this.meta.sdmap, mi = clamp(Math.round((x - m.x0) / m.step), 0, m.w - 1), mj = clamp(Math.round((y - m.y0) / m.step), 0, m.h - 1), q = 2 * (mj * m.w + mi), ms = this.map[q] * m.sUnit, md = Math.abs(this.map[q + 1] * m.dUnit);
    const good = this.newton(x, y, hintS === hintS ? hintS : ms, out);
    if ((!good || Math.abs(out.d) > md + 3.5) && hintS === hintS) this.newton(x, y, ms, out);       // the hint belonged to another part of the road
    return out;
  }

  /** Walks from s to the foot of the perpendicular; false if it did not arrive. */
  private newton(x: number, y: number, s: number, out: StagePoint): boolean {
    const end = this.n - 1, ds = this.ds; let d = 0, step = 1;
    for (let it = 0; it < 12; it++) {
      const f = clamp(s / ds, 0, end - 1e-6), i = Math.floor(f), u = f - i, e = s - f * ds, dh = this.H[i + 1] - this.H[i], h = this.H[i] + dh * u, sn = sin(h), cs = cos(h), px = x - (this.X[i] + (this.X[i + 1] - this.X[i]) * u), py = y - (this.Y[i] + (this.Y[i + 1] - this.Y[i]) * u);
      const along = px * sn + py * cs - e; d = px * cs - py * sn; const inside = s > 0 && s < end * ds, q = inside ? 1 - d * dh / ds : 1; step = clamp(along / Math.max(q, .25), -40, 40); s += step; if (Math.abs(step) < 1e-7) break;
    }
    out.s = s; out.d = d; return Math.abs(step) < 1e-3;
  }

  // ---------------------------------------------------------------- ground
  private grid(a: Int16Array, g: GridMeta, s: number, d: number): number {
    const f = clamp(s / g.ds, 0, g.ns - 1.000001), i = Math.floor(f), u = f - i, e = clamp((d - g.d0) / g.dd, 0, g.nd - 1.000001), j = Math.floor(e), v = e - j, p = i * g.nd + j, q = p + g.nd;
    return ((a[p] * (1 - v) + a[p + 1] * v) * (1 - u) + (a[q] * (1 - v) + a[q + 1] * v) * u) * g.unit;
  }

  /** World height of the ground that carries a wheel. */
  height(s: number, d: number): number {
    s = foldS(s); const a = Math.abs(d), z = this.profile(s); if (a <= BLEND0) return z + this.grid(this.road, this.meta.road, s, d); if (a >= BLEND1) return z + this.grid(this.land, this.meta.land, s, d);
    const k = (a - BLEND0) / (BLEND1 - BLEND0); return z + this.grid(this.road, this.meta.road, s, d) * (1 - k) + this.grid(this.land, this.meta.land, s, d) * k;
  }

  /** Unit normal of the ground in the world, taken over a patch of the size of a tyre print (2e, metres). */
  normal(s: number, d: number, out: Vec3 = { x: 0, y: 0, z: 1 }, e = .09): Vec3 {
    if (s < 0 || s > this.length) return reflectDir(s < 0 ? 1 : 2, this.normal(clamp(foldS(s), 0, this.length), d, out, e));
    const f = clamp(s / this.ds, 0, this.n - 1.000001), i = Math.floor(f), dh = this.H[i + 1] - this.H[i], h = this.H[i] + dh * (f - i), sn = sin(h), cs = cos(h);
    const ga = (this.height(s + e, d) - this.height(s - e, d)) / (2 * e) / Math.max(1 - d * dh / this.ds, .25), gr = (this.height(s, d + e) - this.height(s, d - e)) / (2 * e), nx = -(ga * sn + gr * cs), ny = -(ga * cs - gr * sn), l = 1 / Math.sqrt(nx * nx + ny * ny + 1); out.x = nx * l; out.y = ny * l; out.z = l; return out;
  }

  /** Water, dirt, softness at (s, d). Further than 8 m from the centre line the values of the border are used. */
  surface(s: number, d: number, out: SurfacePoint = surfacePoint()): SurfacePoint {
    s = foldS(s); const g = this.meta.surf, a = this.surf, f = clamp(s / g.ds, 0, g.ns - 1.000001), i = Math.floor(f), u = f - i, e = clamp((d - g.d0) / g.dd, 0, g.nd - 1.000001), j = Math.floor(e), v = e - j, p = 4 * (i * g.nd + j), q = p + 4 * g.nd, w00 = (1 - u) * (1 - v), w01 = (1 - u) * v, w10 = u * (1 - v), w11 = u * v, k = 1 / 255;
    out.water = (a[p] * w00 + a[p + 4] * w01 + a[q] * w10 + a[q + 4] * w11) * g.waterUnit; out.dirt = (a[p + 1] * w00 + a[p + 5] * w01 + a[q + 1] * w10 + a[q + 5] * w11) * k; out.soft = (a[p + 2] * w00 + a[p + 6] * w01 + a[q + 2] * w10 + a[q + 6] * w11) * k; out.patch = (a[p + 3] * w00 + a[p + 7] * w01 + a[q + 3] * w10 + a[q + 7] * w11) * k; return out;
  }

  // ---------------------------------------------------------------- solid things
  private indexSolids(a: Float32Array) {
    const n = a.length / 5; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { const o = i * 5, t = this.meta.solidInfo[a[o + 4]]; this.solids.push({ index: i, x: a[o], y: a[o + 1], r: a[o + 2], top: a[o + 3], type: t.name, kind: t.kind, mass: t.mass }); x0 = Math.min(x0, a[o]); x1 = Math.max(x1, a[o]); y0 = Math.min(y0, a[o + 1]); y1 = Math.max(y1, a[o + 1]); this.rMax = Math.max(this.rMax, a[o + 2]); }
    if (!n) return; this.gx = x0; this.gy = y0; this.gw = Math.floor((x1 - x0) / CELL) + 1; this.gh = Math.floor((y1 - y0) / CELL) + 1; const cell = (q: Solid) => Math.floor((q.y - y0) / CELL) * this.gw + Math.floor((q.x - x0) / CELL), st = this.start = new Int32Array(this.gw * this.gh + 1);
    for (const q of this.solids) st[cell(q) + 1]++; for (let c = 1; c < st.length; c++) st[c] += st[c - 1]; const at = st.slice(), it = this.items = new Int32Array(n); for (const q of this.solids) it[at[cell(q)]++] = q.index;
  }

  /** All solids whose surface is closer than r to (x, y). Give the array of the last call as `out`: it is emptied and filled again. */
  solidsNear(x: number, y: number, r: number, out: Solid[] = []): Solid[] {
    out.length = 0; const R = r + this.rMax, i0 = Math.max(Math.floor((x - R - this.gx) / CELL), 0), i1 = Math.min(Math.floor((x + R - this.gx) / CELL), this.gw - 1), j0 = Math.max(Math.floor((y - R - this.gy) / CELL), 0), j1 = Math.min(Math.floor((y + R - this.gy) / CELL), this.gh - 1);
    for (let j = j0; j <= j1; j++) for (let k = this.start[j * this.gw + i0], e = i1 >= i0 ? this.start[j * this.gw + i1 + 1] : 0; k < e; k++) { const q = this.solids[this.items[k]], dx = q.x - x, dy = q.y - y, l = r + q.r; if (dx * dx + dy * dy < l * l) out.push(q); }
    return out;
  }

  // ---------------------------------------------------------------- the drive of the film
  /** The film's car t seconds after the start of its run (clamped). */
  runAt(t: number, out: RunPoint = runPoint()): RunPoint {
    if (!this.runN) return out; const f = clamp(t * this.hz, 0, this.runN - 1.000001), i = Math.floor(f), u = f - i, r = this.run as Record<RunKey, Float32Array>;
    for (let q = 0; q < RUN_KEYS.length; q++) { const k = RUN_KEYS[q], a = r[k]; out[k] = a[i] + (a[i + 1] - a[i]) * u; }
    out.gear = r.gear[Math.round(f)]; const w = this.wz!; for (let q = 0; q < 4; q++) out.wz[q] = w[i * 4 + q] + (w[i * 4 + 4 + q] - w[i * 4 + q]) * u; return out;
  }

  /** Time of the run at which the film's car passes s. */
  runTimeAt(s: number): number {
    const a = this.run.s; if (!a) return 0; let lo = 0, hi = a.length - 1; if (s <= a[0]) return 0; if (s >= a[hi]) return hi / this.hz;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= s) lo = m; else hi = m; } return (lo + (s - a[lo]) / (a[hi] - a[lo])) / this.hz;
  }

  /** The film's car where it passes s. */
  runAtS(s: number, out: RunPoint = runPoint()): RunPoint { return this.runAt(this.runTimeAt(s), out); }

  /** Camera to world matrix (column-major) of a frame of the film, 1 … n as in the film; `shots` in runMeta lists the names. */
  filmCamera(shot: string, frame: number): Float32Array { const a = this.cams['cam_' + shot]; if (!a) throw new Error(`no camera "${shot}"`); const i = clamp(Math.round(frame) - 1, 0, a.length / 16 - 1); return a.subarray(i * 16, i * 16 + 16); }
  /** Horizontal field of view of that frame in degrees. */
  filmFov(shot: string, frame: number): number { const a = this.cams['fov_' + shot]; return a ? a[clamp(Math.round(frame) - 1, 0, a.length - 1)] : this.runMeta!.shots[shot].fov; }
}
