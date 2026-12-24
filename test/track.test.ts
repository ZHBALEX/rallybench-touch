// Compares src/world/track.ts with values of the film's route.py (test/track.ref.json, made by pipeline/stage/check_track.py) and tries its functions.
//   node test/track.test.ts
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs'; import path from 'node:path'; import { performance } from 'node:perf_hooks';
import { parsePack } from '../src/core/pack.ts';
import { Track, centrePoint, runPoint, surfacePoint } from '../src/world/track.ts';
import { endAt, foldS, LENGTH, PLANES, REACH, reflect } from '../src/world/ends.ts';

const here = import.meta.dirname, stage = path.join(here, '../public/assets/stage/'); let bad = 0;
const ok = (name: string, good: boolean, info = '') => { console.log(good ? '  ok  ' : ' FAIL ', name, info); if (!good) bad++; };
const near = (name: string, a: number[], b: number[], max: number, unit = 'mm', k = 1000) => { let m = 0, s = 0; a.forEach((x, i) => { const e = Math.abs(x - b[i]); m = Math.max(m, e); s += e; }); ok(name.padEnd(46), m <= max, `mean ${(s / a.length * k).toFixed(3)}  max ${(m * k).toFixed(3)} ${unit}`); };

const read = (file: string) => parsePack(new Uint8Array(fs.readFileSync(file)), file);
const track = await Track.from(read(stage + 'track.pack'), read(stage + 'run.pack')), ref = JSON.parse(fs.readFileSync(path.join(here, 'track.ref.json'), 'utf8')), n = ref.s.length, all = (f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i)), fine = (i: number) => Math.abs(ref.d[i]) < 2.3;
console.log(`stage ${track.length} m, ${track.solids.length} solids, film run ${track.runTime.toFixed(2)} s`);

// centre line and ground
near('sample: z', all(i => track.sample(ref.s[i]).z), ref.cz, 1e-4); near('sample: heading', all(i => track.sample(ref.s[i]).heading), ref.heading, 2e-5, 'mrad'); near('sample: curvature', all(i => track.sample(ref.s[i]).curvature), ref.curvature, 2e-5, '1/km'); near('sample: bank', all(i => track.sample(ref.s[i]).bank), ref.bank, 2e-5, '1/1000');
near('sample: edgeL', all(i => track.sample(ref.s[i]).edgeL), ref.edgeL, .01); near('sample: edgeR', all(i => track.sample(ref.s[i]).edgeR), ref.edgeR, .01); near('sample: open', all(i => track.sample(ref.s[i]).open), ref.open, 1e-3, '1/1000');
near('toWorld: x', all(i => track.toWorld(ref.s[i], ref.d[i]).x), ref.x, 2e-3); near('toWorld: y', all(i => track.toWorld(ref.s[i], ref.d[i]).y), ref.y, 2e-3);
const pick = (a: number[], f: (i: number) => boolean) => a.filter((_, i) => f(i)), h = all(i => track.height(ref.s[i], ref.d[i])); near('height on the tarmac', pick(h, fine), pick(ref.ground, fine), .006); near('height of the land', pick(h, i => !fine(i)), pick(ref.ground, i => !fine(i)), .15);
near('surface: water on the tarmac', pick(all(i => track.surface(ref.s[i], ref.d[i]).water), fine), pick(ref.water, fine), .012); near('surface: dirt on the tarmac', pick(all(i => track.surface(ref.s[i], ref.d[i]).dirt), fine), pick(ref.dirt, fine), .25, '1/1000');

// projection: exact with and without a hint, continuous along any path
near('project with hint: s', all(i => track.project(ref.x[i], ref.y[i], Math.min(track.length, Math.max(0, ref.s[i] + (i % 7 - 3)))).s), ref.s, 2e-3); near('project with hint: d', all(i => track.project(ref.x[i], ref.y[i], ref.s[i] + (i % 7 - 3)).d), ref.d, 2e-3); near('project without hint: s', all(i => track.project(ref.x[i], ref.y[i]).s), ref.s, 2e-3); near('project with a wrong hint: s', all(i => track.project(ref.x[i], ref.y[i], (ref.s[i] + 700) % 1604).s), ref.s, 2e-3);
{ let worst = 0, s = 0, d = 0, x = 0, y = 0; const o = { s: 0, d: 0 }, w = { x: 0, y: 0, z: 0 }, A = (q: number) => 12 * Math.sin(q * 1.7) + 9 * Math.sin(q * .61); s = 2; d = A(0); track.toWorld(s, d, w); x = w.x; y = w.y; track.project(x, y, s, o); let ps = o.s, pd = o.d;
  for (let q = 0; q < 200000; q++) { const S = 2 + 1600 * q / 200000, D = A(S / 20); track.toWorld(S, D, w); const step = Math.hypot(w.x - x, w.y - y); x = w.x; y = w.y; track.project(x, y, ps, o); worst = Math.max(worst, Math.abs(o.s - ps) + Math.abs(o.d - pd) - 3 * step); ps = o.s; pd = o.d; } ok('project is continuous on a winding path (|d| < 21)', worst < 1e-3, `largest jump beyond the way itself ${(worst * 1000).toFixed(3)} mm`); }
{ const a = track.project(track.sample(0).x, -3), b = track.project(track.sample(0).x, -3, 1); ok('project before the start', Math.abs(a.s + 3) < .05 && Math.abs(b.s + 3) < .05, `s = ${a.s.toFixed(3)}`); }

