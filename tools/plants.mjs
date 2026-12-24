// How many plants and triangles are drawn, by view, level of detail and kind.
//   node tools/plants.mjs "/?film=150" [on=local|remote] [w=1920] [h=1080] [top=12]
import { openBrowser, openPage, options } from './page.mjs';
const o = options(), url = o._[0] || '/?film=150', w = +(o.w || 1920), h = +(o.h || 1080), B = await openBrowser({ w, h, on: o.on, copy: false });
try {
  const { page: p } = await openPage(B.browser, `${url}&w=${w}&h=${h}`, { w, h, quiet: true, base: o.base });
  const out = await p.evaluate(async top => {
    const S = window.__R.scatter, d = window.__R.gpu.device, res = []; for (const v of S.views) {
      const b = d.createBuffer({ size: v.args.size, usage: 9 }), e = d.createCommandEncoder(); e.copyBufferToBuffer(v.args, 0, b, 0, v.args.size); d.queue.submit([e.finish()]); await b.mapAsync(1); const a = new Uint32Array(b.getMappedRange().slice(0)); const lod = {}, mat = {}, kind = {}; let tris = 0, inst = 0, draws = 0;
      S.buckets.forEach((q, i) => { const n = a[i * 5 + 1], t = n * a[i * 5] / 3; if (!n) return; draws++; tris += t; const l = Math.min(...q.lods), k = l + ' ' + q.part.mat; (lod[k] ??= [0, 0]); lod[k][0] += n; lod[k][1] += t; const nm = S.names?.[q.variant] ?? q.variant, kk = nm + ' L' + l; (kind[kk] ??= [0, 0]); kind[kk][0] += n; kind[kk][1] += t; });
      res.push({ view: v.o.name, tris, draws, tested: v.count, lod, kind: Object.entries(kind).sort((x, y) => y[1][1] - x[1][1]).slice(0, top) });
    } return res;
  }, +(o.top || 12));
  for (const v of out) { console.log(`${v.view}: ${(v.tris / 1e3).toFixed(0)} k triangles, ${v.draws} draws, ${v.tested} plants tested`); for (const [k, x] of Object.entries(v.lod).sort()) console.log(`   ${k.padEnd(12)} ${String(x[0]).padStart(7)} pieces ${(x[1] / 1e3).toFixed(1).padStart(8)} k`); for (const [k, x] of v.kind) console.log(`      ${String(k).padEnd(26)} ${String(x[0]).padStart(6)} x ${(x[1] / 1e3).toFixed(1).padStart(7)} k`); }
} catch (e) { console.log('ERROR', e.stack || e.message); } finally { await B.close(); }
process.exit(0);
