/** The car in the picture. From the driver's seat it is a layer of its own over the finished world: bonnet, then the wet glass, then cabin and driver. From outside it stands in the world like everything else. */
import { bufferOf, shader, target } from '../core/gpu';
import { halton, mat4, transformPoint, type Mat4 } from '../core/math';
import type { Loader } from '../core/loader';
import { DriverBody } from './body';
import { Hurt } from './hurt';
import { Car, SETS, type CarView, type DrawKind } from './car';
import { MotionBlur } from './motion_blur';
import { DEPTH, HDR, MOVE, VIEW_BYTES, depthState, entry, layoutOf } from './layouts';
import type { FrameInput, WorldPart, WorldView } from './parts';
import { SHARED } from './shared';
import type { Renderer } from './renderer';
import { ViewData } from './view';
import type { Windscreen } from './windscreen';
import hullCode from './wgsl/hull.wgsl?raw';
import taaCode from './wgsl/cabin_taa.wgsl?raw';

/** Rows of the picture (0 = top) in which bonnet, lamps and mirrors can be seen from the seat. */
const BONNET = [0, .72];
import { mobileRender, mobileShadowSide } from '../core/texture-budget';
const SHADOW = mobileShadowSide, MASK_W = 480, MASK_H = 270, SOLID: DrawKind[] = ['opaque', 'mirror', 'lamp', 'emissive', 'led', 'screen', 'cutout', 'visor'];
/** how far the pedals go (rad), so that they stay under the soles */ const PEDAL = { gas: .21, brake: .17, clutch: .24 };
const sub = (t: GPUTexture, m = 0) => t.createView({ baseMipLevel: m, mipLevelCount: 1 });

export class CarLayer {
  readonly car: Car; private uniform: GPUBuffer; private data = new Float32Array(68); private ints = new Uint32Array(this.data.buffer); readonly shadow: GPUTexture; private lobes: GPUBuffer; private cube: GPUTexture; private pano: GPUTexture; private screen: GPUTexture; private spare: GPUTexture; private noShadow: GPUTexture;
  private view: WorldView; private group!: GPUBindGroup; private groupBack!: GPUBindGroup; private groupShadow!: GPUBindGroup; private stale = true; private W = 0; private H = 0; private scene!: GPUTexture; private behind!: GPUTexture; private depth!: GPUTexture; private hist!: [GPUTexture, GPUTexture]; private histOut!: [GPUTexture, GPUTexture]; /** how far each point of the cabin has moved in the picture since the last frame (uv) */ move!: GPUTexture; private blur: MotionBlur; private sharp!: GPUTexture;
  private taaLayout: GPUBindGroupLayout; private taaPipe: GPURenderPipeline; private taaBuf: GPUBuffer; private taaGroups: (GPUBindGroup | null)[] = [null, null, null, null]; private steerWas = 0; private prevCar = mat4.create(); private prevCam = [0, 0, 0]; private prevProj = mat4.create(); private fresh = true; /** the driver at work */ body: DriverBody | null = null; private armWas = 0; private gripWas = [0, 0, 0, 0]; /** the rim of the steering wheel under the right hand has its shadow baked in: a second piece takes its place while the hand is away */ private rim = ['hands_rim_free'];
  private hullVb: GPUBuffer | null = null; private hullIb!: GPUBuffer; private hullCount = 0; private hullPipe!: GPURenderPipeline; private maskPipe!: GPURenderPipeline; private growPipe!: GPURenderPipeline; private downPipe!: GPURenderPipeline; private maskLayout: GPUBindGroupLayout; private mask: GPUTexture; private maskRaw: GPUTexture; private maskGroups: GPUBindGroup[] = [];
  /** camera in car space, set in prepare() */ readonly eye = [0, 0, 0]; /** the hull is made for looking forward: turned further away than this (rad, to the right) it would hang in the side windows */ private hullFits = false; /** where the view goes, rad to the right of the car's nose */ yaw = 0; private static readonly AHEAD = [-.46, -.03]; /** the player looks around, or through a very wide lens: then the parts are drawn too that the camera of the film never sees (`_rest`), else the cabin would have holes there */ private around = false; private static readonly FILM = { yaw: -.244, up: -.153, side: .33, down: .12, above: .2, open: .45 }; /** wet windscreen and wiper, when they are loaded */ wet: Windscreen | null = null; private cubeView: GPUTextureView; private behindView!: GPUTextureView; private worldView: { t: GPUTexture; v: GPUTextureView } | null = null;
  readonly options = { hull: true, screenGain: 1.3, shadowLod: 0 };

