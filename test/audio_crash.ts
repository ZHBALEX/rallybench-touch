/** Crashes without a game: a car stands or rolls straight on, the damage model is struck, the synthesiser listens, faster than real time.
 *
 *   node test/audio_crash.ts folder [only=tree,drag] [cam=in,out] [seed=0]     every case as WAV (16 bit) and a table of loudness
 *
 * The checks are in crash.test.ts. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs';
import { Controls, Ears } from '../src/audio/controls.ts';
import { Biquad, BLOCK, SR } from '../src/audio/dsp.ts';
import type { SoundData } from '../src/audio/kit.ts';
import { Synth } from '../src/audio/synth.ts';
import { Damage } from '../src/damage/model.ts';
import { ID } from '../src/damage/types.ts';
import { newCar, newWeather } from './audio_film.ts';
import { loadSound, writeWav } from './audio_render.ts';

export interface Case {
  name: string; seconds: number;
  /** second, blow as in ?dmg=, what the car runs into (type of a solid) */ blows?: [number, string, string?][];
  /** second, event, strength, side, part or type of a solid */ events?: [number, string, number, number, string][];
  /** what is broken from the start: a part hangs loose, with ! it is gone; steam */ broken?: string;
  v?: number; rpm?: number; throttle?: number; gear?: number; /** ground: 0 tarmac … 1 moss */ soil?: number;
  /** the car keeps its speed; every blow meets a whole car; speed of the pictures (slow motion); the sound is told nothing of the damage */ keep?: boolean; renew?: boolean; slow?: number; deaf?: boolean;
}
export const SPEEDS = [1, 3, 6, 10, 16, 25]; const at100 = { v: 27.8, rpm: 6200, throttle: .7, gear: 5, keep: true };
export const ladder = (against: string, gap = 1.5, from = .3, times = 1): Case => ({ name: `ladder_${against}`, seconds: from + SPEEDS.length * times * gap + .4, renew: true, blows: SPEEDS.flatMap((v, i) => Array.from({ length: times }, (_, k): [number, string, string] => [from + (i * times + k) * gap, `front:${v}`, against])) });
const CASES: Case[] = [
  ladder('tree'), ladder('boulder'),
  { name: 'glass_lamp_window_windscreen', seconds: 4.2, events: [[.3, 'shatter', .3, -.7, 'headL'], [1.3, 'shatter', .75, -1, 'doorL'], [3.5, 'shatter', .45, 0, 'windscreen']] },
  { name: 'parts_bumper_bonnet', seconds: 3.8, events: [[.3, 'torn', .77, 0, 'bumperF'], [2, 'torn', 1, 0, 'bonnet']] },
  { name: 'scrape_wood_stone', seconds: 2.6, v: 16, keep: true, blows: [[.3, 'scrapeleft:1', 'tree'], [1.5, 'scrapeleft:1', 'boulder']] },
  { name: 'three_in_a_row', seconds: 3.4, v: 24, rpm: 6000, throttle: .6, gear: 4, blows: [[.4, 'left:5:.3', 'tree'], [1.1, 'front:9:.6', 'tree'], [1.9, 'front:13', 'boulder']] },
  { name: 'full_load', seconds: 2.5, v: 25, rpm: 7200, throttle: 1, gear: 4, blows: [[.7, 'front:12', 'tree']] },
  { name: 'bonnet_100', seconds: 3, broken: 'bonnet', ...at100 }, { name: 'drag', seconds: 3, broken: 'bumperF', v: 20, rpm: 5200, throttle: .5, gear: 4, keep: true }, { name: 'windows_steam_100', seconds: 2.5, broken: 'doorL! doorR! steam', ...at100 },
  { name: 'slow_motion', seconds: 3.6, slow: .25, v: 16, rpm: 5000, throttle: .5, gear: 4, blows: [[.4, 'front:12', 'tree']] },
];

