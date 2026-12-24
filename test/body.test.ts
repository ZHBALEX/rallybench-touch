/**
 * Do gear lever and handbrake get along? One hand works both, and the player may press the two keys at any moment. Every overlap of a gear change with the handbrake, then both keys in a wild mix, then the same backwards as in the replay.
 *   node test/body.test.ts [verbose=1]
 */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs';
import path from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { Car } from '../src/physics/car.ts';
import { DT } from '../src/physics/params.ts';
import { Driver, newInput } from '../src/physics/driver.ts';
import { newCarState, copyCar } from '../src/physics/state.ts';
import { DriverBody } from '../src/render/body.ts';
import { plane } from './physics.lib.ts';

const verbose = process.argv.includes('verbose=1'); let bad = 0; const check = (ok: boolean, what: string, more = '') => { if (!ok) bad++; console.log(ok ? 'ok   ' : 'WRONG', what, more); };
const meta = parsePack(new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../public/assets/car/driver.pack')))).meta.body, RIM = 0, LEVER = 1, BRAKE = 2;
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The worst that was seen: speed (m/s) and jerkiness (g) of the hand, how far a lever moved away from its rest without the hand (rad; both have springs and go back by themselves). */
const worst = () => ({ speed: 0, pull: 0, lever: 0, brake: 0, where: { speed: '', pull: '', lever: '', brake: '' }, broken: 0 });
class Watch {
  b = new DriverBody(meta); w = worst(); hand: number[] | null = null; v = [0, 0, 0]; pulled = 0; shown = 0; name = ''; last = 0; was = [0, 0]; rim = 0;
  see(s) {
    const b = this.b, dt = Math.abs(s.t - this.last); this.last = s.t; b.step(s); const w = this.w, top = (k: string, x: number) => { if (x > w[k]) { w[k] = x; w.where[k] = `${this.name} at ${s.t.toFixed(3)}`; } }; if (!b.bones.every(Number.isFinite)) w.broken++; if (b.goal === RIM) this.rim = s.t;
    if (this.hand && dt > 1e-6 && dt < .2) { const v = b.hand.map((x, k) => (x - this.hand![k]) / dt); top('speed', Math.hypot(...v)); top('pull', Math.hypot(...v.map((x, k) => (x - this.v[k]) / dt)) / 9.81); this.v = v; } this.hand = [...b.hand];
    if (b.grip[LEVER] < .5) top('lever', Math.abs(b.lever) - this.was[0]); if (b.grip[BRAKE] < .5) top('brake', b.handbrake - this.was[1]); this.was = [Math.abs(b.lever), b.handbrake]; this.pulled = Math.max(this.pulled, b.handbrake); this.shown = Math.max(this.shown, Math.abs(b.lever));
  }
}
/** Drive `seconds` with the keys that `keys(t)` tells, in pictures of `dt`. */
function drive(keys: (t: number) => { up?: boolean; down?: boolean; hand?: number; gas?: number; steer?: number }, seconds: number, dt: number, look?: Watch, v = 19, tape?: any[]) {
  const c = new Car(plane()), d = new Driver(c), i = newInput(), m = { gearbox: 'manual', help: .5, analogSteer: false, analogPedals: false }, s = newCarState(); c.place(0, 0, 0, v); d.reset(); c.write(s); look?.b.reset(s); if (look) { look.hand = null; look.v = [0, 0, 0]; look.last = s.t; look.was = [9, 9]; } let left = 0;
  for (let t = 0; t < seconds; t += dt) { const k = keys(t); i.throttle = k.gas ?? .6; i.steer = k.steer ?? 0; i.handbrake = k.hand ?? 0; i.shiftUp ||= !!k.up; i.shiftDown ||= !!k.down; for (left += dt; left >= DT; left -= DT) { c.step(d.step(i, m)); i.shiftUp = i.shiftDown = false; } c.events.length = 0; c.write(s); look?.see(s); if (tape) { const q = newCarState(); copyCar(s, q); tape.push(q); } }
  return s;
}

// ---- what a gear change and a handbrake turn look like when they come alone
const alone = new Watch(); for (const [n, f] of [['up', t => ({ up: Math.abs(t - .5) < .004 })], ['down', t => ({ down: Math.abs(t - .5) < .004, gas: .2 })], ['handbrake', t => ({ hand: t > .5 && t < 1.1 ? 1 : 0 })]] as const) { alone.name = n; drive(f, 3, 1 / 120, alone); }
console.log('alone: hand', alone.w.speed.toFixed(2), 'm/s', alone.w.pull.toFixed(1), 'g');
// ---- every overlap
const w = new Watch(); let runs = 0, home = 0, noBrake = 0, noShift = 0, stuck = 0; const list: string[] = [];
for (const dt of [1 / 60, 1 / 144]) for (const dir of [1, -1]) for (const hold of [.04, .1, .2, .4, .9]) for (let off = -1.1; off <= .7; off += 1 / 30) {
  const at = 1.2, a = at + off, b = a + hold; let done = false; w.pulled = w.shown = 0; w.name = `${dir > 0 ? 'up' : 'down'}, handbrake ${off.toFixed(3)} s after it for ${hold} s, ${Math.round(1 / dt)} pictures`; runs++;
  const s = drive(t => { const now = !done && t >= at; if (now) done = true; return { up: now && dir > 0, down: now && dir < 0, hand: t >= a && t < b ? 1 : 0, gas: dir > 0 ? .6 : .2 }; }, 6, dt, w);
  if (w.pulled < .3) { noBrake++; list.push('no handbrake: ' + w.name); } if (w.shown < .1) { noShift++; list.push('no gear change: ' + w.name); } if (w.b.goal !== RIM && w.b.handbrake > .02) { stuck++; list.push('stuck: ' + w.name); } if (s.t - w.rim < 2.4) home++; else list.push(`not at the wheel: ${w.name}: goal ${w.b.goal}, gear ${s.gear}, ${s.rpm.toFixed(0)} rpm`);
}
check(w.w.broken === 0, 'numbers stay numbers in', String(runs) + ' overlaps'); check(w.w.speed < alone.w.speed * 1.6, 'the hand never jumps:', `${w.w.speed.toFixed(2)} m/s (${w.w.where.speed})`); check(w.w.pull < alone.w.pull * 2.2, 'also when it changes its mind on the way:', `${w.w.pull.toFixed(1)} g (${w.w.where.pull})`);
check(w.w.lever < .02, 'the gear lever never moves without the hand:', `${w.w.lever.toFixed(3)} rad (${w.w.where.lever})`); check(w.w.brake < .08, 'nor does the handbrake:', `${w.w.brake.toFixed(3)} rad (${w.w.where.brake})`); check(noBrake === 0, 'every pull of the handbrake is shown,', `${noBrake} missing`); check(stuck === 0 && home === runs, 'and the hand never stays at a lever for nothing:', `${home} of ${runs}`); console.log('     gear changes that the hand could not show because it was at the handbrake:', noShift, 'of', runs);
// ---- both keys in a wild mix, then the same tape backwards and in slow motion
const wild = new Watch(), tape = []; wild.name = 'wild'; let hand = 0, until = 0; drive(t => { if (t > until) { hand = rnd() < .5 ? 1 : 0; until = t + .03 + rnd() * .35; } const x = rnd(); return { up: x < .07, down: x > .93, hand, gas: rnd() < .9 ? 1 : 0, steer: Math.sin(t * 1.7) }; }, 90, 1 / 60, wild, 22, tape);
check(wild.w.broken === 0 && wild.w.speed < alone.w.speed * 1.6 && wild.w.lever < .02 && wild.w.brake < .08, '90 s of both keys at random:', `${wild.w.speed.toFixed(2)} m/s, ${wild.w.pull.toFixed(1)} g, lever alone ${wild.w.lever.toFixed(3)}, handbrake alone ${wild.w.brake.toFixed(3)} rad`);
const back = new Watch(); back.name = 'backwards'; back.b.reset(tape.at(-1)); back.last = tape.at(-1).t; for (let k = tape.length - 1; k >= 0; k--) back.see(tape[k]); check(back.w.broken === 0 && back.w.speed < alone.w.speed * 1.6, 'the same backwards:', `${back.w.speed.toFixed(2)} m/s, ${back.w.pull.toFixed(1)} g`);
// ---- the car does not know of all this
{ const f = t => ({ up: Math.abs(t - .5) < .009, hand: t > .55 && t < 1 ? 1 : 0, steer: t > .4 ? -1 : 0 }), a = drive(f, 4, 1 / 60, new Watch()), b = drive(f, 4, 1 / 60); check(a.x === b.x && a.y === b.y && a.yaw === b.yaw && a.rpm === b.rpm && a.gear === b.gear, 'the car drives the same with and without the picture of the driver'); }
if (verbose) console.log(list.join('\n')); console.log(bad ? `${bad} WRONG` : 'all right'); process.exit(bad ? 1 : 0);
