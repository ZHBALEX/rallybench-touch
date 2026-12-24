/** Viewer and proof for the plants. It draws with the renderer, the culling and the shaders of the game, only the light is another one: an open place under the closed sky of the film.
 *
 *  veg.html?set=trees|plants|stones  (or name=birch_a,fern)  &lod=0|1|2|3|4|imp|auto|all  &dist=12  [zoom=2 ev=1.6 sun=1 fog=1 az=.6 eye=1.24 n=16]      every shape alone, each pixel as large as in the game (1920 wide, 66 degrees)
 *  veg.html?proof=birch_a,grass_short_a|all  [d=6,13]        pairs: left the film's plant in Cycles, right the levels that the game shows at this distance. Needs `python pipeline/veg/truth.py export`
 *  from=/shots/veg/next/   takes veg.pack and the pictures from another folder (with a folder veg/ in it) */
import { initGpu, target } from '../src/core/gpu';
import { Loader } from '../src/core/loader';
import { Renderer } from '../src/render/renderer';
import { HDR, DEPTH } from '../src/render/layouts';
import { shortLight } from '../src/render/short';
import type { WorldView } from '../src/render/parts';

const q = new URLSearchParams(location.search), num = (k: string, v: number) => q.has(k) ? Number(q.get(k)) : v, log = document.getElementById('log')!, out = document.getElementById('out')!, w = window as any;
const TAN = Math.tan(33 * Math.PI / 180), PIXEL = 2 * TAN / 1920, BG = [.10, .11, .12], EV = num('ev', 1.6), SETS: Record<string, string[]> = { trees: ['spruce_edge', 'spruce_deep', 'young_spruce', 'pine', 'birch', 'small_birch', 'rowan', 'shrub', 'sapling'], plants: ['fern', 'bracken', 'blueberry', 'lingonberry', 'heather', 'grass_tall', 'grass_short', 'moss', 'leaves', 'leaf', 'stick'], stones: ['stone', 'boulder', 'log', 'stump', 'root_plate'] };
interface Cam { eye: number[]; target: number[]; hfov: number; w: number; h: number; d: number; at?: number }
interface Pic { w: number; h: number; px: Float32Array }                       // premultiplied, linear

function rgb9e5(r: number, g: number, b: number) { const m = Math.max(r, g, b, 1e-9), e = Math.max(0, Math.floor(Math.log2(m)) + 16), s = 2 ** (e - 24), f = (x: number) => Math.min(511, Math.round(x / s)); return (f(r) | f(g) << 9 | f(b) << 18 | e << 27) >>> 0; }
const half = (h: number) => { const s = h & 0x8000 ? -1 : 1, e = h >> 10 & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? NaN : s * (1 + m / 1024) * 2 ** (e - 15); }, HALF = Float32Array.from({ length: 65536 }, (_, i) => half(i));

