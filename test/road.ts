/** Proof page for road, land and ditches (src/render/ground.ts): the mean of many frames without fog and film look, to be compared with pictures of Cycles (pipeline/road/reference.py, pipeline/road/compare.py).
 *    /test/road.html?frame=150            camera of the cockpit shot; view=s:d:h:yaw:pitch:hfov = own camera (metres above the ground, degrees); cam=right:up:back:place:hfov (13 numbers), printed by reference.py
 *      full=1      with everything that stands in the world except the car (default: only the ground under an open sky)
 *      ref=1       every pixel is made of random points without prefiltered textures: the truth for the filtering of the shaders (use n=512)
 *      n=32        frames to add up; w, h, sun=0..1, rain=0..1, time=, lod=, ev=1 (stops), show=albedo | normal | rough | sheet | ao | film or any vec3f in WGSL made of i (input of the fragment) and g (Ground); noroad, noland, nowater
 *      next=1      the class of test/road_ground_next.ts instead of src/render/ground.ts
 *      swap=a=>b||c=>d   replaces pieces of the shader text (with wip)
 *      wip=road_wip   shader texts from the folder test/road_wip instead of src/render/wgsl
 *      bench=40    milliseconds of road, land and water: so many pictures with and without them (window.__stats.bench)
 *      many=1      with bench: every variant of test/road_variants.json in turns, [{ "name", "wip": folder, "swap": as above, "until": distances of the levels of detail }], result in window.__stats.many; pics=8 = compare their pictures with the first one too
 *      weather=1   with view: sun, rain and fog that the game has at this place
 *      crop=x:y    with many and pics: the result is a sheet of the first four variants, each with the 960 x 540 pixels from this corner; variants=name another list than road_variants
 *      drive=25    with view: goes along the road with so many m/s and shows four finished pictures in a row (crop=x:y = corner of the 960 x 540 pixels that are shown of each), window.__stats.flicker = how much brighter single pixels are than in the picture before and after
 *      land=x.pack another land.pack out of the folder test/
 *      car=1       with full: the car in the mirror only (it never stands in the picture itself)
 *      shadows=0   with full: without the baked shadows of the wood
 *      raw=1       the picture before the haze is added (default with show); what the road mirrors keeps its haze
 *    window.__hdr() gives the picture as base64 of 32 bit floats (rgb), see test/road_grab.mjs */
import { initGpu, shader } from '../src/core/gpu';
import { Loader } from '../src/core/loader';
import { bodyMatrix, mat4, type Vec3 } from '../src/core/math';
import { Ground } from '../src/render/ground';
import { entry, layoutOf } from '../src/render/layouts';
import { Probes, RoadPlane } from '../src/render/probes';
import { Props } from '../src/render/props';
import { Renderer, type FrameInput } from '../src/render/renderer';
import { SHARED_GROUND } from '../src/render/shared';
import { Sun } from '../src/render/sun';
import { Track } from '../src/world/track';
import { newWeather, weatherAt } from '../src/game/stage';

const q = new URLSearchParams(location.search), q0 = q, num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, W = num('w', 1920), H = num('h', 1080), N = num('n', 32), DEG = Math.PI / 180;
declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any; __hdr?: () => string } }