  constructor(private R: Renderer) {
    const gpu = R.gpu, d = gpu.device, { tex, uni, sto } = entry, U = GPUBufferUsage; this.car = new Car(gpu, R.frameLayout, SHARED); this.uniform = d.createBuffer({ size: this.data.byteLength, usage: U.UNIFORM | U.COPY_DST, label: 'car' }); this.shadow = target(d, { w: SHADOW, h: SHADOW, format: DEPTH, label: 'car shadow' }); this.noShadow = target(d, { w: 4, h: 4, format: DEPTH, label: 'no shadow' });
    this.cube = target(d, { w: 1, h: 1, layers: 6, format: HDR }); this.cubeView = this.cube.createView({ dimension: 'cube' }); this.pano = target(d, { w: 1, h: 1, format: HDR }); this.spare = target(d, { w: 1, h: 1, format: HDR }); this.screen = target(d, { w: 1024, h: 518, mips: 6, format: 'rgba8unorm-srgb', usage: 4 | 2 | 16, label: 'display' });
    const f = new Float32Array(96 * 4); for (let i = 0; i < 24; i++) { const az = (i % 8) * Math.PI / 4, el = [-.436, .14, .785][i >> 3], v = [.05, .3, .5][i >> 3]; f.set([v, v, v, v], i * 4); f.set([v, v, v, v], (72 + i) * 4); f.set([Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el), 0], (24 + i) * 4); } this.lobes = bufferOf(d, f, U.STORAGE, 'lobes stand-in');
    this.view = R.addView({ name: 'cabin', target: 'main', scatter: null });
    this.blur = new MotionBlur(R, 'cabin'); this.taaLayout = layoutOf(gpu, 'cabin taa', [tex(0, 'float', '2d', 2), tex(1, 'depth', '2d', 2), tex(2, 'float', '2d', 2), uni(3, false, 2), tex(4, 'float', '2d', 2)]); this.taaBuf = d.createBuffer({ size: 16, usage: 72 }); const m = shader(d, SHARED + taaCode + "\n@vertex fn fs_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }", 'cabin taa');
    this.taaPipe = d.createRenderPipeline({ label: 'cabin taa', layout: d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, this.taaLayout] }), vertex: { module: m, entryPoint: 'fs_vertex' }, fragment: { module: m, entryPoint: 'cabin_taa', targets: [{ format: HDR }] } });
    this.maskLayout = layoutOf(gpu, 'mask', [tex(0, 'float', '2d', 2)]); this.maskRaw = target(d, { w: MASK_W, h: MASK_H, format: 'r8unorm' }); this.mask = target(d, { w: MASK_W, h: MASK_H, mips: 8, format: 'r8unorm', label: 'windows' });
  }

  async load(loader: Loader) {
    const R = this.R, d = R.gpu.device; await Promise.all(SETS.map(n => this.car.load(loader, R.textures, n).catch(e => console.warn('car part missing:', n, String(e))))); const skeleton = this.car.sets.get('driver')?.meta.body; if (skeleton) this.body = new DriverBody(skeleton); const cabin = await loader.pack(`${this.car.folder}/cabin.pack`).catch(() => null);
    if (cabin?.has('occ_vb')) {
      const ib = await cabin.get<Uint16Array | Uint32Array>('occ_ib'), h = shader(d, SHARED + hullCode, 'hull'); this.hullVb = bufferOf(d, await cabin.bytes('occ_vb'), GPUBufferUsage.VERTEX, 'hull'); this.hullIb = bufferOf(d, new Uint32Array(ib), GPUBufferUsage.INDEX, 'hull'); this.hullCount = ib.length;
      const buffers: GPUVertexBufferLayout[] = [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }], l0 = d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout] }), l1 = d.createPipelineLayout({ bindGroupLayouts: [R.frameLayout, this.maskLayout] });
      this.hullPipe = d.createRenderPipeline({ label: 'hull', layout: l0, vertex: { module: h, entryPoint: 'hull', buffers }, fragment: { module: h, entryPoint: 'hull_nothing', targets: [{ format: HDR, writeMask: 0 }] }, primitive: { cullMode: 'none' }, depthStencil: depthState() });
      this.maskPipe = d.createRenderPipeline({ label: 'mask', layout: l0, vertex: { module: h, entryPoint: 'hull', buffers }, fragment: { module: h, entryPoint: 'hull_mask', targets: [{ format: 'r8unorm' }] }, primitive: { cullMode: 'none' } });
      const fs = (entryPoint: string) => d.createRenderPipeline({ label: entryPoint, layout: l1, vertex: { module: h, entryPoint: 'fs_vertex' }, fragment: { module: h, entryPoint, targets: [{ format: 'r8unorm' }] } }); this.growPipe = fs('mask_grow'); this.downPipe = fs('mask_down');
      const g = (v: GPUTextureView) => d.createBindGroup({ layout: this.maskLayout, entries: [{ binding: 0, resource: v }] }); this.maskGroups = [g(this.maskRaw.createView())]; for (let i = 0; i + 1 < this.mask.mipLevelCount; i++) this.maskGroups.push(g(sub(this.mask, i)));
    }
    this.stale = true;
  }

  /** What is needed to show the car damaged. Comes after everything else; without it the car stays whole. */
  async loadDamage(loader: Loader) { const h = new Hurt(this.R.gpu, this.car, this.R.frameLayout, this.car.code); await h.load(loader, this.R.textures); this.car.hurt = h; }
  /** Light from outside: cube around the car, its 24 lobes, the cabin in its present light. */
  setLight(cube: GPUTexture, lobes: GPUBuffer, pano: GPUTexture) { this.cube = cube; this.cubeView = cube.createView({ dimension: 'cube' }); this.lobes = lobes; this.pano = pano; this.stale = true; }
  /** New picture for the display on the steering wheel. */
  setScreen(canvas: HTMLCanvasElement | OffscreenCanvas) {
    const R = this.R, t = this.screen; R.gpu.queue.copyExternalImageToTexture({ source: canvas }, { texture: t }, [Math.min(canvas.width, t.width), Math.min(canvas.height, t.height)]); const enc = R.gpu.device.createCommandEncoder({ label: 'display' });
    for (let m = 1; m < t.mipLevelCount; m++) { const p = enc.beginRenderPass({ colorAttachments: [{ view: sub(t, m), loadOp: 'clear', storeOp: 'store' }] }); p.setPipeline(R.halfPipe); p.setBindGroup(0, R.group, [0]); p.setBindGroup(1, R.pictureGroup(sub(t, m - 1))); p.draw(3); p.end(); } R.gpu.queue.submit([enc.finish()]);
  }

  resize(W: number, H: number) {
    if (W === this.W && H === this.H) return; const d = this.R.gpu.device; for (const t of [this.scene, this.behind, this.depth, this.move, this.sharp, ...(this.hist ?? []), ...(this.histOut ?? [])]) t?.destroy(); this.W = W; this.H = H; const T = (label: string, mips = 1, format: GPUTextureFormat = HDR, copy = 0) => target(d, { w: W, h: H, format, mips, label, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | copy });
    this.scene = T('cabin'); this.behind = T('behind the glass', 6, HDR, GPUTextureUsage.COPY_DST); this.behindView = sub(this.behind); this.depth = T('cabin depth', 1, DEPTH); this.move = T('cabin movement', 1, MOVE); this.sharp = T('blurred cabin'); this.hist = [T('cabin history 0'), T('cabin history 1')]; this.histOut = [T('bonnet history 0', 1, HDR, GPUTextureUsage.COPY_SRC), T('bonnet history 1', 1, HDR, GPUTextureUsage.COPY_SRC)]; this.taaGroups = [null, null, null, null]; this.stale = true; this.fresh = true;
  }

  /** Pose of all moving parts and the uniforms. After R.main has been set for this frame. */
  prepare(i: FrameInput) {
    const R = this.R, c = this.car, s = i.state, q = R.gpu.queue, rad = Math.PI / 180;
    // The exterior still needs the animated driver, but not the full-screen
    // cockpit history and behind-glass surfaces. Keep six valid mip levels.
    if (mobileRender() && !i.cockpit) this.resize(32, 32);
    else this.resize(R.opt.width, R.opt.height);
    if (s) {
      const turn = -s.steerWheel * rad; for (const n of ['hands', 'rim', 'screen_spin', 'paddle_l', 'paddle_r']) c.pose(n, 0, 0, turn);
      // gear lever, handbrake and pedals move only with the hand and the feet of the driver
      const b = this.body, h = b?.head ?? [0, 0, 0]; b?.step(s); c.pose('head', s.headPitch, s.headRoll, -s.headYaw, h[0], h[1], h[2]); c.pose('shifter', b ? b.lever : s.shifter); c.pose('handbrake', b ? b.handbrake : s.handbrake * .35); if (b) for (const k of ['gas', 'brake', 'clutch'] as const) c.pose('pedal_' + k, -PEDAL[k] * b.pedals[k]);
      (['fl', 'fr', 'rl', 'rr'] as const).forEach((n, k) => { const w = s.wheels[k], up = Math.min(w.heave, .1), e = i.damage?.state.bent[k], bad = e && c.hurt && e.t <= i.damage!.t ? e : null; c.pose('hub_' + n, 0, bad ? (k & 1 ? 1 : -1) * bad.camber : 0, -w.steer + (bad?.toe ?? 0), 0, bad?.back ?? 0, up); c.pose('wheel_' + n, -w.spin); c.pose('arm_' + n, 0, (k & 1 ? -1 : 1) * Math.asin(Math.max(-.4, Math.min(.4, up / .37)))); c.pose('flap_' + n, -Math.min(.55, (i.speed / 30) ** 2 * .42) - Math.sin(i.time * (31 + k * 3)) * .05 * Math.min(1, i.speed / 25)); });
    }
    if (this.body) { c.bones.set(this.body.bones); this.rim = [this.body.grip[0] + this.body.grip[1] + this.body.grip[2] > .5 ? 'hands_rim_held' : 'hands_rim_free']; } c.upload(); c.hurt?.prepare(i); const inv = mat4.invRigid(mat4.create(), i.car), eye = transformPoint(inv, [i.camera[12], i.camera[13], i.camera[14]]); this.eye[0] = eye[0]; this.eye[1] = eye[1]; this.eye[2] = eye[2];
    const z = i.camera, w = i.car, to = Math.atan2(-(z[8] * w[0] + z[9] * w[1] + z[10] * w[2]), -(z[8] * w[4] + z[9] * w[5] + z[10] * w[6])); this.yaw = to; this.hullFits = to > CarLayer.AHEAD[0] && to < CarLayer.AHEAD[1]; const F = CarLayer.FILM, up = Math.asin(Math.max(-1, Math.min(1, -(z[8] * w[8] + z[9] * w[9] + z[10] * w[10])))) - F.up; this.around = Math.abs(to - F.yaw) > F.side || up < -F.down || up > F.above || i.tanY > F.open;
    const l = [0, 1, 2].map(k => i.sunDir[0] * i.car[k * 4] + i.sunDir[1] * i.car[k * 4 + 1] + i.sunDir[2] * i.car[k * 4 + 2]), cam = mat4.lookAlong(mat4.create(), [l[0] * 6, .1 + l[1] * 6, .75 + l[2] * 6], [-l[0], -l[1], -l[2]], [0, 0, 1]), m = mat4.mul(mat4.create(), mat4.ortho(mat4.create(), -2.6, 2.6, -2.6, 2.6, 3, 9), mat4.invRigid(mat4.create(), cam));
    const f = this.data, angles = this.car.sets.get('driver')?.meta.morph?.angles, shape = (steer: number) => { let at = 0; if (angles) { const a = Math.min(Math.max(steer, angles[0]), angles[angles.length - 1]); while (at + 2 < angles.length && angles[at + 1] <= a) at++; at += (a - angles[at]) / (angles[at + 1] - angles[at]); } return at; }, at = shape(s?.steerWheel ?? 0), arm = shape(this.body?.sleeve ?? s?.steerWheel ?? 0), grip = this.body ? [...this.body.grip, 0] : [0, 0, 0, 0];
    f.set([...eye, i.cockpit ? .8 * (.34 + .95 * R.ambient.openAt(i.car[12] + i.car[4] * 6, i.car[13] + i.car[5] * 6)) : 0, ...l, i.sun, ...i.sunColor, at]); f.set(m, 12); const rpm = s?.rpm ?? 0; this.ints[28] = rpm > 5200 ? (1 << Math.min(10, Math.ceil((rpm - 5200) / 260))) - 1 : 0; f[29] = this.options.screenGain; f[30] = i.rain; f[31] = s && s.brake > .05 ? 1 : 0; f.set([0, .25, 1.05, 0, ...this.prevCam, .2], 32);
    if (i.cockpit) {
      const n = R.frame % 16 + 1, v = this.view.data; v.set(i.camera, { tanX: i.tanX, tanY: i.tanY, near: .04 }, this.W, this.H, halton(n, 2) - .5, halton(n, 3) - .5, 0, 1); R.writeView(this.view.slot);
      const pc = this.prevCar, back = mat4.create(), rot = mat4.copy(mat4.create(), pc); rot[12] = rot[13] = rot[14] = 0; mat4.mul(back, rot, mat4.translation(mat4.create(), -this.prevCam[0], -this.prevCam[1], -this.prevCam[2])); f.set(mat4.mul(back, this.prevProj, back), 40); q.writeBuffer(this.taaBuf, 0, new Float32Array([this.fresh || i.cut ? 1 : 0, 0, 0, 0])); this.fresh = false; mat4.copy(this.prevProj, v.still);
    } else this.fresh = true;
    f[56] = this.steerWas; f[57] = arm; f[58] = this.armWas; f.set(grip, 60); f.set(this.gripWas, 64); this.steerWas = at; this.armWas = arm; this.gripWas = grip; q.writeBuffer(this.uniform, 0, f);
    mat4.copy(this.prevCar, i.car); this.prevCam = [...eye]; if (this.stale) this.bind();
  }
  private bind() {
    const d = this.R.gpu.device, g = (label: string, shadow: GPUTexture, behind: GPUTexture) => d.createBindGroup({ label, layout: this.car.layout, entries: [{ binding: 0, resource: { buffer: this.car.nodeBuf } }, { binding: 1, resource: { buffer: this.lobes } }, { binding: 2, resource: this.cubeView }, { binding: 3, resource: this.pano.createView() }, { binding: 4, resource: shadow.createView() }, { binding: 5, resource: { buffer: this.uniform } }, { binding: 6, resource: this.screen.createView() }, { binding: 7, resource: behind.createView() }, { binding: 8, resource: this.spare.createView() }] });
    this.group = g('car', this.shadow, this.behind); this.groupBack = g('car, world behind', this.shadow, this.spare); this.groupShadow = g('car shadow', this.noShadow, this.spare); this.stale = false;
  }

  /** Shadow of the car on itself, before anything uses it. */
  encodeShadow(enc: GPUCommandEncoder, i: FrameInput) {
    if (i.sun <= 0 || !this.car.sets.size) return; const p = enc.beginRenderPass({ label: 'car shadow', colorAttachments: [], depthStencilAttachment: { view: this.shadow.createView(), depthLoadOp: 'clear', depthClearValue: 0, depthStoreOp: 'store' }, timestampWrites: this.R.timer.pass('car shadow') });
    this.car.draw(p, this.R.group, [this.view.slot * VIEW_BYTES], this.groupShadow, { sets: ['cabin', 'driver', 'wheel', 'exterior'], lod: this.options.shadowLod, hero: false, kinds: ['opaque', 'lamp', 'mirror'], without: this.rim }, [], { depthOnly: true }); this.car.hurt?.world(p, this.R.group, [this.view.slot * VIEW_BYTES], this.groupShadow, 1, [], { depthOnly: true }); p.end();
  }
  /** Which parts of the picture are window: for choosing the plants. */
  encodeMask(enc: GPUCommandEncoder, i: FrameInput) {
    const R = this.R, sv = R.main.scatter!; if (!this.hullVb || !i.cockpit || !this.options.hull || !this.hullFits) { if (sv.maskTexture) R.scatter.setMask(sv, null); return; } if (!sv.maskTexture) R.scatter.setMask(sv, this.mask);
    const off = [R.main.slot * VIEW_BYTES], p = enc.beginRenderPass({ label: 'windows', colorAttachments: [{ view: this.maskRaw.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [1, 1, 1, 1] }] }); p.setPipeline(this.maskPipe); p.setBindGroup(0, R.group, off); p.setVertexBuffer(0, this.hullVb); p.setIndexBuffer(this.hullIb, 'uint32'); p.drawIndexed(this.hullCount); p.end();
    for (let k = 0; k < this.maskGroups.length; k++) { const q = enc.beginRenderPass({ label: 'windows', colorAttachments: [{ view: sub(this.mask, k), loadOp: 'clear', storeOp: 'store' }] }); q.setPipeline(k ? this.downPipe : this.growPipe); q.setBindGroup(0, R.group, off); q.setBindGroup(1, this.maskGroups[k]); q.draw(3); q.end(); }
  }

  /** In the world: the hull when we sit inside, the whole car when we look at it. */
  part(): WorldPart {
    const draw = (pass: GPURenderPassEncoder, v: WorldView, sets: CarView['sets'], kinds: DrawKind[], lod: number) => this.car.draw(pass, this.R.group, [v.slot * VIEW_BYTES], this.groupBack, { sets, lod, hero: false, kinds, without: this.rim }, [HDR], { frontFace: v.frontFace });
    const seen = (v: WorldView) => !this.R.input!.cockpit && (v.target === 'main' || v.target === 'mirror') && this.car.sets.size > 0, INNER: CarView['sets'] = ['cabin', 'driver', 'wheel'];
    return { name: 'car', draw: (pass, v) => {
      const i = this.R.input!; if (v.target === 'main' || v.target === 'mirror') this.car.hurt?.world(pass, this.R.group, [v.slot * VIEW_BYTES], this.groupBack, v.target === 'mirror' ? 1 : 0, [HDR], { frontFace: v.frontFace });
      if (i.cockpit && v.target === 'main') { if (!this.hullVb || !this.options.hull || !this.hullFits) return; pass.setPipeline(this.hullPipe); pass.setVertexBuffer(0, this.hullVb); pass.setIndexBuffer(this.hullIb, 'uint32'); pass.drawIndexed(this.hullCount); return; }
      if (!seen(v)) return; const far = Math.hypot(i.camera[12] - i.car[12], i.camera[13] - i.car[13]) > 14 || v.target === 'mirror'; draw(pass, v, ['exterior'], SOLID, far ? 1 : 0); draw(pass, v, INNER, SOLID, 1);      // through the windows the simple cabin is enough
    }, late: (pass, v) => {
      if (!seen(v) || v.target !== 'main') return; const i = this.R.input!, lod = Math.hypot(i.camera[12] - i.car[12], i.camera[13] - i.car[13]) > 14 ? 1 : 0, shell = () => this.wet?.shell(pass, [v.slot * VIEW_BYTES], this.groupBack, this.behindView, this.cubeView), last = !!this.car.hurt?.on && !!this.wet?.inFront(this.eye); if (!last) shell();      // burst panes hide what is behind them
      draw(pass, v, INNER, ['glass'], 1); draw(pass, v, ['exterior'], ['glass', 'print'], lod); if (last) shell();       // print: tells the motion blur that the lettering belongs to the car
    } };
  }

  /** The layer over the finished world. Returns the picture. */
  encode(enc: GPUCommandEncoder, i: FrameInput, world: GPUTexture): GPUTexture {
    const R = this.R; if (!i.cockpit || !this.car.sets.size) return world; const off = [this.view.slot * VIEW_BYTES], a = R.frame & 1, fmt = [HDR, MOVE], moves = this.move.createView();
    const pass = (label: string, color: GPUTextureView, depth: GPULoadOp | null, two = false) => enc.beginRenderPass({ label, colorAttachments: [{ view: color, loadOp: depth === 'load' ? 'load' : 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }, ...(two ? [{ view: moves, loadOp: 'clear' as const, storeOp: 'store' as const, clearValue: [0, 0, 0, 0] }] : [])], ...(depth ? { depthStencilAttachment: { view: this.depth.createView(), depthLoadOp: depth, depthClearValue: 0, depthStoreOp: 'store' as const } } : {}), timestampWrites: R.timer.pass(label) });
    /** Smooth edges over time for what has just been drawn; rect: x, y, width, height */
    const smooth = (k: number, from: GPUTextureView, hist: [GPUTexture, GPUTexture], label: string, rect?: number[]) => {
      const g = this.taaGroups[k * 2 + a] ??= R.gpu.device.createBindGroup({ layout: this.taaLayout, entries: [{ binding: 0, resource: from }, { binding: 1, resource: this.depth.createView() }, { binding: 2, resource: hist[1 - a].createView() }, { binding: 3, resource: { buffer: this.taaBuf } }, { binding: 4, resource: moves }] });
      const p = pass(label, hist[a].createView(), null); p.setPipeline(this.taaPipe); p.setBindGroup(0, R.group, off); p.setBindGroup(1, g); if (rect) p.setScissorRect(rect[0], rect[1], rect[2], rect[3]); p.draw(3); p.end(); return hist[a];
    };
    // what lies behind the glass: the world, bonnet, lamps, mirrors, wiper
    const wet = this.wet; if (this.worldView?.t !== world) this.worldView = { t: world, v: sub(world) }; wet?.prepare(enc, i, this.W, this.H, this.cubeView);
    let p = pass('bonnet', this.behindView, 'clear', true); R.blitInto(p, this.worldView.v, off); this.car.draw(p, R.group, off, this.groupBack, { sets: ['exterior'], lod: 0, hero: true, kinds: SOLID }, fmt); p.end();
    const y0 = Math.floor(this.H * BONNET[0]), y1 = Math.ceil(this.H * BONNET[1]), out = smooth(1, this.behindView, this.histOut, 'bonnet taa', [0, y0, this.W, y1 - y0]); enc.copyTextureToTexture({ texture: out, origin: [0, y0] }, { texture: this.behind, origin: [0, y0] }, [this.W, y1 - y0]);
    for (const f of R.over) f(enc, i, this.behind, this.depth); if (wet) { p = pass('wiper', this.behindView, 'load'); wet.outside(p); p.end(); }
    for (let m = 1; m < this.behind.mipLevelCount; m++) R.down(enc, this.behind, m); wet?.behind(enc, this.behindView, this.worldView.v, this.W, this.H);
    p = pass('cabin', this.scene.createView(), 'clear', true); R.blitInto(p, this.behindView, off); this.car.draw(p, R.group, off, this.group, { sets: ['wheel', 'driver'], lod: 0, hero: false, kinds: SOLID, without: this.rim }, fmt); this.car.draw(p, R.group, off, this.group, { sets: ['cabin'], lod: 0, hero: !this.around, kinds: SOLID }, fmt); wet?.glass(p, off, this.group, this.behindView, this.cubeView); this.car.draw(p, R.group, off, this.group, { sets: ['cabin', 'exterior'], lod: 0, hero: true, kinds: ['glass'], without: wet?.rain ? ['body_drops'] : undefined }, fmt); wet?.rain?.sides(p, fmt); p.end();
    const seen = smooth(0, this.scene.createView(), this.hist, 'cabin taa'); return this.blur.encode(enc, seen, this.move, this.depth, this.sharp, MotionBlur.open(i), this.view.slot);
  }
}
export type { Mat4 };
