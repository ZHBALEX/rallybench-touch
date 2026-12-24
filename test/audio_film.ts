/** The drive of the film (audio_run.json) as states of the car, for the test page and for the renderer. */
import type { CarEvent, CarEventType, CarState, Weather, WheelState } from '../src/types.ts';

export interface RunFile { hz: number; rows: number; columns: Record<string, { scale: number; data: number[] }>; events: [t: number, type: CarEventType, strength: number, side: number, wheel: number][] }
const wheel = (): WheelState => ({ spin: 0, spinVel: 0, steer: 0, heave: 0, x: 0, y: 0, z: 0, contact: true, load: 2673, slipLong: 0, slipLat: 0, water: 0, dirt: 0, soft: 0 });
export const newCar = (): CarState => ({ t: 0, s: 0, d: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, pitchRate: 0, rollRate: 0, speed: 0, ax: 0, ay: 0, az: 0, steerWheel: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, gear: 1, rpm: 1050, boost: 0, limiter: false, shifting: false, wheels: [wheel(), wheel(), wheel(), wheel()], headYaw: 0, headPitch: 0, headRoll: 0, shifter: 0 });
export const newWeather = (): Weather => ({ rain: .8, sun: 0, sunAzimuth: 0, sunElevation: 0, fog: 1, sky: 1 });

export class FilmRun {
  readonly seconds: number; readonly car = newCar(); readonly weather = newWeather(); wiperPhase = 0; readonly events: CarEvent[] = []; private f: RunFile; private shift = -9; private long = 0; private last = -1;
  constructor(f: RunFile) { this.f = f; this.seconds = (f.rows - 1) / f.hz; }
  /** State at time t, and what has happened since the last call. */
  at(t: number): CarState {
    const f = this.f, c = this.car, q = Math.min(Math.max(t * f.hz, 0), f.rows - 1.001), i = q | 0, u = q - i, g = (k: string) => { const a = f.columns[k]; return (a.data[i] + (a.data[i + 1] - a.data[i]) * u) * a.scale; }, n = (k: string) => f.columns[k].data[u < .5 ? i : i + 1];
    c.t = t; c.s = g('s'); c.d = g('d'); c.x = g('x'); c.y = g('y'); c.z = g('z'); c.yaw = g('yaw'); c.vx = g('vx'); c.vy = g('vy'); c.speed = Math.hypot(c.vx, c.vy); c.ax = g('ax'); c.ay = g('ay'); c.az = g('az'); c.rpm = g('rpm'); c.throttle = g('throttle'); c.boost = g('boost'); c.gear = n('gear'); c.clutch = g('clutch'); c.limiter = n('limiter') > 0; this.weather.rain = g('rain'); this.wiperPhase = n('wiper') * f.columns.wiper.scale; const slide = Math.tan(g('slide')) * c.speed;
    for (let k = 0; k < 4; k++) { const w = c.wheels[k]; w.load = g('load' + k); w.contact = w.load > 0; w.water = g('water' + k); w.dirt = g('dirt' + k); w.slipLat = slide; }
    this.events.length = 0; if (t < this.last || this.last < 0) this.last = t; for (const [x, type, strength, side, w] of f.events) if (x > this.last && x <= t) { this.events.push({ type, t: x, strength, side, wheel: w }); if (type === 'shiftUp' || type === 'shiftDown') { this.shift = x; this.long = type === 'shiftUp' ? .083 : .165; } } this.last = t; c.shifting = t >= this.shift && t < this.shift + this.long; return c;
  }
}
