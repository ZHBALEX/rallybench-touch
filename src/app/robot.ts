/** Scripted keys (?keys=ArrowUp:0-9,KeyC:4,ArrowLeft:3.2-3.9): the same events as from a keyboard, at given seconds after the start. For repeatable tests. */
export class Robot {
  private plan: { t: number; code: string; down: boolean }[] = []; private at = 0;
  constructor(script: string) {
    for (const s of script.split(',')) { const [code, when = '0'] = s.trim().split(':'); if (!code) continue; const [a, b] = when.split('-').map(Number); this.plan.push({ t: a, code, down: true }, { t: Number.isFinite(b) ? b : a + .08, code, down: false }); } this.plan.sort((p, q) => p.t - q.t);
  }
  get done() { return this.at >= this.plan.length; }
  /** t = seconds after the start */
  update(t: number) { while (this.at < this.plan.length && this.plan[this.at].t <= t) { const p = this.plan[this.at++]; document.body.dispatchEvent(new KeyboardEvent(p.down ? 'keydown' : 'keyup', { code: p.code, key: p.code.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true })); } }
}
