/** People at the keyboard, as programs: they see the road late, know three positions of the steering (left, nothing, right) and pedals that are either pressed or not. Used to tune the car and as a test. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { Car } from '../src/physics/car.ts';
import { Driver, newInput } from '../src/physics/driver.ts';
import { Plan, PACE } from '../src/physics/ai.ts';
import { DT } from '../src/physics/params.ts';

export interface Style {
  name: string;
  /** seconds until something that is seen reaches the fingers */
  delay: number;
  /** how much of the movement during that time is thought ahead, 0 … 1 */
  skill: number;
  /** speed compared with the plan of the computer driver */
  pace: number;
  /** seconds ahead where the eyes are */
  sight: number;
  /** shortest touch of a key, s */
  tap: number;
  /** side acceleration (share of the largest) that is not worth a key */
  dead: number;
  /** true = taps the keys to get something between nothing and full; false = holds a key until the direction is right */
  taps: boolean;
  /** never brakes, never lifts */
  flat?: boolean;
  /** pulls the handbrake at the hairpin */
  hand?: boolean;
  /** how well a slide is felt: takes back the steering when the tail comes round, 0 … 1 */
  feel: number;
  /** mistakes in judging speed, share */
  error?: number;
  /** has a gamepad: a thumb on the stick, fingers on the triggers */
  stick?: boolean;
}
export const STYLES: Style[] = [
  { name: 'careful', feel: 0.8, delay: .20, skill: .6, pace: .80, sight: .75, tap: .06, dead: .10, taps: true },
  { name: 'good', feel: 1.0, delay: .13, skill: .9, pace: 1.0, sight: .62, tap: .05, dead: .08, taps: true, hand: true },
  { name: 'brave', feel: 0.7, delay: .15, skill: .8, pace: 1.10, sight: .62, tap: .05, dead: .08, taps: true, error: .05 },
  { name: 'clumsy', feel: 0.15, delay: .24, skill: .2, pace: .98, sight: .65, tap: .12, dead: .16, taps: false, error: .10 },
  { name: 'gamepad', feel: 0.8, delay: .15, skill: .8, pace: 1.0, sight: .62, tap: 0, dead: 0, taps: false, stick: true },
  { name: 'full throttle', feel: 0.3, delay: .20, skill: .5, pace: 9, sight: .65, tap: .08, dead: .12, taps: false, flat: true },
];

export interface Report { name: string; time: number; done: boolean; resets: number; spins: number; hits: number; worst: number; off: number; slide: number; keys: number; top: number; where: string[] }

/** Eyes, head and fingers of a driver: returns a function that is called 60 times a second and gives the keys. */
export function keys(car: Car, plan: Plan, st: Style): (() => any) & { count: number; back: boolean; blind(): void } {
  const T = car.track, i = newInput(), N = Math.max(1, Math.round(st.delay * 60)), P = { s: 0, d: 0 }, aim = { x: 0, y: 0, z: 0 }; let seen: number[][] = [], n = 0, thumb = 0, key = 0, held = 0, sum = 0, misjudge = 1, gas = 1, brk = 0, seed = 7; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const look: any = () => {
    seen.push([car.pos[0], car.pos[1], car.vel[0], car.vel[1], car.yaw, -car.rot[2], car.s, car.speed]); const o = seen[Math.max(0, seen.length - 1 - N)], ago = Math.min(N, seen.length - 1) / 60 * st.skill; if (seen.length > 60) seen.shift();
    // ---- what the driver believes: old picture, moved on in the head
    const V = Math.hypot(o[2], o[3]), turnBy = o[5] * ago, cs = Math.cos(turnBy), sn = Math.sin(turnBy), vx = o[2] * cs + o[3] * sn, vy = -o[2] * sn + o[3] * cs, x = o[0] + (o[2] + vx) * .5 * ago, y = o[1] + (o[3] + vy) * .5 * ago; T.project(x, y, o[6], P);
    if (n++ % 45 === 0) misjudge = 1 + (st.error ?? 0) * (2 * rnd() - 1);
    // ---- steering: which way does the car go, where should it go
    const far = Math.min(Math.max(5 + V * st.sight, 7), 30); T.toWorld(P.s + far, plan.offset(P.s + far), aim); const course = V > 3 ? Math.atan2(vx, vy) : o[4]; let a = Math.atan2(aim.x - x, aim.y - y) - course; a = Math.atan2(Math.sin(a), Math.cos(a)); look.back = Math.abs(Math.atan2(Math.sin(o[4] - course), Math.cos(o[4] - course))) > 1.9;
    const slide = Math.max(-1.2, Math.min(1.2, Math.atan2(Math.sin(o[4] - course), Math.cos(o[4] - course)))), u = Math.max(-1.3, Math.min(1.3, 2 * Math.max(V, 5) ** 2 * Math.sin(a) / far / 8.6 - (V > 6 ? st.feel * 3 * Math.sign(slide) * Math.max(0, Math.abs(slide) - .20) : 0))); held += 1 / 60; let want = key;
    if (st.taps) { sum += (u - key) / 60; if (held >= st.tap) { if (Math.abs(u) < st.dead) { want = 0; sum *= .8; } else if (key === 0) { if (sum * Math.sign(u) > .030 * (1.15 - Math.min(1, Math.abs(u)))) want = Math.sign(u); } else if (key !== Math.sign(u) || sum * key < -.030) want = 0; } sum = Math.max(-.08, Math.min(.08, sum)); }
    else if (held >= st.tap) want = Math.abs(u) < st.dead ? 0 : Math.sign(u);
    if (st.stick) { want = 0; thumb += (Math.sign(u) * Math.min(1, Math.abs(u)) ** .8 - thumb) * .24; i.steer = look.back ? 0 : Math.round(thumb * 40) / 40; } else { if (want !== key) { if (want) look.count++; key = want; held = 0; } i.steer = look.back ? 0 : key; }
    // ---- pedals
    const at = P.s + V * .10, vp = Math.min(plan.speed(at), plan.speed(at + V * .15)) * st.pace * misjudge, over = V - vp; if (st.stick) { gas += (Math.max(0, Math.min(1, .55 - over * .5)) - gas) * .3; brk += (Math.max(0, Math.min(1, over * .45 - .25)) - brk) * .3; } else if (st.flat) { gas = 1; brk = 0; } else { if (over > 1.6) { brk = 1; gas = 0; } else if (over > .5) { gas = 0; if (over < 1.0) brk = 0; } else if (over < 0) { gas = 1; brk = 0; } } if (!st.flat && Math.abs(P.d) > 3 && V > 11) { gas = 0; brk = V > 17 ? 1 : 0; } if (car.speed < 3) { gas = 1; brk = 0; }
    i.throttle = gas; i.brake = brk; i.handbrake = st.hand && P.s > 822 && P.s < 834 && V > 13 ? 1 : 0; return i;
  };
  look.count = 0; look.back = false; look.blind = () => { seen = []; key = 0; sum = 0; }; return look;
}

