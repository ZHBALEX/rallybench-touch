/**
 * The leaderboard: one address, runs as a Cloudflare Pages Function with a D1 database and, with the same code, in the local dev server (tools/scores_server.ts). docs/scores.md describes it.
 *
 *   GET    api/scores?board=N              the table (Board in src/net/rules.ts), one row of the database
 *   GET    api/scores?board=N&record=TAG   what the driver of a line did, to drive the run again (tools/check_runs.mjs)
 *   POST   api/scores                      a run (Post in src/net/rules.ts); only the best one of every driver is kept. Answer: the table
 *   DELETE api/scores  { id }              all runs of this browser
 */
import { MAX_BODY, TOP, checkPost, checkTimes, cut, tagOf, type Board, type Line, type Post } from '../../src/net/rules.ts';
import { read } from '../../src/game/record.ts';
import { MAKE } from '../../src/net/table.ts';

interface Statement { bind(...v: unknown[]): Statement; first<T = any>(): Promise<T | null>; all<T = any>(): Promise<{ results: T[] }>; run(): Promise<unknown> }
interface Database { prepare(sql: string): Statement; batch(list: Statement[]): Promise<unknown[]> }
/** SALT: any long secret text. CHECK = "1": every run is driven again before it counts. That takes .1 to .5 s of computing time, more than the free plan of Cloudflare allows; tools/check_runs.mjs does the same afterwards from any computer. */
export interface Env { DB: Database; SALT?: string; CHECK?: string; ASSETS?: { fetch(r: Request | string | URL): Promise<Response> } }
interface Context { request: Request; env: Env }

/** Improvements that one address may send in an hour: a class room with everybody on fire. The table is made anew when somebody gets into it, else once in a minute. */
const BRAKE = 120, FRESH = 60e3, HOUR = 3600e3;
const answer = (o: unknown, status = 200, more: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...more } });
const refuse = (error: string, status = 400) => answer({ error }, status);

export async function onRequest({ request, env }: Context): Promise<Response> {
  try {
    if (!env.DB) return refuse('no database', 503); const m = request.method; if (m === 'GET') return await get(request, env.DB); if (m === 'POST') return await post(request, env); if (m === 'DELETE') return await remove(request, env.DB); return refuse('method', 405);
  } catch (e) { console.error(e); return refuse('server', 500); }
}

// ------------------------------------------------------------------ the table
async function load(db: Database, board: number): Promise<Board & { at: number }> {
  const r = await db.prepare('SELECT top, hist, at FROM boards WHERE board = ?1').bind(board).first<{ top: string; hist: string; at: number }>(), hist: Board['hist'] = r ? JSON.parse(r.hist) : [];
  return { board, n: hist.reduce((k, b) => k + b[1], 0), top: r ? JSON.parse(r.top).map((l: any[]): Line => ({ tag: l[0], name: l[1], time: l[2], splits: [l[3], l[4], l[5]], pen: l[6], top: l[7], gear: l[8], help: l[9], day: l[10], ok: !!l[11] })) : [], hist, at: r?.at ?? 0 };
}
const show = ({ board, n, top, hist }: Board, more: Record<string, string> = {}) => answer({ board, n, top, hist }, 200, more);
const number = (s: string | null) => s !== null && /^\d{1,5}$/.test(s) && Number(s) < 65536 ? Number(s) : null;

async function get(request: Request, db: Database): Promise<Response> {
  const q = new URL(request.url).searchParams, board = number(q.get('board')), tag = q.get('record'); if (board === null) return refuse('board'); const cache = (globalThis as any).caches?.default, hit = await cache?.match(request); if (hit) return hit;
  if (tag !== null) { const r = /^\w{1,12}$/.test(tag) ? await db.prepare('SELECT record FROM records WHERE board = ?1 AND tag = ?2').bind(board, tag).first<{ record: string }>() : null; return r ? answer({ record: r.record }) : refuse('no such record', 404); }
  const r = show(await load(db, board), { 'Cache-Control': 'public, max-age=30' }); await cache?.put(request, r.clone()); return r;
}

// ------------------------------------------------------------------ a run
async function body(request: Request): Promise<any> { if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return null; const t = await request.text(); if (t.length > MAX_BODY) return null; try { return JSON.parse(t); } catch { return null; } }

