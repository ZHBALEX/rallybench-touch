/** A wheel, pedals and paddles reported as one Gamepad. Learn the travel instead of guessing a USB layout.
 * Channel numbers run through the axes first, then the buttons (some drivers put the pedals there). */
export interface Travel { channel: number; rest: number; end: number }
export interface Profile {
  id: string; axes: number; buttons: number;
  left: Travel; right: Travel; gas: Travel; brake: Travel;
  up?: number; down?: number; hand?: number;
}
const key = 'trollvei84.wheel.v1';
export const channels = (g: Gamepad) => [...g.axes, ...g.buttons.map(b => b.value)];
const value = (g: Gamepad, i: number) => i < g.axes.length ? g.axes[i] : g.buttons[i - g.axes.length]?.value;
const matches = (p: Profile, g: Gamepad) => p.id === g.id && p.axes === g.axes.length && p.buttons === g.buttons.length;
const sameSide = (a: Travel, b: Travel) => (a.end - a.rest) * (b.end - b.rest) >= 0;

export function travel(rest: number[], now: number[], axesOnly = now.length): Travel | null {
  let channel = -1, best = .24;
  for (let i = 0; i < axesOnly; i++) {
    const d = Math.abs(now[i] - rest[i]);
    if (d > best) { best = d; channel = i; }
  }
  return channel < 0 ? null : { channel, rest: rest[channel], end: now[channel] };
}
export function valid(p: Profile) {
  const index = (i: number, n: number) => Number.isInteger(i) && i >= 0 && i < n;
  if (!p || typeof p.id !== 'string' || !index(p.axes, 256) || !index(p.buttons, 256)) return false;
  for (const t of [p.left, p.right, p.gas, p.brake]) {
    if (!t || !index(t.channel, p.axes + p.buttons) || ![t.rest, t.end].every(x => Number.isFinite(x) && Math.abs(x) <= 1) || Math.abs(t.end - t.rest) <= .24) return false;
  }
  const { left, right, gas, brake } = p;
  if (left.channel >= p.axes || left.channel !== right.channel || left.rest !== right.rest || sameSide(left, right)) return false;
  if (gas.channel === left.channel || brake.channel === left.channel) return false;
  if (gas.channel === brake.channel && (gas.rest !== brake.rest || sameSide(gas, brake))) return false;
  const used = [gas.channel, brake.channel];
  for (const i of [p.up, p.down, p.hand]) if (i !== undefined) {
    if (!index(i, p.buttons) || used.includes(p.axes + i)) return false;
    used.push(p.axes + i);
  }
  return true;
}
function load(): Profile | null {
  if (typeof window === 'undefined') return null;
  try { const p = JSON.parse(localStorage.getItem(key) ?? 'null'); return valid(p) ? p : null; } catch { return null; }
}
let profile: Profile | null | undefined;
export function wheelProfile() {
  if (profile === undefined) profile = load();
  return profile;
}
export function saveWheel(p: Profile | null) {
  if (p && !valid(p)) return false;
  profile = p;
  if (typeof window === 'undefined') return false;
  try { if (p) localStorage.setItem(key, JSON.stringify(p)); else localStorage.removeItem(key); return true; } catch { return false; }
}
/** This very device has been set up here: Wheel reads it, nobody else may. */
export const calibrated = (g: Gamepad) => { const p = wheelProfile(); return !!p && matches(p, g); };
/** Something that is or looks like a wheel. A pedal at rest can be -1 or +1, so its axes must not scroll the menu. The name alone proves nothing: what the browser knows as a gamepad (mapping "standard") is one, whatever it is called. */
export const isWheel = (g: Gamepad) => calibrated(g) || (g.mapping !== 'standard' && /wheel|driving force|g(?:25|27|29|920|923)\b|t(?:150|248|300|500)\b|fanatec|moza/i.test(g.id));
const fraction = (g: Gamepad, t: Travel, dead: number) => {
  const x = (value(g, t.channel) - t.rest) / (t.end - t.rest);
  return Math.max(0, Math.min(1, (x - dead) / (1 - dead)));
};
export function readWheel(p: Profile, g: Gamepad) {
  const held = (i?: number) => i !== undefined && !!g.buttons[i]?.pressed;
  return { steer: fraction(g, p.right, .01) - fraction(g, p.left, .01), gas: fraction(g, p.gas, .025),
    brake: fraction(g, p.brake, .025), up: held(p.up), down: held(p.down), hand: held(p.hand) };
}

export class Wheel {
  private slot = -1; private last: Profile | null = null;
  private up = false; private down = false;
  get active() { return this.slot !== -1; }
  reset() { this.slot = -1; this.up = this.down = false; }
  poll(pads: readonly (Gamepad | null)[], p = wheelProfile()) {
    if (this.last !== p) { this.reset(); this.last = p; }
    if (!p) return null;
    const g = this.active ? pads[this.slot] : pads.find(g => g?.connected && matches(p, g));
    if (!g?.connected || !matches(p, g) || ![p.left, p.gas, p.brake].every(t => Number.isFinite(value(g, t.channel)))) {
      this.reset(); return null;
    }
    const r = readWheel(p, g);
    // A reconnect, focus change or visit to Settings must never deliver a held pedal or paddle.
    if (!this.active && (r.gas || r.brake || r.up || r.down || r.hand || Math.abs(r.steer) > .12)) return null;
    this.slot = g.index;
    const shiftUp = r.up && !this.up, shiftDown = r.down && !this.down;
    this.up = r.up; this.down = r.down;
    return { ...r, shiftUp, shiftDown };
  }
}
