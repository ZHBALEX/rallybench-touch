import { setupTouch, touchMode } from '../touch';
import { mobileRender } from '../core/texture-budget';
/**
 * The application: start, loading, one loop, settings, pause, end. docs/app.md describes the whole.
 *
 *   input → Game.update(dt) → cameras, weather → FrameInput → Renderer.render → interface → sound
 */
import type { CarState, HudState, Phase, Settings } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { initGpu, Unsupported, type Gpu } from '../core/gpu';
import { mat4 } from '../core/math';
import { Game } from '../game/game';
import { STATE_SIZE, loadCar, newCarState, storeCar } from '../physics/state';
import { fingerprint } from '../game/record';
import { UI, chosen, loadSettings, saveSettings } from '../ui';
import { Track } from '../world/track';
import { Files } from './files';
import { FilmMoment } from './film';
import type { Moment } from './frame';
import { Loading, nextFrame } from './loading';
import { builtIn, onWindows } from './machine';
import { Pace, PRESETS, shares } from './pace';
import type { Params } from './params';
import { FrameFence } from './frame-fence';
import { LoadRecovery } from './load-recovery';
import { Robot } from './robot';
import { Scene } from './scene';
import { Sound } from './sound';
import { Stats } from './stats';

declare global { interface Window { __ready?: boolean; __fail?: string; __stats?: any; __frames?: any; __dump?: (which?: string) => Promise<{ w: number; h: number; data: string }>; __regions?: (w?: number) => Promise<{ w: number; h: number; names: string[]; data: string }>; __R?: any; __app?: any } }

/** pixels of the output while the page loads */
const MODERATE = 1920 * 1080;
/** pictures that are drawn when something has changed while the game stands still: the anti-aliasing needs some to settle */
const SETTLE = 24;

export class App {
  settings: Settings; readonly pace = new Pace(); readonly sound = new Sound(); ui: UI | null = null; gpu!: Gpu; scene!: Scene; track!: Track; stats!: Stats; game: Game | null = null; film: FilmMoment | null = null; times: Record<string, number> = {}; readonly files = new Files('assets/');
  private robot: Robot | null = null; private raf = 0; private last = 0; private lastDraw = 0; private time = 0; private since = 0; private pictures = 0; private settle = SETTLE; private dead = false; private faults = 0; private phase: Phase | '' = ''; private idleMouse = 0; private wake: WakeLockSentinel | null = null; private outside = mat4.create(); /** the look of the damaged car has arrived */ private damaged: Promise<void> = Promise.resolve();

  constructor(readonly canvas: HTMLCanvasElement, readonly p: Params) {
    if (touchMode()) p.cam ??= 'chase';
    this.settings = p.ui && !p.test ? loadSettings() : { ...DEFAULT_SETTINGS }; if (p.quality) this.settings.quality = p.quality; if (p.grain !== null) this.settings.grain = p.grain;
    if (touchMode()) {
      // Keep the previous touch resolution and allow deliberate changes in Settings.
      p.quality ??= chosen() && !p.test ? this.settings.quality : 'low';
      this.settings.quality = p.quality;
      this.settings.frameLimit ??= 60;
      this.settings.maxPixels = Math.min(this.settings.maxPixels, 1280);
      this.settings.motionBlur = Math.min(this.settings.motionBlur, .25);
    }
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;touch-action:none;outline:none';
    if (p.ui) this.ui = new UI(document.body, this.settings, { start: () => this.go(() => this.game?.start()), restart: () => this.go(() => this.game?.restart()), resume: () => this.go(() => this.game?.resume()), menu: () => this.game?.toMenu(), replay: () => this.game?.replay(), settings: s => this.use(s), fullscreen: () => this.fullscreen() }, { test: p.test || undefined });
  }