async function main() {
  const gpu = await initGpu(r => { w.__fail = r; }), d = gpu.device, base = q.get('from') ?? '/assets/', files = new Loader(base), veg = await files.pack<any>('veg/veg.pack'), names = Object.keys(veg.meta.variants), proof = q.get('proof'), STEP = 400, side = Math.ceil(Math.sqrt(names.length));
  for (const m of Object.values<any>(veg.meta.variants)) { m.vary = { tint0: [1, 1, 1], tint1: [1, 1, 1], bright: [1, 1] }; m.thin = 0; m.far = 390; }      // no differences between instances
  // one instance of every shape, far apart
  const f = new Float32Array(names.length * 4), u = new Uint32Array(f.buffer), place = names.map((_, i) => [(i % side) * STEP, Math.floor(i / side) * STEP]); names.forEach((_, i) => { f[i * 4] = place[i][0]; f[i * 4 + 1] = place[i][1]; u[i * 4 + 3] = (100 << 8 | 8 << 16 | 8 << 20 | i << 24) >>> 0; });
  const scene: any = { meta: { variants: names, tilt: names.map(() => 0), big: [], classes: [{ name: 'all', first: 0, count: names.length, cell: names.map((_, i) => i).concat(names.length) }] }, has: () => false, shape: () => [names.length, 4], bytes: async () => new Uint8Array(f.buffer) };
  const loader: any = { base, bytes: (p: string) => files.bytes(p), json: (p: string) => files.json(p), pack: async (p: string) => { if (p === 'veg/veg.pack') return veg; if (p === 'stage/scatter.pack') return scene; throw new Error('not here'); } };
  const R = new Renderer(gpu), tex3 = (data: ArrayLike<number>) => { const t = d.createTexture({ size: [1, 1, data.length], dimension: '3d', format: 'rgb9e5ufloat', usage: 6 }); gpu.queue.writeTexture({ texture: t }, Uint32Array.from(data), { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1, data.length]); return t; }, flat = (format: GPUTextureFormat, v: number) => { const t = d.createTexture({ size: [1, 1], format, usage: 6 }); gpu.queue.writeTexture({ texture: t }, new Uint32Array([v]), { bytesPerRow: 4 }, [1, 1]); return t; };
  const up = rgb9e5(.3835, .3985, .4468), si = rgb9e5(.2048, .2118, .2253), down = rgb9e5(.0303, .0277, .0175), numbers = new Float32Array(44), deep = 18; numbers.set([0, .5, 2 / deep, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, .5 / deep, 1, 0]); numbers.set([.3835, .3985, .4468, .8], 28); numbers.set([.3835, .3985, .4468, 1], 40); const params = d.createBuffer({ size: 176, usage: 72 }); gpu.queue.writeBuffer(params, 0, numbers);      // irradiance / pi of an open place (pipeline/veg/trace.py)
  R.ambient = { params, numbers, meta: {}, haze: .8, openAt: () => 1, volume: tex3(shortLight(Uint32Array.from([si, si, si, si, up, down].flatMap(v => [v, v])), [12, 1, 1])), open: flat('r8unorm', 255), sky: flat('rgb9e5ufloat', si), ground: flat('rgba8unorm', 0xffffffff) } as any; R.bindFrame(); R.parts.splice(0, R.parts.length, ...R.parts.filter(p => p.name === 'plants')); await R.scatter.load(loader, R.textures);
  const sun = num('sun', 0), az = num('sunaz', 2.2), el = num('sunel', .30), input: any = { time: 0, dt: 0, camera: mat([0, 0, 0], [1, 0, 0]), tanX: 1, tanY: 1, sun, sunDir: [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)], sunColor: [3.2, 2.5, 1.7], sky: 1, fog: 1, rain: 0, wind: [0, 0, 0], car: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1e4, 1]), speed: 0, sd: [0, 0], road: [0, 0, 1, 0], cockpit: false, shutter: 0, lodScale: 1 };
  R.resize({ width: 64, height: 64, scale: 1 }); const views = new Map<string, WorldView>(); let last: { key: string; color: GPUTexture; depth: GPUTexture; buf: GPUBuffer } | null = null;
  const view = (lod: string) => { let v = views.get(lod); if (!v) { const l = lod === 'imp' ? 3 : Number(lod), auto = lod === 'auto'; v = R.addView({ name: 'lod ' + lod, target: 'main', scatter: { lodMin: auto ? 0 : Math.min(l, 3), lodMax: auto ? 3 : Math.min(l, 3), maxDist: 390, minSize: 0, small: l === 4 ? 4 : 0 } }); views.set(lod, v); } return v; };

  /** Mean of n pictures with shifted pixels, as the anti-aliasing of the game makes it. */
  async function shot(name: string, lod: string, c: Cam, n: number): Promise<Pic> {
    const v = view(lod), i = names.indexOf(name), [x, y] = place[i], key = `${c.w} ${c.h}`, row = Math.ceil(c.w * 8 / 256) * 256; if (last?.key !== key) { last?.color.destroy(); last?.depth.destroy(); last?.buf.destroy(); last = { key, color: target(d, { w: c.w, h: c.h, format: HDR, usage: 17 }), depth: target(d, { w: c.w, h: c.h, format: DEPTH }), buf: d.createBuffer({ size: row * c.h, usage: 9 }) }; }
    const cam = mat([x + c.eye[0], y + c.eye[1], c.eye[2]], [x + c.target[0], y + c.target[1], c.target[2]]), tx = Math.tan(c.hfov / 2), px = new Float32Array(c.w * c.h * 4), g = Math.sqrt(n);
    for (let k = 0; k < n; k++) {
      R.prepare({ ...input, camera: cam, tanX: tx, tanY: tx * c.h / c.w }); v.data.set(cam, { tanX: tx, tanY: tx * c.h / c.w, near: .08 }, c.w, c.h, (k % g + .5) / g - .5, (Math.floor(k / g) + .5) / g - .5, 0, 1); R.writeView(v.slot);
      const e = d.createCommandEncoder(); R.encodeView(e, v, last!.color.createView(), last!.depth.createView(), false); e.copyTextureToBuffer({ texture: last!.color }, { buffer: last!.buf, bytesPerRow: row }, [c.w, c.h]); gpu.queue.submit([e.finish()]); await last!.buf.mapAsync(1);
      const a = new Uint16Array(last!.buf.getMappedRange()); for (let r = 0; r < c.h; r++) for (let q = 0, o = r * c.w * 4, s = r * row / 2; q < c.w * 4; q++) px[o + q] += HALF[a[s + q]] / n; last!.buf.unmap();
    }
    return { w: c.w, h: c.h, px };
  }
  function draw(p: Pic, zoom: number, dist: number) {
    const c = document.createElement('canvas'), x = c.getContext('2d')!, im = x.createImageData(p.w, p.h), fog = 1 - Math.exp(-.0012 * dist * num('fog', 0)); c.width = p.w; c.height = p.h; c.style.width = p.w * zoom + 'px'; c.style.height = p.h * zoom + 'px';
    for (let i = 0; i < p.w * p.h; i++) { for (let k = 0; k < 3; k++) { const v = Math.min(1, Math.max(0, (p.px[i * 4 + k] * (1 - fog) + [.45, .48, .50][k] * fog * p.px[i * 4 + 3] + BG[k] * (1 - p.px[i * 4 + 3])) * EV)); im.data[i * 4 + k] = 255 * (v < .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055) + .5; } im.data[i * 4 + 3] = 255; } x.putImageData(im, 0, 0); return c;
  }
  const mean = (p: Pic) => { const s = [0, 0, 0, 0]; for (let i = 0; i < p.px.length; i++) s[i & 3] += p.px[i]; return { area: s[3], light: s.slice(0, 3).map(v => v / Math.max(s[3], 1e-6)) }; };
  const figure = (text: string, els: HTMLElement[]) => { const f = document.createElement('figure'), r = document.createElement('div'), t = document.createElement('figcaption'); r.className = 'row'; r.append(...els); t.textContent = text; f.append(r, t); out.append(f); };
  const lodsOf = (n: string) => { const m = veg.meta.variants[n]; return [...m.lods.map((_: any, i: number) => String(i)), ...(m.impostor != null ? ['imp'] : [])]; }, trisOf = (n: string, l: string) => l === 'imp' ? 2 : veg.meta.variants[n].lods[+l]?.tris;

  const result: any[] = []; w.__result = result;
  if (proof) {
    const index = await (await fetch('/shots/veg/truth/index.json')).json() as Record<string, Cam[]>, want = proof === 'all' ? Object.keys(index) : proof.split(',').flatMap(p => Object.keys(index).filter(n => n === p || n.replace(/_[a-z]$/, '') === p)), only = q.get('d')?.split(',').map(Number);
    for (const n of want) {
      const all = new Uint16Array(await (await fetch(`/shots/veg/truth/${n}.bin`)).arrayBuffer()), m = veg.meta.variants[n], until = m.lods.map((l: any) => l.until), lods = lodsOf(n); if (m.impostor != null) until[2] = until[1];      // level 2 of the trees is only for shadows and mirror images
      for (const c of index[n]) {
        if (only && !only.includes(c.d)) continue; const film: Pic = { w: c.w, h: c.h, px: Float32Array.from(all.subarray(c.at!, c.at! + c.w * c.h * 4), h => HALF[h]) }, zoom = num('zoom', Math.min(6, Math.max(1, Math.floor(240 / c.h)))), a = mean(film), first = until.findIndex((x: number) => c.d <= x), i0 = first < 0 ? lods.length - 1 : first, show = q.has('lod') ? q.get('lod')!.split(',') : until.includes(c.d) && m.impostor != null && c.d === until[1] ? ['1', 'imp'] : until.includes(c.d) && i0 + 1 < lods.length ? [lods[i0], lods[i0 + 1]] : [lods[i0]], els = [draw(film, zoom, 0)], text: string[] = [];
        for (const l of show) { const p = await shot(n, l, c, num('n', 16)), b = mean(p), r = b.light.map((v, k) => +(v / a.light[k]).toFixed(3)); els.push(draw(p, zoom, 0)); result.push({ name: n, d: c.d, lod: l, tris: trisOf(n, l), area: +(b.area / a.area).toFixed(3), light: r }); text.push(`${l === 'imp' ? 'impostor' : 'level ' + l + ', ' + trisOf(n, l) + ' triangles'}: area ${(b.area / a.area).toFixed(2)}, light ${r.map(v => v.toFixed(2)).join(' ')}`); }
        figure(`${n}, ${c.d} m. Cycles | ${text.join(' | ')}`, els); log.textContent = `${n} ${c.d} m`;
      }
    }
    log.textContent = 'left the film in Cycles, right the game; area and light: game / film';
  } else {
    const ks = q.get('name')?.split(',') ?? SETS[q.get('set') ?? 'trees'], want = names.filter(n => ks.some(k => n === k || n.replace(/_[a-z]$/, '') === k)), lod = q.get('lod') ?? 'auto', zoom = num('zoom', 1), a = num('az', .6), eye = num('eye', 1.24);
    for (const n of want) {
      const m = veg.meta.variants[n], R0 = m.size[0] / 2, H = m.height, dist = num('dist', H < 1.4 ? 5 : H < 6 ? 10 : 20), px = PIXEL * dist, top = Math.atan((H * 1.05 + .02 - eye) / dist), low = Math.atan(-(eye + .02) / Math.max(dist - R0, .5)), mid = (top + low) / 2;
      const W = Math.max(8, Math.ceil(Math.min(2.3 * R0 / px, 1400) / 4) * 4), h = Math.max(8, Math.ceil(Math.min(2 * Math.tan((top - low) / 2) / PIXEL, 1000) / 4) * 4), c: Cam = { d: dist, w: W, h, eye: [dist * Math.cos(a), dist * Math.sin(a), eye], target: [0, 0, eye + dist * Math.tan(mid)], hfov: 2 * Math.atan(W / 2 * PIXEL) }, els: HTMLElement[] = [], text: string[] = [];
      for (const l of lod === 'all' ? lodsOf(n) : lod.split(',')) { if (l !== 'auto' && !lodsOf(n).includes(l)) continue; els.push(draw(await shot(n, l, c, num('n', 16)), zoom, dist)); text.push(l === 'auto' ? 'as in the game' : l === 'imp' ? 'impostor' : `level ${l}: ${trisOf(n, l)}`); }
      figure(`${n}, ${dist} m. ${text.join(' | ')}`, els); log.textContent = n;
    }
    log.textContent = `${want.length} shapes, ${gpu.name}`;
  }
  w.__ready = true;
}

/** Camera to world, looks from eye to target. */
function mat(eye: number[], to: number[]) { const f = to.map((v, i) => v - eye[i]), l = Math.hypot(...f), b = f.map(v => -v / l), r0 = [-b[1], b[0], 0], rl = Math.hypot(...r0) || 1, r = r0.map(v => v / rl), u = [b[1] * r[2] - b[2] * r[1], b[2] * r[0] - b[0] * r[2], b[0] * r[1] - b[1] * r[0]]; return new Float64Array([...r, 0, ...u, 0, ...b, 0, ...eye, 1]); }
main().catch(e => { log.textContent = String(e?.stack ?? e); w.__fail = String(e?.stack ?? e); });