/** Fragment functions that show one property of the ground instead of its light. */
const SHOWS: Record<string, string> = { albedo: 'g.s.albedo * (1 - g.sheet)', normal: 'mix(g.s.normal, g.sheetNormal, g.sheet)', rough: 'vec3f(g.s.rough)', sheet: 'vec3f(g.sheet, g.s.coat, g.s.coatRough)', ao: 'vec3f(g.s.ao)', film: 'mix(g.s.coatNormal, g.sheetNormal, g.sheet)' };
const show = q.get('show'), CODE = show ? ['road:RoadIn', 'land:LandIn', 'water:WaterIn'].map(x => { const [k, t] = x.split(':'), what = q.has('no' + k) ? 'vec3f(0)' : SHOWS[show] ?? show; return `\n@fragment fn ${k}_show(i: ${t}) -> @location(0) vec4f { let g = ${k}_ground(i); return vec4f(${what}, 1); }`; }).join('') : '';
const SUM = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>; @group(0) @binding(1) var<storage, read_write> sum: array<vec4f>; @group(0) @binding(2) var<uniform> P: vec4f;
@compute @workgroup_size(8, 8) fn add(@builtin(global_invocation_id) id: vec3u) { let s = textureDimensions(src); if (id.x < s.x && id.y < s.y) { sum[id.y * s.x + id.x] += vec4f(textureLoad(src, id.xy, 0).rgb, 1); } }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2 - 1, 1 - f32(i & 2u) * 2, 0, 1); }
@group(0) @binding(3) var<storage, read> done: array<vec4f>;
@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f { let c = done[u32(p.y) * u32(P.y) + u32(p.x)]; if (P.z > 0) { return c; } let x = c.rgb / c.w * P.x; let y = clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), vec3f(0), vec3f(1)); return vec4f(select(1.055 * pow(y, vec3f(1 / 2.4)) - .055, y * 12.92, y <= vec3f(.0031308)), 1); }`;

/** Shared exponent numbers of the sky picture to floats. */
const e9 = (u: number) => { const k = 2 ** ((u >>> 27) - 24); return [(u & 511) * k, ((u >>> 9) & 511) * k, ((u >>> 18) & 511) * k]; };
const to9 = (c: number[]) => { const m = Math.max(...c, 1e-9), e = Math.max(-15, Math.floor(Math.log2(m))) + 1, k = 2 ** (e - 9), v = c.map(x => Math.min(511, Math.round(x / k))); return ((e + 15) << 27 | v[2] << 18 | v[1] << 9 | v[0]) >>> 0; };

/** Light of the open sky instead of that of the forest: same textures, other contents. */
async function openSky(R: Renderer, loader: Loader) {
  const sky = await loader.pack('sky/sky.pack'), [h, w] = sky.shape('rgb9e5'), px = await sky.get('rgb9e5') as Uint32Array, six = Array.from({ length: 6 }, () => [0, 0, 0]), axis = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = (y + .5) / h * Math.PI, a = (.5 - (x + .5) / w) * 2 * Math.PI, n = [Math.cos(a) * Math.sin(t), Math.sin(a) * Math.sin(t), Math.cos(t)], o = Math.sin(t) * Math.PI / h * 2 * Math.PI / w / Math.PI, c = n[2] > 0 ? e9(px[y * w + x]) : null; for (let k = 0; k < 6; k++) { const z = n[0] * axis[k][0] + n[1] * axis[k][1] + n[2] * axis[k][2]; if (z > 0) for (let i = 0; i < 3; i++) six[k][i] += (c ? c[i] : [.030, .032, .026][i]) * z * o; } }
  const d = R.gpu.device, a = R.ambient, tex = (format: GPUTextureFormat, size: number[], dimension: GPUTextureDimension, data: Uint32Array | Uint8Array, bytes: number) => { const t = d.createTexture({ size, format, dimension, usage: 6 }); d.queue.writeTexture({ texture: t }, data as any, { bytesPerRow: size[0] * bytes, rowsPerImage: size[1] }, size); return t; };
  const D = a.volume.depthOrArrayLayers, V = new Uint32Array(D); for (let z = 0; z < D; z++) V[z] = to9(six[Math.floor(z * 6 / D)]); const up = a.numbers.slice(28, 31);
  a.volume = tex('rgb9e5ufloat', [1, 1, D], '3d', V, 4); a.open = tex('r8unorm', [1, 1], '2d', new Uint8Array([255]), 1); a.ground = tex('rgba8unorm', [1, 1], '2d', new Uint8Array([255, 255, 255, 255]), 4); R.bindFrame(); console.log('open sky, up:', six[4].map(x => x.toFixed(4)).join(' '), 'in the light data:', Array.from(up).map(x => x.toFixed(4)).join(' '));
}

/** Shader text of a folder below test/, with pieces replaced. */
async function textOf(folder: string, swap: string) {
  let t = (await Promise.all(['/src/rain/rings', '/src/render/wgsl/outside_tracks', ...['road_common', 'road', 'land', 'water'].map(f => folder === 'src' ? `/src/render/wgsl/${f}` : `/test/${folder}/${f}`)].map(async f => (await fetch(f + '.wgsl?t=' + Date.now(), { cache: 'no-store' })).text()))).join('\n');
  for (const r of swap.split('||').filter(Boolean)) { const [a, b] = r.split('=>'); if (!t.includes(a)) throw new Error('swap: not found: ' + a); t = t.split(a).join(b); } return t;
}

async function start() {
  const canvas = document.getElementById('v') as HTMLCanvasElement; canvas.width = W; canvas.height = H; canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const gpu = await initGpu(r => { window.__fail = 'device lost: ' + r; }), d = gpu.device, ctx = canvas.getContext('webgpu')!; ctx.configure({ device: d, format: gpu.canvasFormat, alphaMode: 'opaque' });
  const loader = new Loader('/assets/'); await loader.init(); if (q.has('land')) { const pack = loader.pack.bind(loader); loader.pack = ((p: string) => pack(p === 'stage/land.pack' ? '../test/' + q.get('land') : p)) as typeof loader.pack; } const R = new Renderer(gpu), track = await Track.load('/assets/stage/'); await R.load(loader); const full = num('full', 0) > 0, wip = q.get('wip'), text = wip ? await textOf(wip, q.get('swap') ?? '') : undefined, ground: Ground = new (q.has('next') ? (await import('./road_ground_next')).Ground as unknown as typeof Ground : Ground)(R, { constants: { REF: num('ref', 0) }, text, code: CODE, entry: show ? '_show' : undefined }); await ground.load(loader);
  if (!full) { await openSky(R, loader); R.parts.length = 0; } for (let k = R.parts.length; k--;) if (/car/.test(R.parts[k].name)) { const p = R.parts[k], draw = p.draw.bind(p); if (num('car', 0)) { p.draw = (x, v) => { if (v.target !== 'main') draw(x, v); }; p.late = undefined; } else R.parts.splice(k, 1); } R.parts.unshift(ground); if (full) { await new Props(R).load(loader); if (num('shadows', 1)) await new Sun(R).load(loader); } const P = new Probes(R); await P.load(loader); P.options.mirrorScale = num('mirror', .5); const plane = new RoadPlane(track); (window as any).__R = R; (window as any).__G = ground;
  for (const k of ['road', 'land', 'water'] as const) if (q.has('no' + k)) ground.show[k] = false;
  const hero = track.runMeta!.shots.hero, keys = hero.sun!.keys, az = hero.sun!.azimuth * DEG, el = hero.sun!.elevation * DEG, frame = num('frame', 150), r = track.runAt(hero.t0 + (frame - 1) / 30), car = bodyMatrix(mat4.create(), r.x, r.y, r.z, r.yaw, r.pitch, r.roll); let camera: number[] = Array.from(track.filmCamera('hero', frame)), tanX = Math.tan(33 * DEG), sd: [number, number] = [r.s, r.d];
  if (q.has('cam')) { const c = q.get('cam')!.split(':').map(Number); camera = [c[0], c[1], c[2], 0, c[3], c[4], c[5], 0, c[6], c[7], c[8], 0, c[9], c[10], c[11], 1]; tanX = Math.tan(c[12] * DEG / 2); const g = track.project(c[9], c[10]); sd = [g.s, g.d]; }
  if (q.has('view')) { const [s, o, h, yaw, pitch, fov] = q.get('view')!.split(':').map(Number), e = track.toWorld(s, o), a = track.sample(s).heading + yaw * DEG; tanX = Math.tan(fov * DEG / 2); sd = [s, o]; camera = Array.from(mat4.lookAlong(mat4.create(), [e.x, e.y, e.z + h], [Math.sin(a), Math.cos(a), Math.tan(pitch * DEG)], [0, 0, 1])); }
  let k = 0; for (let i = 0; i + 1 < keys.length; i++) if (frame >= keys[i].frame) k = keys[i].k + (keys[i + 1].k - keys[i].k) * Math.min(1, (frame - keys[i].frame) / (keys[i + 1].frame - keys[i].frame));
  const late: Partial<FrameInput> = {}; if (num('weather', 0)) { const w = newWeather(); weatherAt(sd[0], w); const c = Math.cos(w.sunElevation), second = w.sunAzimuth < -1; Object.assign(late, { sun: w.sun, rain: w.rain, fog: w.fog, sky: w.sky, sunDir: [Math.sin(w.sunAzimuth) * c, Math.cos(w.sunAzimuth) * c, Math.sin(w.sunElevation)], sunColor: second ? [3.6, 3.6 * .67, 3.6 * .37] : [3.4, 3.4 * .72, 3.4 * .44], haze: second ? .45 : .8 }); }
  const input = (n: number): FrameInput => ({ time: num('time', 5), dt: 1 / 60, camera, tanX, tanY: tanX * H / W, sun: num('sun', full ? k : 0), sunDir: [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)] as Vec3, sunColor: [3.4, 3.4 * .72, 3.4 * .44], sky: 1, fog: num('fog', full ? 1 : 0), rain: num('rain', 0), wind: [1, .5, 0], ...late, car, speed: 0, sd, road: plane.at(sd[0], sd[1], n ? 1 / 60 : 0), cockpit: false, shutter: 0, lodScale: num('lod', 1) });
  R.resize({ width: W, height: H, scale: 1 }); const l = layoutOf(gpu, 'sum', [{ ...entry.tex(0), visibility: 4 }, { ...entry.rw(1), visibility: 4 }]), m = shader(d, SUM, 'sum'), size = W * H * 16, sum = d.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }), uni = d.createBuffer({ size: 16, usage: 72 }), add = d.createComputePipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [l] }), compute: { module: m, entryPoint: 'add' } });
  const l2 = layoutOf(gpu, 'show', [{ ...entry.uni(2), visibility: 2 }, { ...entry.sto(3), visibility: 2 }]), pipe = d.createRenderPipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [l2] }), vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format: gpu.canvasFormat }] } }); d.queue.writeBuffer(uni, 0, new Float32Array([2 ** num('ev', show ? 0 : 1), W, 0, 0]));
  const g = d.createBindGroup({ layout: l, entries: [{ binding: 0, resource: (num('fog', full ? 1 : 0) > 0 && !num('raw', show ? 1 : 0) ? R.t.fogged : R.t.color).createView() }, { binding: 1, resource: { buffer: sum } }] }), g2 = d.createBindGroup({ layout: l2, entries: [{ binding: 2, resource: { buffer: uni } }, { binding: 3, resource: { buffer: sum } }] });
  const warm = 14, tileTex = d.createTexture({ size: [W, H], format: gpu.canvasFormat, usage: 17 }), tile = tileTex.createView();
  let strip: Float32Array | undefined, flicker: Record<string, number> | undefined;
  if (q.has('drive')) {
    const [s0, o, h, yaw, pitch] = q.get('view')!.split(':').map(Number), speed = num('drive', 25), rows = Math.ceil(W * 4 / 256) * 256, many = 44, [cx, cy] = (q.get('crop') ?? '480:540').split(':').map(Number), pics: Uint8Array[] = [];
    for (let n = 0; n < many; n++) {
      const s = s0 + speed * n / 60, e = track.toWorld(s, o), a = track.sample(s).heading + yaw * DEG; sd = [s, o]; camera = Array.from(mat4.lookAlong(mat4.create(), [e.x, e.y, e.z + h], [Math.sin(a), Math.cos(a), Math.tan(pitch * DEG)], [0, 0, 1]));
      R.render({ ...input(n), time: 5 + n / 60, speed }, tile);
      if (n >= many - 6) { const b = d.createBuffer({ size: rows * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), x = d.createCommandEncoder(); x.copyTextureToBuffer({ texture: tileTex }, { buffer: b, bytesPerRow: rows }, [W, H]); d.queue.submit([x.finish()]); await b.mapAsync(GPUMapMode.READ); pics.push(new Uint8Array(b.getMappedRange()).slice()); b.destroy(); } else await d.queue.onSubmittedWorkDone();
    }
    const bgra = gpu.canvasFormat.startsWith('bgra'), at = (k: number, x: number, y: number, c: number) => pics[k][y * rows + x * 4 + (bgra ? 2 - c : c)]; strip = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = (y >= H / 2 ? 2 : 0) + (x >= W / 2 ? 1 : 0) + 1, u = Math.min(W - 1, x % (W / 2) + cx), v = Math.min(H - 1, y % (H / 2) + cy); for (let c = 0; c < 3; c++) strip[(y * W + x) * 3 + c] = at(k, u, v, c) / 255; }
    // a sparkle = a pixel far brighter than its surroundings now, with nothing bright near its place in the picture before and after
    let hot = 0, all = 0; const near = (k: number, x: number, y: number, r: number) => { let m = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) m = Math.max(m, at(k, x + i, y + j, 1)); return m; }; for (let k = 1; k < 5; k++) for (let y = Math.floor(H * .55); y < H - 12; y += 2) for (let x = 200; x < W - 200; x += 2) { const v = at(k, x, y, 1); all++; if (v < 60) continue; let m = 0; for (const [i, j] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-3, -3], [3, 3], [-3, 3], [3, -3]]) m += at(k, x + i, y + j, 1) / 8; if (v > m * 1.5 + 20 && near(k - 1, x, y, 8) < v * .8 && near(k + 1, x, y, 8) < v * .8) hot++; }
    flicker = { sparkles: hot, of: all, perMillion: +(hot / all * 1e6).toFixed(1) };
  }
  if (!strip) for (let n = 0; n < warm + N; n++) { R.render(input(n), tile); if (n >= warm) { const enc = d.createCommandEncoder(), c = enc.beginComputePass(); c.setPipeline(add); c.setBindGroup(0, g); c.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8)); c.end(); d.queue.submit([enc.finish()]); } if (n % 8 === 7) await d.queue.onSubmittedWorkDone(); }
  let bench: Record<string, number> | undefined, table: Record<string, Record<string, number>> | undefined; const many = num('bench', 0);
  if (many > 0 && num('many', 0)) {
    // several versions of the shaders in one page, one picture of each in turns: the work of other programs hits all alike
    const list = await (await fetch(`/test/${q0.get('variants') ?? 'road_variants'}.json?t=` + Date.now(), { cache: 'no-store' })).json() as { name: string; wip?: string; swap?: string; until?: number[] }[], G = ground as any, S = ground.show, ms = R.timer.ms, own = G.roadMeta.lods.map((l: any) => l.until);
    const all = []; for (const v of list) { const module = shader(d, SHARED_GROUND + '\n' + await textOf(v.wip ?? wip ?? 'src', v.swap ?? ''), v.name); const info = await module.getCompilationInfo(), bad = info.messages.find(m => m.type === 'error'); if (bad) throw new Error(`${v.name}: ${bad.lineNum}: ${bad.message}`); all.push({ ...v, module, pipes: new Map(), got: { all: [] as number[], noroad: [] as number[], mirror: [] as number[] } }); }
    const none: number[] = [], one = async (road: boolean, land: boolean) => { S.road = road; S.land = S.water = land; for (let z = 0; z < 2; z++) { for (const j in ms) delete ms[j]; R.render(input(1), tile); await d.queue.onSubmittedWorkDone(); } for (let w = 0; w < 40 && ms.main === undefined; w++) await new Promise(f => setTimeout(f, 1)); return ms; };
    for (let q = -1; q < many; q++) { const n = (await one(false, false)).main ?? 0; if (q >= 0) none.push(n); for (const v of all) { G.module = v.module; G.pipes = v.pipes; G.roadMeta.lods.forEach((l: any, i: number) => { l.until = v.until?.[i] ?? own[i]; }); const a = { ...await one(true, true) }, b = (await one(false, true)).main; if (q >= 0) { v.got.all.push(a.main ?? 0); v.got.mirror.push(a.mirror ?? 0); v.got.noroad.push(b ?? 0); } } }
    const low = (l: number[]) => { const k = [...l].sort((x, y) => x - y); return k[Math.floor(k.length * .25)]; }; table = Object.fromEntries(all.map(v => [v.name, { road: +(low(v.got.all) - low(v.got.noroad)).toFixed(2), land: +(low(v.got.noroad) - low(none)).toFixed(2), mirror: +low(v.got.mirror).toFixed(2), main: +low(v.got.all).toFixed(2) }])); S.road = S.land = S.water = true;
    // and how far their pictures are from that of the first version: cells of 12 pixels below the middle, in stops, and the fine grain
    const pics = num('pics', 0); let first: Float32Array | undefined; const sheet = q.has('crop') ? new Float32Array(W * H * 3) : undefined; if (pics > 0) for (const v of all) {
      G.module = v.module; G.pipes = v.pipes; const z = d.createCommandEncoder(); z.clearBuffer(sum); d.queue.submit([z.finish()]);
      for (let n = 0; n < pics; n++) { R.render(input(n + 1), tile); const e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(add); c.setBindGroup(0, g); c.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8)); c.end(); d.queue.submit([e.finish()]); await d.queue.onSubmittedWorkDone(); }
      const b = d.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = d.createCommandEncoder(); e.copyBufferToBuffer(sum, 0, b, 0, size); d.queue.submit([e.finish()]); await b.mapAsync(GPUMapMode.READ); const all4 = new Float32Array(b.getMappedRange()), px = new Float32Array(W * H); for (let i = 0; i < W * H; i++) px[i] = all4[i * 4 + 1] / all4[i * 4 + 3]; const nth = all.indexOf(v); if (sheet && nth < 4) { const [cx, cy] = q0.get('crop')!.split(':').map(Number), hw = W / 2, hh = H / 2; for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) for (let c = 0; c < 3; c++) { const f = (Math.min(H - 1, y + cy) * W + Math.min(W - 1, x + cx)) * 4; sheet[((y + (nth >> 1) * hh) * W + x + (nth & 1) * hw) * 3 + c] = all4[f + c] / all4[f + 3]; } } b.unmap(); b.destroy(); first ??= px;
      const top = Math.floor(H * .37), K = 12, logs: number[] = []; let ga = 0, gb = 0, ma = 0, mb = 0; for (let y = top; y + K < H; y += K) for (let x = 0; x + K < W; x += K) { let a = 0, c = 0; for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const o = (y + j) * W + x + i; a += first[o]; c += px[o]; ga += Math.abs(first[o] - first[o + W + 1]); gb += Math.abs(px[o] - px[o + W + 1]); } ma += a; mb += c; logs.push(Math.log2(Math.max(c, 1e-3) / Math.max(a, 1e-3))); }
      logs.sort((x, y) => x - y); const t = table[v.name]; t.mean = +(mb / ma).toFixed(3); t.rms = +Math.sqrt(logs.reduce((x, y) => x + y * y, 0) / logs.length).toFixed(3); t.low = +logs[Math.floor(logs.length * .01)].toFixed(2); t.high = +logs[Math.floor(logs.length * .99)].toFixed(2); t.grain = +(gb / ga).toFixed(3);
    }
    if (sheet) { const v = new Float32Array(W * H * 4); for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) v[i * 4 + c] = sheet[i * 3 + c]; v[i * 4 + 3] = 1; } d.queue.writeBuffer(sum, 0, v); }
  } else
  if (many > 0) {
    // times of the graphics card for the passes that show the ground: lower quarter of many single pictures, with and without road, land, water in turns, so that the work of other programs hits all alike
    const S = ground.show, sets: [string, boolean, boolean, boolean][] = [['all', true, true, true], ['none', false, false, false], ['noroad', false, true, true]], got: Record<string, number[]> = {}, ms = R.timer.ms;
    for (let q = 0; q < many; q++) for (const [k, a, b, c] of sets) {
      S.road = a; S.land = b; S.water = c; for (let z = 0; z < 3; z++) { for (const j in ms) delete ms[j]; R.render(input(1), tile); await d.queue.onSubmittedWorkDone(); } for (let w = 0; w < 40 && ms.main === undefined; w++) await new Promise(f => setTimeout(f, 1));
      for (const j of ['main', 'mirror', 'cube']) (got[k + ' ' + j] ??= []).push(ms[j] ?? 0);
    }
    const low = (k: string) => { const l = got[k].sort((x, y) => x - y); return l[Math.floor(l.length * .25)]; }, x = (a: string, b: string, j: string) => +(low(a + ' ' + j) - low(b + ' ' + j)).toFixed(2); S.road = S.land = S.water = true;
    bench = { road: x('all', 'noroad', 'main'), land: x('noroad', 'none', 'main'), mirror: x('all', 'none', 'mirror'), cube: x('all', 'none', 'cube'), main: +low('all main').toFixed(2) };
  }
  if (strip) { const v = new Float32Array(W * H * 4); for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) v[i * 4 + c] = strip[i * 3 + c]; v[i * 4 + 3] = 1; } d.queue.writeBuffer(sum, 0, v); d.queue.writeBuffer(uni, 8, new Float32Array([1])); }
  { const enc = d.createCommandEncoder(), p = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(pipe); p.setBindGroup(0, g2); p.draw(3); p.end(); d.queue.submit([enc.finish()]); }
  const back = d.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), enc = d.createCommandEncoder(); enc.copyBufferToBuffer(sum, 0, back, 0, size); d.queue.submit([enc.finish()]); await back.mapAsync(GPUMapMode.READ); const src = new Float32Array(back.getMappedRange()), out = new Float32Array(W * H * 3); for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = src[i * 4 + c] / src[i * 4 + 3];
  window.__hdr = () => { const b = new Uint8Array(out.buffer); let s = ''; for (let i = 0; i < b.length; i += 32766) s += String.fromCharCode(...b.subarray(i, i + 32766)); return btoa(s); };
  window.__stats = { bench, many: table, flicker, ms: Object.fromEntries(Object.entries(R.timer.ms).map(([a, b]) => [a, +b.toFixed(2)])), triangles: ground.triangles, camera: camera.slice(12, 15).map(x => +x.toFixed(3)) }; await new Promise(f => requestAnimationFrame(() => requestAnimationFrame(f))); window.__ready = true;
}
start().catch(e => { console.error(e); window.__fail = e.stack || String(e); });
