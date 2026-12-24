/** Building blocks of the pages: the list with the road sign as cursor, the rows of the settings, key caps. */
import type { Settings } from '../types';
import { h, markup } from './dom';
import { ROWS, change, type Row } from './settings';
import { activate } from './activate';
import { sign } from './sign';

export type Nav = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'del';
export interface Item { label: string; note?: string; drive?: boolean; run(): void }

/** Vertical list; the chosen entry stands on a road sign. */
export class List {
  readonly el = h('div', 'list'); index = 0; private buttons: HTMLButtonElement[]; private plate: HTMLElement;
  constructor(readonly items: Item[], width = 480, private row = 72) {
    this.plate = h('div', 'cursor'); this.plate.append(sign(width, row)); this.el.append(this.plate); this.el.style.setProperty('--row', row / 100 + 'rem'); this.el.style.width = width / 100 + 'rem';
    this.buttons = items.map((it, i) => { const b = h('button', 'item', h('span', '', it.label), it.note ? h('small', '', it.note) : null); b.type = 'button'; b.addEventListener('pointermove', () => this.select(i)); const choose = () => { this.select(i); it.run(); }; if (it.drive) activate(b, choose); else b.addEventListener('click', choose); this.el.append(b); return b; });
    this.select(0, false);
  }
  note(i: number, text: string) { const b = this.buttons[i]; let s = b.querySelector('small'); if (!s) b.append(s = h('small')); s.textContent = text; }
  label(i: number, text: string) { this.buttons[i].firstElementChild!.textContent = text; }
  select(i: number, focus = true) { this.index = i; this.plate.style.transform = `translateY(${i * this.row / 100}rem)`; this.buttons.forEach((b, k) => { b.classList.toggle('sel', k === i); b.tabIndex = k === i ? 0 : -1; }); if (focus) this.buttons[i].focus({ preventScroll: true }); }
  nav(n: Nav): boolean {
    const k = this.items.length; if (n === 'up') this.select((this.index + k - 1) % k); else if (n === 'down') this.select((this.index + 1) % k); else if (n === 'ok') this.items[this.index].run(); else return false; return true;
  }
}

