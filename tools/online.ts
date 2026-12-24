/**
 * The server's side of src/net/online.ts, for tools/serve.ts and the dev server: who has the game open right now. Everything lies in memory and is forgotten after 75 s.
 * Not made for Cloudflare Pages: there every sign of life would be a call and a written row, 2,880 a day for every page that stays open.
 */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { createHash, randomBytes } from 'node:crypto';
import { GONE } from '../src/net/online.ts';

/** Visits that one address may have at the same time (a class room, a provider that puts many customers behind one address), and all together: nobody can drive the number or the memory up without limit. */
const FROM_ONE = 64, ALL = 100_000;

export class Crowd {
  /** visit -> when it was last heard of and from where. A sign of life puts it at the end, so the oldest always come first. */
  visits = new Map(); from = new Map(); salt = randomBytes(16); now;
  constructor(now = Date.now) { this.now = now; }
  get n() { this.sweep(); return this.visits.size; }
  /** The text that a browser has sent. Answer: how many are here, or null when it makes no sense. */
  hear(text, address) {
    let o; try { o = JSON.parse(text); } catch { return null; } if (typeof o?.id !== 'string' || !/^[0-9a-f]{16}$/.test(o.id)) return null; this.sweep();
    const old = this.visits.get(o.id); if (old) this.drop(o.id, old.who); if (o.gone === true) return this.visits.size;
    // the address itself is not kept, only a one-way number of it that means nothing after a restart
    const who = old?.who ?? createHash('sha256').update(this.salt).update(address).digest('base64url').slice(0, 16), k = this.from.get(who) ?? 0;
    if (k < FROM_ONE && this.visits.size < ALL) { this.visits.set(o.id, { at: this.now(), who }); this.from.set(who, k + 1); } return Math.max(1, this.visits.size);
  }
  drop(id, who) { this.visits.delete(id); const k = this.from.get(who) - 1; if (k > 0) this.from.set(who, k); else this.from.delete(who); }
  sweep() { const end = this.now() - GONE; for (const [id, v] of this.visits) { if (v.at > end) return; this.drop(id, v.who); } }
}
