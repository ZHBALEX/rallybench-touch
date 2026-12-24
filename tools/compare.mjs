// Raw picture of the game for compare.py: linear light before lens and film, and what is to be seen where.
//   node tools/compare.mjs world|frame "/?film=150" out/folder [w=960] [h=540]      writes picture.bin (rgba16float), regions.bin (uint8), info.json
import fs from 'fs'; import path from 'path'; import { openBrowser, openPage, options } from './page.mjs';
const o = options(), [which, url, out] = o._, w = +(o.w || 960), h = +(o.h || 540); fs.mkdirSync(out, { recursive: true });
async function take() {
  const B = await openBrowser({ w, h, on: o.on, copy: false }); try {
    const { page: p, log } = await openPage(B.browser, url + `&w=${w}&h=${h}`, { w, h, quiet: true, base: o.base }), d = await p.evaluate(k => window.__dump(k), which), r = await p.evaluate(() => window.__regions(480)); fs.writeFileSync(path.join(out, 'picture.bin'), Buffer.from(d.data, 'base64')); fs.writeFileSync(path.join(out, 'regions.bin'), Buffer.from(r.data, 'base64'));
    fs.writeFileSync(path.join(out, 'info.json'), JSON.stringify({ w: d.w, h: d.h, regions: { w: r.w, h: r.h, names: r.names }, missing: await p.evaluate(() => window.__app.scene.missing), log }));
  } finally { await B.close(); }
}
try { await take(); } catch (e) { console.log(`once more: ${e.message}`); try { await take(); } catch (e) { console.log('ERROR', e.stack || e.message); process.exit(1); } }
process.exit(0);