/** Settings as rows: name on the left, on the right a value between arrows or a scale with a pointer. */
export class SettingsRows {
  readonly el = h('div', 'rows'); index = 0; private rows: { r: Row; el: HTMLElement; paint(): void }[] = [];
  constructor(private value: Settings, private changed: (s: Settings) => void, private help: (r: Row) => void) {
    let group = this.el;
    ROWS.forEach((r, i) => {
      if (r.group) this.el.append(group = h('div', 'group', h('h3', '', r.group)));
      const val = h('span', 'value'), box = h('div', 'control'), el = h('div', 'row', h('span', 'name', r.label), box); el.tabIndex = -1; el.setAttribute('role', r.kind === 'scale' ? 'slider' : 'listbox'); el.setAttribute('aria-label', r.label);
      const arrow = (d: number) => { const b = h('button', 'nudge ' + (d < 0 ? 'less' : 'more')); b.type = 'button'; b.tabIndex = -1; b.setAttribute('aria-label', d < 0 ? 'less' : 'more'); b.append(markup('<svg viewBox="0 0 10 16"><path d="M1 1L9 8L1 15Z"/></svg>')); b.addEventListener('click', () => { this.select(i); this.step(d); }); return b; };
      const less = arrow(-1), more = arrow(1), ends = (a: boolean, b: boolean) => { less.classList.toggle('end', a); more.classList.toggle('end', b); }; let paint: () => void;
      if (r.kind === 'choice') { box.append(less, val, more); paint = () => { const k = r.options.findIndex(o => o[0] === this.value[r.key]); val.textContent = r.options[k]?.[1] ?? String(this.value[r.key]); ends(k <= 0, k >= r.options.length - 1); }; }
      else {
        // a scale like on an instrument: ticks, a line up to the pointer
        const n = Math.round((r.max - r.min) / r.step), ticks = Array.from({ length: n + 1 }, (_, k) => `M${(k / n * 200).toFixed(1)} ${k % 5 ? 8 : 3}V17`).join(''), scale = markup(`<svg class="scale" viewBox="-6 0 212 24"><path class="ticks" d="${ticks}"/><path class="done" d="M0 17H200"/><path class="pointer" d="M0 17L-6.5 24H6.5Z M-1.5 0H1.5V18H-1.5Z"/></svg>`), ptr = scale.querySelector<SVGElement>('.pointer')!, done = scale.querySelector<SVGElement>('.done')!;
        const at = (e: PointerEvent) => { const b = scale.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width * 212 - 6) / 200; this.put(Math.round(x * n) * r.step + r.min); };
        scale.addEventListener('pointerdown', e => { this.select(i); scale.setPointerCapture(e.pointerId); at(e); }); scale.addEventListener('pointermove', e => { if (scale.hasPointerCapture(e.pointerId)) at(e); }); box.append(less, scale, more, val); box.classList.add('has-scale');
        paint = () => { const v = this.value[r.key] as number, f = (v - r.min) / (r.max - r.min); ptr.style.transform = `translateX(${(f * 200).toFixed(2)}px)`; done.style.transform = `scaleX(${f.toFixed(4)})`; val.textContent = r.text(v); el.setAttribute('aria-valuenow', String(v)); ends(v <= r.min, v >= r.max); };
      }
      el.addEventListener('pointermove', () => { if (this.index !== i) this.select(i); }); this.rows.push({ r, el, paint }); group.append(el); paint();
    });
    this.select(0, false);
  }
  set(s: Settings) { this.value = s; for (const r of this.rows) r.paint(); }
  select(i: number, focus = true) { this.index = i; this.rows.forEach((r, k) => r.el.classList.toggle('sel', k === i)); if (focus) { const e = this.rows[i].el; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'nearest' }); } this.help(this.rows[i].r); }
  private step(d: number) { this.apply(change(this.value, this.rows[this.index].r, d)); }
  private put(v: number) { const r = this.rows[this.index].r; if (r.kind === 'scale') this.apply({ ...this.value, [r.key]: Math.round(Math.min(r.max, Math.max(r.min, v)) * 1000) / 1000 }); }
  private apply(s: Settings) { const k = this.rows[this.index].r.key; if (s[k] === this.value[k]) return; this.value = s; this.rows[this.index].paint(); this.changed(s); }
  nav(n: Nav): boolean {
    const k = this.rows.length; if (n === 'up') this.select((this.index + k - 1) % k); else if (n === 'down') this.select((this.index + 1) % k); else if (n === 'left') this.step(-1); else if (n === 'right') this.step(1);
    else if (n === 'ok') { const r = this.rows[this.index].r; if (r.kind === 'choice') { const i = r.options.findIndex(o => o[0] === this.value[r.key]); this.apply({ ...this.value, [r.key]: r.options[(i + 1) % r.options.length][0] }); } } else return false; return true;
  }
}

const ARROWS: Record<string, string> = { '←': 'M13 8H3M7 4L3 8L7 12', '→': 'M3 8H13M9 4L13 8L9 12', '↑': 'M8 13V3M4 7L8 3L12 7', '↓': 'M8 3V13M4 9L8 13L12 9' };
/** Key caps: "← → / A D" makes caps for every word, "/" becomes "or"; a word in small letters stays a word. */
export function keys(text: string): HTMLElement {
  const e = h('span', 'keys'); for (const w of text.split(' ')) e.append(w === '/' || /^[a-z]/.test(w) ? h('span', 'or', w === '/' ? 'or' : w) : ARROWS[w] ? h('kbd', 'ar', markup(`<svg viewBox="0 0 16 16"><path d="${ARROWS[w]}"/></svg>`)) : h('kbd', '', w.replace('_', ' '))); return e;
}
/** Buttons of a gamepad: letters are round, "_" stands for a space. */
export const pads = (text: string) => { const e = h('span', 'pads'); for (const w of text.split(' ')) e.append(h('i', /^[ABXY]$/.test(w) ? 'round' : '', w.replace('_', ' '))); return e; };
/** Key and what it does; with a gamepad in the hands its button is shown instead. */
export const hint = (k: string, text: string, pad = '') => h('span', 'hint', keys(k), pad ? pads(pad) : null, h('span', '', text));
