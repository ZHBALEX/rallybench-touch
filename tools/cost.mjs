// What every part of the picture costs: renders one picture many times and leaves out one thing after the other.
//   node tools/cost.mjs "/?film=150" [on=local|remote] [n=40] [w=1920] [h=1080] [only=plants,road]
import { openBrowser, openPage, options } from './page.mjs';
const o = options(), url = o._[0] || '/?film=150', w = +(o.w || 1920), h = +(o.h || 1080), n = +(o.n || 40), B = await openBrowser({ w, h, on: o.on, copy: false });
try {
  const { page: p, log } = await openPage(B.browser, `${url}&w=${w}&h=${h}`, { w, h, quiet: true, base: o.base });
  const rows = await p.evaluate(async ({ n, only }) => {
    const R = window.__R, A = window.__app, i = { ...A.scene.frame.input, cut: false }, d = R.gpu.device, out = d.createTexture({ size: [R.opt.outWidth ?? A.canvas.width, R.opt.outHeight ?? A.canvas.height], format: R.gpu.canvasFormat, usage: 16 | 4 }).createView(), done = () => d.queue.onSubmittedWorkDone(), wait = ms => new Promise(r => setTimeout(r, ms));
    const run = async () => { let best = 1e9; for (let k = 0; k < 3; k++) { for (let q = 0; q < 6; q++) { i.time += 1 / 60; R.render(i, out); } await done(); const t = performance.now(); for (let q = 0; q < n; q++) { i.time += 1 / 60; R.render(i, out); if (q % 8 === 7) await done(); } await done(); best = Math.min(best, (performance.now() - t) / n); await wait(120); } return best; };
    const parts = R.parts, before = [...R.before], air = [...R.air], car = R.car, wet = car.wet, sets = new Map(car.car.sets), rows = [], want = only ? only.split(',') : null, test = async (name, off, on) => { if (want && !want.includes(name)) return; off(); const t = await run(); on(); rows.push([name, t]); };
    rows.push(['everything', await run()]);
    for (const q of [...parts]) await test(q.name, () => { parts.splice(parts.indexOf(q), 1); }, () => { parts.push(q); });
    await test('all parts', () => { R._p = parts.splice(0); }, () => { parts.push(...R._p); });
    await test('film look', () => { R.useFilm = false; }, () => { R.useFilm = true; });
    await test('glass + rain', () => { car.wet = null; R.before.length = 0; }, () => { car.wet = wet; R.before.push(...before); });
    for (let k = 0; k < before.length; k++) await test('before ' + k + ' ' + (before[k].name || String(before[k]).replace(/\s+/g, ' ').slice(0, 60)), () => { R.before.splice(k, 1); }, () => { R.before.splice(k, 0, before[k]); });
    await test('beams', () => { R.air.length = 0; }, () => { R.air.push(...air); });
    await test('car', () => { car.car.sets.clear(); }, () => { for (const [k, v] of sets) car.car.sets.set(k, v); });
    rows.push(['everything again', await run()]); return rows;
  }, { n, only: o.only || '' });
  const all = (rows[0][1] + rows[rows.length - 1][1]) / 2; console.log(`${B.where}: ${url} at ${w} x ${h}, ${all.toFixed(2)} ms per picture`); for (const [name, t] of rows) console.log(`${t.toFixed(2).padStart(7)} ms   ${(all - t).toFixed(2).padStart(6)}   ${name}`); for (const l of log.slice(0, 6)) console.log(l);
} catch (e) { console.log('ERROR', e.stack || e.message); } finally { await B.close(); }
process.exit(0);
