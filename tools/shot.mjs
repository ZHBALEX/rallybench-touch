// Picture of a page of the running dev server, taken in a Chrome without a window (WebGPU works there, see browser.mjs).
//   node tools/shot.mjs "/?auto=1&s=200" shots/a.png [w=1920] [h=1080] [wait=0] [timeout=180] [eval="JSON.stringify(window.__stats)"] [base=http://localhost:5199] [quiet=1] [on=local|remote]
// The page sets window.__ready = true when there is something to see (window.__fail = text stops at once). Several pictures of one page: shots=3 every=500 -> a_0.png, a_1.png, ...
import fs from 'fs'; import path from 'path'; import { openBrowser } from './browser.mjs';
const [, , url, out, ...rest] = process.argv; const o = Object.fromEntries(rest.map(a => { const i = a.indexOf('='); return [a.slice(0, i), a.slice(i + 1)]; }));
const w = +(o.w || 1920), h = +(o.h || 1080), limit = +(o.timeout || 180) * 1000;
const B = await openBrowser({ w, h, timeout: limit + 30000, on: o.on }), b = B.browser;
let code = 0, lines = 0;
try {
  const p = await b.newPage(); await p.setViewport({ width: w, height: h, deviceScaleFactor: +(o.dpr || 1) });
  if (!o.quiet) { p.on('console', m => { const t = m.text(); if (/\[vite\]|status of 404/.test(t) || ++lines > +(o.lines || 60)) return; console.log(`[${m.type()}]`, t.slice(0, 1500)); }); } p.on('pageerror', e => { console.log('[page error]', e.stack || e.message); code = 1; });
  await p.goto(new URL(url, o.base || 'http://localhost:5199').href, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction('window.__ready === true || window.__fail', { timeout: limit, polling: 100 }); const f = await p.evaluate(() => window.__fail); if (f) { console.log('FAILED:', f); code = 1; }
  if (o.wait) await new Promise(r => setTimeout(r, +o.wait));
  const n = +(o.shots || 1); fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  for (let i = 0; i < n; i++) { const q = n > 1 ? out.replace(/(\.\w+)$/, `_${i}$1`) : out; await p.screenshot({ path: q, type: q.endsWith('.jpg') ? 'jpeg' : 'png', ...(q.endsWith('.jpg') ? { quality: 92 } : {}) }); console.log('saved', q, B.where === 'here' ? '' : '(remote)'); if (i + 1 < n) await new Promise(r => setTimeout(r, +(o.every || 500))); }
  if (o.eval) console.log('eval:', await p.evaluate(o.eval));
} catch (e) { console.log('ERROR', e.message); code = 1; } finally { await B.close(); }
process.exit(code);
