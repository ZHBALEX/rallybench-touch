/** A run written down as what the driver did: every change of keys, sticks and pedals with the step of the physics in which it happened. Two to twenty kilobytes for the whole stage.
 *
 * The car always does the same with the same input (num.ts), so the run can be driven again from this alone: check.ts does it in a third of a second and finds the time, the penalties and the splits by itself. Nobody has to believe a browser.
 *
 * Bytes, then written as base64url: FORMAT, fingerprint of the physics (two bytes, low one first), steps of the countdown, help (0 … 100), flags; then one entry per change: steps since the last one, a mask, the new values in the order of the mask; at the end the steps
 * that are left and the mask 0. Numbers of steps have seven bits per byte, low ones first, the eighth bit says that more follows. */
import type { DriveInput } from '../types.ts';
import type { Track } from '../world/track.ts';
import { Car } from '../physics/car.ts';
import { Driver, newInput, type DriverMode } from '../physics/driver.ts';

/** Form of the record. */
export const FORMAT = 1;
/** longest record that anybody has to read, characters; longest run, steps (15 minutes) */
export const LONGEST = 160000, MOST = 480 * 900;

const seen = new WeakMap<Track, number>();
/** Fingerprint of the physics and of the stage, 0 … 65535: the end of a short wild drive (two pieces of three seconds, on the road and into the trees). A run can only be checked by a game with the same number; every change of the car changes it by itself. */
export function fingerprint(track: Track): number {
  let h = seen.get(track); if (h !== undefined) return h; const c = new Car(track), d = new Driver(c), i = newInput(), m: DriverMode = { analogSteer: false, analogPedals: false, help: .5, gearbox: 'auto' }, bits = new Uint32Array(new Float64Array(6).buffer), end = new Float64Array(bits.buffer); h = 0x811c;
  for (const [s, off, v] of [[720, 0, 24], [300, .5, 26]]) { c.place(s, 0, off, v); d.reset(); for (let k = 0; k < 1440; k++) { const t = k / 480; i.steer = t < .6 ? 1 : t < 1.2 ? -1 : t < 2 ? .5 : 0; i.throttle = t < .4 || t > 1.5 ? 1 : 0; i.brake = t > .5 && t < .9 ? 1 : 0; i.handbrake = t > 1 && t < 1.3 ? 1 : 0; c.step(d.step(i, m)); } c.events.length = 0; end.set(c.pos); end.set(c.vel, 3); for (const x of bits) h = (Math.imul(h ^ (x & 0xffff), 0x9e35) ^ Math.imul(x >>> 16, 0x6b43) ^ (h >>> 7)) & 0xffff; }
  seen.set(track, h); return h;
}

const STEER = 1, GAS = 2, BRAKE = 4, HAND = 8, UP = 16, DOWN = 32, BACK = 64, MODE = 128;

/** What holds from a step on. steer −127 … 127, pedals 0 … 255. */
export interface Change { after: number; steer: number; gas: number; brake: number; hand: number; up: boolean; down: boolean; /** back to the road (key R) */ back: boolean; help: number; flags: number }

/** The person's input as it goes into the physics and into the record: rounded in the same way. */
export function round(i: DriveInput, m: DriverMode) { i.steer = Math.round(i.steer * 127) / 127; i.throttle = Math.round(i.throttle * 255) / 255; i.brake = Math.round(i.brake * 255) / 255; i.handbrake = Math.round(i.handbrake * 255) / 255; m.help = Math.round(m.help * 100) / 100; }
const flagsOf = (m: DriverMode) => (m.gearbox === 'manual' ? 1 : 0) | (m.analogSteer ? 2 : 0) | (m.analogPedals ? 4 : 0);

/** Writes while somebody drives. */
export class Recorder {
  private b = new Uint8Array(4096); private n = 0; private gap = 0; private steer = 0; private gas = 0; private brake = 0; private hand = 0; private help = 0; private flags = 0; private open = false; private left = false;
  /** steps so far */
  steps = 0;

