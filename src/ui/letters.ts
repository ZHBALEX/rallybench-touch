/** The name field of the entry form: one box for every letter, as on forms that somebody else has to read. A real text field lies on top of the boxes, invisible, so that every keyboard and clipboard works. */
import { NAME_MAX, places, typed } from '../net/name';
import { h, markup } from './dom';
import type { Nav } from './widgets';

/** What a gamepad can write, in the order of the wheel. */
const WHEEL = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ._-'];

export class Letters {
  readonly el = h('div', 'letters'); readonly input = h('input'); private boxes: HTMLElement[] = []; private wheel = h('span', 'wheel', markup('<svg class="up" viewBox="0 0 16 10"><path d="M8 0L16 10H0Z"/></svg>'), markup('<svg class="down" viewBox="0 0 16 10"><path d="M8 10L0 0H16Z"/></svg>')); private at = 0; private on = false;
  /** changed: after every change; neutral = the name that counts when nothing is written */
  constructor(value: string, private neutral: string, private changed: () => void) {
    const f = this.input; f.type = 'text'; f.value = value; f.maxLength = 60; f.autocomplete = 'off'; f.spellcheck = false; f.setAttribute('autocapitalize', 'words'); f.setAttribute('autocorrect', 'off'); f.setAttribute('enterkeyhint', 'go'); f.setAttribute('aria-label', 'Name on the time card'); f.name = 'nickname'; f.dataset.lpignore = f.dataset['1pIgnore'] = 'true';   // no help from programs that keep passwords
    for (let i = 0; i < NAME_MAX; i++) { const b = h('span', 'fig'); this.boxes.push(b); this.el.append(b); } this.el.append(f, this.wheel);
    f.addEventListener('input', e => { if (!(e as InputEvent).isComposing) this.tidy(); this.paint(); }); f.addEventListener('compositionend', () => { this.tidy(); this.paint(); }); for (const e of ['focus', 'blur', 'select', 'keyup']) f.addEventListener(e, () => this.paint());
    f.addEventListener('pointerdown', e => { e.preventDefault(); const r = this.el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width; this.go(Math.round(x * NAME_MAX - .2)); f.focus({ preventScroll: true }); }); document.addEventListener('selectionchange', this.moved); this.go(99);
  }
  /** somebody has typed a sign that no name may have */
  refused = () => {};
  get value() { return this.input.value; }
  private get list() { return places(this.input.value); }
  private moved = () => { if (!this.el.isConnected) document.removeEventListener('selectionchange', this.moved); else if (document.activeElement === this.input && !this.on) this.paint(); };
  /** Only signs that a name may have; the cursor stays behind the same letter. */
  private tidy() { const f = this.input, s = f.value, t = typed(s); if (s === t) return; if (places(s.replace(/\s+/g, ' ')).join('').length < s.replace(/\s+/g, ' ').length) this.refused(); const n = typed(s.slice(0, f.selectionStart ?? s.length)).length; f.value = t; f.setSelectionRange(Math.min(n, t.length), Math.min(n, t.length)); }
  /** Put the cursor in front of the letter i. */
  go(i: number) { const n = this.list.slice(0, Math.max(0, i)).join('').length; this.input.setSelectionRange(n, n); this.paint(); }
  private paint() {
    const a = this.list, f = this.input, empty = !f.value, show = empty && !this.on ? places(this.neutral) : a, cur = this.on ? this.at : Math.min(NAME_MAX - 1, places(f.value.slice(0, f.selectionStart ?? 0)).length), full = !this.on && a.length === NAME_MAX && (f.selectionStart ?? 0) >= f.value.length;
    this.el.classList.toggle('pale', empty && !this.on); this.el.classList.toggle('turn', this.on);
    this.boxes.forEach((b, i) => { const c = show[i] ?? ''; if (b.textContent !== c) { const t = h('b', 'inked', c); t.style.setProperty('--n', String(i)); b.replaceChildren(...c ? [t] : []); } b.classList.toggle('at', i === cur); b.classList.toggle('end', i === cur && full); });
    if (this.on) this.wheel.style.transform = `translateX(${this.boxes[cur].offsetLeft}px)`; this.changed();
  }

  // ------------------------------------------------------------------ with a gamepad: turn a wheel of letters in every box
  get turning() { return this.on; }
  turn(on: boolean) { this.on = on; if (on) this.at = Math.min(this.list.length, NAME_MAX - 1); else { this.input.value = typed(this.input.value).trimEnd(); this.go(99); } this.paint(); }
  /** false = the wheel is not needed any more */
  nav(n: Nav): boolean {
    const a = this.list, i = this.at, c = a[i]; if (n === 'back') { this.turn(false); return false; }
    if (n === 'up' || n === 'down') { const k = WHEEL.indexOf(c ?? ''), d = n === 'up' ? -1 : 1, first = !i || a[i - 1] === ' ' || a[i - 1] === '.'; a[i] = c === undefined || k < 0 ? (first ? 'A' : 'a') : WHEEL[(k + d + WHEEL.length) % WHEEL.length]; }
    else if (n === 'del') { if (c !== undefined) a.splice(i, 1); else if (i) { a.pop(); this.at--; } } else if (n === 'left') this.at = Math.max(0, i - 1); else if (c === undefined) { if (n === 'ok') { this.turn(false); return false; } } else this.at = Math.min(NAME_MAX - 1, i + 1);
    this.input.value = a.join(''); this.paint(); return true;
  }
}
