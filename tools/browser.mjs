// A test browser with WebGPU for the tools of this folder. By default the installed Chrome without a window on this computer, one at a time.
// More browsers, also on other computers: file .browsers.json next to package.json, for example { "remote": ["http://127.0.0.1:9331"], "local": 1 }
// = addresses of Chrome with --remote-debugging-port that see the dev server under the same name, and how many may run here. Whoever comes when all are busy waits for the next free one.
// "near": { "//localhost:5199": "//localhost:5198" } = over there the files are kept by a small cache under another address; without an answer from it the usual address is taken.
import puppeteer from 'puppeteer-core'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), wait = ms => new Promise(r => setTimeout(r, ms));
const chrome = process.env.CHROME || { darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', win32: (process.env.ProgramFiles ?? '') + '/Google/Chrome/Application/chrome.exe', linux: '/usr/bin/google-chrome' }[process.platform];
const args = ['--enable-unsafe-webgpu', '--enable-gpu', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--enable-webgpu-developer-features'];
const locks = path.join(os.tmpdir(), 'rally-browsers'); const held = new Set(); process.on('exit', () => { for (const d of held) fs.rmSync(d, { recursive: true, force: true }); }); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1));
function take(name) {
  const d = path.join(locks, name); fs.mkdirSync(locks, { recursive: true });
  try { fs.mkdirSync(d); } catch { let pid = 0; try { pid = +fs.readFileSync(path.join(d, 'pid'), 'utf8'); } catch { if (Date.now() - (fs.statSync(d, { throwIfNoEntry: false })?.mtimeMs ?? 0) < 3000) return null; } try { if (pid) { process.kill(pid, 0); return null; } } catch { /* its owner is gone */ } fs.rmSync(d, { recursive: true, force: true }); try { fs.mkdirSync(d); } catch { return null; } }
  fs.writeFileSync(path.join(d, 'pid'), String(process.pid)); held.add(d); return d;
}
const free = d => { fs.rmSync(d, { recursive: true, force: true }); held.delete(d); };
// A Chrome that runs as a service has no screen and cannot show WebGPU canvases: every frame is kept, read back and laid over the canvas as a plain picture. While one is on its way the next ones wait, the newest always arrives.
const mirror = () => {
  if (!('GPUCanvasContext' in window)) return; const P = GPUCanvasContext.prototype, get = P.getCurrentTexture, configure = P.configure, all = new WeakMap(), list = new Set();
  const show = async (m, c) => {
    if (m.busy) return; m.busy = true; while (m.fresh) { m.fresh = false; const d = m.o.device, k0 = m.keep, w = k0.width, h = k0.height, row = Math.ceil(w / 64) * 256, b = d.createBuffer({ size: row * h, usage: 9 });
      try {
        const e = d.createCommandEncoder(); e.copyTextureToBuffer({ texture: k0 }, { buffer: b, bytesPerRow: row }, [w, h]); d.queue.submit([e.finish()]); await b.mapAsync(1);
        const s = new Uint32Array(b.getMappedRange()), p = new ImageData(w, h), q = new Uint32Array(p.data.buffer), n = row / 4, swap = k0.format.startsWith('bgra'); for (let y = 0; y < h; y++) for (let x = 0, i = y * n, k = y * w; x < w; x++) { const v = s[i + x]; q[k + x] = swap ? (v & 0xff00) | (v >>> 16 & 255) | (v & 255) << 16 | 0xff000000 : v | 0xff000000; }
        const k = m.e ??= (() => { const k = document.createElement('canvas'); k.className = '__mirror'; c.after(k); return k; })(); if (k.width !== w || k.height !== h) { k.width = w; k.height = h; } const r = c.getBoundingClientRect(); k.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:${getComputedStyle(c).zIndex};pointer-events:none`; k.getContext('2d', { willReadFrequently: true }).putImageData(p, 0, 0);
      } catch { /* the page has gone on */ } finally { b.destroy(); } } m.busy = false;
  };
  P.configure = function (o) { const m = { o, busy: false, fresh: false, wait: false }; all.set(this, m); list.add(m); return configure.call(this, { ...o, usage: (o.usage ?? 16) | 1 }); };
  P.getCurrentTexture = function () {
    const t = get.call(this), c = this.canvas, m = all.get(this); if (!m || m.wait || !(c instanceof HTMLCanvasElement) || !c.isConnected || !/8unorm/.test(t.format)) return t; m.wait = true;
    queueMicrotask(() => {
      m.wait = false; const d = m.o.device, w = t.width, h = t.height; if (m.keep?.width !== w || m.keep.height !== h || m.keep.format !== t.format) m.keep = d.createTexture({ size: [w, h], format: t.format, usage: 3 });
      const e = d.createCommandEncoder(); e.copyTextureToTexture({ texture: t }, { texture: m.keep }, [w, h]); d.queue.submit([e.finish()]); m.fresh = true; show(m, c);
    });
    return t;
  };
  window.__mirrored = async () => { do await new Promise(r => setTimeout(r, 40)); while ([...list].some(m => m.busy || m.fresh || m.wait)); };
};
/** on = 'remote' or 'local' to insist on a place (measuring times), else the first free one. copy = false: pages of other computers stay white, but nothing disturbs the times. → { browser, where, close() } */
export async function openBrowser({ w = 1920, h = 1080, timeout = 210000, on = '', copy = true } = {}) {
  let c = {}; try { c = JSON.parse(fs.readFileSync(path.join(root, '.browsers.json'), 'utf8')); } catch { /* only this computer */ } const remote = on === 'local' ? [] : c.remote ?? [], local = on === 'remote' ? 0 : c.local ?? 1, bad = new Set(), t0 = Date.now();
  for (;;) {
    for (const url of [...remote].sort(() => Math.random() - .5)) { if (bad.has(url)) continue; const d = take('r' + url.replace(/\W+/g, '_')); if (!d) continue;
      try { const b = await puppeteer.connect({ browserURL: url, defaultViewport: null, protocolTimeout: timeout }); const old = (await b.pages()).filter(p => p.url() !== 'about:blank'); if (old.length) { await b.newPage(); for (const p of old) await p.close().catch(() => {}); }
        if (c.near) { const open = b.newPage.bind(b); b.newPage = async () => { const p = await open(), go = p.goto.bind(p); p.goto = async (u, o) => { let n = u; for (const k in c.near) n = n.replace(k, c.near[k]); if (n !== u) try { return await go(n, o); } catch (e) { if (!/CONNECTION_REFUSED/.test(String(e))) throw e; } return go(u, o); }; return p; }; }
        if (copy) { const open = b.newPage.bind(b); b.newPage = async () => { const p = await open(); await p.evaluateOnNewDocument(mirror); const shot = p.screenshot.bind(p); p.screenshot = async o => { await p.evaluate(() => window.__mirrored?.()).catch(() => {}); return shot(o); }; return p; }; }
        return { browser: b, where: url, close: async () => { for (const p of await b.pages().catch(() => [])) if (p.url() !== 'about:blank') await p.close().catch(() => {}); await b.disconnect(); free(d); } };
      } catch (e) { free(d); bad.add(url); } }
    // when other computers help, this one steps in only after a moment
    if (!remote.length || bad.size === remote.length || Date.now() - t0 > 4000) for (let i = 0; i < Math.max(local, bad.size === remote.length ? 1 : 0); i++) { const d = take('l' + i); if (!d) continue;
      const b = await puppeteer.launch({ executablePath: chrome, headless: true, protocolTimeout: timeout, args: [...args, `--window-size=${w},${h}`] }); return { browser: b, where: 'here', close: async () => { await b.close().catch(() => {}); free(d); } }; }
    await wait(300 + Math.random() * 300);
  }
}
