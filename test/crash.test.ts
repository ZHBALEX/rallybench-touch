/** The sound of crashes: grows with the blow, never twice the same, a whole car is heard as if there were no damage, everything at once fits into the time.   node test/crash.test.ts (about 20 s) */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { C } from '../src/audio/controls.ts';
import { SOUNDS } from '../src/audio/crash.ts';
import { SR } from '../src/audio/dsp.ts';
import { Synth } from '../src/audio/synth.ts';
import { ladder, listen, loudness, SPEEDS, type Take } from './audio_crash.ts';
import { loadSound } from './audio_render.ts';

let bad = 0, all = 0; const ok = (name: string, good: boolean, note: unknown = '') => { all++; if (!good) bad++; console.log(`  ${good ? 'ok  ' : 'BAD '} ${name.padEnd(74)} ${note}`); };
const LIMIT = Math.pow(10, -1.5 / 20), data = await loadSound('public/assets/audio/audio.pack'), mean = (a: number[]) => a.reduce((p, q) => p + q, 0) / a.length, db = (e: number) => 10 * Math.log10(e + 1e-12), at = (t: number) => Math.round(t * SR), list = (a: number[], n = 1) => a.map(v => v.toFixed(n)).join(' ');
/** Middle of the spectrum in Hz: how fast the wave moves against how far. */
const pitch = (x: Float32Array, a: number, b: number) => { let e = 0, d = 0; for (let i = at(a); i < at(b); i++) { e += x[i] * x[i]; d += (x[i] - x[i - 1]) ** 2; } return SR / (2 * Math.PI) * Math.sqrt(d / e); };
const like = (x: Float32Array, a: number, b: number, long: number) => { let p = 0, q = 0, r = 0; const i = at(a), j = at(b); for (let k = 0; k < at(long); k++) { p += x[i + k] * x[j + k]; q += x[i + k] ** 2; r += x[j + k] ** 2; } return Math.abs(p) / Math.sqrt(q * r); };
const clean = (q: Take) => { let top = 0; for (const x of [q.L, q.R]) for (const v of x) { if (!Number.isFinite(v)) return Infinity; top = Math.max(top, Math.abs(v)); } return top; }, energy = (q: Take, a = 0, b = 1e9) => db(mean(q.alone.slice(Math.round(a * SR / 256), Math.round(b * SR / 256))));