  // ---------------------------------------------------------------- start
  async start() {
    const recovery = this.ui ? new LoadRecovery() : undefined;
    try {
      await this.load(recovery);
      this.begin();
      setTimeout(() => this.files.tidy(), 3000);
    } catch (e) { this.fail(e); }
    finally { recovery?.stop(); }
  }
  private fail(e: unknown) {
    console.error(e); window.__fail = e instanceof Unsupported ? e.message : e instanceof Error ? e.stack || e.message : String(e); this.stop();
    if (e instanceof Unsupported) this.ui?.unsupported(e.message); else this.ui?.fatal('The game could not be started', /^Error: \d{3} /.test(String(e)) ? 'A part of the game did not arrive. Check the connection and load the page again.' : String(e instanceof Error ? e.message : e));
  }
  private lost(reason: string) { if (this.dead) return; window.__fail = 'device lost: ' + reason; this.stop(); this.ui?.deviceLost(reason); }
  private stop() { this.dead = true; this.files.route?.dispose(); cancelAnimationFrame(this.raf); this.sound.hide(true); }

  private async load(recovery?: LoadRecovery) {
    const p = this.p, loading = new Loading((x, step, detail) => {
      this.ui?.loading(x, step, detail);
      recovery?.progress(x, step);
    }, () => this.files.note, () => this.files.online);
    this.times = loading.times;
    if (!navigator.gpu) throw new Unsupported('This browser has no WebGPU.');
    const gpu = this.gpu = await initGpu(r => this.lost(r)), loader = this.files;
    loader.onProgress = loading.arrived;
    const query = new URLSearchParams(location.search);
    const stream = p.film === null && query.get('stream') !== '0' &&
      (query.get('stream') === '1' || (!query.has('test') && !p.step && !p.keys && p.s === null));
    await loader.init(p.audio, stream ? p.s ?? 0 : undefined, p.no.includes('rain'));
    const track = this.track = await loading.run('Stage', 2, async () => { const [a, b] = await Promise.all([loader.pack('stage/track.pack'), loader.pack('stage/run.pack')]), [x, y, z] = await Promise.all([a.get('x'), a.get('y'), a.get('z')]); this.ui?.setTrack(x, y, z, a.meta.length); return Track.from(a, b); }); if (this.ui) this.ui.board = () => fingerprint(track);
    // Keep full checks for diagnostic runs. The regular self-driving tour
    // sets p.test too, but has no scripted step, starting point or test flag.
    const tour = p.auto && p.film === null && p.s === null && p.step === null && !p.keys && !new URLSearchParams(location.search).has('test');
    const quickBoot = mobileRender() && !import.meta.env.DEV && p.no.every(x => x === 'rain') && (!p.test || tour);
    const S = this.scene = new Scene(gpu, this.canvas, track, p, { w: p.w, h: p.h }, quickBoot); if (p.car) S.R.car.car.folder = p.car; this.stats = new Stats(S.R, this.pace); this.hooks();
    await Promise.all([S.load(loader, loading, p.no), p.audio ? loading.tryRun('Sound', 1, () => this.sound.load(loader)) : null]);
    if (loader.route) await loading.run('Road', 1, () => loader.route!.prime(gpu.queue));
    if (p.film !== null) { this.film = new FilmMoment(track, p.shot); await this.settleSize(); return; }
    this.game = new Game(track, null, this.settings);
    // The menu used to sit 388 m into the stage. Keep its camera relative
    // to the car but on the starting section, which is already detailed.
    if (loader.route) this.game.menuPosition = 42;
    this.game.counts = !p.test; if (p.cam) this.game.camera = this.game.menuCamera = p.cam; await loading.run('Shaders', 2, () => this.warmUp(x => loading.part('Shaders', x))); this.use(this.settings); loader.release();
  }

