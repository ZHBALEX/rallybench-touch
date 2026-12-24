/**
 * The entry form: the name on the time card, and in front of the first start the step that the author asks for (author.ts). Later the same form changes the name.
 *
 * Enter always means the road sign, whatever has the cursor, and every letter goes into the name. The big sign is a real link, so no browser blocks it. Whoever comes back from there, or waits a few seconds, is entered;
 * nothing is checked, so people who follow already get in the same way. There is no second button beside it: everybody sees the page of the author once. Works with keyboard, gamepad, mouse and touch.
 */
import { cleanName } from '../net/name';
import { AUTHOR, LOGO } from './author';
import { h, markup } from './dom';
import type { Driver } from './driver';
import { Letters } from './letters';
import { paper } from './paper';
import { sign } from './sign';
import { hint, type Nav } from './widgets';

/** Without a sign of the player's return the form goes on by itself after this time, ms: the other page may stand beside the game. */
const PATIENCE = 6000;
const REMOVE = 'Remove my times from the world table';
const TURN = [hint('', 'letter', 'Stick'), hint('', 'next', 'A'), hint('', 'delete', 'X'), hint('', 'done', 'B')];

export interface EntryEvents { /** a finished name, and the form is done */ save(name: string): void; /** the big sign was used and everything is there */ go(): void; back(): void }

export class EntryForm {
  readonly name = 'entry'; readonly el: HTMLElement; readonly field: Letters;
  private go: HTMLElement; private quiet = h('button', 'quiet', REMOVE); private rule = h('p', 'rule', h('span', '', '2 to 16 Latin letters or figures'), h('span', '', 'Name and best run go to the world table')); private keys = h('footer', 'hints'); private index = 1; private away = 0; private timer = 0; private asks: boolean;

  /** first = in front of the first start, else the form only changes the name; `about` = printed lines: what is driven */
  constructor(private driver: Driver, readonly first: boolean, about: [string, string][], private on: EntryEvents, private typing: boolean, /** takes the runs of this browser out of the table of the world; missing = there are none */ private wipe?: () => Promise<boolean>, localOnly = false) {
    if (localOnly) this.rule.lastElementChild!.textContent = 'Times stay on this device';
    paper(document.documentElement); this.asks = first && AUTHOR.ask; this.field = new Letters(driver.entered ? driver.name : '', driver.name, () => this.check());
    this.field.refused = () => { this.rule.classList.remove('bad'); void this.rule.offsetWidth; this.rule.classList.add('bad'); this.shown = performance.now(); };
    const sheet = h('div', 'paper form', h('header', '', h('div', '', h('h2', '', 'Entry form'), h('p', '', 'Trollvei 84, special stage 7')), h('span', 'box', '84')), h('p', 'th', 'Name on the time card'), this.field.el, this.rule, h('div', 'foot', ...about.map(([a, b]) => h('div', '', h('small', '', a), h('b', '', b)))), h('div', 'stamp', 'Accepted'));
    if (first) this.wipe = undefined; this.quiet.type = 'button'; this.quiet.addEventListener('click', () => { if (this.wipe) void this.remove(this.wipe); }); this.quiet.addEventListener('pointermove', () => this.select(2)); this.quiet.hidden = !this.wipe;
    this.go = this.big(); this.el = h('section', 'page side entry', sheet, this.go, this.quiet, this.keys); this.select(1); this.hints();
  }

