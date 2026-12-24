/** Renders the live sound without a browser, much faster than real time.
 *
 *   node test/audio_render.ts out.wav [pack=public/assets/audio/audio.pack] [run=test/audio_run.json] [from=0] [to=57] [view=cockpit|bonnet|chase|trackside] [camera=cameras.json:shot (then from and to are those of the shot)] [solo=engine,tyres,…] [raw=1] [source=tail|bay|gear|front|rear|body] [fps=60] [jitter=0] [pre=1]
 *
 * solo = only these parts. raw = the sum in the cabin before the recorder and the master. source = one dry source of the car as it is outside, one metre away. pre = seconds that run before `from` and are not written. The same classes as in the game: Controls (page) → Synth (audio thread). */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { parsePack } from '../src/core/pack.ts';
import { unpackClips } from '../src/audio/clips.ts';
import { Controls, Ears, type AudioView } from '../src/audio/controls.ts';
import { BLOCK, Rand, SR } from '../src/audio/dsp.ts';
import { SRC } from '../src/audio/space.ts';
import { Synth } from '../src/audio/synth.ts';
import { OWN } from '../src/audio/road.ts';
import type { SoundArrays, SoundData, SoundMeta } from '../src/audio/kit.ts';
import type { CameraMode } from '../src/types.ts';
import { FilmRun, type RunFile } from './audio_film.ts';

/** Which gains of the mix make a part. */
export const PARTS: Record<string, string[]> = { engine: ['engineOut'], turbo: ['whistle', 'flutter'], gears: ['gear'], tyres: ['tyres'], water: ['water'], stones: ['stones'], ride: ['drum', 'knock', 'land'], trim: ['trim'], wind: ['wind'], scrub: ['scrub'], rain: ['roof', 'glass'], wiper: ['rub', 'tick', 'motor'] };

export async function loadSound(file: string): Promise<SoundData> {
  const p = parsePack<SoundMeta>(new Uint8Array(fs.readFileSync(file))), arrays: SoundArrays = {}; for (const k in p.entries) arrays[k] = { shape: p.shape(k), data: await p.get(k) as Float32Array }; return { meta: p.meta, arrays, clips: await loadClips(file.replace('audio.pack', 'crash.pack')) };
}
/** Node has no decoder for Opus: ffmpeg does it. */
export const loadClips = (file: string) => unpackClips(new Uint8Array(fs.readFileSync(file)), ogg => { const q = spawnSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-'], { input: ogg, maxBuffer: 1 << 28 }); if (q.status !== 0) throw new Error('needs ffmpeg: ' + (q.error ?? q.stderr)); return new Float32Array(q.stdout.buffer.slice(q.stdout.byteOffset, q.stdout.byteOffset + q.stdout.length)); });
export function writeWav(file: string, l: Float32Array, r: Float32Array, bits: 16 | 32 = 32) {
  const n = l.length, w = bits / 4, b = Buffer.alloc(44 + w * n); b.write('RIFF', 0); b.writeUInt32LE(36 + w * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(bits === 16 ? 1 : 3, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(w * SR, 28); b.writeUInt16LE(w, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(w * n, 40);
  const k = bits === 16 ? 32767 : 1, f = new (bits === 16 ? Int16Array : Float32Array)(b.buffer, b.byteOffset + 44, 2 * n); for (let i = 0; i < n; i++) { f[2 * i] = l[i] * k; f[2 * i + 1] = r[i] * k; } fs.writeFileSync(file, b);
}

if (process.argv[1]?.endsWith('audio_render.ts')) {
  const o: Record<string, string> = {}; for (const a of process.argv.slice(3)) { const i = a.indexOf('='); o[a.slice(0, i)] = a.slice(i + 1); }
  let shot: { t0: number; hz: number; m: number[][] } | null = null; if (o.camera) { const [file, name] = o.camera.split(':'); shot = JSON.parse(fs.readFileSync(file, 'utf8'))[name]; }
  const out = process.argv[2], data = await loadSound(o.pack ?? 'public/assets/audio/audio.pack'), run = new FilmRun(JSON.parse(fs.readFileSync(o.run ?? 'test/audio_run.json', 'utf8')) as RunFile), from = Number(o.from ?? shot?.t0 ?? 0), pre = Math.floor(Math.min(from, Number(o.pre ?? 1)) * SR / BLOCK) * BLOCK, t0 = from - pre / SR, t1 = Math.min(Number(o.to ?? (shot ? shot.t0 + shot.m.length / shot.hz : 1e9)), run.seconds), fps = Number(o.fps ?? 60), mode = (o.view ?? (o.source ? 'chase' : 'cockpit')) as CameraMode;
  let begin = performance.now(); const synth = new Synth(data), G = synth.kit.g, built = performance.now() - begin; if (o.solo) { const on = o.solo.split(','); for (const k in PARTS) if (!on.includes(k)) for (const g of PARTS[k]) G[g] = 0; for (const k in OWN) OWN[k] = 0; }
  const C = new Controls(), ears = new Ears(), n = Math.ceil((t1 - t0) * SR / BLOCK) * BLOCK, L = new Float32Array(n), R = new Float32Array(n), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), rnd = new Rand(3), jitter = Number(o.jitter ?? 0); C.volumes = [.8, 1, 1]; C.open = data.arrays.open.data as Float32Array; C.openStep = data.meta.openStep; C.patch = data.arrays.patch.data as Uint8Array;
  if (o.raw) { let at = 0; synth.meter = (_, a, b) => { if (at + a.length <= n) { L.set(a, at); R.set(b, at); } at += a.length; }; }
  const view: AudioView = { mode, distance: 6, pan: 0, relativeSpeed: 0 }; let next = 0, frame = 0, worst = 0, sum = 0; begin = performance.now(); const cpu = process.cpuUsage();
  for (let i = 0; i < n; i += BLOCK) {
    const now = i / SR; if (now >= next) { const t = t0 + frame / fps, car = run.at(t); let v = view; if (shot) { const q = Math.min(Math.max((t - shot.t0) * shot.hz, 0), shot.m.length - 1.001), k = q | 0, u = q - k; v = ears.look('trackside', shot.m[k].map((a, j) => a + (shot!.m[k + 1][j] - a) * u), car, 1 / fps, run.wiperPhase); } v.wiperPhase = run.wiperPhase; C.update(car, run.events, run.weather, v, 1 / fps); synth.post(C.row, C.events, frame / fps); C.events.length = 0; frame++; next = frame / fps + jitter * rnd.next(); }
    const a = performance.now(); synth.render(l, r); const b = performance.now() - a; sum += b; if (now > 1) worst = Math.max(worst, b); if (o.source) { const y = synth.space.src[SRC[o.source as keyof typeof SRC]], h = (i / BLOCK) & 1; if (!h) { L.set(y.subarray(0, Math.min(2 * BLOCK, n - i)), i); R.set(y.subarray(0, Math.min(2 * BLOCK, n - i)), i); } } else if (!o.raw) { L.set(l, i); R.set(r, i); }
  }
  const used = process.cpuUsage(cpu); writeWav(out, L.subarray(pre), R.subarray(pre)); console.log(`${out}: ${(n / SR).toFixed(1)} s, built in ${built.toFixed(0)} ms, ${(sum / (n / SR) / 10).toFixed(2)} % of one core (processor time of everything ${((used.user + used.system) / 1e4 / (n / SR)).toFixed(2)} %), longest block ${worst.toFixed(2)} ms, voices dropped ${(synth as any).sampler.dropped}, shots ${synth.engine.shots}`);
}
