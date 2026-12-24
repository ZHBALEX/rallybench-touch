/** Memory of a run: the tape for the replay and the ghost of the best run in the browser. */
import type { CarEvent, CarState } from '../types.ts';
import { lerpCar, loadCar, newCarState, storeCar, STATE_SIZE, turn } from '../physics/state.ts';
import { CAR } from '../physics/params.ts';

/** Pictures per second on the tape. */
export const TAPE_HZ = 60;
const PART = TAPE_HZ * 20, MAX = TAPE_HZ * 900;

export class Tape {
  private parts: Float32Array[] = []; n = 0; readonly events: { t: number; e: CarEvent }[] = []; readonly broken: { t: number; index: number }[] = []; private a = newCarState(); private b = newCarState();
  /** first pictures after the car was put somewhere else: nothing may be blended across them */
  readonly jumps: number[] = [];
  clear() { this.n = 0; this.events.length = this.broken.length = this.jumps.length = 0; }
  /** The next picture shows the car at another place. */
  jump() { if (this.n > 0 && this.jumps[this.jumps.length - 1] !== this.n) this.jumps.push(this.n); }
  timeOf(k: number) { return k / TAPE_HZ; }
  /** Was the car put somewhere else between two times? */
  jumped(a: number, b: number): boolean { if (a > b) return this.jumped(b, a); for (const k of this.jumps) { const t = k / TAPE_HZ; if (t > a && t <= b) return true; } return false; }
  get seconds() { return Math.max(0, this.n - 1) / TAPE_HZ; }
  add(c: CarState) { if (this.n >= MAX) return; const p = this.n / PART | 0; if (!this.parts[p]) this.parts[p] = new Float32Array(PART * STATE_SIZE); storeCar(c, this.parts[p], this.n % PART * STATE_SIZE); this.n++; }
  private get(i: number, o: CarState) { loadCar(this.parts[i / PART | 0], i % PART * STATE_SIZE, o); }
  /** State at the time t (seconds from the beginning of the tape). */
  at(t: number, o: CarState) { const f = Math.min(Math.max(t * TAPE_HZ, 0), Math.max(0, this.n - 1.0001)), i = Math.floor(f); this.get(i, this.a); this.get(Math.min(i + 1, this.n - 1), this.b); lerpCar(this.a, this.b, this.jumps.includes(i + 1) ? 0 : f - i, o); }
}

// ---------------------------------------------------------------- best run
const KEY = 'trollvei84.best', HZ = 15, N = 9;
export interface Best { time: number; splits: number[]; ghost: Ghost | null }

/** Place and attitude of the best run, 15 times a second. */
export class Ghost {
  readonly data: Float32Array;
  constructor(data: Float32Array) { this.data = data; }
  get seconds() { return (this.data.length / N - 1) / HZ; }
  static from(tape: Tape, t0: number, t1: number): Ghost { const n = Math.floor((t1 - t0) * HZ) + 2, d = new Float32Array(n * N), c = newCarState(); for (let i = 0; i < n; i++) { tape.at(t0 + i / HZ, c); d.set([c.x, c.y, c.z, c.yaw, c.pitch, c.roll, c.s, c.d, c.wheels[0].steer], i * N); } return new Ghost(d); }
  /** Fills a car state for the time t since the start. */
  at(t: number, o: CarState) {
    const D = this.data, m = D.length / N, f = Math.min(Math.max(t * HZ, 0), m - 1.0001), i = Math.floor(f) * N, k = f - Math.floor(f), g = (q: number) => D[i + q] + (D[i + N + q] - D[i + q]) * k; o.t = t; o.x = g(0); o.y = g(1); o.z = g(2); o.yaw = D[i + 3] + turn(D[i + 3], D[i + N + 3]) * k; o.pitch = g(4); o.roll = g(5); o.s = g(6); o.d = g(7);
    o.vx = (D[i + N] - D[i]) * HZ; o.vy = (D[i + N + 1] - D[i + 1]) * HZ; o.vz = (D[i + N + 2] - D[i + 2]) * HZ; o.speed = o.vx * Math.sin(o.yaw) + o.vy * Math.cos(o.yaw); for (let w = 0; w < 4; w++) { const q = o.wheels[w]; q.steer = w < 2 ? g(8) : 0; q.spinVel = o.speed / CAR.tyreR; q.spin = o.s / CAR.tyreR; q.contact = true; }
  }
  /** Time of the ghost at the place s, or null when it never came there. */
  timeAt(s: number): number | null { const D = this.data, m = D.length / N; let a = 0, b = m - 1; if (s <= D[6] || s >= D[b * N + 6]) return null; while (b - a > 1) { const c = (a + b) >> 1; if (D[c * N + 6] < s) a = c; else b = c; } return (a + (s - D[a * N + 6]) / Math.max(D[b * N + 6] - D[a * N + 6], 1e-6)) / HZ; }
}

const store = () => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
export function loadBest(): Best | null {
  try { const o = JSON.parse(store()?.getItem(KEY) ?? 'null'); if (!o || !(o.time > 0) || !Array.isArray(o.splits)) return null; let ghost: Ghost | null = null; if (o.ghost) { const b = atob(o.ghost), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); if (u.length % (4 * N) === 0 && u.length > 8 * N) ghost = new Ghost(new Float32Array(u.buffer)); } return { time: o.time, splits: o.splits, ghost }; } catch { return null; }
}
export function saveBest(b: Best) {
  try { let g = ''; if (b.ghost) { const u = new Uint8Array(b.ghost.data.buffer, b.ghost.data.byteOffset, b.ghost.data.byteLength); for (let i = 0; i < u.length; i += 4096) g += String.fromCharCode(...u.subarray(i, i + 4096)); } store()?.setItem(KEY, JSON.stringify({ time: b.time, splits: b.splits, ghost: b.ghost ? btoa(g) : '' })); } catch { /* private window or no room left */ }
}
