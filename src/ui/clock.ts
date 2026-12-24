/** The marshal's clock at the start line: the hand jumps through the last five seconds, then the stage is open. */
import { Flag, Txt, h, markup } from './dom';

const R = 100, dot = (a: number, r: number) => [(Math.sin(a) * r).toFixed(2), (-Math.cos(a) * r).toFixed(2)].join(' ');

export class StartClock {
  readonly el = h('div', 'clock'); private hand: SVGElement; private n = new Txt(); private show: Flag; private go: Flag; private last = NaN;
  constructor() {
    let t = ''; for (let i = 0; i < 60; i++) { const a = i * Math.PI / 30, big = i % 5 === 0; t += `<path class="${big ? 'big' : ''}" d="M${dot(a, R - 7)}L${dot(a, R - (big ? 19 : 14))}"/>`; }
    // the last five seconds as a piece of barrier tape along the edge
    let s = ''; for (let i = 0; i < 5; i++) { const a0 = (i - 5) * Math.PI / 30, a1 = a0 + Math.PI / 30, o = R - 3, q = R - 22; s += `<path class="${i % 2 ? 'white' : 'red'}" d="M${dot(a0, q)}L${dot(a0, o)}A${o} ${o} 0 0 1 ${dot(a1, o)}L${dot(a1, q)}A${q} ${q} 0 0 0 ${dot(a0, q)}Z"/>`; }
    const face = markup(`<svg viewBox="-104 -104 208 208"><circle class="face" r="102"/>${t}${s}<g class="hand"><path d="M-2.6 -52L-2.6 -84L0 -94L2.6 -84L2.6 -52Z"/></g></svg>`);
    this.hand = face.querySelector('.hand')!; this.el.append(face, h('b', '', '')); this.el.lastElementChild!.append(this.n.node); this.show = new Flag(this.el, 'on'); this.go = new Flag(this.el, 'go');
  }
  /** seconds left (whole or with fraction), 0 = go; null = hidden */
  set(left: number | null) {
    this.show.set(left !== null); if (left === null) return;
    const n = Math.max(0, Math.ceil(left - 1e-3)); if (n !== this.last) { this.last = n; this.hand.style.transform = `rotate(${-n * 6}deg)`; this.n.set(n ? String(n) : 'GO'); this.go.set(!n); }
  }
}
