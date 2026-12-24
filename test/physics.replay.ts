/** A person plays the whole game, and a pair of eyes looks at every picture of the replay afterwards. Used by the tests. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import type { Track } from '../src/world/track.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Game } from '../src/game/game.ts';
import { keys, type Style } from './physics.drivers.ts';
import type { Plan } from '../src/physics/ai.ts';

const FPS = 60;

/** From the countdown to the time card, with every automatic reset. `seed` changes the reflexes and the courage a little. */
export function playGame(track: Track, plan: Plan, style: Style, help = .5, seed = 0) {
  const g: any = new Game(track, null, { ...DEFAULT_SETTINGS, steeringHelp: help }), I = g.input, B = g.body;
  const look = keys(B, plan, { ...style, delay: style.delay * (1 + .1 * Math.sin(seed * 7)), pace: style.pace * (1 + .02 * Math.sin(seed * 3)), sight: style.sight * (1 + .06 * Math.cos(seed * 5)) });
  let driving = false, back = 0, still = 0, tried = false;
  I.poll = () => {
    I.actions.clear(); const o = I.drive; I.analogSteer = I.analogPedals = !!style.stick; if (!driving) { o.steer = o.brake = o.handbrake = 0; o.throttle = g.phase === 'countdown' ? 1 : 0; return; }
    // stands against a tree: goes back for two seconds, once
    const i = look(), V = Math.hypot(B.vel[0], B.vel[1]); still = V < .8 ? still + 1 / FPS : Math.max(0, still - 1 / 90); if (still > .8 && back <= 0 && !tried) { back = 2; tried = true; } if (back > 0) { back -= 1 / FPS; i.throttle = 0; i.brake = 1; i.steer = -i.steer; if (V > 4.5) back = 0; } if (V > 7) { tried = false; still = 0; }
    o.steer = i.steer; o.throttle = i.throttle; o.brake = i.brake; o.handbrake = i.handbrake;
  };
  g.start(); let x = 0, y = 0, since = 0, t = 0, pen = 0, resets = 0, longest = 0, where = 0; const log: string[] = [];
  while (g.phase !== 'finish' && t < 400) {
    driving = g.phase === 'drive'; g.update(1 / FPS); t += 1 / FPS; if (g.hud.penalties > pen) { resets++; log.push(`+${g.hud.penalties - pen} s at ${g.body.s.toFixed(0)}`); pen = g.hud.penalties; look.blind(); still = back = 0; tried = false; }
    if (driving) { if (Math.hypot(B.pos[0] - x, B.pos[1] - y) > 3) { x = B.pos[0]; y = B.pos[1]; since = t; } if (t - since > longest) { longest = t - since; where = B.s; } }
  }
  driving = false; for (let k = 0; k < 12 * FPS; k++) g.update(1 / FPS); return { g, longest, where, resets, log };
}

/** Runs the replay of a game and measures what a viewer would complain about. */
export function watchReplay(track: Track, g: any) {
  g.replay(); const cuts: { real: number; tape: number; shot: string; s: number }[] = [], near: any[] = [], at = { s: 0, d: 0 }; let real = 0, n = 0, out = 0, run = 0, outMax = 0, outAt = '', hidden = 0, spoilt = 0, spoiltAt = '', nearest = 99, ground = 99, inTree = 0, last = -9, shortest = 99;
  while (g.phase === 'replay' && real < 500) {
    g.update(1 / FPS); real += 1 / FPS; if (g.phase !== 'replay') break; const V = g.view, m = V.matrix, c = g.car; if (V.cut) { shortest = Math.min(shortest, real - last); last = real; cuts.push({ real, tape: g.playT, shot: V.shot || V.mode, s: c.s }); } if (V.inCar) continue; n++;
    // where in the picture is the middle of the car?
    const dx = c.x - m[12], dy = c.y - m[13], dz = c.z + .7 - m[14], depth = -(dx * m[8] + dy * m[9] + dz * m[10]), k = Math.tan(V.fov * Math.PI / 360), px = (dx * m[0] + dy * m[1] + dz * m[2]) / depth / k, py = (dx * m[4] + dy * m[5] + dz * m[6]) / depth / (k * 9 / 16);
    if (depth < .5 || Math.abs(px) > .95 || Math.abs(py) > .95) { out++; if (++run > outMax) { outMax = run; outAt = `${V.shot} at s = ${c.s.toFixed(0)}`; } } else run = 0;
    // distance to the bodywork, to the ground, to trunks
    const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw); if (Math.abs(dz) < 2) nearest = Math.min(nearest, Math.max(Math.abs(dx * cs - dy * sn) - .9, Math.abs(dx * sn + dy * cs) - 2)); track.project(m[12], m[13], c.s, at); ground = Math.min(ground, m[14] - track.height(at.s, at.d));
    for (const q of track.solidsNear(m[12], m[13], .3, near)) if (q.kind === 'fixed' && q.top > m[14] && Math.hypot(q.x - m[12], q.y - m[13]) < q.r + .1) inTree++;
    // a pole or a sign close in front of a camera that stands; while the car goes past, the picture swings over everything
    if (Math.hypot(dx, dy) > 6 && g.director.at(g.playT).shot.kind === 'stand') for (const q of track.solidsNear(m[12], m[13], 3, near)) { const x = q.x - m[12], y = q.y - m[13], z = -(x * m[8] + y * m[9]), wide = q.type === 'sign' || q.type === 'board' ? .35 : q.r; if (q.top > m[14] - .2 && z > .1 && Math.abs(x * m[0] + y * m[1]) - wide < z * k * .97 && Math.hypot(x, y) < 3) { spoilt++; spoiltAt = `${q.type} in "${V.shot}" at s = ${c.s.toFixed(0)}`; break; } }
    const L = Math.hypot(dx, dy); if (L > 4) for (const q of track.solidsNear(m[12] + dx / 2, m[13] + dy / 2, L / 2, near)) { if (q.kind !== 'fixed' || q.top < c.z + 1) continue; const qx = q.x - m[12], qy = q.y - m[13], along = (qx * dx + qy * dy) / L; if (along > .5 && along < L - 1.6 && Math.abs(qx * dy - qy * dx) / L < q.r + .1) { hidden++; break; } }
  }
  return { real, pictures: n, out: out / n, outMax: outMax / FPS, outAt, hidden: hidden / n, spoilt: spoilt / n, spoiltAt, nearest, ground, inTree, cuts, shortest };
}