/** Drives the whole stage. `each` is called 60 times a second. */
export function drive(car: Car, plan: Plan, st: Style, mode = { analogSteer: false, analogPedals: false, help: .5, gearbox: 'auto' as const }, each: (t: number, c: Car, i: any) => void = () => {}, from = 10, to = 1500, v0 = 0): Report {
  if (st.stick) mode = { ...mode, analogSteer: true, analogPedals: true }; const d = new Driver(car), look = keys(car, plan, st), r: Report = { name: st.name, time: 0, done: false, resets: 0, spins: 0, hits: 0, worst: 0, off: 0, slide: 0, keys: 0, top: 0, where: [] }; let spin = false, stuck = 0, back = 0, tried = false;
  car.body.mend(); car.place(from, 0, 0, v0); d.reset(); car.events.length = 0;
  for (let n = 0; n < 60 * 150; n++) {
    const t = n / 60, i = look(), V = Math.hypot(car.vel[0], car.vel[1]);
    // ---- nose against something: backwards for a moment; when that does not help, the reset key
    if (V < .8 && t > 2) stuck += 1 / 60; else stuck = Math.max(0, stuck - 1 / 90); if (stuck > .7 && back <= 0 && !tried) { back = 2.2; tried = true; } if (back > 0) { back -= 1 / 60; i.throttle = 0; i.brake = 1; i.steer = -i.steer; i.handbrake = 0; if (V > 4.5) back = 0; } if (V > 7) tried = false;
    if (stuck > 2.6 || Math.abs(car.d) > 25 || car.R[8] < .3 && stuck > .8 || look.back && V < 6 && stuck > .5) { r.where.push(`reset ${car.s.toFixed(0)}`); r.resets++; r.time += 5; const s = Math.max(car.s, 12); car.place(s, plan.offset(s) * .6); d.reset(); stuck = back = 0; tried = false; look.blind(); continue; }
    for (let k = 0; k < 8; k++) car.step(d.step(i, mode)); each(t, car, i);
    const beta = Math.abs(Math.atan2(car.sideSpeed, Math.max(car.speed, .1))), fast = Math.hypot(car.vel[0], car.vel[1]); if (fast > 5) { if (Math.abs(car.d) < 3.2) r.slide = Math.max(r.slide, Math.min(beta, 1.57)); if (beta > 1.1 && !spin) { spin = true; r.spins++; r.where.push(`spin ${car.s.toFixed(0)}`); } if (beta < .35) spin = false; } if (Math.abs(car.d) > 3) r.off += 1 / 60; r.top = Math.max(r.top, fast);
    for (const e of car.events) if (e.type === 'hit' && e.solid !== undefined && e.strength > .08) { r.hits++; r.worst = Math.max(r.worst, e.strength); r.where.push(`hit ${car.s.toFixed(0)} ${e.strength.toFixed(2)}`); } car.events.length = 0;
    if (car.s >= to) { r.done = true; r.time += t; r.keys = look.count; return r; }
  } r.time += 150; r.keys = look.count; return r;
}
export const line = (r: Report) => `${r.name.padEnd(14)} ${r.done ? r.time.toFixed(2).padStart(6) : '  –   '} s  resets ${r.resets}  spins ${r.spins}  hits ${r.hits} (worst ${r.worst.toFixed(2)})  beside the road ${r.off.toFixed(1)} s  largest slide ${(r.slide * 57.3).toFixed(0).padStart(3)}°  keys ${(r.keys / Math.max(r.time, 1)).toFixed(1)}/s  top ${(r.top * 3.6).toFixed(0)}  ${r.where.slice(0, 9).join(', ')}`;
export const planFor = (track: any) => new Plan(track, PACE);
