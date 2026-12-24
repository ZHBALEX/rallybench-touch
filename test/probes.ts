/** Proof page for src/render/probes.ts: the film camera with the live reflections.
 *    /test/probes.html?film=150&view=main | world | mirror | cube | pano     level=0..6 gain=4 (brightness) alpha=20 (distance)
 *        sun=0..1  drive=1 (the car moves)  mirror=0  cube=0  out=200&dist=6&up=1.6 (camera outside)  bare=1 (whole world behind the cabin too)  car=car_dummy  lod=
 *        opt={"split":1} : options of the module   tune={"mirror":{"lodMin":2},"cube":{},"bare":"mirror"} : plants of the views
 *        times=1 : middle and smallest time of every pass on the graphics card
 *        code=[["old","new"]] : tries out a change of any shader text
 *        coat=.3 : the road is only a water film of this roughness (mode=1 light in the mirror, mode=2 share that is reflected, mode=3 = 0 with film_light() of the road shader)
 *    /test/probes.html?check=lobes    numbers: a world of one colour, a world that is bright on one side only */
import { initGpu, shader } from '../src/core/gpu';
import { bodyMatrix, mat4, type Vec3 } from '../src/core/math';
import { RoadPlane } from '../src/app/frame';
import { layoutOf, entry } from '../src/render/layouts';
import { Renderer, SHARED, type FrameInput } from '../src/render/renderer';
import { Track } from '../src/world/track';
import type { Probes } from '../src/render/probes';
import { TreeLoader } from './probes_trees';

declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any } }
const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, W = num('w', innerWidth), H = num('h', innerHeight);
const text = (x: number, y: number, s: string) => { const e = document.createElement('span'); e.textContent = s; e.style.left = x + 'px'; e.style.top = y + 'px'; document.getElementById('t')!.append(e); };

/** Shows one of the pictures over the whole canvas. P.x = 0 flat picture, 1 cube as a panorama in world axes; level, brightness, alpha as brightness */
const SHOW = /* wgsl */`
struct Out { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: Out; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
@group(1) @binding(0) var flatTex: texture_2d<f32>; @group(1) @binding(1) var cubeTex: texture_cube<f32>; @group(1) @binding(2) var<uniform> P: vec4f;
@fragment fn fs(i: Out) -> @location(0) vec4f {
  var c = textureSampleLevel(flatTex, linearClamp, i.uv, P.y); if (P.x == 1) { let a = (i.uv.x - .5) * 2 * PI; let t = i.uv.y * PI; c = textureSampleLevel(cubeTex, linearClamp, vec3f(sin(a) * sin(t), cos(a) * sin(t), cos(t)), P.y); }
  if (P.w > 0) { return vec4f(vec3f(c.a * P.w), 1); } let x = c.rgb * P.z; let y = clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), vec3f(0), vec3f(1)); return vec4f(select(1.055 * pow(y, vec3f(1 / 2.4)) - .055, y * 12.92, y <= vec3f(.0031308)), 1);
}`;

/** Test road: nothing but a water film of one roughness, as in the test render of the film's scene. MODE 0 = light, 1 = what the mirror delivers, 2 = share that is reflected */
const FILM_ROAD = /* wgsl */`
override TEST_ROUGH: f32 = .3; override MODE: f32 = 0;
@fragment fn road_probe(i: RoadIn) -> @location(0) vec4f {
  let sd = vec2f(i.p.x, i.p.y + i.s0); let n = normalize(i.normal); let NoV = max(dot(n, normalize(-i.rel)), .02); let k = film_share(NoV, TEST_ROUGH, 0); let m = film_at(i.rel, n, n, TEST_ROUGH, 0, i.pix.xy);
  if (MODE > 2.5) { return vec4f(film_light(i.rel, normalize(-i.rel), n, n, TEST_ROUGH, 0, near_at(i.pix.xy)) * film_share(NoV, TEST_ROUGH, 0), 1); }
  return vec4f(select(select(vec3f(k), m, MODE < 1.5), m * k, MODE < .5), 1);
}
@fragment fn land_probe(i: LandIn) -> @location(0) vec4f { return vec4f(shade_ground(land_ground(i), i.rel, i.k.zw, i.pix.xy, 0), 1); }
@fragment fn water_probe(i: WaterIn) -> @location(0) vec4f { return vec4f(shade_ground(water_ground(i), i.rel, i.k.yz, i.pix.xy, 0), 1); }`;

