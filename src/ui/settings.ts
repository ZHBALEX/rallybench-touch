/** The rows of the settings page, and the place where the settings are kept between visits. */
import { DEFAULT_SETTINGS, type Settings } from '../types';
import { clamp } from './format';
import { mobileRender } from '../core/texture-budget';

const KEY = 'trollvei84.settings';
/** Graphics and sharpness follow from the measurement at the start until somebody chooses them. Before that they are not kept: a visit while the computer was busy would set them for good. The first version kept them with every other change (no `v` in the entry); of those only what the measurement cannot have chosen counts. */
let own = false;
export const chosen = () => own;

/** Settings of the last visit, or the defaults. Unknown or damaged values are ignored. */
export function loadSettings(): Settings {
  const s: any = { ...DEFAULT_SETTINGS };
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); own = o.v === 2 ? 'quality' in o : o.quality === 'ultra' || (o.maxPixels ?? 2560) !== 2560; for (const r of ROWS) if (r.key in o && r.valid(o[r.key]) && (own || (r.key !== 'quality' && r.key !== 'maxPixels'))) s[r.key] = o[r.key]; } catch { /* private window */ }
  return s;
}
/** before = what they were: tells whether somebody has just chosen the graphics or the sharpness */
export function saveSettings(s: Settings, before = s) { own ||= s.quality !== before.quality || s.maxPixels !== before.maxPixels; const { quality, maxPixels, ...rest } = s; try { localStorage.setItem(KEY, JSON.stringify({ v: 2, ...(own ? s : rest) })); } catch { /* private window */ } }

interface Base { key: keyof Settings; label: string; help: string; group?: string }
export interface Choice extends Base { kind: 'choice'; options: [value: any, label: string][]; valid(v: any): boolean }
export interface Scale extends Base { kind: 'scale'; min: number; max: number; step: number; text(v: number): string; valid(v: any): boolean }
export type Row = Choice | Scale;

const choice = (key: keyof Settings, label: string, options: [any, string][], help: string, group?: string): Choice => ({ kind: 'choice', key, label, options, help, group, valid: v => options.some(o => o[0] === v) });
const scale = (key: keyof Settings, label: string, min: number, max: number, step: number, text: (v: number) => string, help: string, group?: string): Scale => ({ kind: 'scale', key, label, min, max, step, text, help, group, valid: v => typeof v === 'number' && v >= min && v <= max });
const percent = (v: number) => v < .005 ? 'Off' : Math.round(v * 100) + ' %';

export const ROWS: Row[] = [
  choice('quality', 'Graphics', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], 'Forest, reflections and light. High is the look of the film.', 'Picture'),
  choice('maxPixels', 'Sharpness', mobileRender() ? [[720, '720 px'], [960, '960 px'], [1152, '1152 px'], [1280, '1280 px']] : [[1280, '1280 px'], [1600, '1600 px'], [1920, '1920 px'], [2560, '2560 px'], [3840, '3840 px']], 'Longest side of the rendered picture. The first thing to lower on a weak graphics card.'),
  scale('motionBlur', 'Motion blur', 0, 1, .1, percent, '100 % is the open shutter of the film camera.'),
  scale('grain', 'Film grain', 0, 1, .1, percent, 'Grain of the film stock.'),
  scale('fov', 'Field of view', 50, 90, 2, v => v + '°', 'The camera of the film has 66°.'),
  scale('cameraShake', 'Camera shake', 0, 1, .1, percent, 'The camera is bolted to the roll cage.'),
  choice('gearbox', 'Gearbox', [['auto', 'Automatic'], ['manual', 'Manual']], 'Six gears. Manual: you change them yourself.', 'Driving'),
  scale('steeringHelp', 'Steering help', 0, 1, .1, percent, 'Helps to catch a slide. Off is for wheels and brave people.'),
  choice('units', 'Units', [['km/h', 'km/h'], ['mph', 'mph']], 'Speed and distance.'),
  choice('ghost', 'Ghost', [[true, 'On'], [false, 'Off']], 'Your best run drives along as a car of light.'),
  choice('hud', 'Instruments', [[true, 'On'], [false, 'Off']], 'Off: only the car, the road and the time at the finish.'),
  scale('volume', 'Volume', 0, 1, .1, percent, 'Everything you hear.', 'Sound'),
  scale('engineVolume', 'Engine', 0, 1, .1, percent, 'Engine, turbo, gearbox.'),
  scale('effectsVolume', 'Road and rain', 0, 1, .1, percent, 'Tyres, stones, water, wiper.'),
];

if (mobileRender()) {
  ROWS.splice(2, 0, choice('frameLimit', 'Frame limit', [[30, '30 FPS'], [60, '60 FPS'], [0, 'Auto']],
    '60 FPS targets smooth driving. 30 FPS saves power. Auto follows the display and available GPU time.'));
}

/** One step to the left or right; choices stop at the ends. */
export function change(s: Settings, r: Row, dir: number): Settings {
  const v: any = s[r.key]; let n: any;
  if (r.kind === 'choice') { const i = r.options.findIndex(o => o[0] === v); n = r.options[clamp(i + dir, 0, r.options.length - 1)][0]; }
  else n = clamp(Math.round((Math.round(v / r.step) + dir) * r.step * 1000) / 1000, r.min, r.max);
  return { ...s, [r.key]: n };
}
