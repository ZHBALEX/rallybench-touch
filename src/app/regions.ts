/** For tools/compare.py: what is to be seen at every place of the last picture. Reads the depth and finds the place on the stage. */
import { shader } from '../core/gpu';
import type { Renderer } from '../render/renderer';
import type { Track } from '../world/track';

export const REGIONS = ['sky', 'road near', 'road far', 'left near', 'left far', 'right near', 'right far', 'bonnet', 'cabin'];

export async function regions(R: Renderer, track: Track, w = 480): Promise<{ w: number; h: number; names: string[]; data: string }> {
  const d = R.gpu.device, h = Math.round(w * R.opt.height / R.opt.width), n = w * h, size = n * 12, inside = R.input!.cockpit && R.car.car.sets.size > 0, out = d.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), rb = d.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const m = shader(d, `@group(0) @binding(0) var depth: texture_depth_2d; @group(0) @binding(1) var last: texture_2d<f32>; @group(0) @binding(2) var before: texture_2d<f32>; @group(0) @binding(3) var<storage, read_write> o: array<f32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) i: vec3u) { let s = vec2u(${w}, ${h}); if (any(i.xy >= s)) { return; } let uv = (vec2f(i.xy) + .5) / vec2f(s); let k = (i.y * s.x + i.x) * 3; o[k] = textureLoad(depth, vec2u(uv * vec2f(textureDimensions(depth))), 0); o[k + 1] = textureLoad(last, vec2u(uv * vec2f(textureDimensions(last))), 0).a; o[k + 2] = textureLoad(before, vec2u(uv * vec2f(textureDimensions(before))), 0).a; }`, 'regions');
  const pipe = d.createComputePipeline({ layout: 'auto', compute: { module: m, entryPoint: 'main' } }), behind = (R.car as unknown as { behind?: GPUTexture }).behind, one = (t: GPUTexture) => t.createView({ baseMipLevel: 0, mipLevelCount: 1 }), group = d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: R.t.depth.createView() }, { binding: 1, resource: one(R.hdr) }, { binding: 2, resource: one(inside && behind ? behind : R.hdr) }, { binding: 3, resource: { buffer: out } }] });
  const enc = d.createCommandEncoder(), p = enc.beginComputePass(); p.setPipeline(pipe); p.setBindGroup(0, group); p.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8)); p.end(); enc.copyBufferToBuffer(out, 0, rb, 0, size); d.queue.submit([enc.finish()]); await rb.mapAsync(GPUMapMode.READ); const f = new Float32Array(rb.getMappedRange().slice(0)); rb.destroy(); out.destroy();
  const i = R.input!, c = i.camera, near = i.near ?? .08, at = { s: 0, d: 0 }, o = new Uint8Array(n), edge = track.sample(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, z = f[k * 3]; if (inside && f[k * 3 + 1] > .25) { o[k] = 8; continue; } if (inside && f[k * 3 + 2] > .25 && f[k * 3 + 2] < .75) { o[k] = 7; continue; } if (!inside && f[k * 3 + 1] > .25 && f[k * 3 + 1] < .75) { o[k] = 8; continue; } if (z <= 0) continue;
    const l = near / z, a = ((x + .5) / w * 2 - 1) * i.tanX * l, b = (1 - (y + .5) / h * 2) * i.tanY * l, X = c[12] + c[0] * a + c[4] * b - c[8] * l, Y = c[13] + c[1] * a + c[5] * b - c[9] * l, Z = c[14] + c[2] * a + c[6] * b - c[10] * l, guess = Math.min(Math.max(i.sd[0] + l, 0), track.length);
    track.project(X, Y, guess, at); track.sample(at.s, edge); const on = at.d > -edge.edgeL && at.d < edge.edgeR && Math.abs(Z - track.height(at.s, at.d)) < .25; o[k] = on ? (l < 14 ? 1 : 2) : at.d < 0 ? (l < 25 ? 3 : 4) : l < 25 ? 5 : 6;
  }
  let s = ''; for (let k = 0; k < n; k += 0x6000) s += btoa(String.fromCharCode.apply(null, o.subarray(k, k + 0x6000) as unknown as number[])); return { w, h, names: REGIONS, data: s };
}
