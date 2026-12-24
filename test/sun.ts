/** Proof page for the sun (src/render/sun.ts): what it reaches, the beams, and a slow drive picture by picture.
 *    /test/sun.html?film=528               frame of the film's cockpit shot; shot=final&film=40 = another one; car=1 with the car (default: only the world)
 *      s=1400&d=0&up=1.3&yaw=0&pitch=0&fov=66     own camera: metres along the road and beside it, above it, degrees against the road
 *      view=clay (default) white things in sunlight only | vis how much of the sun's disc can be seen | shaft the beams | where red, green = place in cells of 10 m across and along the sun, blue = metres above the ground / 20 | film the picture of the game
 *      strip=10&step=.25&crop=.3,.4,.3,.3         pictures of a drive, `step` frames of the film (own camera: metres) apart, with the anti-aliasing of the game; crop = x, y, w, h as parts of the picture; cols=5
 *      still=48                                   the camera stands still: window.__stats.noise = mean and largest change of a pixel from picture to picture, 0-255
 *      bench=40                                   window.__stats.bench = milliseconds per picture with everything, without beams, without baked shadows (smallest and median of 9 rounds of 40 pictures)
 *      n=24 pictures to add up; w, h, sun=0..1, strength=0 the even haze of the film (also fine, wide, steps ... = all of sun.beams), baked=0 without the shadows of the trees, no=plants,ground,props */
import { initGpu, shader } from '../src/core/gpu';
import { Loader } from '../src/core/loader';
import { mat4 } from '../src/core/math';
import { FilmMoment } from '../src/app/film';
import { FrameBuilder } from '../src/app/frame';
import { Ground } from '../src/render/ground';
import { entry, layoutOf, VIEW_BYTES } from '../src/render/layouts';
import { Renderer, SHARED, type FrameInput } from '../src/render/renderer';
import { Sun } from '../src/render/sun';
import { DEFAULT_SETTINGS } from '../src/types';
import { Track } from '../src/world/track';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, W = num('w', 1920), H = num('h', 1080), N = num('n', 24), strip = num('strip', 0), still = num('still', 0), view = q.get('view') ?? 'clay', RAD = Math.PI / 180;
declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any } }
const PROPS = import.meta.glob<any>('../src/render/props.ts');

const CODE = /* wgsl */`
struct O { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> O { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: O; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
@group(1) @binding(0) var depth: texture_depth_2d; @group(1) @binding(1) var air: texture_2d<f32>; @group(1) @binding(2) var sum: texture_2d<f32>;
fn at(p: vec2i) -> vec3f { return rel_from_depth((vec2f(p) + .5) * V.size.zw, max(textureLoad(depth, clamp(p, vec2i(0), vec2i(V.size.xy) - 1), 0), 1e-7)); }
fn side(c: vec3f, a: vec3f, b: vec3f) -> vec3f { return select(b - c, c - a, dot(c - a, c - a) < dot(b - c, b - c)); }
fn seen(rel: vec3f, n: vec3f, pix: vec2f) -> f32 { let p = rel + V.cam; let ua = sun_ua(p); let ground = p.z - sun_land(sun_fine(ua), S.fine.hgt) < .1 && sun_inside(sun_fine(ua)) > 0; return select(sun_visible(rel, n, pix), sun_visible_ground(rel, n, pix), ground); }
@fragment fn vis(i: O) -> @location(0) vec4f { let p = vec2i(i.pos.xy); let z = textureLoad(depth, p, 0); if (z <= 0) { return vec4f(.1, .12, .2, 1); } let c = at(p); let n = normalize(cross(side(c, at(p - vec2i(1, 0)), at(p + vec2i(1, 0))), side(c, at(p + vec2i(0, 1)), at(p - vec2i(0, 1))))); return vec4f(vec3f(seen(c, n, i.pos.xy)), 1); }
@fragment fn clay(i: O) -> @location(0) vec4f { let p = vec2i(i.pos.xy); let z = textureLoad(depth, p, 0); if (z <= 0) { return vec4f(.1, .12, .2, 1); } let c = at(p); let n = normalize(cross(side(c, at(p - vec2i(1, 0)), at(p + vec2i(1, 0))), side(c, at(p + vec2i(0, 1)), at(p - vec2i(0, 1))))); return vec4f(vec3f(.01 + seen(c, n, i.pos.xy) * max(dot(n, F.sunDir), 0)), 1); }
@fragment fn where_(i: O) -> @location(0) vec4f { let p = vec2i(i.pos.xy); let z = textureLoad(depth, p, 0); if (z <= 0) { return vec4f(0); } let q = at(p) + V.cam; let ua = sun_ua(q); return vec4f(fract(ua * .1), (q.z - sun_land(sun_fine(ua), S.fine.hgt)) / 20, 1); }
@fragment fn shaft(i: O) -> @location(0) vec4f { let z = textureLoad(depth, vec2i(i.pos.xy), 0); let c = rel_from_depth(i.uv, max(z, 1e-7)); return vec4f(vec3f(shaft_at(air, i.uv, length(c)) * .4), 1); }
@fragment fn show(i: O) -> @location(0) vec4f { let c = clamp(textureLoad(sum, vec2i(i.pos.xy), 0).rgb, vec3f(0), vec3f(1)); return vec4f(select(1.055 * pow(c, vec3f(1 / 2.4)) - .055, c * 12.92, c <= vec3f(.0031308)), 1); }`;

