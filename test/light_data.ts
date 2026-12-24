/** The five bindings of src/render/wgsl/ambient.wgsl from the files of pipeline/light. Small on purpose: copy what you need into the renderer. */
import type { Gpu } from '../src/core/gpu';
import { fetchBytes, loadPack } from '../src/core/pack';
import { Textures } from '../src/core/textures';

export interface LightData { params: GPUBuffer; volume: GPUTexture; open: GPUTexture; sky: GPUTexture; ground: GPUTexture; meta: any; skyMeta: any; numbers: Float32Array }

/** Rows of a texture upload may have any length, only the copy from a buffer wants multiples of 256. */
function upload(d: GPUDevice, dimension: GPUTextureDimension, size: number[], format: GPUTextureFormat, data: ArrayBufferView, bytes: number, label: string) {
  const t = d.createTexture({ size, format, dimension, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST, label }); d.queue.writeTexture({ texture: t }, data as unknown as BufferSource, { bytesPerRow: size[0] * bytes, rowsPerImage: size[1] }, size); return t;
}

export async function loadLight(gpu: Gpu, base = '/assets/'): Promise<LightData> {
  const d = gpu.device, [p, s, g] = await Promise.all([loadPack(base + 'stage/light.pack'), loadPack(base + 'sky/sky.pack'), fetchBytes(base + 'stage/ground_light.avif')]);
  const [z, y, x] = p.shape('amb'), [h, w] = p.shape('open'), [sh, sw] = s.shape('rgb9e5'), numbers = new Float32Array(p.meta.params);                       // = struct AmbientParams, 32 numbers
  const params = d.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'ambient' }); d.queue.writeBuffer(params, 0, numbers);
  return { params, numbers, meta: p.meta, skyMeta: s.meta,
    volume: upload(d, '3d', [x, y, z], 'rgb9e5ufloat', await p.get('amb'), 4, 'light volume'), open: upload(d, '2d', [w, h], 'r8unorm', await p.get('open'), 1, 'openness'), sky: upload(d, '2d', [sw, sh], 'rgb9e5ufloat', await s.get('rgb9e5'), 4, 'sky'),
    ground: await new Textures(gpu).image(g, { kind: 'data', label: 'ground light' }) };
}