  private byte(x: number) { if (this.n === this.b.length) { const b = new Uint8Array(this.n * 2); b.set(this.b); this.b = b; } this.b[this.n++] = x & 255; }
  private count(x: number) { while (x > 127) { this.byte(x & 127 | 128); x = Math.floor(x / 128); } this.byte(x); }
  /** The car stands at the line, the countdown of so many steps begins. */
  start(countdown: number, m: DriverMode, physics: number) { this.n = this.gap = this.steps = this.steer = this.gas = this.brake = this.hand = 0; this.open = true; this.left = false; this.help = Math.round(m.help * 100); this.flags = flagsOf(m); this.byte(FORMAT); this.byte(physics); this.byte(physics >> 8); this.count(countdown); this.byte(this.help); this.byte(this.flags); }
  /** The person asks to be put back on the road; belongs to the next step. */
  back() { this.left = true; }
  /** The next n steps are driven with this input (after round()). */
  add(n: number, i: DriveInput, m: DriverMode) {
    if (!this.open || n < 1) return; const s = Math.round(i.steer * 127), g = Math.round(i.throttle * 255), b = Math.round(i.brake * 255), h = Math.round(i.handbrake * 255), help = Math.round(m.help * 100), f = flagsOf(m);
    const mask = (s !== this.steer ? STEER : 0) | (g !== this.gas ? GAS : 0) | (b !== this.brake ? BRAKE : 0) | (h !== this.hand ? HAND : 0) | (i.shiftUp ? UP : 0) | (i.shiftDown ? DOWN : 0) | (this.left ? BACK : 0) | (help !== this.help || f !== this.flags ? MODE : 0);
    if (mask) { this.count(this.gap); this.byte(mask); if (mask & STEER) this.byte(this.steer = s); if (mask & GAS) this.byte(this.gas = g); if (mask & BRAKE) this.byte(this.brake = b); if (mask & HAND) this.byte(this.hand = h); if (mask & MODE) { this.byte(this.help = help); this.byte(this.flags = f); } this.gap = 0; this.left = false; }
    this.gap += n; this.steps += n; if (this.steps > MOST) this.open = false;
  }
  /** Behind the finish line nothing is written any more. */
  stop() { this.open = false; }
  /** The record so far, or '' when there is none. */
  text(): string { if (this.n === 0 || this.steps > MOST) return ''; const n = this.n; this.count(this.gap); this.byte(0); let t = ''; for (let i = 0; i < this.n; i += 4096) t += String.fromCharCode(...this.b.subarray(i, Math.min(i + 4096, this.n))); this.n = n; return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
}

export interface Recorded { physics: number; countdown: number; mode: DriverMode; changes: Change[]; steps: number }
/** Reads a record. null = this is none, or one that nobody could have driven. */
export function read(text: unknown): Recorded | null {
  if (typeof text !== 'string' || text.length < 8 || text.length > LONGEST || !/^[\w-]+$/.test(text)) return null; let t: string; try { t = atob(text.replace(/-/g, '+').replace(/_/g, '/')); } catch { return null; }
  let i = 0, bad = false; const byte = () => { if (i >= t.length) { bad = true; return 0; } return t.charCodeAt(i++); }, count = () => { let x = 0, k = 1; for (let q = 0; q < 4; q++) { const b = byte(); x += (b & 127) * k; if (b < 128) return x; k *= 128; } bad = true; return 0; };
  const mode = (help: number, f: number): DriverMode => ({ help: help / 100, gearbox: f & 1 ? 'manual' : 'auto', analogSteer: !!(f & 2), analogPedals: !!(f & 4) });
  if (byte() !== FORMAT) return null; const physics = byte() + 256 * byte(), countdown = count(); let help = byte(), flags = byte(), steer = 0, gas = 0, brake = 0, hand = 0, steps = 0; if (help > 100 || flags > 7) return null; const first = mode(help, flags), changes: Change[] = [];
  while (!bad) {
    const after = count(), m = byte(); steps += after; if (bad || steps > MOST) return null; if (m === 0) return i === t.length ? { physics, countdown, mode: first, changes: [...changes, { after, steer, gas, brake, hand, up: false, down: false, back: false, help, flags }], steps } : null;
    if (m & STEER) { steer = byte(); if (steer > 127) steer -= 256; if (steer < -127) return null; } if (m & GAS) gas = byte(); if (m & BRAKE) brake = byte(); if (m & HAND) hand = byte(); if (m & MODE) { help = byte(); flags = byte(); if (help > 100 || flags > 7) return null; }
    changes.push({ after, steer, gas, brake, hand, up: !!(m & UP), down: !!(m & DOWN), back: !!(m & BACK), help, flags });
  } return null;
}
