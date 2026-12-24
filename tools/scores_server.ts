/**
 * The leaderboard on this computer: the function of functions/api/scores.ts inside of `vite` and `vite preview`, with SQLite instead of Cloudflare D1. Nothing leaves the computer.
 * The table lies in .scores/ (ignored by git): dev.db for the dev server, stand.db for the preview. Delete the files and the table is empty again.
 */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';
import { Crowd } from './online.ts';

/** The part of the D1 interface that the function uses, on top of the SQLite that comes with Node. ?1 ?2 … are filled in by their number. */
export async function openDatabase(file: string, schema: string) {
  const { DatabaseSync } = await import('node:sqlite'); if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true }); const db = new DatabaseSync(file); db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;'); db.exec(schema);
  const prepare = (sql: string, v: unknown[] = []) => { const named = Object.fromEntries(v.map((x, i) => ['?' + (i + 1), x])), now = () => db.prepare(sql).run(named); return { bind: (...w: unknown[]) => prepare(sql, w), first: async () => db.prepare(sql).get(named) ?? null, all: async () => ({ results: db.prepare(sql).all(named) }), run: async () => now(), now }; };
  return { prepare, batch: async (list: any[]) => { db.exec('BEGIN IMMEDIATE'); try { const r = list.map(s => s.now()); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

/** root = folder with schema.sql, files = folder in which assets/ lies, name = file of the table in .scores/ */
async function handler(root: string, files: string, name: string) {
  const { onRequest } = await import(pathToFileURL(path.join(root, 'functions/api/scores.ts')).href), read = async (u: any) => new Response(fs.readFileSync(path.join(files, new URL(String(u)).pathname)));
  const env = { DB: await openDatabase(path.join(root, '.scores', name), fs.readFileSync(path.join(root, 'schema.sql'), 'utf8')), CHECK: '1', ASSETS: { fetch: read } };
  return async (req: any, res: any) => {
    const parts = []; for await (const p of req) parts.push(p); const body = Buffer.concat(parts), has = req.method !== 'GET' && req.method !== 'HEAD';
    const r = await onRequest({ request: new Request('http://localhost' + (req.originalUrl ?? req.url), { method: req.method, headers: { 'content-length': String(body.length), 'CF-Connecting-IP': req.socket.remoteAddress ?? '' }, body: has ? body : undefined }), env });
    res.statusCode = r.status; r.headers.forEach((v: string, k: string) => res.setHeader(k, v)); res.end(await r.text());
  };
}

/** Who has the game open, as in tools/serve.ts. */
function crowd() {
  const c = new Crowd(); return async (req: any, res: any) => {
    let text = ''; try { for await (const p of req) text += p; } catch { return; /* the browser has gone in the middle of it */ } const n = req.method === 'GET' ? c.n : c.hear(text, req.socket.remoteAddress ?? '');
    res.statusCode = n === null ? 400 : 200; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(n === null ? { error: 'visit' } : { n }));
  };
}

/** For vite.config.ts. The function is loaded with the first request; after a change of functions/ or of the physics the server has to be started again. */
export function scores(): Plugin {
  const use = (s: any, files: string, name: string) => { let h: any; s.middlewares.use('/api/online', crowd()); s.middlewares.use('/api/scores', (req: any, res: any) => { h ??= handler(s.config.root, files, name); h.then((f: any) => f(req, res)).catch((e: unknown) => { console.error('[scores]', e); res.statusCode = 503; res.end(); }); }); };
  return { name: 'scores', configureServer: s => use(s, path.join(s.config.root, 'public'), 'dev.db'), configurePreviewServer: s => use(s, path.resolve(s.config.root, s.config.build.outDir), 'stand.db') };
}
