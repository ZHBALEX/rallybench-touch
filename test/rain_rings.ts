/** Test page of the rings that rain makes in puddles (src/rain/rings.wgsl): a level mirror seen from the height of the driver.
    ?t=3&rain=.8   one moment, always the same; without t it runs
    ?top=1         straight from above, 1.6 m wide, slopes as grey
    ?fine=8        8 x 8 rays per pixel without the prefilter: what the normal picture has to look like on average */
import { initGpu, shader, FULLSCREEN, bufferOf } from '../src/core/gpu';
import rings from '../src/rain/rings.wgsl?raw';

const q = new URLSearchParams(location.search), num = (k: string, v: number) => q.has(k) ? +q.get(k)! : v, w = window as any, canvas = document.getElementById('c') as HTMLCanvasElement;
async function main() {
  const gpu = await initGpu(r => { w.__fail = r; }), d = gpu.device, W = canvas.width = innerWidth, H = canvas.height = innerHeight, cx = canvas.getContext('webgpu')!; cx.configure({ device: d, format: gpu.canvasFormat });
  const b = await createImageBitmap(await (await fetch('./rain/pano.avif')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), pano = d.createTexture({ size: [b.width, b.height], format: 'rgba8unorm', usage: 4 | 2 | 16 }); d.queue.copyExternalImageToTexture({ source: b }, { texture: pano }, [b.width, b.height]);
  const n = num('fine', 1), code = FULLSCREEN + rings + /* wgsl */`
    @group(0) @binding(0) var a: texture_2d<f32>; @group(0) @binding(1) var s: sampler; @group(0) @binding(2) var<uniform> u: vec4f;
    fn light(v: vec3f) -> vec3f { return max(exp2(v * 9 - 8) - exp2(-8.0), vec3f(0)); }
    fn sky(d: vec3f) -> vec3f { return light(textureSampleLevel(a, s, vec2f(.5 + atan2(d.x, d.y) / 6.2831853, .5 - asin(clamp(d.z, -1, 1)) / 3.14159265), 0).rgb); }
    fn hit(p: vec2f) -> vec2f { let c = (p / vec2f(${W}, ${H}) * 2 - 1) * vec2f(.65, -.65 * ${(H / W).toFixed(5)}); let d = vec3f(c.x, 1, c.y - .17); return d.xy * (1.24 / max(-d.z, .004)); }
    /** Mirror picture with a rough mirror: rays spread over the variance. */
    fn mirror(p: vec2f, g: vec2f, lost: f32) -> vec3f { var c = vec3f(0); let v = normalize(vec3f(p, -1.24)); let r = sqrt(lost * .5); for (var i = 0; i < 12; i++) { let k = sqrt(-2 * log(1 - (f32(i) + .5) / 12)) * r; let w = f32(i) * 2.39996; let n = normalize(vec3f(-g - k * vec2f(cos(w), sin(w)), 1)); var o = reflect(v, n); o.z = abs(o.z); let f = .02 + .98 * pow(1 - max(dot(-v, n), .02), 5); c += sky(o) * f; } return c / 12; }
    @fragment fn fs(i: FsOut) -> @location(0) vec4f {
      var c = vec3f(0); const n = ${n.toFixed(0)};
      if (${q.has('top')}) { let p = i.pos.xy * (1.6 / ${W}); let r = rain_rings(p, vec2f(1.6 / ${W}, 0), vec2f(0, 1.6 / ${W}), u.x, u.y); return vec4f(vec3f(.5 + dot(r.xy, vec2f(1.2, -1.2))), 1); }
      for (var y = 0; y < n; y++) { for (var x = 0; x < n; x++) { let q = floor(i.pos.xy) + (vec2f(f32(x), f32(y)) + .5) / f32(n); let p = hit(q); let e = 1 / f32(n); let r = rain_rings(p, (hit(q + vec2f(e, 0)) - p), (hit(q + vec2f(0, e)) - p), u.x, u.y); if (hit(q).y > 300) { c += vec3f(.02); } else { c += mirror(p, r.xy, r.z); } } }
      c = c / f32(n * n) * 7.46; c = clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), vec3f(0), vec3f(1)); return vec4f(select(1.055 * pow(c, vec3f(1 / 2.4)) - .055, c * 12.92, c < vec3f(.0031308)), 1);
    }`, m = shader(d, code, 'rings'), pipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: m }, fragment: { module: m, targets: [{ format: gpu.canvasFormat }] } }), u = bufferOf(d, new Float32Array(4), GPUBufferUsage.UNIFORM);
  const smp = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat' }), g = d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: pano.createView() }, { binding: 1, resource: smp }, { binding: 2, resource: { buffer: u } }] });
  const draw = (t: number) => { d.queue.writeBuffer(u, 0, new Float32Array([t, num('rain', .8), 0, 0])); const e = d.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view: cx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(pipe); p.setBindGroup(0, g); p.draw(3); p.end(); d.queue.submit([e.finish()]); };
  if (q.has('t')) { let k = 0; const f = () => { draw(num('t', 3)); if (++k > 3) w.__ready = true; else requestAnimationFrame(f); }; f(); return; } const loop = (t: number) => { draw(t / 1000); w.__ready = true; requestAnimationFrame(loop); }; requestAnimationFrame(loop);
}
main().catch(e => { w.__fail = String(e?.stack ?? e); });