async function start() {
  const canvas = document.getElementById('v') as HTMLCanvasElement; canvas.width = W; canvas.height = H; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const gpu = await initGpu(r => { window.__fail = 'device lost: ' + r; }), d = gpu.device, ctx = canvas.getContext('webgpu')!; ctx.configure({ device: d, format: gpu.canvasFormat, alphaMode: 'opaque' });
  // code=[["old text","new text"], ...] : tries out a change of any shader
  if (q.has('code')) { const make = d.createShaderModule.bind(d), list: [string, string][] = JSON.parse(q.get('code')!), found = new Set<string>(); d.createShaderModule = x => { let code = x.code; for (const [a, b] of list) if (code.includes(a)) { found.add(a); code = code.replace(a, () => b); } return make({ ...x, code }); }; setTimeout(() => { for (const [a] of list) if (!found.has(a)) console.error('code: text not found', a); }, 9000); }
  const { Probes: Kind } = await import('../src/render/probes');
  const loader = new TreeLoader('/assets/'); await loader.init(); const R = new Renderer(gpu); (window as any).__R = R; if (q.has('car')) R.car.car.folder = q.get('car')!; const track = await Track.load('/assets/stage/'); await R.load(loader); if (loader.used) console.warn('simple trees');
  const { Ground } = await import('../src/render/ground'), g = new Ground(R, q.has('ref') ? { constants: { REF: 1 } } : q.has('coat') ? { entry: '_probe', code: FILM_ROAD, constants: { TEST_ROUGH: num('coat', .3), MODE: num('mode', 0) } } : {}); await g.load(loader); R.parts.unshift(g); const P = new Kind(R); (window as any).__P = P; await P.load(loader); P.options.mirror = num('mirror', 1) > 0; P.options.cube = num('cube', 1) > 0; if (q.has('opt')) Object.assign(P.options, JSON.parse(q.get('opt')!)); if (q.has('tune')) { const t = JSON.parse(q.get('tune')!), X = P as any; for (const k of ['mirror', 'cube']) if (t[k]?.classes) { const r = new RegExp(t[k].classes); t[k].classes = (n: string) => r.test(n); } if (t.mirror) Object.assign(X.view.scatter.o, t.mirror); if (t.cube) for (const f of X.faces) Object.assign(f.scatter.o, t.cube); if (t.bare) for (const v of t.bare === 'mirror' ? [X.view] : X.faces) v.scatter = null; if (t.only) for (const p of R.parts) { const w = p.draw.bind(p); p.draw = (a, v) => { if (v.target === 'main' || p.name === t.only) w(a, v); }; } } const plane = new RoadPlane(track); if (q.has('nofilm')) R.useFilm = false; if (q.has('bare')) R.car.options.hull = false;
  const m = shader(d, SHARED + SHOW, 'show'), l1 = layoutOf(gpu, 'show', [entry.tex(0), entry.tex(1, 'float', 'cube'), entry.uni(2)]), show = d.createRenderPipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, l1] }), vertex: { module: m }, fragment: { module: m, targets: [{ format: gpu.canvasFormat }] } }), ub = d.createBuffer({ size: 16, usage: 72 });
  const run = track.runMeta!, hero = run.shots.hero, keys = hero.sun!.keys, az = hero.sun!.azimuth * Math.PI / 180, el = hero.sun!.elevation * Math.PI / 180, tanX = Math.tan(33 * Math.PI / 180), view = q.get('view') ?? 'main', from = num('film', 150), frames = num('frames', 40), drive = num('drive', 0); let n = 0;
  const input = (film: number): FrameInput => {
    const cam = Array.from(track.filmCamera('hero', film)), r = track.runAt(hero.t0 + (film - 1) / 30), car = bodyMatrix(mat4.create(), r.x, r.y, r.z, r.yaw, r.pitch, r.roll); let k = 0; for (let i = 0; i + 1 < keys.length; i++) if (film >= keys[i].frame) k = keys[i].k + (keys[i + 1].k - keys[i].k) * Math.min(1, (film - keys[i].frame) / (keys[i + 1].frame - keys[i].frame));
    if (q.has('out')) { const a = num('out', 200) * Math.PI / 180 + r.yaw, dist = num('dist', 6), eye: Vec3 = [r.x + Math.sin(a) * dist, r.y + Math.cos(a) * dist, r.z + num('up', 1.6)]; mat4.copy(cam as any, mat4.lookAlong(mat4.create(), eye, [r.x - eye[0], r.y - eye[1], r.z + .6 - eye[2]], [0, 0, 1])); }
    return { time: n / 60, dt: 1 / 60, camera: cam, tanX, tanY: tanX * H / W, sun: num('sun', k), sunDir: [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)] as Vec3, sunColor: [3.4, 3.4 * .72, 3.4 * .44], sky: 1, fog: 1, rain: num('rain', 0), wind: [0, 0, 0], car, speed: r.v, sd: [r.s, r.d], road: [0, 0, 1, 0], cockpit: !q.has('out'), shutter: num('mb', 0) / 60, lodScale: num('lod', 1), cut: n === 0 } as FrameInput;
  };
  R.resize({ width: W, height: H, scale: num('scale', 1) }); if (q.get('check') === 'lobes') { const { check } = await import('./probes_check'); await check(R, P, input(from)); window.__ready = true; return; }
  const times: Record<string, number[]> = {}, half = (a: number[]) => [...a].sort((x, y) => x - y);
  const tick = () => {
    const film = drive ? Math.max(1, from - (frames - n) * .5 * drive) : from, i = input(Math.max(1, Math.floor(film))); if (drive) { const f = film - Math.floor(film), b = input(Math.min(560, Math.floor(film) + 1)); i.camera = Array.from(i.camera).map((x, k) => x + (b.camera[k] - x) * f); i.car = i.car.map((x, k) => x + (b.car[k] - x) * f) as any; }
    i.road = [...plane.update(i.camera, i.sd[0])]; if (q.has('times')) for (const k in R.timer.ms) { if (n > 12) (times[k] ??= []).push(R.timer.ms[k]); delete R.timer.ms[k]; }
    R.render(i, ctx.getCurrentTexture().createView()); const last = ++n === frames;
    if (view !== 'main') {
      const enc = d.createCommandEncoder(), p = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] }), cube = view === 'cube'; d.queue.writeBuffer(ub, 0, new Float32Array([cube ? 1 : 0, num('level', 0), num('gain', 4), num('alpha', 0)]));
      p.setPipeline(show); p.setBindGroup(0, R.group, [0]); p.setBindGroup(1, d.createBindGroup({ layout: l1, entries: [{ binding: 0, resource: (view === 'pano' ? P.pano : view === 'world' ? R.t.world : P.mirror).createView() }, { binding: 1, resource: P.cube.createView({ dimension: 'cube' }) }, { binding: 2, resource: { buffer: ub } }] })); p.draw(3); p.end(); d.queue.submit([enc.finish()]);
    }
    if (last) { gpu.queue.onSubmittedWorkDone().then(() => { const ms = Object.fromEntries(q.has('times') ? Object.entries(times).map(([k, v]) => { const a = half(v); return [k, `${a[a.length >> 1].toFixed(3)} (${a[0].toFixed(3)})`]; }) : Object.entries(R.timer.ms).map(([k, v]) => [k, +v.toFixed(2)])); window.__stats = { ms }; if (q.has('stats')) text(4, 4, JSON.stringify(ms).replace(/,/g, '\n')); window.__ready = true; }); if (!q.has('go')) return; }
    if (q.has('times') || n > frames - 4) gpu.queue.onSubmittedWorkDone().then(() => setTimeout(tick, q.has('times') ? 1 : 60)); else requestAnimationFrame(tick);   // slowly at the end: tools/browser.mjs leaves out frames that come too fast
  }; tick();
  /** raw linear picture of the world layer as text (half floats, rgba) */
  window.__dump = async () => { const a = await R.read(R.t.world), b = new Uint8Array(a.data.buffer); let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode(...b.subarray(k, k + 32768)); return { w: a.w, h: a.h, data: btoa(s) }; };
  /** the cube as a raw panorama in world axes (512 x 256, half floats), with the place on the stage and the distance of the road for every pixel below the horizon */
  (window as any).__around = async () => {
    const t = d.createTexture({ size: [512, 256], format: 'rgba16float', usage: 0x10 | 1 | 4 }), pipe = d.createRenderPipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, l1] }), vertex: { module: m }, fragment: { module: shader(d, SHARED + SHOW.replace(/if \(P\.w > 0\)[^\n]*/, 'return c;'), 'pano raw'), targets: [{ format: 'rgba16float' }] } });
    d.queue.writeBuffer(ub, 0, new Float32Array([1, num('level', 0), 1, 0])); const enc = d.createCommandEncoder(), p = enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(pipe); p.setBindGroup(0, R.group, [0]); p.setBindGroup(1, d.createBindGroup({ layout: l1, entries: [{ binding: 0, resource: P.pano.createView() }, { binding: 1, resource: P.cube.createView({ dimension: 'cube' }) }, { binding: 2, resource: { buffer: ub } }] })); p.draw(3); p.end(); d.queue.submit([enc.finish()]);
    const a = await R.read(t), b = new Uint8Array(a.data.buffer); let s = ''; for (let k = 0; k < b.length; k += 32768) s += String.fromCharCode(...b.subarray(k, k + 32768)); const i = input(from), C = i.car, eye = [0, 1, 2].map(k => C[12 + k] + C[4 + k] * .3 + C[8 + k] * 1.35), at = { s: 0, d: 0 }, o: (number | null)[] = [], pl = plane.update(i.camera, i.sd[0]);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) { const u = ((x + .5) / 512 - .5) * 2 * Math.PI, v = (y + .5) / 256 * Math.PI, r = [Math.sin(u) * Math.sin(v), Math.cos(u) * Math.sin(v), Math.cos(v)], h = pl[0] * eye[0] + pl[1] * eye[1] + pl[2] * eye[2] + pl[3], g = -h / (pl[0] * r[0] + pl[1] * r[1] + pl[2] * r[2]); if (!(g > 0 && g < 80)) { o.push(null, null, null); continue; } track.project(eye[0] + r[0] * g, eye[1] + r[1] * g, i.sd[0], at); o.push(+at.s.toFixed(2), +at.d.toFixed(2), +g.toFixed(2)); }
    return { data: btoa(s), places: o, s: i.sd[0] };
  };
  /** place on the stage (s, d) and distance of the road under every 8th pixel; NaN above the horizon */
  (window as any).__view = () => { const i = input(from); return { camera: Array.from(i.camera), car: Array.from(i.car), tanX: i.tanX, tanY: i.tanY }; };
  (window as any).__places = () => { const i = input(from), c = i.camera, [a, b, e, f] = plane.update(c, i.sd[0]), h = a * c[12] + b * c[13] + e * c[14] + f, o: number[] = [], at = { s: 0, d: 0 }; for (let y = 4; y < H; y += 8) for (let x = 4; x < W; x += 8) { const u = (x / W * 2 - 1) * i.tanX, v = (1 - y / H * 2) * i.tanY, r = [0, 1, 2].map(k => c[k] * u + c[4 + k] * v - c[8 + k]), t = -h / (a * r[0] + b * r[1] + e * r[2]); if (!(t > 0 && t < 200)) { o.push(NaN, NaN, NaN); continue; } track.project(c[12] + r[0] * t, c[13] + r[1] * t, i.sd[0] + t, at); o.push(at.s, at.d, t); } return { w: Math.ceil((W - 4) / 8), h: Math.ceil((H - 4) / 8), data: o.map(x => Number.isFinite(x) ? +x.toFixed(3) : null) }; };
}
start().catch(e => { console.error(e); window.__fail = e.stack || String(e); });