{ const have = Object.keys(data.clips.at); ok('every sound that is played is in crash.pack, and nothing else', SOUNDS.every(n => have.includes(n)) && have.every(n => SOUNDS.includes(n)), `${have.length} sounds, ${Object.values(data.clips.at).flat().length} versions`); }
const TIMES = 3, GAP = 2.2; for (const cam of ['in', 'out'] as const) {
  console.log(cam === 'in' ? 'from the seat' : 'from outside'); for (const against of ['tree', 'boulder']) {
    const c = ladder(against, GAP, .3, TIMES), q = listen(data, c, cam), when = (i: number) => c.blows.slice(i * TIMES, i * TIMES + TIMES).map(b => b[0]), loud = SPEEDS.map((_, i) => mean(when(i).map(t => loudness(q, t, t + 1.5))));
    ok(`${against}: louder with every step, ${SPEEDS.join(', ')} m/s`, loud.every((v, i) => !i || v > loud[i - 1]) && loud[5] - loud[0] > 9, `${list(loud)} LUFS`); ok(`${against}: no two blows are the same`, Math.max(...SPEEDS.slice(1).map((_, i) => like(q.L, when(i + 1)[0], when(i + 1)[1], .1))) < .6, list(SPEEDS.slice(1).map((_, i) => like(q.L, when(i + 1)[0], when(i + 1)[1], .1)), 2)); ok(`${against}: nothing broken, nothing above the limit`, clean(q) < LIMIT, `peak ${clean(q).toFixed(3)}`);
  }
}
console.log('with the rest'); const drive = { seconds: 4, v: 25, rpm: 7200, throttle: 1, gear: 4 };
{ const q = listen(data, { name: '', ...drive, blows: [[1, 'front:14']] }, 'in'), low = Math.min(...q.duck); ok('engine and road step back and return', low < .4 && q.duck[0] === 1 && q.duck.at(-1) === 1, `to ${low.toFixed(2)}, for ${(q.duck.filter(v => v < .7).length * 256 / SR).toFixed(2)} s`); }
{ const c = { name: '', seconds: 3, v: 20, rpm: 5000, throttle: .5, gear: 4, keep: true, blows: [[.4, 'front:12']] }, a = listen(data, c, 'out'), b = listen(data, { ...c, slow: .25 }, 'out'), p = pitch(a.L, .42, .5), q = pitch(b.L, .5, .8); ok('slow motion: deeper and longer', q < .6 * p && b.duck.filter(v => v < .9).length < 1.3 * a.duck.filter(v => v < .9).length, `${p.toFixed(0)} → ${q.toFixed(0)} Hz`); }
{ // the same drive with a whole car, once without any word of damage
  for (const cam of ['in', 'out'] as const) { const c = { name: '', ...drive, keep: true }, a = listen(data, c, cam), b = listen(data, { ...c, deaf: true }, cam); ok(`a whole car, ${cam === 'in' ? 'inside' : 'outside'}: the same to the last bit as without damage`, a.L.every((v, i) => v === b.L[i]) && a.R.every((v, i) => v === b.R[i]) && a.alone.every(v => v === 0) && a.duck.every(v => v === 1)); }
}
{ const c = { name: '', seconds: 3, events: [[.3, 'torn', .77, 0, 'bumperF'], [.3, 'shatter', .75, 0, 'rear']] }, road = listen(data, c, 'out'), moss = listen(data, { ...c, soil: 1 }, 'out'), a = energy(road, .6, 2), b = energy(moss, .6, 2); ok('glass and parts land quieter on moss than on the road', b < a - 3 && b > a - 14, `${list([a, b])} dB`); }
console.log('what hangs loose'); const roll = (broken: string, v: number, more = {}) => listen(data, { name: '', seconds: 5, broken, v, rpm: 5000, throttle: .4, gear: 4, keep: true, ...more }, 'out');
{ const slow = energy(roll('bonnet', 8)), mid = energy(roll('bonnet', 17)), fast = energy(roll('bonnet', 28)); ok('a loose bonnet: hardly at 30, clearly at 100 km/h', slow < mid - 6 && mid < fast - 3, `${list([slow, mid, fast])} dB`); }
{ const q = energy(roll('bumperF', 20)), still = energy(roll('bumperF', 0)); ok('a bumper on the road: silent when the car stands', still === db(0) && q > -60, `${q.toFixed(1)} dB`); }
{ const q = roll('steam', 0, { seconds: 40, v: 0 }); ok('the radiator gets quieter', energy(q, 36, 40) < energy(q, 0, 4) - 5, list([energy(q, 0, 4), energy(q, 36, 40)]) + ' dB'); }
{ const c = { name: '', seconds: 5, v: 28, rpm: 6000, throttle: .7, gear: 5, keep: true }, whole = listen(data, c, 'in'), open = listen(data, { ...c, broken: 'doorL! doorR!' }, 'in'), more = loudness(open, 1) - loudness(whole, 1); ok('two open windows at 100 km/h: more wind, but not a storm', more > 1 && more < 4, `+${more.toFixed(1)} dB`); }
console.log('time'); { // four crashes a second for five seconds, and all that can hang loose
  const parts = ['bumperF', 'bonnet', 'bumperR', 'spoiler', 'mirrorL', 'mirrorR', 'pod'], panes = ['doorL', 'doorR', 'rear', 'windscreen', 'headL', 'headR', 'aux0', 'aux1'], synth = new Synth(data), was = synth.crash.cut, c = { name: '', seconds: 7, ...drive, seconds: 7, v: 28, keep: true, broken: 'bonnet bumperF skirtL doorL! doorR! rear! steam', blows: Array.from({ length: 20 }, (_, k) => [.5 + .25 * k, ['front:25', 'left:12:.2', 'rear:16', 'scrapeleft:2'][k % 4], k % 2 ? 'boulder' : 'tree']), events: Array.from({ length: 80 }, (_, k) => [.5 + k / 16, k % 2 ? 'torn' : 'shatter', .9, k % 3 - 1, k % 2 ? parts[(k >> 1) % 7] : panes[(k >> 1) % 8]]) };
  // other programs on the machine make single runs slow: the best of three counts
  const best = (c, cam, synth?: Synth) => { let q = listen(data, c, cam, synth); for (let k = 0; k < 2; k++) { const p = listen(data, c, cam); if (p.load < q.load) q = { ...q, load: p.load, worst: Math.min(p.worst, q.worst) }; } return q; }, plain = best({ name: '', ...drive, keep: true }, 'in').load, q = best(c, 'in', synth), o = best(c, 'out'); ok('everything at once stays far below one core', Math.max(q.load, o.load) < .25, `${(100 * plain).toFixed(1)} % of a core without a crash, ${(100 * q.load).toFixed(1)} % inside, ${(100 * o.load).toFixed(1)} % outside`); ok('nothing broken, nothing above the limit', Math.max(clean(q), clean(o)) < LIMIT, `peak ${Math.max(clean(q), clean(o)).toFixed(3)}`); console.log(`       sounds that ended for a new one: ${synth.crash.cut - was}, longest block ${q.worst.toFixed(2)} ms of 2.67`);
  const x = new Float64Array(C.size); let k = 0; while (synth.crash.frame(x) && k < 4000) k++; ok('then it ends', k < 3000, `${(k * 256 / SR).toFixed(1)} s later`);
}
console.log(`\n${all - bad} of ${all} fine`); if (bad) process.exitCode = 1;
