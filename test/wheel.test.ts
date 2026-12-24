/** node test/wheel.test.ts — no USB device, browser or motor output. */
import { loadTrack } from './physics.lib.ts';
import { Game } from '../src/game/game.ts';
import { Input } from '../src/game/input.ts';
import { channels, isWheel, readWheel, saveWheel, travel, valid, Wheel, type Profile } from '../src/game/wheel.ts';

function check(ok: boolean, what: string) { if (!ok) throw Error(what); }
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const axes = [.02, 1, -1], buttons = Array.from({ length: 12 }, () => ({ value: 0, touched: false, pressed: false }));
const g = { id: 'test rim', index: 0, connected: true, axes, buttons } as unknown as Gamepad;
const rest = channels(g);
const p: Profile = {
  id: g.id, axes: axes.length, buttons: buttons.length,
  left: travel(rest, [.92, 1, -1])!, right: travel(rest, [-.88, 1, -1])!,
  gas: travel(rest, [.02, -1, -1])!, brake: travel(rest, [.02, 1, 1])!,
  up: 4, down: 5, hand: 1,
};
check(valid(p) && !travel(rest, [.03, .99, -.999]), 'neutral jitter');
check(!valid({ ...p, right: p.left }) && !valid({ ...p, gas: p.brake }) && !valid({ ...p, down: 4 }), 'duplicate assignments');
check(!valid({ ...p, hand: 99 }) && !valid({ ...p, gas: { ...p.gas, end: NaN } }), 'damaged settings');
const shared = { ...p, gas: { channel: 1, rest: 0, end: -1 }, brake: { channel: 1, rest: 0, end: 1 } };
check(valid(shared) && readWheel(shared, g).brake === 1 && !readWheel(shared, g).gas, 'shared axis');
const trigger = { ...p, gas: { channel: 10, rest: 0, end: 1 } };
buttons[7].value = .5125;
check(valid(trigger) && near(readWheel(trigger, g).gas, .5) && !valid({ ...trigger, up: 7 }), 'analogue button');
buttons[7].value = 0;
const w = new Wheel();
axes[1] = -1;
check(!w.poll([g], p), 'held pedal on connection');
axes[1] = 1;
check(w.poll([g], p)?.steer === 0, 'neutral arms wheel');
axes[0] = 1; axes[1] = -.025; axes[2] = 1;
const r = w.poll([g], p)!;
check(r.steer === -1 && near(r.gas, .5) && r.brake === 1, 'asymmetric reversed wheel and simultaneous pedals');
axes[0] = -.88;
check(w.poll([g], p)?.steer === 1, 'right lock');
check(!w.poll([{ ...g, id: 'other device' }], p) && !w.active, 'slot reused by different device');
axes.splice(0, 3, .02, 1, -1);
const input = new Input(), pads: (Gamepad | null)[] = [g];
Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
saveWheel(p);
const frame = () => input.poll(1 / 60);
frame();
check(input.analogPedals && input.analogSteer, 'released controls keep analogue response');
buttons[4].pressed = true; buttons[4].value = 1; buttons[1].pressed = true; buttons[1].value = 1;
axes[0] = .02 - .9 * .505; axes[1] = -1;
frame();
check(input.drive.shiftUp && !input.drive.shiftDown && !input.look.back && input.drive.handbrake === 1, 'no standard button leakage');
check(input.analogSteer && input.analogPedals && near(input.drive.steer ** 1.35, .5) && input.drive.throttle === 1, 'linear steering demand');
frame(); check(!input.drive.shiftUp, 'one shift per press');
pads[0] = null; frame();
check(input.actions.has('away') && !input.drive.throttle && !input.drive.steer, 'disconnect pauses and releases');
pads[0] = g; frame(); check(!input.drive.throttle && !input.drive.shiftUp, 'reconnect neutral gate');
axes.splice(0, 3, .02, 1, -1); buttons[1].pressed = buttons[4].pressed = false;
frame(); buttons[5].pressed = true; frame(); check(input.drive.shiftDown, 'down paddle');
const ordinary = { ...g, id: 'pad', index: 1, axes: [-.95, 0, 0, 0], buttons: [], mapping: 'standard' } as Gamepad;
pads.push(ordinary); frame(); check(input.drive.steer < -.9, 'simultaneous gamepad');
// A wheel that nobody has set up drives as before, and a gamepad with a sporty name stays a gamepad.
const stranger = { ...g, id: 'G29 Driving Force Racing Wheel', index: 2, axes: [.8, 1, 1], buttons: [], mapping: '' } as unknown as Gamepad;
pads.length = 0; pads.push(stranger); frame(); frame(); check(isWheel(stranger) && input.drive.steer > .7, 'wheel without calibration still steers');
check(!isWheel({ ...ordinary, id: 'Racing Wheel Pad' }) && !isWheel({ ...ordinary, id: 'Racing controller', mapping: '' }), 'gamepad with a sporty name');
pads.length = 0; pads.push(g, ordinary);
input.enabled = false; frame(); check(!input.drive.steer && !input.drive.shiftDown, 'menu suppresses driving');
// Exercise the same polling, countdown and pause path as the production game.
pads.pop(); buttons[5].pressed = false;
const game = new Game(await loadTrack(), null);
game.start();
const tick = () => game.update(1 / 60);
tick(); axes[1] = -1;
for (let i = 0; i < 600 && game.car.speed < 7; i++) tick();
check(game.hud.phase === 'drive' && game.car.speed >= 7, 'pedal moved the car off the line');
axes[1] = 1; axes[2] = 1;
for (let i = 0; i < 24; i++) tick();
check(game.car.speed < 6, 'brake slowed the car');
pads[0] = null; tick();
check(game.hud.phase === 'pause', 'unplug pauses the stage');
saveWheel(null);
console.log('Wheel travel, pedals, paddle edges, reconnect, menu and mixed input passed.');