async function post(request: Request, env: Env): Promise<Response> {
  const o = await body(request); if (!o) return refuse('body'); const c = checkPost(o); if ('error' in c) return refuse(c.error); let run = c.run; const db = env.DB, r = read(run.record), now = Date.now();
  // the record must belong to the run: same physics, as long as the time says (it ends with the picture in which the car crosses the line, not more than an eighth of a second later), and every key for "back to the road" cost five seconds
  const steps = r ? r.steps - r.countdown : 0, drive = (run.time / 1000 - run.pen) * 480; if (!r || r.physics !== run.board || steps - drive < -2 || steps - drive > 60 || r.changes.filter(x => x.back).length * 5 > run.pen) return refuse('record');
  if (!await allowed(request, env, now)) return refuse('too many', 429); let ok = false; if (env.CHECK === '1') { const again = await drive_(run, request, env); if (!again) return refuse('not driven'); ok = again !== run; run = again; }

  const { board, id, name, time } = run, tag = tagOf(id, name), old = await db.prepare('SELECT time FROM runs WHERE board = ?1 AND id = ?2 AND name = ?3').bind(board, id, name).first<{ time: number }>(), b = await load(db, board); if (old && old.time <= time) return show(b);
  const day = Math.floor(now / 864e5), enters = b.top.length < TOP || time < b.top[TOP - 1].time, bin = Math.floor(time / 100), gone = old ? Math.floor(old.time / 100) : -1, S = (sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
  const list = [S(`INSERT INTO runs (board, id, name, tag, time, s1, s2, s3, pen, top, gear, help, day, ok) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14) ON CONFLICT (board, id, name) DO UPDATE SET
    time = excluded.time, s1 = excluded.s1, s2 = excluded.s2, s3 = excluded.s3, pen = excluded.pen, top = excluded.top, gear = excluded.gear, help = excluded.help, day = excluded.day, ok = excluded.ok`, board, id, name, tag, time, ...run.splits, run.pen, run.top, run.gear, run.help, day, ok ? 1 : 0)];
  if (bin !== gone) { list.push(S('INSERT INTO hist (board, bin, n) VALUES (?1, ?2, 1) ON CONFLICT (board, bin) DO UPDATE SET n = n + 1', board, bin)); if (old) list.push(S('UPDATE hist SET n = n - 1 WHERE board = ?1 AND bin = ?2', board, gone)); }
  if (enters) list.push(S('INSERT INTO records (board, tag, record) VALUES (?1, ?2, ?3) ON CONFLICT (board, tag) DO UPDATE SET record = excluded.record', board, tag, run.record), S(`DELETE FROM records WHERE board = ?1 AND tag NOT IN (SELECT tag FROM runs WHERE board = ?1 ORDER BY time, day LIMIT ${TOP})`, board));
  if (enters || now - b.at > FRESH) { list.push(S(MAKE, board, now), S('DELETE FROM brake WHERE hour < ?1', Math.floor(now / HOUR))); await db.batch(list); return show(await load(db, board)); }
  await db.batch(list); if (old) { const h = b.hist.find(x => x[0] === gone); if (h) h[1]--; } else b.n++; const h = b.hist.find(x => x[0] === bin); if (h) h[1]++; else b.hist.push([bin, 1]); return show(b);
}

/** Not more than BRAKE improvements an hour from one address. The address itself is not kept. */
let random = '';                                                                                         // stands in for a missing SALT; made with the first request, Cloudflare allows no random numbers before
async function allowed(request: Request, env: Env, now: number): Promise<boolean> {
  const hour = Math.floor(now / HOUR), text = (s: string) => new TextEncoder().encode(s), key = await crypto.subtle.importKey('raw', text(env.SALT || (random ||= crypto.randomUUID())), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), sum = new Uint8Array(await crypto.subtle.sign('HMAC', key, text(`${request.headers.get('CF-Connecting-IP') ?? ''} ${hour}`))), who = [...sum.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
  const r = await env.DB.prepare('INSERT INTO brake (who, n, hour) VALUES (?1, 1, ?2) ON CONFLICT (who) DO UPDATE SET n = n + 1 RETURNING n').bind(who, hour).first<{ n: number }>(); return (r?.n ?? 0) <= BRAKE;
}

/** Drives the run again with the physics of this version; the time that comes out counts. null = it does not reach the finish. A run of another version cannot be checked, it stands in a table of its own. */
let stage: Promise<any> | null = null;
async function drive_(run: Post, request: Request, env: Env): Promise<Post | null> {
  const [{ checkRun }, { Track }, { parsePack }] = await Promise.all([import('../../src/game/check.ts'), import('../../src/world/track.ts'), import('../../src/core/pack.ts')]);
  const pack = async (f: string) => parsePack(new Uint8Array(await (await env.ASSETS!.fetch(new URL('/assets/stage/' + f, request.url))).arrayBuffer()), f); stage ??= Promise.all([pack('track.pack'), pack('run.pack')]).then(([a, b]) => Track.from(a, b)); stage.catch(() => { stage = null; });
  const c = checkRun(await stage, run.record); if (!c.ok) return c.why === 'other physics' ? run : null; const q = c.result, again: Post = { ...run, time: cut(q.time), splits: q.splits.map(cut), pen: Math.round(q.penalties), top: Math.round(q.topSpeed * 100) / 100 }; return checkTimes(again) ? null : again;
}

// ------------------------------------------------------------------ away with it
async function remove(request: Request, db: Database): Promise<Response> {
  const o = await body(request), id = o?.id; if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) return refuse('id'); let n = 0;
  for (const { board } of (await db.prepare('SELECT DISTINCT board FROM runs WHERE id = ?1').bind(id).all<{ board: number }>()).results) {
    const mine = (await db.prepare('SELECT tag, time FROM runs WHERE board = ?1 AND id = ?2').bind(board, id).all<{ tag: string; time: number }>()).results; n += mine.length; const S = (sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
    await db.batch([...mine.flatMap(l => [S('UPDATE hist SET n = n - 1 WHERE board = ?1 AND bin = ?2', board, Math.floor(l.time / 100)), S('DELETE FROM records WHERE board = ?1 AND tag = ?2', board, l.tag)]), S('DELETE FROM runs WHERE board = ?1 AND id = ?2', board, id), S(MAKE, board, Date.now())]);
  }
  return answer({ removed: n });
}
