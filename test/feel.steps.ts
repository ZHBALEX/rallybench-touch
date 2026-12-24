/** What a key does to the car, on an endless wet plane: how far a short tap turns it, how quickly a held key takes effect, how the car comes back, what lifting and braking do in the bend.
 *    node test/feel.steps.ts [help=.5] [plot=25]      plot: the yaw rate over time as text, for one speed in m/s */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { Car } from '../src/physics/car.ts';
import { Driver, newInput } from '../src/physics/driver.ts';
import * as P from '../src/physics/params.ts';
import { change } from './feel.people.ts';
import { wide } from './feel.slides.ts';
const { DT, HZ } = P;

const o: any = {}; for (const a of process.argv.slice(2)) { const i = a.indexOf('='); o[a.slice(0, i)] = a.slice(i + 1); } const mode = { analogSteer: false, analogPedals: false, help: +(o.help ?? .5), gearbox: 'auto' as const }, D = 180 / Math.PI, f = (x: number, n = 1, w = 6) => (Number.isFinite(x) ? x.toFixed(n) : '–').padStart(w);

change(o.set);
const hold = (c: any, v: number) => Math.max(0, Math.min(1, (v - c.speed) * .35 + .03 + .0004 * v * v));
/** Drives `sec` seconds at speed v; keys(t) says what is pressed; the throttle holds the speed until the keys say something else. */
export function run(v: number, sec: number, keys: (t: number) => any, m: any = { ...mode, analogPedals: true }) {
  const T = wide(), c = new Car(T), d = new Driver(c), i = newInput(), log: any[] = []; c.place(0, 0, 0, v); T.car = c; for (let k = 0; k < HZ; k++) { i.throttle = hold(c, v); c.step(d.step(i, m)); }
  for (let k = 0; k < sec * HZ; k++) { const t = k * DT, q = keys(t); m.analogPedals = q.throttle === undefined; i.steer = q.steer ?? 0; i.throttle = q.throttle ?? hold(c, v); i.brake = q.brake ?? 0; i.handbrake = q.hand ?? 0; c.step(d.step(i, m)); if (k % 8 === 0) log.push({ t, yaw: c.yaw, r: -c.rot[2], beta: Math.atan2(-c.sideSpeed, Math.max(c.speed, 1)), v: c.speed, ay: c.acc[0], st: c.steerNow, x: c.pos[0], front: Math.max(c.use[0], c.use[1]), rear: Math.max(c.use[2], c.use[3]) }); } return log;
}
if (process.argv[1].endsWith('feel.steps.ts')) {
  console.log(`steering help ${mode.help}\nkey tapped: the car has turned by … degrees and swings back by …      │ key held for 1.5 s, then nothing`);
  console.log(' km/h     50 ms        80 ms       120 ms       200 ms       350 ms    │ 63 %   90 %  largest  steady °/s  over  side g  slide° front │ gone after  swings back');
  for (const v of [8, 12, 17, 22, 28, 34]) { let row = f(v * 3.6, 0, 5) + ' '; for (const ms of [50, 80, 120, 200, 350]) { const L = run(v, 2.2, t => ({ steer: t < ms / 1000 ? 1 : 0 })), end = L[L.length - 1].yaw * D, top = Math.max(...L.map(q => q.yaw)) * D; row += `${f(end, 1, 6)} (${f(top - end, 1, 3)}) `; }
    const L = run(v, 4, t => ({ steer: t < 1.5 ? 1 : 0 })), hold = L.filter(q => q.t < 1.5), late = hold.filter(q => q.t > 1), r0 = late.reduce((a, q) => a + q.r, 0) / late.length, top = Math.max(...hold.map(q => q.r)), at = (p: number) => hold.find(q => q.r > p * r0)?.t ?? NaN, after = L.filter(q => q.t >= 1.5), gone = (after.filter(q => Math.abs(q.r) > .1 * r0).pop()?.t ?? 1.5) - 1.5, back = -Math.min(...after.map(q => q.r));
    console.log(`${row}│ ${f(at(.63), 2, 4)} s ${f(at(.9), 2, 4)} s ${f(top * D, 1, 6)} ${f(r0 * D, 1, 9)} ${f((top / r0 - 1) * 100, 0, 7)} % ${f(late.reduce((a, q) => a + q.ay, 0) / late.length / 9.81, 2, 6)} ${f(Math.max(...hold.map(q => Math.abs(q.beta))) * D, 0, 6)} ${f(late.reduce((a, q) => a + q.front, 0) / late.length, 2, 7)}  │ ${f(gone, 2, 6)} s ${f(back / r0 * 100, 0, 9)} %`); }
  const what: [string, (t: number) => any][] = [['key held, speed held', t => ({ steer: 1 })], ['full throttle', t => ({ steer: 1, throttle: t > 1 ? 1 : undefined })], ['foot off', t => ({ steer: 1, throttle: t > 1 ? 0 : undefined })], ['brake', t => ({ steer: 1, throttle: t > 1 ? 0 : undefined, brake: t > 1 ? 1 : 0 })], ['foot off, key let go .5 s later', t => ({ steer: t < 1.5 ? 1 : 0, throttle: t > 1 ? 0 : undefined })], ['brake, both let go .7 s later', t => ({ steer: t < 1.7 ? 1 : 0, throttle: t > 1.7 ? 1 : t > 1 ? 0 : undefined, brake: t > 1 && t < 1.7 ? 1 : 0 })], ['handbrake .35 s', t => ({ steer: t < 1.6 ? 1 : 0, hand: t > 1 && t < 1.35 ? 1 : 0, throttle: t > 1.35 ? 1 : t > 1 ? 0 : undefined })], ['other key at once', t => ({ steer: t < 1 ? 1 : -1 })]];
  console.log('\nin the bend, one second after the key was pressed:   turning °/s before, then after .3 / .6 / 1 / 1.5 s │ largest slide° │ slide after 1.5 s, 2.5 s │ km/h after 1.5 s');
  for (const v of [15, 25, 33]) for (const [n, k] of what) { const L = run(v, 3.6, k), g = (t: number) => L[Math.min(L.length - 1, Math.round(t * 60))]; console.log(`${f(v * 3.6, 0, 4)} km/h  ${n.padEnd(34)} ${f(g(1).r * D, 0, 5)} → ${[1.3, 1.6, 2, 2.5].map(t => f(g(t).r * D, 0, 4)).join(' ')}   │ ${f(Math.max(...L.map(q => Math.abs(q.beta))) * D, 0, 5)}   │ ${f(g(2.5).beta * D, 0, 5)} ${f(g(3.5).beta * D, 0, 5)}   │ ${f(g(2.5).v * 3.6, 0, 5)}`); }
  if (o.plot) { const v = +o.plot, L = run(v, 3, t => ({ steer: t < 1.5 ? 1 : 0 })); for (let i = 0; i < L.length; i += 3) { const q = L[i], w = Math.round(q.r * D); console.log(`${f(q.t, 2, 5)} st ${f(q.st * D, 1, 5)} beta ${f(q.beta * D, 1, 5)} ay ${f(q.ay, 1, 5)} F ${f(q.front, 2, 5)} R ${f(q.rear, 2, 5)} r ${f(w, 0, 4)} ${w > 0 ? '#'.repeat(w) : '-'.repeat(-w)}`); } }
}
