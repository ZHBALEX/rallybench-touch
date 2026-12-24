/** Can a person at the keyboard throw the car into a slide on purpose, hold it, and does it come back without swinging over? Keys only on or off.
 *    node test/feel.slides.ts [help=0,.5,1] [v=60,80,100] [set=h.catch:.5,p.tarmac.mu:.8]     five moves on an endless wet plane
 *    node test/feel.slides.ts bends=1 [help=…] [set=…]                                       the same in the bends of the stage, by a robot that wants to go through them sideways
 *    straight=1: the plane has a straight road that the help brings the car back to; without it the road is always where the car goes
 *    raw=1: without driver.ts, a key turns the front wheels at once to `lock` degrees and the pedals go straight to the car: what the car itself can do
 * slide = largest angle between the nose and the way of the body; turn = largest turning speed; back = seconds from letting everything go until the slide is under 3° and the car turns by less than 5°/s; over = how far it swings to the other side then, and how fast it turns that way, °/s; held = seconds with more than 10° */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { loadTrack, plane } from './physics.lib.ts';
import { Car, newControls } from '../src/physics/car.ts';
import { Driver, newInput } from '../src/physics/driver.ts';
import { HZ } from '../src/physics/params.ts';
import { change, Road } from './feel.people.ts';

const o: any = {}; for (const a of process.argv.slice(2)) { const i = a.indexOf('='); o[a.slice(0, i)] = a.slice(i + 1); }
const D = 180 / Math.PI, list = (t: string) => t.split(',').map(Number), clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
/** What the fingers do; t = 0 is the moment at which the person decides; everything is let go at `end`, then only the throttle. */
export const MOVES: Record<string, { end: number; keys: (t: number, i: any) => void }> = {
  'key and full throttle': { end: 1.5, keys: (t, i) => { i.steer = 1; i.throttle = 1; } },
  'foot off and key': { end: 1.3, keys: (t, i) => { i.steer = 1; } },
  'stab of the brake, key': { end: 1.3, keys: (t, i) => { i.brake = t < .35 ? 1 : 0; i.steer = t > .1 ? 1 : 0; i.throttle = t > .6 ? 1 : 0; } },
  'flick left – right': { end: 1.4, keys: (t, i) => { i.steer = t < .35 ? -1 : 1; i.throttle = t < .3 ? 1 : t > .9 ? 1 : 0; } },
  'handbrake .4 s and key': { end: 1.0, keys: (t, i) => { i.steer = 1; i.handbrake = t > .1 && t < .5 ? 1 : 0; i.throttle = t > .55 ? 1 : 0; } },
};
/** The plane has no road that the help could follow: "ahead" is always where the car goes. */
export const wide = () => { const T = plane(); T.car = null; T.sample = function (s: number, q: any = {}) { const c = this.car, v = c ? Math.hypot(c.vel[0], c.vel[1]) : 0, ux = v > 1 ? c.vel[0] / v : 0, uy = v > 1 ? c.vel[1] / v : 1, far = c ? s - c.s : 0; return Object.assign(q, { s, x: (c ? c.pos[0] : 0) + ux * far, y: (c ? c.pos[1] : s) + uy * far, z: 0, heading: Math.atan2(ux, uy), slope: 0, curvature: 0, bank: 0, edgeL: 1.35, edgeR: 1.35, open: 1, lineD: 0, lineV: 30 }); }; return T; };
export function slide(v: number, help: number, move: string, raw = false, lock = 27, straight = false) {
  const T = straight ? plane() : wide(), c = new Car(T), d = new Driver(c), i = newInput(), con = newControls(), M = MOVES[move], m = { analogSteer: false, analogPedals: false, help, gearbox: 'auto' as const }; c.place(0, 0, 0, v / 3.6); T.car = c; d.reset(); let wheel = 0;
  const step = () => { const q = d.step(i, m); if (!raw) { c.step(q); return; } wheel += Math.max(-6 / HZ, Math.min(6 / HZ, i.steer * lock / D - wheel)); con.steer = wheel; con.throttle = i.throttle; con.brake = i.brake; con.handbrake = i.handbrake; con.clutch = q.clutch; c.step(con); };
  i.throttle = .25; for (let k = 0; k < HZ * .7; k++) step();
  let most = 0, turn = 0, back = -1, held = 0, least = 1e9, over = 0, sum = 0, whip = 0; for (let k = 0; k < HZ * 6; k++) { const t = k / HZ; i.steer = i.throttle = i.brake = i.handbrake = 0; if (t < M.end) M.keys(t, i); else i.throttle = .6; step(); const b = Math.atan2(-c.sideSpeed, Math.max(c.speed, 1)) * D, r = -c.rot[2] * D; if (t < M.end + .8 && Math.abs(b) > Math.abs(most)) most = b; if (Math.abs(r) > Math.abs(turn)) turn = r; if (Math.abs(b) > 10) held += 1 / HZ; least = Math.min(least, Math.hypot(c.vel[0], c.vel[1]) * 3.6); if (t > M.end) { over = Math.max(over, -b * Math.sign(most)); whip = Math.max(whip, -r * Math.sign(most)); if (Math.abs(b) < 3 && Math.abs(r) < 5) { if (back < 0) back = t - M.end; } else back = -1; } sum += r / HZ; }
  return { most, turn, back, held, least, over, whip, spin: Math.abs(most) > 90 || c.speed < 0 || Math.abs(sum) > 270 };
}
// ---------------------------------------------------------------- in the bends of the stage
/** How somebody throws the car in who wants to go through the bend sideways: the first moment; t = 0 is the place where the bend is turned into, `to` = the key into the bend. */
export const THROWS: Record<string, { before: number; keys: (t: number, to: number, i: any) => boolean }> = {
  'full throttle': { before: 0, keys: (t, to, i) => { i.steer = to; i.throttle = 1; return t < .6; } },
  'foot off': { before: 0, keys: (t, to, i) => { i.steer = to; return t < .7; } },
  'stab of the brake': { before: .1, keys: (t, to, i) => { i.brake = t < .25 ? 1 : 0; i.steer = t > 0 ? to : 0; return t < .6; } },
  'flick': { before: .55, keys: (t, to, i) => { i.steer = t < -.18 ? -to : to; i.throttle = t < -.3 ? 1 : 0; return t < .45; } },
  'handbrake': { before: 0, keys: (t, to, i) => { i.steer = to; i.handbrake = t > .1 && t < .5 ? 1 : 0; return t < .55; } },
};
/** The robot looks at the road and at the angle of the car as they were `late` seconds ago, decides ten times a second and has only keys. It wants `angle` degrees of slide and the middle of the road.
 *  Runs on until the car goes straight again behind the bend. */
