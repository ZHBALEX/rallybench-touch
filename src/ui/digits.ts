/** Figures that change many times a second. Each figure is a strip that is only moved (transform), so the browser never has to lay out text while the car is moving. */
import { h } from './dom';

class Strip {
  readonly el = h('i', 'strip'); private last = NaN;
  constructor(figures: string[]) { for (const f of figures) this.el.append(h('b', '', f)); }
  set(row: number) { if (row !== this.last) { this.last = row; this.el.style.transform = `translateY(${-row}em)`; } }
}
const cell = (s: Strip) => h('span', 'digit', s.el), UP = '0123456789'.split('');

/** Clock. layout: every digit is the highest figure of its place, everything else stays as it is: "9:59.9". */
export class Counter {
  readonly el = h('span', 'counter'); private places: { s: Strip; n: number }[] = [];
  constructor(layout: string) { for (const c of layout) { if (!/\d/.test(c)) { this.el.append(h('span', 'sep', c)); continue; } const n = +c + 1, s = new Strip(UP.slice(0, n)); this.places.unshift({ s, n }); this.el.append(cell(s)); } }
  /** v in units of the last place */
  set(v: number) { let n = Math.floor(v + 1e-6); for (const p of this.places) { p.s.set(n % p.n); n = Math.floor(n / p.n); } }
}

/** Whole number, right aligned, without zeros in front. */
export class Digits {
  readonly el = h('span', 'digits'); private strips: Strip[] = [];
  constructor(count: number) { for (let i = count - 1; i >= 0; i--) { const s = new Strip(['', ...UP]); this.strips[i] = s; this.el.append(cell(s)); } }
  set(v: number) { let n = Math.max(0, Math.round(v)); for (let i = 0; i < this.strips.length; i++) { this.strips[i].set(n || !i ? n % 10 + 1 : 0); n = Math.floor(n / 10); } }
}