export interface Take { L: Float32Array; R: Float32Array; /** seconds of the processor per second of sound, longest block in ms */ load: number; worst: number; /** energy of the crash alone, one metre away, and the factor of everything else, per 5 ms */ alone: number[]; duck: number[] }
/** in = the seat of the driver, out = five metres away, beside the front of the car. */
export function listen(data: SoundData, c: Case, cam: 'in' | 'out', synth = new Synth(data)): Take {
  const n = Math.ceil(c.seconds * SR / BLOCK) * BLOCK, L = new Float32Array(n), R = new Float32Array(n), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), C = new Controls(), ears = new Ears(), car = newCar(), weather = newWeather(), slow = c.slow ?? 1, events = []; weather.rain = .3; C.volumes = [.8, 1, 1]; C.open = data.arrays.open.data; C.openStep = data.meta.openStep; C.patch = data.arrays.patch.data;
  let against = 'tree', D: Damage; const solids = new Proxy([], { get: () => ({ type: against, kind: 'fixed' }) }), mover = { pos: [0, 0, .5], vel: [0, 0, 0], rot: [0, 0, 0], R: [1, 0, 0, 0, 1, 0, 0, 0, 1], s: 300, d: 0, p: { cgY: .1, cgZ: .5 } }, whole = () => { D = new Damage({ solids, height: () => 0 }); D.onEvent = e => events.push(e); }; C.solids = solids; whole(); const T0 = 5;
  for (const q of (c.broken ?? '').split(' ').filter(Boolean)) if (q === 'steam') { D.steam = T0 - 2; D.leak = 1; } else { const f = D.fate[ID[q.replace('!', '')]]; f.loose = T0 - 1; f.force = .8; if (q.endsWith('!')) f.gone = T0 - 1; }
  const alone = [], duck = [], K = synth.crash, frame = K.frame; K.frame = x => { const on = frame.call(K, x); let e = 0; if (on) for (const y of K.body) e += y * y; alone.push(e / K.body.length); duck.push(K.duck1); return on; };
  const blows = [...c.blows ?? []], single = [...c.events ?? []], tell = (type, t, strength, side, solid) => events.push({ type, t, strength, side, wheel: -1, solid }); let k = 0, next = 0, clock = 0, v = c.v ?? 0, y = 0, worst = 0, sum = 0; const rubs = [];
  for (let i = 0; i < n; i += BLOCK) {
    const now = i / SR; if (now >= next) {
      const t = k / 60 * slow; car.t = T0 + t; y += v / 60 * slow; mover.vel[1] = v;
      while (blows.length && blows[0][0] <= k / 60) { const [, text, what = 'tree'] = blows.shift(), [place, dv] = text.split(':'), side = /left/.test(place) ? -1 : /right/.test(place) ? 1 : 0; against = what; if (c.renew) whole(); D.strike(text, car.t, mover); if (place.startsWith('scrape')) for (let j = 0; j < 4; j++) rubs.push([car.t + j * .09, side]); else { tell('hit', car.t, Math.min(1, dv / 9), side, 1); if (!c.keep) v = Math.max(0, v - dv); } }
      while (rubs.length && rubs[0][0] <= car.t) tell('scrape', car.t, 1, rubs.shift()[1], 1); while (single.length && single[0][0] <= k / 60) { const [, type, strength, side, what] = single.shift(); if (type === 'hit' || type === 'scrape' || type === 'crunch') { against = what; tell(type, car.t, strength, side, 1); } else events.push({ type, t: car.t, strength, side, wheel: -1, part: ID[what] }); }
      const on = v > 1; Object.assign(car, { y, s: 300 + y, speed: v, vy: v, rpm: on ? c.rpm ?? 1050 : 1050, throttle: on ? c.throttle ?? 0 : 0, boost: on ? c.throttle ?? 0 : 0, gear: c.gear ?? 1, clutch: c.v ? 0 : 1 }); car.wheels.forEach((w, j) => { w.load = 2673 * (1 + (on ? .12 * Math.sin(k * (1.3 + .17 * j)) : 0)); w.water = .001; w.soft = c.soil ?? 0; });
      const [x, q, z] = cam === 'in' ? [.25, -1, 1.24] : [4.4, 3.4, 1.2], h = Math.hypot(x, q), sx = cam === 'in' ? 0 : -x / h, sy = cam === 'in' ? 1 : -q / h; C.update(car, events, weather, ears.look(cam === 'in' ? 'cockpit' : 'chase', [sy, -sx, 0, 0, 0, 0, 1, 0, -sx, -sy, 0, 0, x, y + q, z, 1], car, 1 / 60, 0), 1 / 60, c.deaf ? null : { state: D, t: car.t }); clock += C.rate / 60; synth.post(C.row, C.events, clock); C.events.length = events.length = 0; next = ++k / 60;
    }
    const a = performance.now(); synth.render(l, r); const b = performance.now() - a; sum += b; worst = Math.max(worst, b); L.set(l, i); R.set(r, i);
  }
  K.frame = frame; return { L, R, load: sum / (n / SR) / 1000, worst, alone, duck };
}

/** Loudness as in ITU-R BS.1770, LUFS: the loudest `window` seconds between two times. */
export function loudness({ L, R }: Pick<Take, 'L' | 'R'>, from = 0, to = L.length / SR, window = .4) {
  const n = L.length, sum = new Float64Array(n + 1), y = new Float32Array(n), both = [L, R].map(x => { const z = new Float32Array(n); new Biquad([1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, .73248077421585]).run(x, y, n); new Biquad([1, -2, 1, -1.99004745483398, .99007225036621]).run(y, z, n); return z; }), w = Math.round(window * SR);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + both[0][i] ** 2 + both[1][i] ** 2; let best = 0; for (let i = Math.round(from * SR); i + w <= Math.min(n, Math.round(to * SR)); i += 240) best = Math.max(best, sum[i + w] - sum[i]); return -.691 + 10 * Math.log10(best / w + 1e-12);
}

if (process.argv[1]?.endsWith('audio_crash.ts')) {
  const [,, out, ...rest] = process.argv, o = Object.fromEntries(rest.map(a => a.split('='))), data = await loadSound('public/assets/audio/audio.pack'); fs.mkdirSync(out, { recursive: true }); console.log('loudest .4 s and .05 s, LUFS');
  for (const c of CASES) if (!o.only || o.only.split(',').some(q => c.name.includes(q))) for (const cam of (o.cam ?? 'in,out').split(',')) {
    const synth = new Synth(data); for (let k = 0; k < 977 * Number(o.seed ?? 0); k++) synth.crash.r.next(); const q = listen(data, c, cam, synth); writeWav(`${out}/${c.name}_${cam}.wav`, q.L, q.R, 16);
    const steps = c.renew ? c.blows.map(([t], i) => [t, c.blows[i + 1]?.[0] ?? c.seconds]) : [[0, c.seconds]]; console.log(`${c.name}_${cam}`.padEnd(34), steps.map(([a, b]) => `${loudness(q, a, b).toFixed(1)} ${loudness(q, a, b, .05).toFixed(1)}`).join('   '), `  ${(100 * q.load).toFixed(1)} % of one core`);
  }
}