  /** Compile camera and weather paths before the first visible frame. */
  private async warmUp(tell: (done: number) => void) {
    const G = this.game!, S = this.scene, st = this.settings;
    await this.settleSize();
    const places: [number, typeof G.camera][] = S.quickBoot
      ? [[20, 'cockpit'], [560, 'chase'], [1200, 'trackside']]
      : this.p.test ? [[Math.max(this.p.s ?? 20, 11), 'cockpit']]
      : [[20, 'cockpit'], [520, 'cockpit'], [560, 'chase'], [900, 'trackside'], [1200, 'cockpit'], [1200, 'trackside'], [60, 'trackside']];
    let n = 0;
    const steps = places.length + 4;
    const draw = (size: number) => {
      G.update(1 / 60); this.time += 1 / 60;
      S.fit(st.maxPixels, size, this.pace.scale, performance.now());
      S.draw(G, G.hud, st, this.time, 1 / 60);
    };
    for (const [s, cam] of places) {
      tell(n++ / steps); G.demo(s); G.camera = cam;
      for (let k = 0; k < (S.quickBoot ? 1 : 3); k++) draw(this.first);
      await S.done(); await nextFrame(); if (this.dead) return;
    }
    await this.calibrate(() => tell(n++ / steps)); if (this.dead) return; this.choose(); this.preset(); G.camera = this.p.cam ?? 'cockpit'; G.toMenu(); S.restart(G, !S.quickBoot);
    // Retain all three temporal history frames at the final size.
    for (let k = 0; k < 3; k++) { draw(this.pace.size); if (!S.quickBoot || k === 2) await S.done(); }
  }
  private async settleSize() {
    this.pace.fixed = this.p.scale; this.pace.hz = this.p.hz; this.preset(); await nextFrame(); const S = this.scene, c = S.canvas, k = devicePixelRatio || 1, side = Math.max(c.clientWidth, c.clientHeight) * k, seen = Math.min(1, this.settings.maxPixels / side); this.first = this.film || this.p.w || this.pace.fixed !== null ? 1 : Math.min(1, Math.sqrt(MODERATE / Math.max(1, c.clientWidth * c.clientHeight * k * k * seen * seen))); S.fit(this.settings.maxPixels, this.first, this.pace.scale, performance.now());
  }
  /** size of the output while loading: the full size of a large window would need a gigabyte only for the measurement */
  private first = 1;
  /** ?w= &h= ask for exactly this size */
  private preset(gently = false) {
    this.pace.frameLimit = touchMode() ? this.settings.frameLimit ?? 60 : 0;
    const q = PRESETS[this.settings.quality]; this.pace.use(this.p.w ? { ...q, size: 1 } : q, gently); this.scene.quality(q); }

  /** Measure all three sizes on the current GPU. On mobile the preset is
   * already chosen, but the resolution controller still needs the cost split. */
  private async calibrate(tell: () => void) {
    const P = this.pace, G = this.game!, S = this.scene, T = S.R.timer, st = this.settings, lo = .6; if (P.fixed !== null) return; G.restart(); G.camera = 'cockpit'; S.restart(G, !S.quickBoot);
    // the quarter of the quickest pictures: other programs can only make them slower
    const time = async (size: number, scale: number) => {
      tell();
      const one = () => { G.update(1 / 60); this.time += 1 / 60; S.fit(st.maxPixels, size, scale, performance.now()); S.draw(G, G.hud, st, this.time, 1 / 60); return S.done(); };
      const list: number[] = [], t0 = performance.now();
      for (let k = 0; k < (S.quickBoot ? 2 : 4); k++) await one();
      for (let n = 0; n < (S.quickBoot ? 4 : 20); n++) {
        if (n >= 6 && performance.now() - t0 >= 350) break;
        delete T.ms['(gpu)'];
        const t1 = performance.now(); await one();
        const wall = performance.now() - t1;
        if (T.ms['(gpu)'] === undefined && (!S.quickBoot || this.gpu.timestamps)) await new Promise(r => setTimeout(r));
        list.push(T.ms['(gpu)'] ?? wall);
      }
      await nextFrame();
      return list.sort((x, y) => x - y)[list.length >> 2];
    };
    // the small size tells what does not depend on the number of pixels
    const Z = this.first, small = Z * .35, a = await time(Z, 1), b = await time(Z, lo), c = this.p.w ? b * .3 : await time(small, lo); if (this.dead) return; P.learn(shares(a, b, c, Z, this.p.w ? 0 : small, lo));
  }
  /** As long as nobody has chosen the graphics: the finest preset that reaches 60 pictures a second with something to spare, all pixels of a large display when that costs little. */
  private choose() {
    if (!this.free) return; const P = this.pace, S = this.scene, side = Math.max(S.canvas.clientWidth, S.canvas.clientHeight) * devicePixelRatio, full = side > 2600 ? 3840 : 2560, grow = Math.max(1, Math.min(side, full) / Math.min(side, 2560)), s = this.settings;
    if (P.fits(PRESETS.ultra, .9, 1.6, grow)) { s.quality = 'ultra'; s.maxPixels = full; } else s.quality = P.fits(PRESETS.high, .55) ? 'high' : P.fits(PRESETS.medium, .5, .85) ? 'medium' : 'low'; this.ui?.setSettings(s);
  }
  private get free() { return !(this.p.test || this.p.quality || this.pace.fixed !== null || chosen()); }
  /** During a drive: the machine was busy when it was measured and can do more now. Only ever a finer preset. */
  private finer() {
    const P = this.pace, all = ['low', 'medium', 'high', 'ultra'] as const, fits = [() => true, () => P.fits(PRESETS.medium, .5, .85), () => P.fits(PRESETS.high, .55), () => P.fits(PRESETS.ultra, .9, 1.6)], now = all.indexOf(this.settings.quality); if (!this.free) return;
    for (let k = 3; k > now; k--) if (fits[k]()) { this.settings.quality = all[k]; this.ui?.setSettings(this.settings); this.preset(true); return; }
  }