  /** The sign: a link as long as somebody has to go there first, then a button. */
  private big(): HTMLElement {
    const text = h('span'), e = this.asks ? h('a', 'go', sign(815, 96), text) : h('button', 'go', sign(this.first ? 420 : 300, 96), text);
    if (e instanceof HTMLAnchorElement) { e.href = AUTHOR.follow; e.target = '_blank'; e.rel = 'noopener'; text.append(markup(LOGO), `Follow ${AUTHOR.name} to drive`); e.addEventListener('click', () => this.left()); e.addEventListener('auxclick', () => this.left()); }
    else { e.type = 'button'; text.append(this.first ? 'Start stage' : 'Save'); e.addEventListener('click', () => this.enter()); }
    e.addEventListener('pointermove', () => this.select(1)); return e;
  }
  /** The name that counts: what is written, or the neutral one when nothing is. '' = not finished */
  private get result() { return this.field.value.trim() ? cleanName(this.field.value) : this.driver.name; }
  private check() { if (!this.field) return; this.rule.classList.toggle('bad', performance.now() - this.shown < 600 || (!!this.field.value && !this.result && !this.field.turning && this.bad)); if (this.result) this.bad = false; }
  private bad = false; /** when a sign was refused */ private shown = -1e4;

  // ------------------------------------------------------------------ the way to the author and back
  private left() { const n = this.result; this.on.save(n || this.driver.name); this.away = performance.now(); clearTimeout(this.timer); this.timer = window.setTimeout(this.returned, PATIENCE); document.addEventListener('visibilitychange', this.returned); window.addEventListener('focus', this.returned); }
  private forget() { this.away = 0; clearTimeout(this.timer); document.removeEventListener('visibilitychange', this.returned); window.removeEventListener('focus', this.returned); }
  private returned = () => {
    if (!this.el.isConnected) return this.forget(); if (document.hidden || performance.now() - this.away < 300) return;
    this.forget(); this.asks = false; const old = this.go; this.go = this.big(); old.replaceWith(this.go); this.el.classList.add('accepted'); this.select(1); this.go.focus({ preventScroll: true });
  };
  private enter() { const n = this.result; if (!n) { this.bad = true; this.check(); this.select(0); return; } this.forget(); this.on.save(n); this.on.go(); }

  /** Asks once more, then the runs are gone. */
  private async remove(wipe: () => Promise<boolean>) { const q = this.quiet; if (!this.sure) { this.sure = true; q.textContent = 'Press again to remove them for good'; return; } this.sure = false; q.textContent = 'Removing'; q.textContent = await wipe() ? 'Your times are removed' : 'The world table cannot be reached now, try again later'; }
  private sure = false;

  // ------------------------------------------------------------------ choosing
  private select(i: number) { this.index = i; this.go.classList.toggle('sel', i === 1); this.quiet.classList.toggle('sel', i === 2); this.field.el.classList.toggle('sel', i === 0); }
  open() { if (this.typing) this.field.input.focus({ preventScroll: true }); else this.go.focus({ preventScroll: true }); }
  /** A letter came while something else had the cursor: it belongs to the name. */
  write() { if (document.activeElement !== this.field.input) { this.field.input.focus({ preventScroll: true }); this.field.go(99); } if (this.index !== 1) this.select(1); }
  /** Is the cursor of the keyboard in the name? */
  get writing() { return document.activeElement === this.field.input; }
  private hints() { const t = this.field.turning; this.keys.replaceChildren(...t ? TURN : [hint('↑ ↓', 'choose', 'Stick'), hint('Enter', 'go on', 'A'), hint('Esc', 'back', 'B')]); }
  nav(n: Nav, pad = false): boolean {
    if (this.field.turning) { if (!this.field.nav(n)) { this.select(1); this.hints(); } return true; }
    const last = this.quiet.hidden ? 1 : 2; if (n === 'back') this.on.back(); else if (n === 'up') this.select((this.index + last) % (last + 1)); else if (n === 'down') this.select((this.index + 1) % (last + 1)); else if (n !== 'ok') return false;
    else if (this.index === 0) { if (pad) { this.field.turn(true); this.hints(); } else this.select(1); } else if (this.index === 1) this.go.click(); else this.quiet.click();
    if (n === 'up' || n === 'down') { if (!pad && this.index === 0) this.field.input.focus({ preventScroll: true }); } return true;
  }
}
