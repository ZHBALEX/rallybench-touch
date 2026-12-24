/**
 * The display behind the steering wheel, drawn into a canvas that the renderer uses as emission of the "screen" mesh.
 *
 * Layout, characters and colours are those of the film (steering_wheel.py: DispGlass, txt_*, BarH2O, BarOIL): positions are in metres in the frame of the display, the canvas is the visible opening
 * of the bezel, 88 x 44.5 mm. While driving it shows exactly what the film shows: the gear, water and oil temperature. At the start line and after a split or the finish the two fields on the right
 * change their meaning for a while, as on a real dash.
 *
 * Emission = sRGB → linear of the canvas × DASH_EMISSION (film units). Black is the bare glass.
 */
import type { CarState, HudState } from '../types';
import { DASH_BASELINE, DASH_FONT } from './dashfont';
import { delta, clock } from './format';

/** Strength that belongs to white (255) in the canvas, film units. */
export const DASH_EMISSION = 1.3;

/** The ten shift lights above the screen: linear colour × strength as in the film. They are lamps of their own on the bezel, not part of the canvas. */
export const LED_GREEN = [.032, 1.6, .096], LED_AMBER = [1.8, .576, .018], LED_RED = [2.2, .033, .011];
export const ledColor = (i: number) => i < 5 ? LED_GREEN : i > 7 ? LED_RED : LED_AMBER;
/** How many of the ten lights are on: number i lights up above 5200 + 260 · i rpm. */
export const ledsOn = (rpm: number) => Math.max(0, Math.min(10, Math.ceil((rpm - 5200) / 260)));

const W = 1024, H = 518, K = W / .088, X0 = -.044, Y1 = -.0042 + .02225;                                // metres → pixels: x to the right from X0, y down from Y1
const BRIGHT = '#e7f3ff', DIM = '#576570', DARK = '#000';                                               // LcdWhite (.80 .90 1.0) and LcdDim (.35 .48 .60) × .35 / 1.3, sRGB encoded
const GEAR = { x: -.0225, y: -.0045, size: .043 }, ROWS = [.0085, -.0125], BAR = { x: -.0005, w: .042, h: .006, r: .0006, dy: .0036 }, LABEL = { x: .001, right: .04, size: .005 }, VALUE = { right: .0405, dy: -.0055, size: .0128 };

const diff = (d: number) => delta(d, 1).replace('±', '');
interface Field { label: string; unit: string; value: string }
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export class DashDisplay {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private ctx: Ctx;
  private glyphs = new Map<string, Path2D>();
  private shown = '';
  private lastDraw = -1;
  private lastT = -1;
  /** The car has no thermometers, so they live here: warm at the start, 89 and 103 °C (the film) at full work. */
  private water = 86.6; private oil = 99.4;
  private splits = 0; private splitUntil = -1;

  constructor() {
    this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.ctx = this.canvas.getContext('2d', { alpha: false }) as Ctx; this.paint('N', [{ label: 'H2O', unit: '°C', value: '87' }, { label: 'OIL', unit: '°C', value: '99' }]);
  }

  /** Call it every frame. Returns true when the picture changed and has to be uploaded again (at most 30 times a second; in the film's layout only when the gear or a temperature changes). */
  draw(car: CarState, hud: HudState): boolean {
    const now = performance.now(); if (now - this.lastDraw < 1000 / 30) return false; this.lastDraw = now;
    this.warm(car);
    const gear = car.gear > 0 ? String(Math.min(9, car.gear)) : car.gear < 0 ? 'R' : 'N';
    const f = this.fields(car, hud), key = gear + '|' + f.map(q => q.label + q.unit + q.value).join('|');
    if (key === this.shown) return false;
    this.shown = key; this.paint(gear, f); return true;
  }

  private warm(car: CarState) {
    const dt = car.t - this.lastT; this.lastT = car.t; if (!(dt > 0 && dt < 1)) return;                 // put back to the start, paused …
    const work = .55 * Math.min(1, car.rpm / 6800) + .45 * car.throttle, air = Math.min(1, Math.abs(car.speed) / 25);
    this.water += (84.6 + 6.2 * work - 1.1 * air - this.water) * dt / 14; this.oil += (97.6 + 8.2 * work - 1.4 * air - this.oil) * dt / 22;
  }

  private fields(car: CarState, hud: HudState): Field[] {
    const n = hud.splits.reduce((a, q) => a + (q.time > 0 ? 1 : 0), 0);
    if (n > this.splits && hud.phase === 'drive') this.splitUntil = hud.time + 3.2;
    if (n < this.splits) this.splitUntil = -1;
    this.splits = n;
    if (hud.phase === 'countdown') return [{ label: 'REV', unit: 'rpm', value: String(Math.round(car.rpm / 50) * 50) }, { label: 'BOOST', unit: 'bar', value: (1.4 * car.boost).toFixed(1) }];
    if (hud.phase === 'finish') { const t = hud.result?.time ?? hud.time; return [{ label: 'STAGE', unit: 'min', value: clock(t, 1) }, hud.result?.previousBest ? { label: 'DIFF', unit: 's', value: diff(t - hud.result.previousBest) } : { label: 'OIL', unit: '°C', value: this.oil.toFixed(0) }]; }
    if (hud.phase === 'drive' && hud.time < this.splitUntil) { const q = hud.splits[n - 1]; return [{ label: 'SPLIT ' + n, unit: 's', value: clock(q.time, 1) }, q.delta === null ? { label: 'OIL', unit: '°C', value: this.oil.toFixed(0) } : { label: 'DIFF', unit: 's', value: diff(q.delta) }]; }
    return [{ label: 'H2O', unit: '°C', value: this.water.toFixed(0) }, { label: 'OIL', unit: '°C', value: this.oil.toFixed(0) }];
  }

  private paint(gear: string, f: Field[]) {
    const c = this.ctx; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = DARK; c.fillRect(0, 0, W, H);
    this.text(gear, GEAR.x, GEAR.y, GEAR.size, 'center', BRIGHT);
    f.forEach((q, i) => {
      const y = ROWS[i]; c.fillStyle = DIM; c.beginPath(); c.roundRect((BAR.x - X0) * K, (Y1 - (y + BAR.dy) - BAR.h / 2) * K, BAR.w * K, BAR.h * K, BAR.r * K); c.fill();
      this.text(q.label, LABEL.x, y + BAR.dy, LABEL.size, 'left', DARK); this.text(q.unit, LABEL.right, y + BAR.dy, LABEL.size, 'right', DARK); this.text(q.value, VALUE.right, y + VALUE.dy, VALUE.size, 'right', BRIGHT);
    });
  }

  private text(s: string, x: number, y: number, size: number, align: 'left' | 'center' | 'right', color: string) {
    let w = 0; for (const ch of s) w += (DASH_FONT[ch] ?? DASH_FONT[' '])[0];
    const c = this.ctx, k = size * K / 1000; let px = (x - X0) * K - (align === 'left' ? 0 : align === 'right' ? w * k : w * k / 2); const py = (Y1 - y + DASH_BASELINE * size) * K; c.fillStyle = color;
    for (const ch of s) {
      const g = DASH_FONT[ch] ?? DASH_FONT[' ']; let p = this.glyphs.get(ch); if (!p) this.glyphs.set(ch, p = new Path2D(g[1]));
      c.setTransform(k, 0, 0, k, px, py); c.fill(p); px += g[0] * k;
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }
}
