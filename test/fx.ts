/** The whole application with a version of the effects that is not in the game yet: /test/fx.html?fx=/src/render/fx.ts&auto=1&s=770&cam=chase … */
import { App } from '../src/app/app';
import { readParams } from '../src/app/params';
import { Scene } from '../src/app/scene';

const q = new URLSearchParams(location.search), from = q.get('fx') ?? '/src/render/fx.ts', p = readParams(); p.no.push('fx');
const load = Scene.prototype.load; Scene.prototype.load = async function (loader, loading, without) {
  await load.call(this, loader, loading, without); const { Effects } = await import(/* @vite-ignore */ from), fx = new Effects(this.R); this.gpu.device.pushErrorScope('validation'); await fx.load(loader); const e = await this.gpu.device.popErrorScope(); if (e) console.error('fx:', e.message); this.parts.set('fx', fx); (window as any).__fx = fx; fx.skip = +(q.get('skip') ?? 0);
  // ?pop=.5: the exhaust goes off in every picture
  const pop = +(q.get('pop') ?? 0), write = (fx as any).write; if (pop) (fx as any).write = (i: any, ...a: unknown[]) => write.call(fx, { ...i, events: [...(i.events ?? []), { type: 'backfire', strength: pop }] }, ...a);
};
// ?freeze=1: the picture stays as it is after `frames` pictures
if (q.get('freeze') === '1') { const next = window.requestAnimationFrame.bind(window); let over = false; window.requestAnimationFrame = f => over ? 0 : next(t => { if (window.__ready) over = true; else f(t); }); }
new App(document.getElementById('view') as HTMLCanvasElement, p).start();
