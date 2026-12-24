/** The whole game for work on the car seen from outside: same parameters as the game (src/app/params.ts).
 *    /test/outside.html?s=300&cam=chase
 *  Shader files with the names of src/render/wgsl/outside*.wgsl that lie in test/outside_wip/wgsl take the place of the published ones (wip=0: they do not).
 *    off=shade,glow,wheels,tracks: switches of Outside.options      lamps=0..1: head lamps, pod and tail lamps      brake=0..1 */
import { App } from '../src/app/app';
import { readParams } from '../src/app/params';
import { Scene } from '../src/app/scene';

const q = new URLSearchParams(location.search);
const live = import.meta.glob<string>('../src/render/wgsl/outside*.wgsl', { query: '?raw', import: 'default', eager: true }), mine = import.meta.glob<string>('./outside_wip/wgsl/outside*.wgsl', { query: '?raw', import: 'default', eager: true }), name = (p: string) => p.split('/').pop()!;
const swaps = q.get('wip') === '0' ? [] : Object.entries(mine).map(([p, b]) => ({ name: name(p), a: Object.entries(live).find(l => name(l[0]) === name(p))?.[1] ?? '', b, used: 0 })).filter(s => s.a && s.a !== s.b);
const make = GPUDevice.prototype.createShaderModule;
GPUDevice.prototype.createShaderModule = function (d) { let code = d.code; for (const s of swaps) if (code.includes(s.a)) { code = code.replace(s.a, () => s.b); s.used++; } return make.call(this, { ...d, code }); };
(window as any).__swaps = swaps;

const load = Scene.prototype.load;
Scene.prototype.load = async function (this: Scene, ...a) {
  await load.apply(this, a); const R = this.R as any, part = R.parts.find((p: any) => p.name === 'outside'); (window as any).__outside = part;
  for (const k of (q.get('off') ?? '').split(',')) if (part && k in part.options) part.options[k] = false;
  if (q.has('lamps') || q.has('brake')) { const on = +(q.get('lamps') ?? 1), prepare = R.prepare.bind(R); R.prepare = (i: any) => { i.lamps = { head: on, aux: on, tail: on }; if (q.has('brake') && i.state) i.state.brake = +q.get('brake')!; prepare(i); }; }
};
new App(document.getElementById('view') as HTMLCanvasElement, readParams()).start();
