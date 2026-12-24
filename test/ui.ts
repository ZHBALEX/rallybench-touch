/** Test page of the interface: every screen with invented data, see ui.html. */
import { loadDriver, saveDriver } from '../src/ui/driver';
import { tagOf } from '../src/net/rules';
import type { Table } from '../src/net/scores';
import { DashDisplay, UI, loadSettings } from '../src/ui';
import { DEFAULT_SETTINGS, type CarState, type HudState, type Phase, type Settings } from '../src/types';
import { loadPack } from '../src/core/pack';

Object.defineProperty(window, 'localStorage', { value: sessionStorage });                              // best times and settings of the real game stay as they are
const q = new URLSearchParams(location.search), screen_ = q.get('screen') ?? 'menu', live = q.has('live'), win = window as any;
const bg = document.getElementById('bg') as HTMLImageElement; if (q.get('bg')) { bg.src = q.get('bg')!.includes('/') ? q.get('bg')! : '/ref/' + q.get('bg'); bg.hidden = false; await bg.decode().catch(() => { bg.hidden = true; }); }

const L = 1604, END = 1500, splits = [{ at: .25, time: 15.62, delta: -.31 }, { at: .5, time: 31.07, delta: -.12 }, { at: .75, time: 46.9, delta: .08 }];
const hud: HudState = { phase: 'menu', countdown: 3, time: 0, speed: 0, gear: 0, rpm: 1100, progress: 0, toGo: END - 10, splits: [], best: 61.9, note: null, wrongWay: false, offRoad: false, result: null, fps: 60, penalties: 0 };
const car = { t: 0, speed: 0, gear: 5, rpm: 6900, throttle: .8, boost: .7 } as CarState;
const drive = (time: number, progress: number, n: number) => Object.assign(hud, { phase: 'drive' as Phase, time, progress, toGo: Math.max(0, END - L * progress), speed: 31.4, gear: 5, rpm: 7140, splits: splits.slice(0, n), note: { distance: +(q.get('dist') ?? 80), grade: +(q.get('grade') ?? 3), side: +(q.get('side') ?? -1), text: q.get('note') ?? '3 left tightens into hairpin right' } });

if (screen_ === 'best') localStorage.setItem('trollvei84.times', JSON.stringify([61.38, 61.9, 62.44, 63.07, 65.81, 70.2].map((t, i) => ({ time: t, splits: [t * .252, t * .503, t * .752], penalties: i === 5 ? 5 : 0, topSpeed: 36 - i * .4, gearbox: i % 3 ? 'auto' : 'manual', date: Date.UTC(2026, 9, 24 - i * 2) }))));
if (q.has('new')) localStorage.removeItem('trollvei84.driver'); else localStorage.setItem('trollvei84.driver', JSON.stringify({ name: q.get('name') ?? 'Moose 84', entered: screen_ !== 'entry' }));
const rate = +(q.get('rate') ?? 1), go = (p: Phase) => { hud.phase = p; if (p === 'countdown') { hud.countdown = 5; hud.time = 0; hud.progress = 0; hud.splits = []; } if (p === 'drive') drive(33.4, .53, 2); if (p === 'finish') finish(); };
const finish = () => { hud.phase = 'finish'; hud.progress = 1; hud.toGo = 0; hud.penalties = q.has('pen') ? 5 : 0; hud.time = 61.38 - hud.penalties; hud.splits = splits; hud.result = { time: 61.38, splits: splits.map(s => s.time), penalties: hud.penalties, best: !q.has('slow'), previousBest: q.has('first') ? null : q.has('slow') ? 60.2 : 61.9, topSpeed: 35.8 }; };
const log: string[] = win.__log = []; document.addEventListener('click', e => { const a = (e.target as Element).closest?.('a'); if (a) { e.preventDefault(); log.push('link ' + a.href); } });   // links are written down, not opened
 const settings: Settings = q.has('keep') ? loadSettings() : { ...DEFAULT_SETTINGS, hud: q.get('hud') !== '0' };