// normal = slope of the height; surface near the edge
{ let m = 0; const e = .09, v = { x: 0, y: 0, z: 0 }, p = { x: 0, y: 0, z: 0 }, q = { x: 0, y: 0, z: 0 }; for (let i = 0; i < n; i++) { const s = Math.min(Math.max(ref.s[i], 1), track.length - 1), d = ref.d[i]; track.normal(s, d, v); for (const [a, b] of [[e, 0], [0, e]]) { track.toWorld(s - a, d - b, p); track.toWorld(s + a, d + b, q); const l = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z); m = Math.max(m, Math.abs(((q.x - p.x) * v.x + (q.y - p.y) * v.y + (q.z - p.z) * v.z) / l)); } } ok('normal is square to the ground', m < .004, `max ${m.toExponential(1)}`); }

// solids: the same as a plain search through all
{ let miss = 0, sum = 0; const out: any[] = []; for (let i = 0; i < n; i++) { const r = .5 + (i % 9), a = track.solidsNear(ref.x[i], ref.y[i], r, out).length, b = track.solids.filter(q => Math.hypot(q.x - ref.x[i], q.y - ref.y[i]) < r + q.r).length; if (a !== b) miss++; sum += b; } ok('solidsNear finds everything', miss === 0, `${sum} hits in ${n} searches`); }
{ const o = { s: 0, d: 0 }; let on = 0; for (const q of track.solids) { track.project(q.x, q.y, NaN, o); const c = track.sample(o.s); if (Math.abs(o.d) - q.r < (o.d < 0 ? c.edgeL : c.edgeR) + .25) on++; } ok('no solid stands on the road', on === 0, `${on}`); }

// behind the start and behind the finish: the same numbers everywhere, no step at the seams, images as high as their originals, solids in the right place (the end of a fallen trunk may reach over the plane)
{ const text = fs.readFileSync(path.join(here, '../src/render/wgsl/ends.wgsl'), 'utf8'), w = [...text.matchAll(/FINISH_(?:AT|DIR) = vec2f\((.*?), (.*?)\)/g)].flatMap(m => [Number(m[1]), Number(m[2])]), q = PLANES[2], a = track.sample(0), b = track.sample(LENGTH), m = Math.max;
  ok('ends: shader and game have the same numbers', w.join() === [q.x, q.y, q.tx, q.ty].join() && LENGTH === track.length && Number(/STAGE_LENGTH: f32 = (\d+)/.exec(text)![1]) === LENGTH);
  ok('ends: the mirrors stand across the road', m(Math.abs(a.x), Math.abs(a.y), Math.abs(a.heading), Math.abs(b.x - q.x), Math.abs(b.y - q.y), Math.abs(Math.sin(b.heading) - q.tx), Math.abs(Math.cos(b.heading) - q.ty)) < 5e-5);
  let step = 0, high = 0, place = 0, back = 0; for (const s0 of [0, LENGTH]) for (let d = -30; d <= 30; d += .37) step = m(step, Math.abs(track.height(s0 - 1e-3, d) - track.height(s0 + 1e-3, d)));
  for (let i = 0; i < 4000; i++) { const s = i & 1 ? -(i * .7319 % REACH) : LENGTH + (i * .7319 % REACH), d = (i * .377 % 24) - 12, p = track.toWorld(s, d), o = track.toWorld(foldS(s), d), r = reflect(endAt(p.x, p.y), { x: p.x, y: p.y }), k = track.project(p.x, p.y); place = m(place, Math.hypot(r.x - o.x, r.y - o.y)); high = m(high, Math.abs(track.height(s, d) - track.height(foldS(s), d))); back = m(back, Math.abs(k.s - s) + Math.abs(k.d - d)); }
  ok('ends: no step at the seams', step < 1e-3, `max ${(step * 1000).toFixed(3)} mm`); ok('ends: images are where the mirrors put them', place < 1e-3 && high < 1e-6, `max ${(place * 1000).toFixed(3)} mm`); ok('ends: project finds them', back < 2e-3, `max ${(back * 1000).toFixed(3)} mm`);
  const rows = new Map<string, number[]>(), cell = (x: number, y: number) => `${Math.round(x)} ${Math.round(y)}`; let lost = 0, images = 0; track.solids.forEach((c, i) => { if (!endAt(c.x, c.y)) { const k = cell(c.x, c.y); (rows.get(k) ?? rows.set(k, []).get(k)!).push(i); } });
  for (const c of track.solids) { const e = endAt(c.x, c.y), o = reflect(e, { x: c.x, y: c.y }); if (!e || Math.hypot(o.x - c.x, o.y - c.y) < 1.5) continue; images++; let hit = false; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const i of rows.get(cell(o.x + x, o.y + y)) ?? []) { const t = track.solids[i]; hit ||= t.type === c.type && t.r === c.r && Math.hypot(t.x - o.x, t.y - o.y) < 1e-3; } if (!hit) lost++; } ok('ends: every solid there has its original', lost === 0 && images > 1500, `${images} images`); }

