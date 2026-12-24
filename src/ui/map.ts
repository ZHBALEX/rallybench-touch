/** The stage as a drawing: the real centre line, turned so that the start is on the left and the finish on the right. */
import { FINISH, SPLITS, START } from '../game/stage';
import { clamp } from './format';

/** A corner found in the centre line. grade 1 = hairpin … 6 = nearly flat out, side −1 left / +1 right; s = entry, apex, exit in metres. */
export interface Corner { s0: number; apex: number; s1: number; grade: number; side: number; radius: number; angle: number }
/** A place on the page, a = direction of the road, rad clockwise from "right". */
export interface Place { x: number; y: number; a: number }

/** Radius in metres below which a corner gets this grade; the pace notes of the game use the same table. */
const GRADES: [number, number][] = [[52, 1], [70, 2], [92, 3], [135, 4], [205, 5], [420, 6]];
const gradeOf = (radius: number) => { for (const [r, g] of GRADES) if (radius < r) return g; return 0; };

const N = 802;                                                                                          // about every 2 m

export class StageMap {
  /** Whole road in metres; the clock runs from start to finish. */
  readonly length: number; readonly start: number; readonly finish: number;
  /** Places of the split times in metres. */
  readonly splits: number[];
  /** Drawing coordinates in metres: right and down, inside 0…w, 0…h. */
  readonly px = new Float32Array(N); readonly py = new Float32Array(N); readonly z = new Float32Array(N);
  readonly w: number; readonly h: number;
  readonly corners: Corner[] = [];
  /** Sharpest crest, metres from the beginning; 0 = none that lifts a car. */
  readonly jump: number;

  constructor(x: ArrayLike<number>, y: ArrayLike<number>, z: ArrayLike<number>, length: number) {
    this.length = length; this.start = Math.min(START, length); this.finish = Math.min(FINISH, length); this.splits = SPLITS.map(p => p * length); const n = x.length, ax = new Float64Array(N), ay = new Float64Array(N);
    for (let i = 0; i < N; i++) { const t = i / (N - 1) * (n - 1), k = Math.min(n - 2, Math.floor(t)), f = t - k; ax[i] = x[k] + (x[k + 1] - x[k]) * f; ay[i] = y[k] + (y[k + 1] - y[k]) * f; this.z[i] = z[k] + (z[k + 1] - z[k]) * f; }
    // the orientation with the smallest height, start left of the finish
    const at = (a: number) => { const c = Math.cos(a), s = Math.sin(a); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < N; i += 4) { const u = ax[i] * c + ay[i] * s, v = ax[i] * s - ay[i] * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } return { x0, x1, y0, y1 }; };
    const chord = Math.atan2(ay[N - 1] - ay[0], ax[N - 1] - ax[0]); let a = chord, low = 1e9;
    for (let d = -.5; d <= .5; d += .01) { const b = at(chord + d); if (b.y1 - b.y0 < low) { low = b.y1 - b.y0; a = chord + d; } }
    const c = Math.cos(a), s = Math.sin(a), b = at(a); this.w = b.x1 - b.x0; this.h = b.y1 - b.y0;
    for (let i = 0; i < N; i++) { this.px[i] = ax[i] * c + ay[i] * s - b.x0; this.py[i] = ax[i] * s - ay[i] * c - b.y0; }
    this.jump = this.crest(); this.findCorners();
  }

  /** Place at s metres from the beginning of the road. */
  at(s: number, out: Place): Place {
    const t = clamp(s / this.length, 0, 1) * (N - 1), k = Math.min(N - 2, Math.floor(t)), f = t - k, { px, py } = this, i = Math.max(0, k - 2), j = Math.min(N - 1, k + 3);
    out.x = px[k] + (px[k + 1] - px[k]) * f; out.y = py[k] + (py[k + 1] - py[k]) * f; out.a = Math.atan2(py[j] - py[i], px[j] - px[i]); return out;
  }

  /** SVG path between two distances, coordinates × scale. */
  path(scale: number, s0: number, s1: number): string {
    const i0 = Math.round(clamp(s0 / this.length, 0, 1) * (N - 1)), i1 = Math.round(clamp(s1 / this.length, 0, 1) * (N - 1)), P = (i: number) => (this.px[i] * scale).toFixed(1) + ' ' + (this.py[i] * scale).toFixed(1); let d = 'M' + P(i0) + 'L';
    for (let i = i0 + 2; i < i1; i += 2) d += P(i) + ' '; return d + P(i1);
  }

  private crest(): number {
    const ds = this.length / (N - 1), m = Math.round(6 / ds); let top = 0, k = 0; for (let i = 3 * m; i < N - 3 * m; i++) { const c = (2 * this.z[i] - this.z[i - m] - this.z[i + m]) / (m * ds) ** 2; if (c > top) { top = c; k = i; } } return top > .009 ? k * ds : 0;
  }

  private findCorners() {
    const { px, py } = this, ds = this.length / (N - 1), hd = new Float64Array(N), k = new Float64Array(N), flat = 1 / 420;
    for (let i = 0; i < N; i++) { const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1); hd[i] = Math.atan2(py[b] - py[a], px[b] - px[a]); if (i) hd[i] += 2 * Math.PI * Math.round((hd[i - 1] - hd[i]) / (2 * Math.PI)); }
    const m = Math.round(9 / ds); for (let i = 0; i < N; i++) { const a = Math.max(0, i - m), b = Math.min(N - 1, i + m); k[i] = (hd[b] - hd[a]) / ((b - a) * ds); }
    for (let i = 0; i < N;) {
      const side = Math.sign(k[i]); if (Math.abs(k[i]) < flat) { i++; continue; }
      let j = i, top = i; while (j < N && Math.sign(k[j]) === side && Math.abs(k[j]) >= flat) { if (Math.abs(k[j]) > Math.abs(k[top])) top = j; j++; }
      const angle = Math.abs(hd[j - 1] - hd[i]), radius = 1 / Math.abs(k[top]); if (angle > .14) this.corners.push({ s0: i * ds, apex: (i + j) / 2 * ds, s1: (j - 1) * ds, side, radius, angle, grade: gradeOf(radius) });
      i = j;
    }
  }
}