export function bend(track: any, b: { a: number; b: number; k: number }, how: string, help: number, press = .72, angle = 20, late = .16, watch: any = null) {
  const c = new Car(track), d = new Driver(c), i = newInput(), m = { analogSteer: false, analogPedals: false, help, gearbox: 'auto' as const }, M = THROWS[how], to = Math.sign(b.k), safe = Math.sqrt(press * 9.81 / Math.abs(b.k)), s0 = Math.max(12, b.a - safe * (M.before + .9)), P = track.sample(s0); c.place(s0, clamp(P.lineD, -1, 1) * .5, 0, safe * 1.06); d.reset();
  const seen: number[][] = [], q = { x: 0, y: 0, z: 0 }; let t = 0, next = 0, steer = 0, gas = 1, phase = 0, most = 0, held = 0, wide = 0, least = 1e9, back = -1, over = 0, out = 0, turn = 0, spin = false; const start = b.a - safe * .25, end = b.b - safe * .55; let t0 = 0;
  while (t < 14) {
    const V = Math.hypot(c.vel[0], c.vel[1]), course = V > 2 ? Math.atan2(c.vel[0], c.vel[1]) : c.yaw, slip = Math.atan2(Math.sin(c.yaw - course), Math.cos(c.yaw - course)), r = -c.rot[2]; seen.push([t, c.pos[0], c.pos[1], course, slip, r, V, c.s, c.d]); while (seen.length > 1 && seen[1][0] <= t - late) seen.shift(); const w = seen[0];
    i.steer = i.throttle = i.brake = i.handbrake = 0; if (!t0 && c.s > start - V * M.before) t0 = t + M.before;
    if (!t0) { i.throttle = V < safe * 1.06 ? 1 : 0; if (t >= next) { next = t + .1; const far = 14; track.toWorld(w[7] + far, 0, q); const e = Math.atan2(q.x - w[1], q.y - w[2]) - w[3], u = Math.atan2(Math.sin(e), Math.cos(e)); steer = u > .05 ? 1 : u < -.05 ? -1 : 0; } i.steer = steer; }
    else if (phase === 0 && M.keys(t - t0, to, i)) next = t;
    else if (c.s < end) { phase = Math.max(phase, 1);
      if (t >= next) { next = t + .1; const far = clamp(w[6] * .85, 9, 28), into = to * clamp(.9 - w[6] / 40, .2, .8); track.toWorld(w[7] + far, into, q); const e = Math.atan2(q.x - w[1], q.y - w[2]) - w[3], need = 2 * Math.sin(clamp(Math.atan2(Math.sin(e), Math.cos(e)), -1.2, 1.2)) / far * w[6] * w[6] / 7.5, u = need * to + (angle / D - w[4] * to) * 2.4 - (w[5] * to - Math.abs(b.k) * w[6]) * .5; steer = u > .55 ? to : u < -.25 ? -to : 0; gas = w[6] < safe * 1.08 && !(need * to > 1.6) ? 1 : 0; } i.steer = steer; i.throttle = gas; }
    else { if (phase < 2) { phase = 2; out = t; } const far = 16; if (t >= next) { next = t + .1; track.toWorld(w[7] + far, 0, q); const e = Math.atan2(q.x - w[1], q.y - w[2]) - w[3], u = Math.atan2(Math.sin(e), Math.cos(e)); steer = t - out < .5 ? 0 : u > .07 ? 1 : u < -.07 ? -1 : 0; } i.steer = steer; i.throttle = 1; }
    for (let k = 0; k < 8; k++) c.step(d.step(i, m)); t += 8 / HZ; watch?.(t, c, i, phase, d);
    const sl = slip * D * to; if (phase < 2) most = Math.max(most, sl); if (sl > 10) held += 8 / HZ; wide = Math.max(wide, Math.abs(c.d)); if (t0) least = Math.min(least, V); turn = Math.max(turn, r * to * D); if (Math.abs(slip) > 1.4 || c.speed < 0) spin = true;
    if (phase === 2) { if (t - out < 1) over = Math.max(over, -sl); if (Math.abs(sl) < 4 && Math.abs(r - track.sample(c.s).curvature * V) < .12) { if (back < 0) back = t - out; } else back = -1; if (t - out > 1.3) break; } if (V < 2 && t > 1) break; if (Math.abs(c.d) > 9) break;
  }
  return { most, held, wide, least: least * 3.6, from: safe * 3.6 * 1.06, back, over, turn, spin, off: wide > 3.4, through: phase === 2 && !spin && wide < 4.4 };
}
const cell = (q: any) => `│ ${(q.spin ? 'spin' : q.most.toFixed(0) + '°').padStart(6)}${q.turn.toFixed(0).padStart(7)}${(q.back < 0 ? 'no' : q.back.toFixed(1)).padStart(6)}${(q.over.toFixed(0) + '°').padStart(6)}${q.whip.toFixed(0).padStart(5)}${q.held.toFixed(1).padStart(6)} `, title = 'slide   °/s  back  over  °/s  held ';
if (process.argv[1]?.endsWith('feel.slides.ts')) {
  change(o.set); const speeds = list(o.v ?? '60,80,100');
  if (o.bends) {
    const track = await loadTrack(), all = new Road(track).bends, B = o.bends === '1' ? all.filter((_, i) => [1, 2, 3, 4, 5, 7].includes(i)) : all; const total = { ok: 0, off: 0, spin: 0, slide: 0, n: 0 };
    for (const help of list(o.help ?? '0,.5,1')) {
      console.log(`steering help ${help}: a robot at the keys throws the car into the bends of the stage and wants ${o.angle ?? 20}° of slide; slide = largest angle in the bend, held = seconds with more than 10°, over = swings to the other side at the exit, d = farthest from the middle of the road\n${''.padEnd(19)}${B.map(b => `│ ${b.k > 0 ? 'right' : 'left '} R${(1 / Math.abs(b.k)).toFixed(0).padEnd(3)} at ${String(b.a).padEnd(5)}`.padEnd(27)).join('')}\n${''.padEnd(19)}${B.map(() => '│ slide held  over    d    ').join('')}`);
      for (const how of Object.keys(THROWS)) console.log(how.padEnd(19) + B.map(b => { const q = bend(track, b, how, help, +(o.press ?? .72), +(o.angle ?? 20)); total.n++; total.slide += Math.min(q.most, 90); if (q.spin) total.spin++; else if (q.off) total.off++; else total.ok++; return `│${(q.spin ? 'spin' : q.most.toFixed(0) + '°').padStart(6)}${q.held.toFixed(1).padStart(5)}${(q.over.toFixed(0) + '°').padStart(6)}${q.wide.toFixed(1).padStart(5)}${q.spin ? '' : q.off ? ' off' : ''}`.padEnd(27); }).join(''));
    }
    console.log(`${total.n} bends: ${total.ok} through on the road, ${total.off} off it, ${total.spin} spins, ${(total.slide / total.n).toFixed(0)}° on average`);
  } else for (const help of o.raw ? [0] : list(o.help ?? '0,.5,1')) {
    console.log(`${o.raw ? 'the car alone, without the hands and feet of driver.ts' : 'steering help ' + help}\n${''.padEnd(25)}${speeds.map(v => `│ ${String(v).padStart(3)} km/h`.padEnd(38)).join('')}\n${''.padEnd(25)}${speeds.map(() => '│  ' + title).join('')}`);
    for (const name of Object.keys(MOVES)) console.log(name.padEnd(25) + speeds.map(v => cell(slide(v, help, name, !!o.raw, +(o.lock ?? 27), !!o.straight))).join(''));
  }
}