// the drive of the film
for (const [k, name, e] of [['s', 's', .01], ['d', 'd', .002], ['x', 'x', .01], ['y', 'y', .01], ['zb', 'z', .002], ['yaw', 'yaw', .002], ['pitch', 'pitch', .002], ['roll', 'roll', .002], ['v', 'v', .02], ['wheel', 'wheel', .5], ['hyaw', 'headYaw', .002]] as const) near(`runAt: ${name}`, ref.run.t.map((t: number) => (track.runAt(t) as any)[name]), ref.run[k], e, '/1000');
near('runAtS: s', ref.s.slice(4), ref.s.slice(4).map((s: number) => track.runAtS(s).s), .01);
{ // hero camera of frame 1 seen from the car = the mount of the film (hardpoints.CAM_HERO)
  const c = track.filmCamera('hero', 1), r = track.runAt(track.runMeta!.shots.hero.t0), dx = c[12] - r.x, dy = c[13] - r.y, dz = c[14] - r.z, cy = Math.cos(r.yaw), sy = Math.sin(r.yaw); ok('hero camera sits in the car', Math.abs(dx * cy - dy * sy - .25) < .05 && Math.abs(dx * sy + dy * cy + 1) < .06 && Math.abs(dz - 1.24) < .06, `${(dx * cy - dy * sy).toFixed(3)} ${(dx * sy + dy * cy).toFixed(3)} ${dz.toFixed(3)} (without pitch and roll)`); }

// speed
{ const c = centrePoint(), q = surfacePoint(), p = { s: 0, d: 0 }, v = { x: 0, y: 0, z: 0 }, r = runPoint(), o: any[] = []; const time = (name: string, N: number, f: (i: number) => void) => { for (let i = 0; i < 20000; i++) f(i); const t = performance.now(); for (let i = 0; i < N; i++) f(i); console.log('       ' + name.padEnd(14), ((performance.now() - t) / N * 1e6).toFixed(0), 'ns'); }; let sum = 0;
  time('sample', 1e6, i => { track.sample((i * .37) % 1604, c); sum += c.x; }); time('project', 1e6, i => { const j = i % n; track.project(ref.x[j], ref.y[j], ref.s[j] + .2, p); sum += p.d; }); time('height', 1e6, i => { sum += track.height((i * .37) % 1604, ((i * .013) % 8) - 4); }); time('normal', 1e6, i => { track.normal((i * .37) % 1604, ((i * .013) % 8) - 4, v); sum += v.z; }); time('surface', 1e6, i => { track.surface((i * .37) % 1604, ((i * .013) % 8) - 4, q); sum += q.dirt; }); time('solidsNear 3 m', 3e5, i => { const j = i % n; sum += track.solidsNear(ref.x[j], ref.y[j], 3, o).length; }); time('runAt', 3e5, i => { track.runAt((i * .01) % 57, r); sum += r.x; }); if (sum === 1) console.log(sum); }
console.log(bad ? `${bad} checks failed` : 'all well'); process.exit(bad ? 1 : 0);
