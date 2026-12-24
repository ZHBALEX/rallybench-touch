/** Lens and film (src/render/post) against the film's own grade. The reference files come from pipeline/grade/reference.py and lie in test/post_data (not part of the repository).
 *    ?ref=hero528              which one; several with commas: only numbers
 *    &view=side|game|film|diff what to show: both next to each other, one of them, difference x 16     &crop=x,y,w,h  part of the picture (pixels), &zoom=2 enlarged without smoothing
 *    &quality=0  &bits=8       the cheap mode; 8 bit target like a canvas (default: float target)      &look.bloom=0  change a number of the look, only for the game
 *    &grain=1                  with grain (compared with the original by its statistics)
 *    &poison=1                 broken pixels in the picture (not a number, infinite, negative), only for the game: the result must stay the same everywhere else
 *    &in=1600x900              picture of this size goes in, the finished one keeps the size of the reference       &format=rgba8unorm-srgb  &twice=1 two pictures in one command buffer
 *    &sprite=1                 a reference with a painted sun: the game gets it as sunScreen as well
 *    &time=5&profile=1         cost of every compute step
 *    &time=200                 measure the passes over so many rounds  &size=2560x1440  size of the finished picture for it  &load=8 pictures per round  &rest=4 pause between rounds in ms */
import { loadPack } from '../src/core/pack';
import { FilmPost as Film, HERO, OUTSIDE, FINAL, type FilmPost, type FilmLook, type FilmParams, type FilmQuality } from '../src/render/post/film';

const q = new URLSearchParams(location.search), $ = (id: string) => document.getElementById(id)!, say = (s: string) => { console.log(s); $('t').textContent += s + '\n'; }, W = window as any;
const adapter = (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }))!, device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query', 'float32-filterable'].filter(f => adapter.features.has(f)) as GPUFeatureName[], requiredLimits: { maxBufferSize: adapter.limits.maxBufferSize } });
let errors = 0; device.addEventListener('uncapturederror', e => { if (errors++ < 8) say('GPU: ' + (e as GPUUncapturedErrorEvent).error.message); W.__fail ||= 'GPU error'; });

export interface Ref { w: number; h: number; raw: Uint16Array; film: Uint16Array; grain: Uint8Array; meta: { look: string; ev: number; frame: number; sun?: number[]; options: Record<string, number> } }
async function load(name: string): Promise<Ref> { const p = await loadPack(`post_data/${name}.pack`), [h, w] = p.shape('raw'), { raw, film, grain } = await p.all('raw', 'film', 'grain'); return { w, h, raw: raw as Uint16Array, film: film as Uint16Array, grain: grain as Uint8Array, meta: p.meta }; }

const camel = (k: string) => k.replace(/_(\w)/g, (_, c) => c.toUpperCase());
function params(film: FilmPost, r: Ref, grain: boolean): FilmParams {
  const o = Object.fromEntries(Object.entries(r.meta.options).map(([k, v]) => [camel(k), v])), look = { ...film.meta.looks[r.meta.look], ...o, window: film.meta.looks[r.meta.look].window } as FilmLook; for (const [k, v] of q) if (k.startsWith('look.')) (look as any)[k.slice(5)] = +v;
  const s = r.meta.sun, sun = s?.length && q.has('sprite') ? { sunScreen: [s[0] / r.w, s[1] / r.h, +(q.get('visible') ?? 1)], sunRadius: s[2] / r.h, sunColor: s.slice(3) } : {};
  return { ...look, ...sun, ev: r.meta.ev, grain: grain ? look.grain : 0, time: +(q.get('t') ?? 0), frame: 0, autoExposure: 0, dither: 0 };
}

