/** Textures and numbers for ambient.wgsl: light volume of the forest, light on the ground, sky, openness; the same once more for the evening of the last part of the stage. Made by pipeline/light. */
import type { Gpu } from '../core/gpu';
import type { Loader } from '../core/loader';
import type { Textures } from '../core/textures';
import { endAt, reflect } from '../world/ends';
import { shortLight } from './short';

export interface Ambient { params: GPUBuffer; numbers: Float32Array; volume: GPUTexture; open: GPUTexture; sky: GPUTexture; ground: GPUTexture; meta: any; haze: number; /** openness 0..1 at a place of the world */ openAt(x: number, y: number): number }

/** Several pictures of the same height side by side (volumes) or of the same width under each other (flat pictures) in one texture. */
function upload(d: GPUDevice, dimension: GPUTextureDimension, format: GPUTextureFormat, bytes: number, label: string, parts: { size: number[]; data: ArrayBufferView }[]) {
  const along = dimension === '3d' ? 0 : 1, size = [...parts[0].size], at = [0, 0, 0]; size[along] = parts.reduce((n, p) => n + p.size[along], 0);
  const t = d.createTexture({ size, format, dimension, usage: 6, label }); for (const p of parts) { d.queue.writeTexture({ texture: t, origin: at }, p.data as unknown as BufferSource, { bytesPerRow: p.size[0] * bytes, rowsPerImage: p.size[1] }, p.size); at[along] += p.size[along]; } return t;
}

/** What lies behind the evening's part of the volume (s < 1040) and can still be seen from it: `n` places of the closed volume from `from` on, as dark as the evening sky is against the closed one (f per colour, .125 ... .25). */
function dimmed(amb: Uint32Array, [z, y, x]: readonly number[], from: number, n: number, f: readonly number[]): Uint32Array {
  const out = new Uint32Array(z * y * n), k = f.map(v => v * 8); for (let j = 0, i = 0; j < z * y; j++) for (let q = j * x + from, end = q + n; q < end; q++, i++) {
    const w = amb[q]; let r = (w & 511) * k[0], g = (w >>> 9 & 511) * k[1], b = (w >>> 18 & 511) * k[2], e = (w >>> 27) - 3; if (Math.max(r, g, b) > 511) { r /= 2; g /= 2; b /= 2; e++; } for (; e < 0; e++) { r /= 2; g /= 2; b /= 2; }
    out[i] = ((e << 27) | (Math.round(b) << 18) | (Math.round(g) << 9) | Math.round(r)) >>> 0; } return out;
}
/** Two volumes one behind the other along the stage. */
function join(a: Uint32Array, b: Uint32Array, na: number, nb: number): Uint32Array { const n = na + nb, rows = a.length / na, out = new Uint32Array(rows * n); for (let r = 0; r < rows; r++) { out.set(a.subarray(r * na, (r + 1) * na), r * n); out.set(b.subarray(r * nb, (r + 1) * nb), r * n + na); } return out; }
const BACK = 160;

export async function loadAmbient(gpu: Gpu, loader: Loader, textures: Textures): Promise<Ambient> {
  const d = gpu.device, [p, s, q, g] = await Promise.all([loader.pack('stage/light.pack'), loader.pack('sky/sky.pack'), loader.pack('sky/evening.pack'), loader.bytes('stage/ground_light.avif').then(b => textures.image(b, { kind: 'data', label: 'ground light' }))]);
  const [z, y, x] = p.shape('amb'), [h, w] = p.shape('open'), [sh, sw] = s.shape('rgb9e5'), late = q.shape('amb')[2] + BACK, open = await p.get<Uint8Array>('open'), banks = await q.get<Uint8Array>('banks'), clouds = await q.get<Uint8Array>('clouds'), o = p.meta.open, e = q.meta;
  // ---- numbers: those of the pack for the closed sky, three more rows for the evening (AmbientParams in ambient.wgsl)
  const numbers = new Float32Array(44), all = x + late, strips = Math.round(g.height / p.meta.ground.rows); numbers.set(p.meta.params); numbers[0] *= x / all; numbers[1] *= x / all; numbers[21] = 1 / strips; for (const i of [2, 12, 13]) numbers[i] /= 1.5;   // three more blocks of layers behind the six sides (short.ts)
  const u = 1 / (e.amb.ds * all), s0 = e.amb.s0 - BACK * e.amb.ds, closed = await p.get<Uint32Array>('amb'), back = dimmed(closed, [z, y, x], s0 / e.amb.ds, BACK, [0, 1, 2].map(k => e.up[k] / numbers[28 + k])); numbers.set([s0, u, (x + .5) / all - s0 * u, e.ground.strips - 1, ...e.ground.top, e.ground.s0, ...e.up, 1 / e.clouds.reach], 32); const params = d.createBuffer({ size: 176, usage: 72, label: 'ambient' }); d.queue.writeBuffer(params, 0, numbers);
  // ---- openness and banks of mist side by side in one picture; clouds as numbers of the sky picture (red alone, steps of 1/256)
  const both = new Uint8Array(w * h * 2); for (let i = 0; i < w * h; i++) { both[2 * i] = open[i]; both[2 * i + 1] = banks[i]; } const cover = new Uint32Array(clouds.length), step = new Uint32Array(256); for (let i = 0; i < 256; i++) step[i] = (0x80000000 | Math.round(i * 256 / 255)) >>> 0; for (let i = 0; i < cover.length; i++) cover[i] = step[clouds[i]];
  const at = { x: 0, y: 0 }, openAt = (px: number, py: number) => { at.x = px; at.y = py; reflect(endAt(px, py), at); const u = Math.min(Math.max((at.x - o.x0) / o.step - .5, 0), w - 1.001), v = Math.min(Math.max((at.y - o.y0) / o.step - .5, 0), h - 1.001), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * w + i; return ((open[k] * (1 - a) + open[k + 1] * a) * (1 - b) + (open[k + w] * (1 - a) + open[k + w + 1] * a) * b) / 255; };
  return { params, numbers, meta: p.meta, haze: numbers[31], openAt, volume: upload(d, '3d', 'rgb9e5ufloat', 4, 'light volume', [{ size: [x, y, z * 1.5], data: shortLight(closed, [z, y, x]) }, { size: [late, y, z * 1.5], data: shortLight(join(back, await q.get<Uint32Array>('amb'), BACK, late - BACK), [z, y, late]) }]), open: upload(d, '2d', 'rg8unorm', 2, 'openness, mist', [{ size: [w, h, 1], data: both }]),
    sky: upload(d, '2d', 'rgb9e5ufloat', 4, 'sky, clouds', [{ size: [sw, sh, 1], data: await s.get('rgb9e5') }, { size: [sw, clouds.length / sw, 1], data: cover }]), ground: g };
}
