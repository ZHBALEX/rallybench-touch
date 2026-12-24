/**
 * Who drives: the name on the time card, a random number of this browser and whether the entry form is done. It stays in this browser. Name and number go to the server together with a run that is sent to the table of
 * the world (src/net/scores.ts); nothing else about the player is kept or sent.
 */
import { cleanName } from '../net/name';

export interface Driver { name: string; id: string; entered: boolean }
const KEY = 'trollvei84.driver';

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
/** For people who do not want to think of a name. */
const neutral = () => { const [a, b] = random(2); return 'Driver ' + (1000 + (a * 256 + b) % 9000); };

export function loadDriver(): Driver {
  let o: any = null; try { o = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* private window */ }
  return { name: cleanName(o?.name) || neutral(), id: /^[0-9a-f]{32}$/.test(o?.id) ? o.id : [...random(16)].map(b => b.toString(16).padStart(2, '0')).join(''), entered: o?.entered === true };
}
export function saveDriver(d: Driver) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private window */ } }