const F16 = (globalThis as any).Float16Array as new (b: ArrayBufferLike, o?: number, n?: number) => Float32Array;
/** Mean over the pixels that one new pixel covers. */
function shrink(r: Ref, w: number, h: number): Uint16Array {
  if (w === r.w && h === r.h) return r.raw; const s = new F16(r.raw.buffer, r.raw.byteOffset, r.raw.length), o = new Uint16Array(w * h * 4), f = new F16(o.buffer);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = x * r.w / w, x1 = (x + 1) * r.w / w, y0 = y * r.h / h, y1 = (y + 1) * r.h / h; let k = 0; const c = [0, 0, 0]; for (let j = Math.floor(y0); j < Math.min(y1, r.h); j++) for (let i = Math.floor(x0); i < Math.min(x1, r.w); i++) { const a = (Math.min(x1, i + 1) - Math.max(x0, i)) * (Math.min(y1, j + 1) - Math.max(y0, j)), q = (j * r.w + i) * 4; k += a; for (let n = 0; n < 3; n++) c[n] += a * s[q + n]; } for (let n = 0; n < 3; n++) f[(y * w + x) * 4 + n] = c[n] / k; }
  return o;
}
/** The picture of the game as floats 0…1 (or 8 bit steps), rgb. */
async function game(film: FilmPost, r: Ref, p: FilmParams, W_ = r.w, H_ = r.h, format: GPUTextureFormat = 'rgba16float') {
  const [w, h] = (q.get('in') ?? `${r.w}x${r.h}`).split('x').map(Number); let raw = shrink(r, w, h); if (q.has('poison')) { raw = raw.slice(); [0x7E00, 0x7C00, 0xFC00, 0xD640, 0xFE00].forEach((v, i) => { const at = (((h * (.25 + .12 * i)) | 0) * w + ((w * (.2 + .15 * i)) | 0)) * 4; raw[at] = v; if (i !== 1) raw[at + 1] = raw[at + 2] = v; }); }
  const src = device.createTexture({ size: [w, h], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }); device.queue.writeTexture({ texture: src }, raw as BufferSource, { bytesPerRow: w * 8 }, [w, h]);
  const dst = device.createTexture({ size: [W_, H_], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }), px = format === 'rgba16float' ? 8 : 4, row = Math.ceil(W_ * px / 256) * 256, buf = device.createBuffer({ size: row * H_, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  film.resize(w, h, W_, H_); const e = device.createCommandEncoder(); film.render(e, src.createView(), dst.createView(), p); if (q.has('twice')) film.render(e, src.createView(), dst.createView(), p); e.copyTextureToBuffer({ texture: dst }, { buffer: buf, bytesPerRow: row }, [W_, H_]); device.queue.submit([e.finish()]); await buf.mapAsync(GPUMapMode.READ);
  const out = new Float32Array(W_ * H_ * 3), d = buf.getMappedRange(); if (px === 8) { const a = new F16(d); for (let y = 0, o = 0; y < H_; y++) for (let x = 0, i = y * row / 2; x < W_; x++, i += 4) { out[o++] = a[i]; out[o++] = a[i + 1]; out[o++] = a[i + 2]; } } else { const a = new Uint8Array(d); for (let y = 0, o = 0; y < H_; y++) for (let x = 0, i = y * row; x < W_; x++, i += 4) { out[o++] = a[i] / 255; out[o++] = a[i + 1] / 255; out[o++] = a[i + 2] / 255; } }
  src.destroy(); dst.destroy(); buf.destroy(); return out;
}

function compare(name: string, g: Float32Array, f: ArrayLike<number>, top: number) {
  const n = g.length, H = new Uint32Array(4096), bias = [0, 0, 0]; let sum = 0, max = 0, at = 0; for (let i = 0; i < n; i++) { const d = (g[i] - f[i] / top) * 255, a = Math.abs(d); sum += a; bias[i % 3] += d; if (a > max) { max = a; at = i; } H[Math.min(4095, (a * 32) | 0)]++; }
  const pct = (p: number) => { let c = 0; for (let i = 0; i < 4096; i++) { c += H[i]; if (c >= p * n) return (i + 1) / 32; } return 128; }, s = { mean: +(sum / n).toFixed(3), p99: +pct(.99).toFixed(2), p999: +pct(.999).toFixed(2), max: +max.toFixed(1), at: Math.floor(at / 3), bias: bias.map(b => +(b / n * 3).toFixed(3)) };
  say(`${name}: mean ${s.mean}  99 % ${s.p99}  99.9 % ${s.p999}  largest ${s.max}  bias ${s.bias.join(' ')}   (1/255)`); return s;
}

const names = (q.get('ref') ?? 'hero528').split(','), quality = +(q.get('quality') ?? 1) as FilmQuality, bits = +(q.get('bits') ?? 16), format = (q.get('format') ?? (bits === 8 ? 'rgba8unorm' : 'rgba16float')) as GPUTextureFormat, film = await Film.create(device, '../assets', format, { quality, timestamps: true });
W.__film = film; W.__stats = {};

// the looks in the code must be the ones of the film; outside of the car only the exposure is that of one shot (docs/film.md)
for (const [n, l, m] of [['hero', HERO, 'hero'], ['outside', OUTSIDE, 'drone'], ['final', FINAL, 'final']] as [string, FilmLook, string][]) for (const k of (n === 'outside' ? ['ev', 'key', 'auto', 'close'] : Object.keys(l)) as (keyof FilmLook)[]) if (Math.abs(l[k] - film.meta.looks[m][k]) > 1e-6) say(`look ${n}: ${k} is ${l[k]}, in the film ${film.meta.looks[m][k]}`);

if (q.has('time')) {
  // Every round: `load` pictures, then a control pass with a fixed amount of arithmetic. If the control gets slower by the same factor as the picture, the graphics card has changed its clock (or is shared), not the work.
  const [w, h] = (q.get('size') ?? '1920x1080').split('x').map(Number), r = await load(names[0]), src = device.createTexture({ size: [w, h], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }), dst = device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT }), a = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y * r.h / h) | 0) * r.w + ((x * r.w / w) | 0); a.set(r.raw.subarray(i * 4, i * 4 + 4), (y * w + x) * 4); } device.queue.writeTexture({ texture: src }, a as BufferSource, { bytesPerRow: w * 8 }, [w, h]);
  const cs = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: '@group(0) @binding(0) var<storage, read_write> o: array<f32>; @compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) i: vec3u) { var x = f32(i.x) * .01; var y = f32(i.y) * .01; for (var k = 0; k < 96; k++) { let t = sin(x * 1.7 + y); y = cos(y * 1.3 - x) + .1 * t; x = t; } if (x > 5) { o[0] = y; } }' }), entryPoint: 'main' } });
  const cb = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE }), cg = device.createBindGroup({ layout: cs.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: cb } }] }), cq = device.createQuerySet({ type: 'timestamp', count: 2 }), cr = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }), cm = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  film.resize(w, h, w, h); const p = params(film, r, true), sv = src.createView(), dv = dst.createView(), all: Record<string, number[]> = {}, per = +(q.get('load') ?? 8), rest = +(q.get('rest') ?? 0), rounds = +q.get('time')!; if (q.has('auto')) p.autoExposure = 1;
  const one = (i: number, more?: (e: GPUCommandEncoder) => void) => { p.frame = i; p.time = i / 60; const e = device.createCommandEncoder(); film.render(e, sv, dv, p); more?.(e); device.queue.submit([e.finish()]); };
  if (q.has('profile')) {                 // every compute step on its own, a hundred times in a row: ms per dispatch
    one(0); one(1); await device.queue.onSubmittedWorkDone(); const f = film as any, steps = [f.forView(sv).reduce, ...f.pre, ...f.guide, ...f.post, ...f.hot]; const rows: string[] = [];
    for (const s of steps) { const ms: number[] = []; for (let k = 0; k < 5; k++) { const e = device.createCommandEncoder(), c = e.beginComputePass({ timestampWrites: { querySet: cq, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } }); c.setPipeline(s.pipe); c.setBindGroup(0, s.group); for (let i = 0; i < 100; i++) c.dispatchWorkgroups(s.x, s.y); c.end(); e.resolveQuerySet(cq, 0, 2, cr, 0); e.copyBufferToBuffer(cr, 0, cm, 0, 16); device.queue.submit([e.finish()]); await cm.mapAsync(GPUMapMode.READ); const t = new BigUint64Array(cm.getMappedRange()); ms.push(Number(t[1] - t[0]) / 1e8); cm.unmap(); } rows.push(`${s.pipe.label.replace('film ', '')} ${s.x}x${s.y} ${ms.sort((a, b) => a - b)[1].toFixed(4)}`); }
    say(`${w} x ${h} quality ${quality}: ` + rows.join('   '));
  }
  const settle = async () => { while ((film as any).back.busy) await new Promise(f => setTimeout(f, 0)); };
  for (let i = 0; i < rounds; i++) {
    for (let j = 1; j < per; j++) one(i * per + j); await settle();      // the times of the next picture belong to the control pass in the same command buffer
    one(i * per + per, e => { const c = e.beginComputePass({ timestampWrites: { querySet: cq, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } }); c.setPipeline(cs); c.setBindGroup(0, cg); c.dispatchWorkgroups(64, 64); c.end(); e.resolveQuerySet(cq, 0, 2, cr, 0); e.copyBufferToBuffer(cr, 0, cm, 0, 16); });
    await cm.mapAsync(GPUMapMode.READ); const t = new BigUint64Array(cm.getMappedRange()), control = Number(t[1] - t[0]) / 1e6; cm.unmap(); await settle(); (film as any).collect(); await settle(); await new Promise(f => setTimeout(f, rest));
    if (i > rounds / 5) { for (const [k, v] of Object.entries(film.timings)) (all[k] ??= []).push(v!); (all.control ??= []).push(control); (all.ratio ??= []).push(film.timings.total! / control); }
  }
  await device.queue.onSubmittedWorkDone(); const many = 32, walls: number[] = []; for (let k = 0; k < 12; k++) { const e = device.createCommandEncoder(); for (let i = 0; i < many; i++) film.render(e, sv, dv, p); const c = e.finish(), t0 = performance.now(); device.queue.submit([c]); await device.queue.onSubmittedWorkDone(); if (k > 2) walls.push((performance.now() - t0) / many); }
  const at = (v: number[], p: number) => [...v].sort((x, y) => x - y)[Math.floor(p * (v.length - 1))]; W.__stats = { wall: +at(walls, .5).toFixed(3), ...Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { min: +at(v, 0).toFixed(3), median: +at(v, .5).toFixed(3), p90: +at(v, .9).toFixed(3) }])) };
  say(`${w} x ${h} quality ${quality} load ${per} rest ${rest}, ms (fastest, median, 90 %):\n` + Object.entries(all).map(([k]) => `${k} ${W.__stats[k].min} ${W.__stats[k].median} ${W.__stats[k].p90}`).join('   ') + `\nwall clock per picture, ${many} in one command buffer (fastest, median): ${at(walls, 0).toFixed(3)} ${at(walls, .5).toFixed(3)} ms`);
} else for (const name of names) {
  const r = await load(name), grain = q.has('grain'), p = params(film, r, grain), g = await game(film, r, p, r.w, r.h, format), f: ArrayLike<number> = grain ? r.grain : r.film, top = grain ? 255 : 65535; W.__stats[name] = compare(name, g, f, top);
  if (name !== names.at(-1)) continue;
  const [cx, cy, cw, ch] = (q.get('crop') ?? `0,0,${r.w},${r.h}`).split(',').map(Number), z = +(q.get('zoom') ?? 1), view = q.get('view') ?? 'side', two = view === 'side', c = $('c') as HTMLCanvasElement; c.width = cw * z * (two ? 2 : 1) + (two ? 4 : 0); c.height = ch * z; const x2 = c.getContext('2d')!, im = x2.createImageData(cw * z, ch * z);
  const paint = (get: (i: number) => number, at: number) => { for (let y = 0, o = 0; y < ch * z; y++) for (let x = 0; x < cw * z; x++) { const i = ((cy + Math.floor(y / z)) * r.w + cx + Math.floor(x / z)) * 3; im.data[o++] = get(i) * 255 + .5; im.data[o++] = get(i + 1) * 255 + .5; im.data[o++] = get(i + 2) * 255 + .5; im.data[o++] = 255; } x2.putImageData(im, at, 0); };
  if (view === 'side') { paint(i => f[i] / top, 0); paint(i => g[i], cw * z + 4); } else if (view === 'film') paint(i => f[i] / top, 0); else if (view === 'diff') paint(i => .5 + (g[i] - f[i] / top) * 16, 0); else paint(i => g[i], 0);
  if (q.has('clean')) $('t').remove();
}
W.__ready = true;