// a table of the world that nobody has driven: &world=off = no server, &world=empty, &mine=37 = the own place in the table
const table: Table = (() => {
  const A = ['Gravel', 'Moose', 'Wet', 'Pine', 'Flat', 'Late', 'Fog', 'Nordic', 'Turbo', 'Quiet', 'Loose', 'Puddle', 'Left', 'Åse', 'Crest', 'Hairpin', 'Sideways', 'Mud'], B = ['Fox', '84', 'Socks', 'Apex', 'Brake', 'Pilot', 'Owl', 'Ghost', 'Jumper', 'Lynx', 'Wiper', 'Boots', 'Six', 'Beard'], mine = Number(q.get('mine') ?? 0), me = loadDriver(); saveDriver(me);
  const top = Array.from({ length: 100 }, (_, i) => { const t = Math.round(51240 + 5200 * (i / 99) ** .55 + (i * 7919) % 23), pen = i % 23 === 11 ? 5 : 0, d = t - pen * 1000, name = i === mine - 1 ? me.name : A[(i * 5 + (i >> 4)) % A.length] + ['', ' ', '_'][i % 3] + B[(i * 3 + (i >> 3)) % B.length]; return { tag: i === mine - 1 ? tagOf(me.id, me.name) : 'x' + i, name, time: t, splits: [.244, .515, .857].map(f => Math.round(d * f)), pen, top: 38.6 - i * .02, gear: i % 3 ? 'auto' as const : 'manual' as const, help: [50, 0, 25, 100][i % 4], day: 20809 - (i * 13) % 9, ok: i < 20 }; }).sort((a, b) => a.time - b.time);
  const hist = new Map<number, number>(); for (const l of top) hist.set(Math.floor(l.time / 100), (hist.get(Math.floor(l.time / 100)) ?? 0) + 1); for (let b = 565; b < 1200; b++) { const x = (b - 565) / 110; hist.set(b, (hist.get(b) ?? 0) + Math.round(74 * x * Math.exp(1 - x) * .55)); }
  const full = { board: 84, n: [...hist.values()].reduce((a, b) => a + b, 0), top, hist: [...hist].sort((a, b) => a[0] - b[0]) as [number, number][] }, w = q.get('world'), get = async () => w === 'off' ? null : w === 'empty' ? { board: 84, n: 0, top: [], hist: [] } : full; return { get, post: get, remove: async () => w !== 'off' };
})();
const ui = new UI(document.body, settings, { start: () => { log.push('start'); go('countdown'); }, restart: () => { log.push('restart'); go('countdown'); }, resume: () => { log.push('resume'); go('drive'); }, menu: () => { log.push('menu'); go('menu'); }, replay: () => { log.push('replay'); go('replay'); }, settings: s => { log.push('settings ' + JSON.stringify(s)); }, fullscreen: () => { log.push('fullscreen'); } }, { test: false, table }); ui.board = () => 84;
Object.assign(win, { ui, hud, car, go }); if (q.has('touch')) ui.el.dataset.input = 'touch';

