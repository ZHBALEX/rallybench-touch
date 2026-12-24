// A page of the game in a test browser (browser.mjs), for bench.mjs, drive.mjs and compare.mjs.
export { openBrowser } from './browser.mjs';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** a=b c=d of the command line as an object; words without "=" and addresses are in `_`. "more=&car=car_dummy" adds to the address of the page. */
export function options(argv = process.argv.slice(2)) { const o = { _: [] }; for (const a of argv) { const i = a.indexOf('='); if (i > 0 && !a.startsWith('/')) o[a.slice(0, i)] = a.slice(i + 1); else o._.push(a); } return o; }
/** Opens an address of the running server and waits until the page is ready. Warnings and errors of the console are collected in `log`. */
export async function openPage(b, url, { w = 1920, h = 1080, dpr = 1, base = process.env.BASE || 'http://localhost:5199/', limit = 180, quiet = false, before = null } = {}) {
  const page = await b.newPage(), log = []; await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr }); await page.bringToFront();
  page.on('console', m => { const t = m.text(); if (/\[vite\]|status of 404|WebSocket connection to 'ws:\/\/localhost/.test(t)) return; if (m.type() === 'error' || m.type() === 'warn') log.push(`[${m.type()}] ${t}`); if (!quiet && log.length < 60) console.log(`[${m.type()}]`, t.slice(0, 600)); });
  page.on('pageerror', e => { log.push('[page error] ' + (e.stack || e.message)); console.log('[page error]', e.stack || e.message); }); await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch { /* about:blank */ } }); if (before) await page.evaluateOnNewDocument(before);   // no test depends on the settings and best times that an earlier one has left
  await page.goto(new URL(url.replace(/^\//, ''), base.endsWith('/') ? base : base + '/').href, { waitUntil: 'domcontentloaded', timeout: 60000 }); await page.waitForFunction('window.__ready === true || window.__fail', { timeout: limit * 1000, polling: 100 });
  const fail = await page.evaluate(() => window.__fail); if (fail) throw new Error('the page says: ' + fail); return { page, log };
}