  private begin() {
    const p = this.p, G = this.game; if (this.dead) return;
    if (G) {
      G.input.attach(window, this.canvas); const unlock = () => this.sound.unlock(); for (const e of ['keydown', 'pointerdown', 'touchend']) addEventListener(e, unlock, true); if (p.test) unlock();
      if (touchMode() && p.ui && !p.auto) setupTouch(G.input, () => G.hud.phase, () => this.settings.gearbox === 'manual');
      addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !this.ui?.modal) this.fullscreen(); }); document.addEventListener('visibilitychange', () => { this.sound.hide(document.hidden); this.pace.fresh(); this.last = 0; this.keepAwake(); }); addEventListener('blur', () => { if (!this.p.test && !G.input.analogSteer && !G.input.analogPedals) G.pause(); }); addEventListener('pointermove', () => { this.idleMouse = 0; });
      if (p.auto) G.demo(p.s ?? undefined); else if (p.s !== null) { G.demo(p.s); G.auto = false; if (p.ghost) { this.stand(p.s + p.ghost); const c = new Float32Array(STATE_SIZE); storeCar(G.car, c, 0); loadCar(c, 0, this.parked = newCarState()); } this.stand(p.s); if (p.dmg) G.strike(p.dmg); } else if (p.keys || (p.ui && new URLSearchParams(location.search).get('drive') === '1')) G.start(); if (p.keys) this.robot = new Robot(p.keys); this.ui?.ready(); this.damaged = this.scene.R.car.loadDamage(this.files).catch(e => console.warn('damage will not be seen:', String(e)));
    }
    this.raf = requestAnimationFrame(this.tick);
  }
  /** The car stands on the road at s, engine running, nobody drives. */
  private stand(s: number) { const G = this.game!, P = this.track.sample(s); G.body.place(s, P.lineD, 0, 0); for (let k = 0; k < 90; k++) G.update(1 / 60); }

  // ---------------------------------------------------------------- the loop
  /** pictures that were sent to the graphics card and are not finished */
  private frames = new FrameFence();
  private get flying() { return this.frames.pending; }
  private sent() { this.frames.sent(this.gpu.queue); }
  private stalled?: HTMLElement;
  private checkFrames(now: number) {
    if (!this.frames.stalled(this.gpu.queue, now)) {
      if (this.stalled) { this.stalled.remove(); this.stalled = undefined; }
      return;
    }
    if (this.stalled || !this.ui || document.hidden) return;
    const panel = this.stalled = document.createElement('div');
    panel.className = 'load-recovery';
    panel.setAttribute('role', 'status');
    panel.textContent = 'Waiting for the graphics card. You can restart with lighter effects.';
    const link = document.createElement('a'), url = new URL(location.href);
    url.searchParams.set('no', [...new Set(['rain', ...(url.searchParams.get('no') || '').split(',').filter(Boolean)])].join(','));
    url.searchParams.set('quality', 'low');
    url.searchParams.set('fast', '1');
    link.href = url.href;
    link.textContent = 'Retry with lighter effects';
    panel.append(link);
    this.ui.el.append(panel);
  }
  private tick = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.tick); this.checkFrames(now); if (!this.pace.refresh(now, this.flying)) return;
    try { if (this.film) this.drawFilm(now); else this.drawGame(now); this.faults = 0; } catch (e) { if (++this.faults === 1) console.error(e); if (this.faults > 20) this.fail(e); }
  };

  private drawGame(now: number) {
    const G = this.game!, S = this.scene, p = this.p, t0 = performance.now(), real = this.last ? now - this.last : 1000 / 60; this.last = now; const dt = p.step ? 1 / p.step : Math.min(this.pace.smooth(real), 100) / 1000; this.since += dt; this.robot?.update(this.since);
    G.input.enabled = !this.ui?.modal; const hudKey = G.input.actions; G.update(dt); if (hudKey.has('hud')) this.toggleHud(); const h: HudState = G.hud; if (h.phase !== this.phase) this.enter(h.phase); this.ui?.update(h, G.playRate); if (p.audio) this.sound.update(G, h, dt, G.flow === 0, S.wiperPhase); this.mouse(dt);
    this.files.route?.update(h.phase === 'menu' ? 0 : G.car.s, G.car.speed, now);
    const sized = S.fit(this.settings.maxPixels, this.pace.size, this.pace.scale, now); if (sized) this.settle = SETTLE;
    // in the pause the picture stays as it is; it is drawn again only when something has changed
    const paused = h.phase === 'pause'; if (paused && this.settle <= 0) { this.lastDraw = 0; if (p.stats) this.stats.show(now); return; } if (paused) this.settle--; const step = paused ? 0 : dt * G.flow; this.time += step; S.frame.flow = G.flow;
    G.open = S.draw(this.moment(G), h, this.settings, this.time, step).tanY; this.sent(); const cpu = performance.now() - t0, ms = this.lastDraw ? now - this.lastDraw : real; this.lastDraw = now; const T = S.R.timer.ms, gpu = T['(gpu)'] ?? 0; this.stats.add(ms, cpu, gpu, G.car.s);
    if (!paused) { this.pace.step(gpu, ms, now, h.phase === 'menu' || h.phase === 'finish' || h.phase === 'countdown' || G.view.cut, h.phase === 'replay' ? 'replay' : G.view.mode === 'cockpit' ? 'seat' : 'outside'); if (this.pace.relearn()) this.finer(); this.slow(ms); } if (p.stats) this.stats.show(now, `${h.phase} s ${G.car.s.toFixed(1)}  d ${G.car.d.toFixed(2)}  ${(G.car.speed * 3.6).toFixed(0)} km/h`); if (++this.pictures === p.frames) this.ready();
  }

  /** ?ghost=12: it stands there and does not move */
  private parked: CarState | null = null;
  /** ?out=200&dist=6&up=1.6: another camera, degrees around the car (0 = in front of it) */
  private moment(g: Moment): Moment {
    const p = this.p, ghost = this.parked ?? g.ghost, ghostShow = this.parked ? 1 : g.ghostShow; if (p.out === null) return this.parked ? { car: g.car, events: g.events, weather: g.weather, damage: g.damage, ghost, ghostShow, view: g.view } : g; const c = g.car, a = p.out * Math.PI / 180 + c.yaw, x = c.x + Math.sin(a) * p.dist, y = c.y + Math.cos(a) * p.dist, z = c.z + p.up; mat4.lookAlong(this.outside, [x, y, z], [c.x - x, c.y - y, c.z + .6 - z], [0, 0, 1]); return { car: g.car, events: g.events, weather: g.weather, damage: g.damage, ghost, ghostShow, view: { mode: 'free', matrix: this.outside, fov: g.view.fov, inCar: null, car: g.view.car, cut: g.view.cut } };
  }

  /** A frame of the film: with motion blur the drive runs up to it, else everything stands still. After `frames` pictures the last one stays. */
  private drawFilm(now: number) {
    const p = this.p, F = this.film!, S = this.scene, moving = (p.mb ?? 0) > 0, n = this.pictures; if (S.fit(1e5, 1, this.pace.scale, now) && n >= p.frames) this.settle = SETTLE; if (n >= p.frames && !p.live && (moving || --this.settle < 0)) return;
    const dt = 1 / 60, left = Math.max(0, p.frames - 1 - n), f = p.film! - (moving ? left * F.shot.fps * dt : 0); F.set(f); F.view.cut = n === 0; this.time = F.car.t; const t0 = performance.now(); S.draw(this.moment(F), F.hud, this.settings, this.time + (moving ? 0 : n * dt), dt, true); this.sent(); this.stats.add(this.lastDraw ? now - this.lastDraw : 0, performance.now() - t0, S.R.timer.ms['(gpu)'] ?? 0, F.car.s); this.lastDraw = now;
    if (p.stats) this.stats.show(now, `${F.name} ${f.toFixed(1)}  s ${F.car.s.toFixed(1)}`); if (++this.pictures === p.frames) this.ready();
  }
  private ready() { this.damaged.then(() => this.scene.done()).then(nextFrame).then(() => { window.__ready = true; }); }

  // ---------------------------------------------------------------- changes
  private go(f: () => void) {
    try { f(); } catch (error) { this.fail(error); return; }
    if (this.phase === 'menu') this.ui?.el.querySelector('.item')?.setAttribute('aria-busy', 'true');
    this.canvas.focus?.(); this.sound.unlock(); this.keepAwake();
  }
  private enter(ph: Phase) { const old = this.phase; this.phase = ph; if (ph === 'pause') this.settle = 0; if (old === 'pause') { this.pace.fresh(); this.lastDraw = 0; } else if (ph === 'countdown' || ph === 'replay' || ph === 'menu') this.scene.restart(this.game!, !this.scene.quickBoot); this.keepAwake(); }
  /** New settings, also while driving. */
  use(s: Settings) { this.settings = { ...s }; if (this.p.grain !== null) this.settings.grain = this.p.grain; this.preset(); this.game?.setSettings(this.settings); this.sound.settings(this.settings); this.settle = SETTLE; }
  private toggleHud() { const s = { ...this.settings, hud: !this.settings.hud }; this.settings = s; this.ui?.setSettings(s); saveSettings(s); this.game?.setSettings(s); }
  private fullscreen() { const d = document, nav = navigator as any; if (d.fullscreenElement) { nav.keyboard?.unlock?.(); d.exitFullscreen().catch(() => {}); } else d.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => nav.keyboard?.lock?.(['Escape'])).catch(() => {}); }
  /** The mouse pointer goes away while driving. */
  private mouse(dt: number) { const hide = !this.ui?.modal && (this.idleMouse += dt) > 1.5; const c = hide ? 'none' : ''; if (this.canvas.style.cursor !== c) this.canvas.style.cursor = c; }
  /** The screen must not go dark while somebody drives with a gamepad. */
  private keepAwake() { const want = !document.hidden && (this.phase === 'drive' || this.phase === 'countdown' || this.phase === 'replay'); if (want && !this.wake) navigator.wakeLock?.request('screen').then(w => { this.wake = w; w.addEventListener('release', () => { this.wake = null; }); }).catch(() => {}); else if (!want && this.wake) { this.wake.release().catch(() => {}); this.wake = null; } }

  /** Six seconds of slow pictures with the coarsest picture: perhaps the wrong graphics card is at work. Told once. */
  private slow(ms: number) { const P = this.pace; if (this.told || !P.live) return; this.slowFor = P.struggling ? this.slowFor + ms : Math.max(0, this.slowFor - ms); if (this.slowFor < 6000) return; this.told = true; const name = onWindows() ? builtIn(this.gpu) : null; if (name) this.ui?.slowGpu(name); }
  private told = false; private slowFor = 0;

  /** For tests and tools. */
  private hooks() { Object.defineProperty(window, '__stats', { configurable: true, get: () => this.stats.summary }); Object.defineProperty(window, '__frames', { configurable: true, get: () => this.stats.last }); window.__dump = which => this.stats.dump(which); window.__regions = async w => (await import('./regions')).regions(this.scene.R, this.track, w); window.__R = this.scene.R; window.__app = this; }
}
