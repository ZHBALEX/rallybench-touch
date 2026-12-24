/** The sound of the real game without picture and browser: the simulation drives, the synthesiser listens, faster than real time.
 *
 *   node test/audio_game.ts out.wav [seconds=30] [from=line|menu|300] [auto=1] [cam=cockpit|bonnet|chase|trackside] [keys=ArrowUp:5-12,ArrowLeft:9-9.4,KeyC:20] [replay=20 (watch it from this second on)] [blow=8@front:12,12@left:6:.3 (second @ blow as in ?dmg=)] [crash=1@tree15,9@roll (second @ name in damage.crashes.ts)] [gearbox=manual] [master=.8 engine=1 effects=1] [shots=0] [fps=60] [jitter=.02] [log=states.json]
 *
 * from: the start line with its countdown, the menu, or metres along the stage. auto = the computer drives. shots=0: nothing explodes in the exhaust, so that what still crackles is a mistake. Prints what happened; log = curves for pictures. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs';
import path from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { Game } from '../src/game/game.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { BEEPS, Controls } from '../src/audio/controls.ts';
import { BLOCK, Rand, SR } from '../src/audio/dsp.ts';
import { Synth } from '../src/audio/synth.ts';
import { loadSound, writeWav } from './audio_render.ts';
import { crash } from './damage.crashes.ts';

const o = Object.fromEntries(process.argv.slice(3).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])), out = process.argv[2], assets = path.join(import.meta.dirname, '../public/assets/'), read = (f: string) => parsePack(new Uint8Array(fs.readFileSync(assets + 'stage/' + f)));
const track = await Track.from(read('track.pack'), read('run.pack')), data = await loadSound(o.pack ?? assets + 'audio/audio.pack'), game = new Game(track, null, { ...DEFAULT_SETTINGS, ...(o.gearbox ? { gearbox: o.gearbox } : {}) }), synth = new Synth(data), cut = synth.crash.cut, C = new Controls(), rnd = new Rand(9);
if (o.shots === '0') synth.engine.shot = () => {}; C.open = data.arrays.open.data; C.openStep = data.meta.openStep; C.patch = data.arrays.patch.data; C.solids = track.solids; C.volumes = [Number(o.master ?? .8), Number(o.engine ?? 1), Number(o.effects ?? 1)];
if (o.from === 'menu') game.toMenu(); else if (o.from && o.from !== 'line') { game.demo(Number(o.from)); game.auto = o.auto !== '0'; } else if (o.auto === '1') game.demo(); else game.start(); if (o.cam) game.camera = game.menuCamera = o.cam;
const plan = []; for (const s of (o.keys ?? '').split(',').filter(Boolean)) { const [code, when = '0'] = s.split(':'), [a, b] = when.split('-').map(Number); plan.push({ t: a, code, down: true }, { t: b ?? a + .08, code, down: false }); } plan.sort((a, b) => a.t - b.t);
const blows = (o.blow ?? '').split(',').filter(Boolean).map(s => s.split('@')); const crashes = (o.crash ?? '').split(',').filter(Boolean).map(s => s.split('@')); const replayAt = Number(o.replay ?? 1e9); let replaying = false;
const ACTION = { KeyC: 'camera', KeyR: 'reset', KeyP: 'pause', Enter: 'restart', KeyE: 'shiftUp', KeyQ: 'shiftDown' }, seconds = Number(o.seconds ?? 30), fps = Number(o.fps ?? 60), n = Math.ceil(seconds * SR / BLOCK) * BLOCK, L = new Float32Array(n), R = new Float32Array(n), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), log = { t: [], rpm: [], gear: [], speed: [], throttle: [], load: [], cam: [], events: [] }, counts = {};
let frame = 0, next = 0, last = 0, near = 0, dist = 0, count = 0, phase = '', splits = 0, paused = false, held = false, soundTime = 0; const view = { mode: 'cockpit', distance: 1, pan: 0, relativeSpeed: 0, matrix: null };
for (let i = 0; i < n; i += BLOCK) {
  const now = i / SR; if (now >= next) {
    const dt = Math.max(now - last, 1 / fps * .3); last = now; frame++; next = frame / fps + (Number(o.jitter ?? 0)) * rnd.next(); while (plan.length && plan[0].t <= now) { const p = plan.shift(); if (p.down) { game.input.down.add(p.code); if (ACTION[p.code]) game.input.queue.push(ACTION[p.code]); } else game.input.down.delete(p.code); }
    if (now > replayAt && !replaying) { replaying = true; game.replay(); } while (blows.length && Number(blows[0][0]) <= now) game.strike(blows.shift()[1]); while (crashes.length && Number(crashes[0][0]) <= now) crash(game, crashes.shift()[1]); game.update(dt); const c = game.car, m = game.view.matrix, hud = game.hud, stop = hud.phase === 'pause';
    // the same as src/app/sound.ts
    if (stop !== paused) { paused = stop; synth.pause(stop); C.reset(); } const dx = c.x - m[12], dy = c.y - m[13], dz = c.z + .6 - m[14], d = Math.hypot(dx, dy, dz) || 1e-3; near = game.view.cut ? 0 : near + ((dist - d) / dt - near) * (1 - Math.exp(-dt / .05)); dist = d;
    if (!stop) { Object.assign(view, { mode: game.view.mode === 'trackside' && game.view.inCar ? 'cockpit' : game.view.mode, distance: d, pan: game.view.inCar ? 0 : (dx * m[0] + dy * m[1] + dz * m[2]) / d, relativeSpeed: near, matrix: m }); C.update(c, game.events, game.weather, view, dt, game.damage); soundTime += dt * C.rate; if (C.still !== held) { held = C.still; synth.pause(held); } if (!held) synth.post(C.row, C.events, soundTime); C.events.length = 0; }
    if (hud.phase === 'countdown') { const k = Math.ceil(hud.countdown); if (phase === 'countdown' && k !== count) synth.beep(k > 0 ? BEEPS.count : BEEPS.go); count = k; } if (hud.splits.length > splits && hud.phase === 'drive') synth.beep(BEEPS.split); splits = hud.splits.length; if (hud.phase === 'finish' && phase === 'drive') synth.beep(BEEPS.finish); if (hud.phase === 'drive' && phase === 'countdown' && count > 0) { synth.beep(BEEPS.go); count = 0; } phase = hud.phase;
    for (const e of game.events) { counts[e.type] = (counts[e.type] ?? 0) + 1; log.events.push([+now.toFixed(3), e.type, +e.strength.toFixed(2), e.part ?? (e.solid === undefined ? '' : track.solids[e.solid]?.type)]); } if (frame % 3 === 0) { log.t.push(+now.toFixed(3)); log.rpm.push(Math.round(c.rpm)); log.gear.push(c.gear); log.speed.push(+(c.speed * 3.6).toFixed(1)); log.throttle.push(+c.throttle.toFixed(2)); log.load.push(+synth.engine.load.toFixed(2)); log.cam.push(game.view.mode + (game.view.shot ? ':' + game.view.shot : '')); }
  }
  synth.render(l, r); L.set(l, i); R.set(r, i);
}
writeWav(out, L, R); if (o.log) fs.writeFileSync(o.log, JSON.stringify(log)); let bad = 0, peak = 0, step = 0; for (let i = 1; i < n; i++) { if (!Number.isFinite(L[i])) bad++; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); step = Math.max(step, Math.abs(L[i] - L[i - 1])); }
console.log(`${path.basename(out)}: ${seconds} s, peak ${peak.toFixed(3)}, largest step ${step.toFixed(3)}, ${bad} broken samples, at the end ${(game.car.speed * 3.6).toFixed(0)} km/h, s ${game.car.s.toFixed(0)} m; events ${JSON.stringify(counts)}, shots ${synth.engine.shots}, dropped ${synth.sampler.dropped}, sounds that ended for a new one ${synth.crash.cut - cut}`);
