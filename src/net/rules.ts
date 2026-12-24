/** What a run must look like to stand in the table of the world: one truth for the game, the server and the tests. No DOM, nothing of the game. */
import { cleanName } from './name.ts';
import { isRude } from './rude.ts';

/** Lines of the table that everybody gets. */
export const TOP = 100;
/** Largest body of a request, bytes: a quarter of an hour with a gamepad fits. */
export const MAX_BODY = 170000;
/** Metres: start line, the three splits, finish (src/game/stage.ts). */
export const LINES = [10, 401, 802, 1203, 1500];
/** The car is never faster than this, m/s, not even downhill; LAUNCH = seconds that every car loses while it gets going. */
const VMAX = 44, LAUNCH = 2.2, LONGEST = 15 * 60e3 + 600e3;

/** A run as it goes over the wire. Times in milliseconds; splits without the penalties, time with them; pen in seconds, top in m/s, help in per cent. */
export interface Run { name: string; time: number; splits: number[]; pen: number; top: number; gear: 'auto' | 'manual'; help: number }
/** board = number of the physics (src/game/record.ts, fingerprint): times of another car or another stage cannot be compared, so they get a table of their own. record = what the driver did, to drive the run again. */
export interface Post extends Run { board: number; id: string; record: string }
/** A line of the table. tag: lets a browser find its own lines; day since 1970; ok: the run was driven again and the time is right. */
export interface Line extends Run { tag: string; day: number; ok: boolean }
/** The table: the best lines, how many drivers there are, and how many of them needed how many tenths of a second. */
export interface Board { board: number; n: number; top: Line[]; hist: [tenth: number, n: number][] }

const whole = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= a && v <= b;
/** The run of a result: rounded like the time card, cut and not rounded up. */
export const cut = (seconds: number) => Math.floor(seconds * 1000 + 1e-6);

/** Is this a run that can have happened? Returns it in a clean form, or why not. */
export function checkPost(o: any): { run: Post } | { error: string } {
  const no = (error: string) => ({ error }); if (!o || typeof o !== 'object') return no('no run'); if (!whole(o.board, 0, 65535)) return no('board'); if (typeof o.id !== 'string' || !/^[0-9a-f]{32}$/.test(o.id)) return no('id'); if (typeof o.record !== 'string' || o.record.length < 8 || !/^[\w-]+$/.test(o.record)) return no('record');
  const name = cleanName(o.name); if (!name) return no('name'); if (o.gear !== 'auto' && o.gear !== 'manual') return no('gear'); if (!whole(o.help, 0, 100)) return no('help'); const bad = checkTimes(o); if (bad) return no(bad);
  return { run: { board: o.board, id: o.id, record: o.record, name: isRude(name) ? neutral(o.id) : name, time: o.time, splits: [...o.splits], pen: o.pen, top: Math.round(o.top * 100) / 100, gear: o.gear, help: o.help } };
}
/** '' = splits, time, penalties and speeds fit together. */
export function checkTimes(o: any): string {
  if (!whole(o.time, 1, LONGEST)) return 'time'; if (!whole(o.pen, 0, 600) || o.pen % 5) return 'penalties'; if (!Array.isArray(o.splits) || o.splits.length !== 3 || !o.splits.every((t: unknown) => whole(t, 1, LONGEST))) return 'splits'; if (typeof o.top !== 'number' || !(o.top > 0 && o.top <= VMAX)) return 'top speed';
  const drive = o.time - o.pen * 1000, at = [0, ...o.splits, drive]; for (let i = 1; i < 5; i++) if ((at[i] - at[i - 1]) / 1000 < (LINES[i] - LINES[i - 1]) / VMAX + (i === 1 ? LAUNCH : 0)) return 'too fast'; return o.top < (LINES[4] - LINES[0]) / (drive / 1000) - .1 ? 'slower than its average' : '';
}
/** Name for somebody whose own name cannot stand in public; always the same for the same browser. */
export const neutral = (id: string) => 'Driver ' + (1000 + parseInt(id.slice(0, 7), 16) % 9000);

/** Public mark of a driver, made of the secret number and the name (cyrb53, 53 bits): enough to find the own line, of no use to find the number. */
export function tagOf(id: string, name: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57; for (const ch of id + name) { const c = ch.codePointAt(0)!; a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Place of a time, 1 = first: exact as long as it is in the table, below that from the number of drivers per tenth of a second. */
export function placeOf(b: Board, time: number, tag = ''): number {
  const mine = b.top.findIndex(l => l.tag === tag && l.time === time); if (mine >= 0) return mine + 1; const others = b.top.filter(l => l.tag !== tag), last = b.top.at(-1); if (!last || b.top.length < TOP || time < last.time) return others.filter(l => l.time <= time).length + 1;
  const bin = Math.floor(time / 100); let k = 0; for (const [t, n] of b.hist) k += t < bin ? n : t === bin ? Math.floor(n * (time % 100) / 100) : 0; return Math.max(b.top.length, k) + 1;
}
