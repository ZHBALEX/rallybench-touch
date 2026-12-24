// Linear pictures of the proof page test/car_in.html for in_compare.py:   node pipeline/car/in_shot.mjs <folder> "/view=base" base "/view=prt&steer=0" prt ... [w=1280] [h=720] [dpr=2]
// Writes <folder>/<name>.bin (rgba16float) and <name>.json (size). One browser, one page after the other. Needs the dev server.
import fs from 'fs'; import path from 'path'; import { openBrowser, openPage, options } from '../../tools/page.mjs';
const o = options(), [dir, ...rest] = o._, w = +(o.w || 1280), h = +(o.h || 720); fs.mkdirSync(dir, { recursive: true }); const B = await openBrowser({ w, h, on: o.on, copy: false }); let code = 0;
try {
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const { page, log } = await openPage(B.browser, '/test/car_in.html?' + rest[i].replace(/^\//, ''), { w, h, dpr: +(o.dpr || 2), quiet: true, base: o.base }); const r = await page.evaluate(() => window.__read()); fs.writeFileSync(path.join(dir, rest[i + 1] + '.bin'), Buffer.from(r.data, 'base64')); fs.writeFileSync(path.join(dir, rest[i + 1] + '.json'), JSON.stringify({ w: r.w, h: r.h })); console.log(rest[i + 1], r.w, r.h, (log ?? []).slice(-1).join(' ')); await page.close();
  }
} catch (e) { console.log('ERROR', e.stack || e.message); code = 1; } finally { await B.close(); }
process.exit(code);
