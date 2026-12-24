// Pictures of test/stage_props.html as numpy files (linear light, float32, h x w x 3) and png, several views one after the other: node test/stage_grab.mjs out_folder "name:view=122:2.6:.7:20:-8:40&n=64" "name2:…"
import fs from 'fs'; import path from 'path'; import { openBrowser } from '../tools/browser.mjs';
const [, , dir, ...views] = process.argv, w = 1280, h = 720, B = await openBrowser({ w, h, timeout: 600000 }); let code = 0; fs.mkdirSync(dir, { recursive: true });
try {
  for (const v of views) {
    const k = v.indexOf(':'), name = v.slice(0, k), p = await B.browser.newPage(); let lines = 0; await p.setViewport({ width: w, height: h }); p.on('console', m => { if (!/vite|404|missing|powerPreference/.test(m.text()) && ++lines < 20) console.log(`[${m.type()}]`, m.text().slice(0, 1500)); }); p.on('pageerror', e => console.log('[page error]', e.stack));
    await p.goto((process.env.BASE || 'http://localhost:5199') + `/test/stage_props.html?w=${w}&h=${h}&` + v.slice(k + 1), { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForFunction('window.__ready === true || window.__fail', { timeout: 300000, polling: 200 }); const f = await p.evaluate(() => window.__fail); if (f) throw new Error(f);
    const data = Buffer.from(await p.evaluate(() => window.__hdr()), 'base64'); let head = `{'descr': '<f4', 'fortran_order': False, 'shape': (${h}, ${w}, 3), }`; head += ' '.repeat(63 - (10 + head.length) % 64) + '\n'; const pre = Buffer.alloc(10); pre.write('\x93NUMPY\x01\x00', 0, 'latin1'); pre.writeUInt16LE(head.length, 8); fs.writeFileSync(path.join(dir, name + '.npy'), Buffer.concat([pre, Buffer.from(head, 'latin1'), data])); await p.screenshot({ path: path.join(dir, name + '.png') }); console.log(name, JSON.stringify(await p.evaluate(() => window.__stats))); await p.close();
  }
} catch (e) { console.log('ERROR', e.message); code = 1; } finally { await B.close(); } process.exit(code);
