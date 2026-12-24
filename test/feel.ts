/** Simulated people drive the stage, many of each kind, and a table says how they got on.
 *
 *    node test/feel.ts                         100 runs of each level at the normal help
 *    node test/feel.ts n=30 help=0,.5,1        fewer runs, three settings of the steering help
 *    node test/feel.ts level=never list=1      one level, a line for every run
 *    … fps=30 jitter=.5 · gearbox=manual · jobs=6 · out=file.json · set=p.tarmac.mu:1.05,h.rate:3 (numbers of params.ts for this test only)
 */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { loadTrack } from './physics.lib.ts';
import { change, LEVELS, play, Road } from './feel.people.ts';


if (!isMainThread) {
  const { o } = workerData; change(o.set); const track = await loadTrack(), road = new Road(track);
  parentPort!.on('message', (m: any) => { if (!m) process.exit(0); parentPort!.postMessage({ ...play(track, road, LEVELS.find(l => l.name === m.level)!, m.seed, { help: m.help, fps: +(o.fps || 60), jitter: +(o.jitter || 0), gearbox: o.gearbox }), help: m.help }); }); parentPort!.postMessage(null);
} else {
  const o: any = {}; for (const a of process.argv.slice(2)) { const i = a.indexOf('='); o[a.slice(0, i)] = a.slice(i + 1); } const n = +(o.n || 100), helps = (o.help || '.5').split(',').map(Number), names = o.level ? o.level.split(',') : LEVELS.map(l => l.name), jobs = +(o.jobs || 5), first = +(o.seed || 1), todo: any[] = [], rows: any[] = [], t0 = Date.now();
  for (const help of helps) for (const level of names) for (let i = 0; i < n; i++) todo.push({ level, help, seed: first + i });
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, () => new Promise<void>((done, fail) => { const w = new Worker(new URL(import.meta.url), { workerData: { o } }); w.on('message', (r: any) => { if (r) rows.push(r); const q = todo.shift(); w.postMessage(q ?? null); }); w.on('exit', () => done()); w.on('error', fail); })));
  table(rows, helps, names); if (o.list) for (const r of rows.sort((a, b) => a.level === b.level ? a.seed - b.seed : names.indexOf(a.level) - names.indexOf(b.level))) console.log(`${r.level.slice(0, 5).padEnd(5)} ${String(r.seed).padStart(3)} ${r.done ? r.time.toFixed(1).padStart(6) : '     –'} R${r.resets} hits ${r.hits} spins ${r.spins} off ${r.off.toFixed(0).padStart(4)} m stuck ${r.stuck.toFixed(1)} s at ${r.stuckAt.toFixed(0)} (${r.stuckD.toFixed(1)}) slide ${(r.slide * 57.3).toFixed(0).padStart(2)}° ${r.where.slice(0, 14).join(' ')}`);
  if (o.out) fs.writeFileSync(o.out, JSON.stringify(rows)); if (o.map) map(rows); console.log(`${rows.length} runs in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

function table(rows: any[], helps: number[], names: string[]) {
  const q = (a: number[], p: number) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : NaN; }, mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1), f = (x: number, d = 1, w = 6) => (Number.isFinite(x) ? x.toFixed(d) : '–').padStart(w);
  console.log('help level      arrives  ≤110 s ≤2 resets │ time: best  middle   90 % │ resets  hits hardest │ off road │ spins  own │ longest stand: 90 %  worst │ key held  tyres slide │ flips/s │ slides caught');
  for (const h of helps) for (const l of names) { const a = rows.filter(r => r.level === l && r.help === h), d = a.filter(r => r.done), T = d.map(r => r.time); if (!a.length) continue;
    console.log(`${String(h).padEnd(4)} ${l.padEnd(10)} ${f(100 * d.length / a.length, 0, 5)} % ${f(100 * d.filter(r => r.time <= 110).length / a.length, 0, 5)} % ${f(100 * d.filter(r => r.resets <= 2).length / a.length, 0, 6)} %  │ ${f(q(T, 0), 1, 9)} ${f(q(T, .5), 1, 7)} ${f(q(T, .9), 1, 6)} │ ${f(mean(a.map(r => r.resets)), 2, 5)} ${f(mean(a.map(r => r.hits)), 1, 6)} ${f(q(a.map(r => r.hard), .5), 2, 6)}  │ ${f(mean(a.map(r => r.off)), 0, 6)} m │ ${f(mean(a.map(r => r.spins)), 2, 5)} ${f(mean(a.map(r => r.free)), 2, 5)} │ ${f(q(a.map(r => r.stuck), .9), 1, 14)} s ${f(q(a.map(r => r.stuck), 1), 1, 7)} s │ ${f(100 * mean(a.map(r => r.lock)), 0, 5)} % ${f(100 * mean(a.map(r => r.scrub)), 0, 9)} %  │ ${f(mean(a.map(r => r.flips)), 2, 5)}   │ ${a.reduce((x, r) => x + r.caught, 0)} of ${a.reduce((x, r) => x + r.caught + r.lost, 0)}`); }
}

/** Where on the stage it goes wrong: resets, spins and hits per 50 m. */
function map(rows: any[]) { const m: Record<string, Record<number, number>> = { R: {}, s: {}, h: {} }; for (const r of rows) for (const w of r.where) { const b = Math.floor(parseFloat(w.slice(1)) / 50) * 50; m[w[0]][b] = (m[w[0]][b] ?? 0) + 1; } console.log('from s   resets  spins   hits'); for (let b = 0; b < 1500; b += 50) if (m.R[b] || m.s[b] || m.h[b]) console.log(`${String(b).padStart(6)} ${String(m.R[b] ?? 0).padStart(8)} ${String(m.s[b] ?? 0).padStart(6)} ${String(m.h[b] ?? 0).padStart(6)}  ${'R'.repeat(m.R[b] ?? 0)}${'s'.repeat(m.s[b] ?? 0)}${'·'.repeat(Math.min(m.h[b] ?? 0, 100))}`); }