const track = await loadPack('/assets/stage/track.pack'), [x, y, z] = await Promise.all(['x', 'y', 'z'].map(k => track.get(k))) as Float32Array[];
if (screen_ !== 'loading' || !q.has('unknown')) ui.setTrack(x, y, z, track.meta.length);
if (screen_ === 'loading') { ui.loading(+(q.get('p') ?? .42), q.get('step') ?? 'Trees', q.get('detail') ?? undefined); if (q.has('pad')) dispatchEvent(new Event('gamepadconnected')); }
else if (screen_ === 'unsupported') ui.unsupported();
else if (screen_ === 'lost') ui.deviceLost();
else if (screen_ === 'dash') {
  const d = new DashDisplay(), v = q.get('vals')?.split(','); if (q.get('phase') === 'split') { drive(33, .5, 1); d.draw(car, hud); await new Promise(r => setTimeout(r, 50)); drive(33, .5, 2); } else { drive(33, .5, 0); if (q.get('phase') === 'countdown') hud.phase = 'countdown'; else if (q.get('phase') === 'finish') finish(); } d.draw(car, hud);
  if (v) (d as any).paint(v[0], [{ label: 'H2O', unit: '°C', value: v[1] }, { label: 'OIL', unit: '°C', value: v[2] }]); const c = document.createElement('canvas'); c.width = 1024; c.height = 518; c.id = 'dash'; c.getContext('2d')!.drawImage(d.canvas, 0, 0); ui.dispose(); document.body.append(c); win.dash = d;
} else {
  ui.ready(); if (q.has('gpu')) ui.slowGpu(q.get('gpu') || 'AMD Radeon(TM) Graphics'); if (q.has('pad')) dispatchEvent(new Event('gamepadconnected'));
  if (screen_ === 'line') { drive(61, .93, 3); hud.note = null; ui.update(hud); finish(); ui.update(hud); (ui as any).due = Infinity; } else if (screen_ === 'back' || screen_ === 'cut') { drive(40, .6, 2); hud.time = 45; ui.update(hud); hud.penalties = 5; if (screen_ === 'back') hud.speed = 0; }
  else if (screen_ === 'countdown') { go('countdown'); hud.countdown = +(q.get('n') ?? 3); } else if (screen_ === 'finish') finish(); else if (screen_ === 'replay') { drive(33.4, .53, 2); hud.phase = 'replay'; }
  else if (['hud', 'split', 'penalty', 'wrong', 'off', 'pause'].includes(screen_)) { drive(33.42, .53, 2); if (screen_ === 'split') { drive(31.2, .5, 1); ui.update(hud); hud.splits = splits.slice(0, 2); } if (screen_ === 'penalty') hud.penalties = 5; if (screen_ === 'wrong') hud.wrongWay = true; if (screen_ === 'off') { hud.offRoad = true; ui.update(hud); hud.time += 3; } if (screen_ === 'pause') hud.phase = 'pause'; }
}
const open: Record<string, number> = { entry: 0, best: 1, driver: 2, settings: 3, controls: 4, credits: 5 };
let t0 = performance.now(), n = 0;
const frame = () => {
  const now = performance.now(), dt = (now - t0) / 1000; t0 = now;
  if (live) { if (hud.phase === 'drive') { hud.time += dt; hud.progress = Math.min(1, hud.progress + dt / 60); hud.toGo = Math.max(0, END - L * hud.progress); hud.speed = 26 + 9 * Math.sin(hud.time); hud.rpm = 4200 + 3900 * ((hud.time * .7) % 1); hud.gear = 3 + Math.floor(hud.time * .7) % 4; if (hud.note) { hud.note.distance -= 28 * dt; if (hud.note.distance < 0) hud.note = { distance: 140, grade: 1 + Math.floor(Math.random() * 6), side: Math.random() < .5 ? -1 : 1, text: 'left tightens' }; } } if (hud.phase === 'countdown') { hud.countdown -= dt; if (hud.countdown <= -.2) { drive(0, 0, 0); hud.splits = []; } } }
  ui.update(hud, rate); if (++n === 2 && screen_ in open) { const b = document.querySelectorAll<HTMLButtonElement>('.list .item'); b[open[screen_]].click(); if (q.has('write')) { const f = document.querySelector<HTMLInputElement>('.letters input')!; f.value = q.get('write')!; f.setSelectionRange(99, 99); f.dispatchEvent(new InputEvent('input')); } if (q.has('accepted')) { const a = document.querySelector<HTMLAnchorElement>('.go')!; a.click(); setTimeout(() => dispatchEvent(new Event('focus')), 350); } } if (n > 40 && !document.querySelector('.load.gone') && (screen_ !== 'finish' || document.querySelector('.page.finish')) && !document.getAnimations().some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity && +(a.effect?.getTiming().duration ?? 0) < 20000)) win.__ready = true; requestAnimationFrame(frame);
};
await document.fonts.ready; setTimeout(frame, screen_ === 'loading' ? 2600 : 0);
