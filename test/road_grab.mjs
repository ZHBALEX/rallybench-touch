// Linear picture of test/road.html as a numpy file (float32, h x w x 3) and as png: node test/road_grab.mjs "frame=150&n=32" out.npy [out.png] [on=local|remote]
import fs from 'fs'; import path from 'path'; import { openBrowser } from '../tools/browser.mjs';
const [, , query, out, ...rest] = process.argv, q = new URLSearchParams(query), w = +(q.get('w') || 1920), h = +(q.get('h') || 1080), png = rest.find(a => !a.includes('=')), on = rest.find(a => a.startsWith('on='))?.slice(3);
const B = await openBrowser({ w, h, timeout: 600000, on }); let code = 0, lines = 0;
try {
  const p = await B.browser.newPage(); await p.setViewport({ width: w, height: h }); p.on('console', m => { if (!/vite|404|missing|plants|no picture of the cabin/.test(m.text()) && ++lines < 30) console.log(`[${m.type()}]`, m.text().slice(0, 1500)); }); p.on('pageerror', e => console.log('[page error]', e.stack));
  await p.goto((process.env.BASE || 'http://localhost:5199') + '/test/road.html?' + query, { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForFunction('window.__ready === true || window.__fail', { timeout: 500000, polling: 200 }); const f = await p.evaluate(() => window.__fail); if (f) throw new Error(f);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); const data = Buffer.from(await p.evaluate(() => window.__hdr()), 'base64'); let head = `{'descr': '<f4', 'fortran_order': False, 'shape': (${h}, ${w}, 3), }`; head += ' '.repeat(63 - (10 + head.length) % 64) + '\n'; const pre = Buffer.alloc(10); pre.write('\x93NUMPY\x01\x00', 0, 'latin1'); pre.writeUInt16LE(head.length, 8); fs.writeFileSync(out, Buffer.concat([pre, Buffer.from(head, 'latin1'), data]));
  if (png) await p.screenshot({ path: png }); console.log('saved', path.basename(out), B.where === 'here' ? 'here' : 'remote', JSON.stringify(await p.evaluate(() => window.__stats)));
} catch (e) { console.log('ERROR', e.message); code = 1; } finally { await B.close(); } process.exit(code);
