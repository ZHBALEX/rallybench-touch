/** Keyboard and gamepad without a browser: pretended events go into the real input, the real game drives with it.
 *    node test/feel.input.ts */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { loadTrack } from './physics.lib.ts';
import { Game } from '../src/game/game.ts';
import { Input } from '../src/game/input.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';

let bad = 0, n = 0; const ok = (what: string, is: boolean, more: any = '') => { n++; if (!is) bad++; console.log(`${is ? '  ok  ' : ' FAIL '} ${what.padEnd(88)} ${more}`); };
class Win extends EventTarget {
  key(type: 'keydown' | 'keyup', code: string, more: any = {}) { const e: any = Object.assign(new Event(type, { cancelable: true, bubbles: true }), { code, key: code, repeat: false, metaKey: false, altKey: false, ctrlKey: false, ...more }); this.dispatchEvent(e); return e; }
}
const pads: any[] = []; Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const make = () => { const w = new Win(), I = new Input(); I.attach(w as any); return { w, I, d: (dt = 1 / 60) => { I.poll(dt); return I.drive; } }; };

console.log('keys');
{ const { w, d } = make(); w.key('keydown', 'ArrowUp'); w.key('keydown', 'ArrowRight'); w.key('keydown', 'Space'); let q = d(); ok('three keys at once', q.throttle === 1 && q.steer === 1 && q.handbrake === 1); w.key('keyup', 'Space'); w.key('keyup', 'ArrowRight'); q = d(); ok('two are let go, the throttle stays', q.throttle === 1 && q.steer === 0 && q.handbrake === 0); }
{ const { w, d } = make(); w.key('keydown', 'ArrowRight'); d(); w.key('keydown', 'ArrowLeft'); ok('from right to left before the first finger is up: left at once', d().steer === -1); w.key('keyup', 'ArrowRight'); ok('… and it stays left', d().steer === -1); w.key('keydown', 'KeyD'); ok('letters and arrows mixed', d().steer === 1); w.key('keyup', 'KeyD'); ok('back to the key that is still held', d().steer === -1); }
{ const { w, d } = make(); w.key('keydown', 'ArrowLeft'); w.key('keyup', 'ArrowLeft'); ok('a tap that is shorter than a picture counts', d().steer === -1); ok('… for one picture', d().steer === 0); }
{ const { w, d } = make(); w.key('keydown', 'ArrowUp'); d(); w.dispatchEvent(new Event('blur')); ok('the window loses the focus: nothing is held any more', d().throttle === 0); w.key('keydown', 'ArrowUp', { repeat: true }); ok('it comes back with the key still down: held again', d().throttle === 1); w.key('keyup', 'ArrowUp'); ok('and let go', d().throttle === 0); }
{ const { w, I, d } = make(); I.enabled = false; w.key('keydown', 'KeyW'); I.enabled = true; ok('pressed in the menu: does not count', d().throttle === 0); w.key('keydown', 'KeyW', { repeat: true }); ok('… until it repeats during the drive', d().throttle === 1); w.key('keydown', 'KeyC', { repeat: true }); I.poll(.01); ok('a held key does not change the camera again and again', !I.actions.has('camera')); }
{ const { w, d } = make(); w.key('keydown', 'ArrowUp'); w.key('keydown', 'Meta', { key: 'Meta', metaKey: true }); const e = w.key('keydown', 'ArrowLeft', { metaKey: true }); ok('Cmd + arrow does not leave the page, the car steers', e.defaultPrevented && d().steer === -1); w.key('keyup', 'Meta', { key: 'Meta' }); const q = d(); ok('no key sticks after Cmd', q.steer === 0 && q.throttle === 0); }
{ const { w, d } = make(); const a = w.key('keydown', 'ArrowLeft', { altKey: true }), s = w.key('keydown', 'KeyS', { metaKey: true }), r = w.key('keydown', 'KeyR', { metaKey: true }), c = w.key('keydown', 'KeyC', { metaKey: true }); ok('Alt + arrow and Cmd + S stay in the game', a.defaultPrevented && s.defaultPrevented && d().steer === -1); ok('Cmd + R and Cmd + C stay with the browser', !r.defaultPrevented && !c.defaultPrevented); }

console.log('gamepad');
const pad = (more: any = {}) => ({ connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false })), ...more });
{ const { w, I, d } = make(), g: any = pad(); pads.push(g); g.axes[0] = .05; g.buttons[7].value = .02; let q = d(); ok('a stick and a trigger that do not rest exactly do nothing', q.steer === 0 && q.throttle === 0 && !I.analogSteer && !I.analogPedals); w.key('keydown', 'ArrowLeft'); q = d(); ok('… and the keys still work', q.steer === -1 && !I.analogSteer); w.key('keyup', 'ArrowLeft'); g.axes[0] = .5; g.buttons[7].value = .6; q = d(); ok('half of the stick, a part of the trigger', Math.abs(q.steer - .468) < .01 && Math.abs(q.throttle - .588) < .01 && I.analogSteer, `${q.steer.toFixed(2)} ${q.throttle.toFixed(2)}`); g.axes[0] = -1; g.buttons[7].value = 1; q = d(); ok('all of it', q.steer === -1 && q.throttle === 1);
  g.axes[0] = 0; g.buttons[7].value = 0; g.axes[2] = 1; for (let i = 0; i < 60; i++) d(); ok('the right stick turns the view', I.look.yaw > 1.2, I.look.yaw.toFixed(2)); pads[0] = pad({ mapping: '', axes: [0, 0, -1, -1] }); for (let i = 0; i < 300; i++) d(); ok('an unknown pad whose triggers are axes does not', Math.abs(I.look.yaw) < .01, I.look.yaw.toFixed(2)); pads.length = 0; }

console.log('from the key to the car');
const track = await loadTrack();
for (const fps of [30, 60, 144]) {
  // two games, one of them gets a key: whatever differs comes from the key
  const [a, b] = [0, 1].map(() => { const g: any = new Game(track, null, { ...DEFAULT_SETTINGS }), w = new Win(); g.input.attach(w); g.phase = 'drive'; g.count = 0; g.auto = false; g.put(590, 0, 25); for (let i = 0; i < fps; i++) g.update(1 / fps); return { g, w }; });
  b.w.key('keydown', 'ArrowRight'); let first = 0, turns = 0; for (let i = 1; i <= fps && !(first && turns); i++) { a.g.update(1 / fps); b.g.update(1 / fps); if (!first && b.g.driver.out.steer - a.g.driver.out.steer > 1e-4) first = i; if (!turns && b.g.car.yawRate - a.g.car.yawRate > .035) turns = i; }
  ok(`${String(fps).padStart(3)} pictures per second: the front wheels move in the first picture after the key`, first === 1, `the car turns by 2°/s after ${(turns / fps * 1000).toFixed(0)} ms`);
}
console.log(`${n - bad} of ${n} fine`); process.exit(bad ? 1 : 0);