async function start() {
  const canvas = document.getElementById('v') as HTMLCanvasElement, sheet = document.getElementById('s') as HTMLCanvasElement; canvas.width = W; canvas.height = H; const gpu = await initGpu(r => { window.__fail = 'device lost: ' + r; }), d = gpu.device, ctx = canvas.getContext('webgpu')!; ctx.configure({ device: d, format: gpu.canvasFormat, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const loader = new Loader('/assets/'), no = (q.get('no') ?? '').split(','); await loader.init(); const track = await Track.load('/assets/stage/'), R = new Renderer(gpu), t0 = performance.now(); await R.load(loader); if (!num('car', 0)) R.car.car.sets.clear(); if (no.includes('plants')) R.parts.splice(R.parts.findIndex(p => p.name === 'plants'), 1);
  if (!no.includes('ground')) { const g = new Ground(R); await g.load(loader); R.parts.unshift(g); } if (!no.includes('props')) try { const P = new (await Object.values(PROPS)[0]()).Props(R); await P.load(loader); R.parts.unshift(P); } catch (e) { console.warn('no props:', String(e)); }
  const t1 = performance.now(), sun = new Sun(R); await sun.load(loader); await gpu.queue.onSubmittedWorkDone(); const t2 = performance.now(); (window as any).__R = R; (window as any).__sun = sun; for (const k of Object.keys(sun.beams) as (keyof typeof sun.beams)[]) sun.beams[k] = num(k, sun.beams[k]); if (q.get('baked') === '0') (sun as any).meta = null;
  const F = new FilmMoment(track, q.get('shot') ?? 'hero'), B = new FrameBuilder(track, { sun: q.has('sun') ? num('sun', 1) : null, rain: 0, mb: 0, lod: 1, grain: still ? 0 : null }), own = q.has('s'), cam = mat4.create(); R.resize({ width: W, height: H, scale: 1 }); R.useFilm = view === 'film';
  /** k = number of the picture in the drive */
  const input = (k: number, time: number, cut: boolean): FrameInput => {
    const move = k * num('step', .25); F.set(num('film', 528) + (own ? 0 : move)); F.view.cut = cut; const c = F.car;
    if (own) { const s = num('s', 500) + move, e = track.toWorld(s, num('d', 0)), P = track.sample(s), a = P.heading + num('yaw', 0) * RAD, late = s > 850; mat4.lookAlong(cam, [e.x, e.y, e.z + num('up', 1.3)], [Math.sin(a), Math.cos(a), Math.tan(num('pitch', 0) * RAD)], [0, 0, 1]); F.view.mode = 'free'; F.view.matrix = cam; F.view.fov = num('fov', 66); F.view.inCar = null; c.s = s; c.d = 0; c.x = e.x; c.y = e.y; c.z = e.z; F.weather.sun = 1; F.weather.sunAzimuth = (late ? -76.5 : -41) * RAD; F.weather.sunElevation = (late ? 6.9 : 9) * RAD; }
    const i = B.build(F, { ...DEFAULT_SETTINGS, motionBlur: 0 }, time, 1 / 60, W / H, 1, true); if (!num('car', 0)) i.cockpit = false; return i;
  };
  const l1 = layoutOf(gpu, 'proof', [entry.tex(0, 'depth', '2d', 2), entry.tex(1, 'float', '2d', 2), entry.tex(2, 'float', '2d', 2)]), layout = d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, l1] }), m = shader(d, SHARED + CODE, 'proof'), HDR: GPUTextureFormat = 'rgba16float', blend = { srcFactor: 'constant', dstFactor: 'one-minus-constant' } as const;
  const pipe = (entryPoint: string, format: GPUTextureFormat, add: boolean) => d.createRenderPipeline({ layout, vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint, targets: [{ format, ...(add ? { blend: { color: blend, alpha: blend } } : {}) }] } }), debug = view === 'film' ? null : pipe(view === 'where' ? 'where_' : view, HDR, true), show = pipe('show', gpu.canvasFormat, false), tex = (format: GPUTextureFormat) => d.createTexture({ size: [W, H], format, usage: 1 | 4 | 16 }), sum = tex(HDR), spare = tex(gpu.canvasFormat), snap = tex(gpu.canvasFormat), many = strip || still;
  const pass = (out: GPUTexture, p: GPURenderPipeline, src: GPUTexture, k: number, load: GPULoadOp) => { const enc = d.createCommandEncoder(), g = d.createBindGroup({ layout: l1, entries: [{ binding: 0, resource: R.t.depth.createView() }, { binding: 1, resource: (R.shaft ?? R.white).createView() }, { binding: 2, resource: src.createView() }] }), r = enc.beginRenderPass({ colorAttachments: [{ view: out.createView(), loadOp: load, storeOp: 'store' }] }); r.setPipeline(p); r.setBlendConstant([k, k, k, k]); r.setBindGroup(0, R.group, [R.main.slot * VIEW_BYTES]); r.setBindGroup(1, g); r.draw(3); r.end(); d.queue.submit([enc.finish()]); };
  let time = 0; /** draw picture k of the drive to the canvas (drives: to a texture that can be read); n = pictures at this place */
  const picture = async (k: number, n: number, cut = false) => {
    for (let j = 0; j < n; j++) { const last = j === n - 1, out = many ? snap : ctx.getCurrentTexture(); R.render(input(k, time += 1 / 60, cut && j === 0), (debug ? spare : out).createView()); if (debug) { pass(sum, debug, R.white, 1 / (j + 1), j ? 'load' : 'clear'); if (last) pass(out, show, sum, 1, 'clear'); } if (j % 8 === 7) await gpu.queue.onSubmittedWorkDone(); }
    await gpu.queue.onSubmittedWorkDone();
  };
  const row = Math.ceil(W / 64) * 256, back = d.createBuffer({ size: row * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  /** the last picture as pixels */
  const grab = async (): Promise<ImageData> => { const e = d.createCommandEncoder(); e.copyTextureToBuffer({ texture: snap }, { buffer: back, bytesPerRow: row }, [W, H]); d.queue.submit([e.finish()]); await back.mapAsync(GPUMapMode.READ); const s = new Uint32Array(back.getMappedRange()), im = new ImageData(W, H), q = new Uint32Array(im.data.buffer), swap = gpu.canvasFormat.startsWith('bgra'); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = s[y * row / 4 + x]; q[y * W + x] = (swap ? (v & 0xff00) | (v >>> 16 & 255) | (v & 255) << 16 : v) | 0xff000000; } back.unmap(); return im; };
  const crop = (q.get('crop') ?? '0,0,1,1').split(',').map(Number), stats: any = window.__stats = { load: Math.round(t2 - t1), world: Math.round(t1 - t0), MB: +(sun.bytes / 1e6).toFixed(1) };
  if (strip) {
    const cols = num('cols', 5), cw = Math.round(W * crop[2]), ch = Math.round(H * crop[3]), z = Math.min(1, 1900 / cols / cw), x = Math.floor(cw * z), y = Math.floor(ch * z), g = sheet.getContext('2d')!; sheet.width = x * cols; sheet.height = y * Math.ceil(strip / cols); await picture(-20, 1, true); for (let k = -19; k < 0; k++) await picture(k, 1);
    for (let k = 0; k < strip; k++) { await picture(k, 1); const b = await createImageBitmap(await grab()); g.drawImage(b, Math.round(W * crop[0]), Math.round(H * crop[1]), cw, ch, (k % cols) * x, Math.floor(k / cols) * y, x, y); } canvas.style.display = 'none';
  } else if (still) {
    const g = sheet.getContext('2d')!; sheet.width = W; sheet.height = H; await picture(0, 40, true); let old: Uint8ClampedArray | null = null, sumd = 0, n = 0, big = 0; const heat = new Float32Array(W * H);
    for (let k = 0; k < still; k++) { await picture(0, 1); const p = (await grab()).data; if (old) for (let j = 0; j < W * H; j++) { const e = Math.abs(p[j * 4 + 1] - old[j * 4 + 1]); sumd += e; n++; heat[j] += e; if (e > big) big = e; } old = p; }
    const im = g.createImageData(W, H); let over = 0; for (let j = 0; j < W * H; j++) { const e = heat[j] / (still - 1); if (e > 2) over++; im.data[j * 4] = Math.min(255, e * 40); im.data[j * 4 + 1] = old![j * 4 + 1] / 2; im.data[j * 4 + 2] = old![j * 4 + 2] / 2; im.data[j * 4 + 3] = 255; } g.putImageData(im, 0, 0); canvas.style.display = 'none'; stats.noise = { mean: +(sumd / n).toFixed(3), largest: big, restless: +(over / W / H).toFixed(5) };
  } else if (num('bench', 0)) {
    const n = num('bench', 0), kinds: [string, () => void][] = [['all', () => { sun.beams.strength = 1; (sun as any).meta = meta; }], ['6 steps', () => { sun.beams.steps = 6; }], ['no beams', () => { sun.beams.steps = 12; sun.beams.strength = 0; }], ['no baked shadows', () => { (sun as any).meta = null; }]], meta = (sun as any).meta, ms: Record<string, number[]> = {}; sheet.style.display = 'none'; await picture(0, 40, true);
    const run = async (k: number) => { for (let j = 0; j < k; j++) { R.render(input(0, time += 1 / 60, false), (debug ? spare : ctx.getCurrentTexture()).createView()); if (j % 4 === 3) await gpu.queue.onSubmittedWorkDone(); } await gpu.queue.onSubmittedWorkDone(); };
    for (let round = 0; round < 9; round++) for (const [name, set] of kinds) { set(); await run(8); const t = performance.now(); await run(n); (ms[name] ??= []).push((performance.now() - t) / n); } kinds[0][1](); stats.bench = Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, [+v.sort((a, b) => a - b)[0].toFixed(2), +v[4].toFixed(2)]])); await picture(0, 1);
  } else { sheet.style.display = 'none'; await picture(0, N, true); }
  stats.ms = Object.fromEntries(Object.entries(R.timer.ms).map(([a, b]) => [a, +b.toFixed(3)])); await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); window.__ready = true;
}
start().catch(e => { console.error(e); window.__fail = e.stack || String(e); });
