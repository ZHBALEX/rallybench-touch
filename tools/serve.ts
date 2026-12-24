/**
 * The finished game and its leaderboard without any package, for whoever runs a server of their own. It listens on 127.0.0.1 only: something with HTTPS stands in front of it (docs/hosting.md).
 *
 *   node tools/serve.ts --dir dist --port 8484 --data .scores/live.db [--workers 5] [--address cf-connecting-ip]
 *
 * All files lie in memory and are delivered by the main thread. /api/scores is the function of functions/api/scores.ts in worker threads: every run is driven again before it counts, which takes up to a second. /api/online counts who has the game open, in memory (tools/online.ts).
 * --address = header in which the proxy names the visitor, for the brake against spam. Once a minute a line says what was going on, without addresses. After a change of the folder start it again.
 */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { MAX_BODY } from '../src/net/rules.ts';
import { Crowd } from './online.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), API = '/api/scores', ONLINE = '/api/online';
/** Questions that may wait for a free worker, runs of one address at the same time, milliseconds after which a worker is given up. */
const WAITING = 200, FROM_ONE = 3, PATIENCE = 30e3;
const count = { requests: 0, missing: 0, bytes: 0, runs: 0, refused: 0, busy: 0, errors: 0 };

// ------------------------------------------------------------------ a worker: the leaderboard, with a connection of its own to the database
async function work() {
  process.emitWarning = () => {};                                                                        // SQLite in Node still calls itself experimental
  const { dir, data, salt } = workerData, { openDatabase } = await import('./scores_server.ts'), { onRequest } = await import('../functions/api/scores.ts');
  const env = { DB: await openDatabase(data, fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8')), SALT: salt, CHECK: '1', ASSETS: { fetch: async u => new Response(fs.readFileSync(path.join(dir, new URL(String(u)).pathname))) } };
  parentPort.on('message', async ({ method, query, address, body }) => {
    const r = await onRequest({ request: new Request('http://localhost' + API + query, { method, headers: { 'CF-Connecting-IP': address }, body }), env });
    parentPort.postMessage({ status: r.status, headers: { 'Content-Type': r.headers.get('content-type'), 'Cache-Control': r.headers.get('cache-control') }, text: await r.text() });
  });
  parentPort.postMessage('ready');
}

/** Some workers with one queue. A worker that dies or hangs is replaced; whoever waited for it gets null. */
class Crew {
  waiting = []; jobs = new Map(); closed = false;
  constructor(n, setup) { this.setup = setup; for (let i = 0; i < n; i++) this.hire(); }
  hire() {
    const w = new Worker(new URL(import.meta.url), { workerData: this.setup, resourceLimits: { maxOldGenerationSizeMb: 512 } }); let ready = false;
    w.on('message', m => { if (m === 'ready') ready = true; else this.done(w, m); this.jobs.set(w, null); this.next(); });
    w.on('error', e => { count.errors++; console.error('worker:', e); });
    w.on('exit', () => { this.done(w, null); this.jobs.delete(w); if (!this.closed) setTimeout(() => { if (!this.closed) this.hire(); }, ready ? 500 : 5000); });
  }
  done(w, answer) { const j = this.jobs.get(w); if (j) { clearTimeout(j.timer); j.ok(answer); } }
  /** null = too much to do, or something went wrong */
  ask(job) { return new Promise(ok => { if (this.closed || this.waiting.length >= WAITING) return ok(null); this.waiting.push({ job, ok }); this.next(); }); }
  /** How many runs of this address wait or are driven right now? */
  from(address) { let n = 0; for (const j of [...this.waiting, ...this.jobs.values()]) if (j?.job.address === address) n++; return n; }
  next() {
    for (const [w, busy] of this.jobs) {
      if (busy) continue; const now = new Set([...this.jobs.values()].map(j => j?.job.address)), i = this.waiting.findIndex(j => j.job.method === 'GET' || !now.has(j.job.address)); if (i < 0) return;   // changes from the same address come one after the other
      const [j] = this.waiting.splice(i, 1); this.jobs.set(w, j); j.timer = setTimeout(() => { count.errors++; w.terminate(); }, PATIENCE); w.postMessage(j.job);
    }
  }
  /** Lets the workers finish what they are doing, three seconds at most. */
  async close() { this.closed = true; for (const j of this.waiting.splice(0)) j.ok(null); for (let k = 0; k < 30 && [...this.jobs.values()].some(Boolean); k++) await new Promise(r => setTimeout(r, 100)); await Promise.all([...this.jobs.keys()].map(w => w.terminate())); }
}

// ------------------------------------------------------------------ the files
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', webmanifest: 'application/manifest+json; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', avif: 'image/avif', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', ico: 'image/x-icon', woff2: 'font/woff2', wasm: 'application/wasm' };
const TEXT = /^(text\/|application\/(json|manifest)|image\/svg)/, LONG = 'public, max-age=31536000, immutable', SAFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY' };

/** Reads the whole folder. A request is only looked up in this table, so no address leads to anything else on the disk. Links and names that begin with a point or a low line are left out. */
function load(dir) {
  const files = new Map(), marks = new Map(), list = path.join(dir, 'assets/manifest.json');
  if (fs.existsSync(list)) for (const f of JSON.parse(fs.readFileSync(list, 'utf8')).files) for (let i = 0; i < (f.parts ?? 1); i++) marks.set(`/assets/${f.path}${f.parts ? '.' + i : ''}`, f.hash);
  const walk = (folder, url) => { for (const e of fs.readdirSync(folder, { withFileTypes: true })) if (/^[^._]/.test(e.name)) { const f = path.join(folder, e.name); if (e.isDirectory()) walk(f, url + e.name + '/'); else if (e.isFile()) files.set(url + e.name, one(fs.readFileSync(f), e.name, marks.get(url + e.name))); } };
  walk(dir, '/'); return files;
}
/** mark = fingerprint of the file in the list that the game loads first: the game asks for file?v=mark */
function one(body, name, mark) {
  const type = TYPES[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream', small = TEXT.test(type) && body.length > 500;
  return { body, type, mark, tag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 20)}"`, br: small ? zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }) : null, gzip: small ? zlib.gzipSync(body, { level: 9 }) : null };
}
/** The secret for the one-way numbers of the brake: from the environment, or made up once and kept next to the database. */
function secret(data) {
  if (process.env.SALT) return process.env.SALT; const f = path.join(path.dirname(data), 'salt.txt'); fs.mkdirSync(path.dirname(f), { recursive: true }); if (!fs.existsSync(f)) fs.writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); return fs.readFileSync(f, 'utf8').trim();
}

// ------------------------------------------------------------------ the server
/** In pieces, so that a slow visitor costs nothing but patience. */
function send(req, res, status, headers, body) {
  res.writeHead(status, { ...SAFE, ...headers, ...(body ? { 'Content-Length': body.length } : {}) }); if (!body || req.method === 'HEAD') return res.end();
  let at = 0; const go = () => { while (at < body.length) { const b = body.subarray(at, at + 262144); at += b.length; count.bytes += b.length; if (!res.write(b)) return res.once('drain', go); } res.end(); }; go();
}
const json = (req, res, status, o, more = {}) => send(req, res, status, { 'Content-Type': TYPES.json, 'Cache-Control': 'no-store', ...more }, Buffer.from(JSON.stringify(o)));

/** The text of a request, or null when it is too long: the rest is not read any more. */
const read = req => new Promise(ok => {
  if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) return ok(null); const parts = []; let n = 0;
  req.on('data', b => { n += b.length; if (n > MAX_BODY) { req.pause(); ok(null); } else parts.push(b); }); req.on('end', () => ok(Buffer.concat(parts).toString())); req.on('close', () => ok(''));
});
/** With IPv6 only the network counts: every visitor has billions of addresses in it. */
function network(a) {
  if (!a.includes(':') || a.includes('.')) return a; const [x, y] = a.split('::').map(s => s ? s.split(':') : []); return (y ? [...x, ...Array(Math.max(0, 8 - x.length - y.length)).fill('0'), ...y] : x).slice(0, 4).join(':');
}

async function main() {
  const S = (d: string) => ({ type: 'string', default: d }), { values: o } = parseArgs({ options: { dir: S('dist'), port: S('8484'), data: S('.scores/live.db'), workers: S('5'), address: S('cf-connecting-ip') } }), dir = path.resolve(o.dir), data = path.resolve(o.data);
  if (!fs.existsSync(path.join(dir, 'index.html'))) { console.error('There is no finished game in this folder. "npm run build" makes one.'); process.exit(1); }
  const files = load(dir), lost = files.get('/404.html') ?? one(Buffer.from('Not found'), 'a.txt'), setup = { dir, data, salt: secret(data) };
  process.emitWarning = () => {}; const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(data); db.exec('PRAGMA journal_mode = WAL'); db.exec(fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8')); db.close();   // before several workers open it at once
  const runs = new Crew(Math.max(1, Number(o.workers) - 1), setup), look = new Crew(1, setup);          // looking at the table never waits for the runs

  const missing = (req, res) => { count.missing++; send(req, res, 404, { 'Content-Type': lost.type, 'Cache-Control': 'no-store' }, lost.body); };
  const file = (req, res, name, query) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' }); const f = files.get(name === '/' ? '/index.html' : name), data = /^\/(assets|code)\//.test(name);
    // data files have one address with their fingerprint and one without. Anything else would fill the caches between here and the visitor, and the fingerprint of an older version must not get the new file
    if (!f || (data && query && query !== '?v=' + f.mark)) return missing(req, res);
    const accepts = String(req.headers['accept-encoding'] ?? ''), way = f.br && /\bbr\b/.test(accepts) ? 'br' : f.gzip && /\bgzip\b/.test(accepts) ? 'gzip' : '';
    const ever = name.startsWith('/code/') || (data && query), now = /(^\/|\.html|manifest\.json)$/.test(name);   // the rest: a browser always asks, a cache on the way may keep it for five minutes. no-transform = nobody on the way may put anything into the page, a visitor counter for instance
    const headers = { ETag: 'W/' + f.tag, 'Cache-Control': ever ? LONG : f.type.startsWith('text/html') ? 'no-cache, no-transform' : 'no-cache', ...(ever || now ? {} : { 'CDN-Cache-Control': 'public, max-age=300' }), ...(f.br ? { Vary: 'Accept-Encoding' } : {}) };
    if (String(req.headers['if-none-match'] ?? '').split(',').some(t => t.trim().replace(/^W\//, '') === f.tag)) return send(req, res, 304, headers); send(req, res, 200, { ...headers, 'Content-Type': f.type, ...(way ? { 'Content-Encoding': way } : {}) }, way ? f[way] : f.body);
  };
  const visitor = req => network(String(req.headers[o.address.toLowerCase()] ?? req.socket.remoteAddress ?? '').split(',').pop()!.trim().slice(0, 45)), crowd = new Crowd();
  const online = async (req, res) => {
    if (req.method === 'GET') return json(req, res, 200, { n: crowd.n }); if (req.method !== 'POST') return json(req, res, 405, { error: 'method' }, { Allow: 'GET, POST' });
    const text = await read(req); if (text === null) { json(req, res, 413, { error: 'too long' }, { Connection: 'close' }); res.once('finish', () => req.destroy()); return; }
    const n = crowd.hear(text, visitor(req)); if (n === null) json(req, res, 400, { error: 'visit' }); else json(req, res, 200, { n });
  };
  const table = async (req, res, query) => {
    const method = req.method, run = method === 'POST'; if (!['GET', 'POST', 'DELETE'].includes(method)) return json(req, res, 405, { error: 'method' }, { Allow: 'GET, POST, DELETE' }); if (query.length > 100) return json(req, res, 400, { error: 'address' });
    const address = visitor(req), body = method === 'GET' ? undefined : await read(req);
    if (body === null) { count.refused++; json(req, res, 413, { error: 'too long' }, { Connection: 'close' }); res.once('finish', () => req.destroy()); return; }
    if (run && runs.from(address) >= FROM_ONE) { count.busy++; return json(req, res, 429, { error: 'too many' }, { 'Retry-After': '10' }); }
    const a = await (run ? runs : look).ask({ method, query, address, body }); if (!a) { count.busy++; return json(req, res, 503, { error: 'busy' }, { 'Retry-After': '30' }); }
    if (run) a.status === 200 ? count.runs++ : count.refused++; if (a.status >= 500) count.errors++; send(req, res, a.status, a.headers, Buffer.from(a.text));
  };

  const server = http.createServer({ requestTimeout: 30e3, headersTimeout: 15e3, keepAliveTimeout: 120e3, connectionsCheckingInterval: 5e3 }, (req, res) => {
    count.requests++; const u = req.url ?? '/', k = u.indexOf('?'), query = k < 0 ? '' : u.slice(k); let name = ''; try { name = decodeURIComponent(k < 0 ? u : u.slice(0, k)); } catch { /* not an address */ }
    Promise.resolve().then(() => name === API ? table(req, res, query) : name === ONLINE ? online(req, res) : file(req, res, name, query)).catch(e => { count.errors++; console.error('server:', e); if (res.headersSent) res.destroy(); else json(req, res, 500, { error: 'server' }); });
  });
  server.setTimeout(120e3); server.on('error', e => { console.error('server:', e.message); process.exit(1); });
  server.listen(Number(o.port), '127.0.0.1', () => console.log(`${files.size} files, ${([...files.values()].reduce((n, f) => n + f.body.length, 0) / 1e6).toFixed(0)} MB, port ${o.port}`));
  setInterval(() => { console.log(`${new Date().toISOString().slice(0, 16)} online ${crowd.n}, requests ${count.requests}, not found ${count.missing}, ${(count.bytes / 1e6).toFixed(1)} MB, runs ${count.runs} accepted ${count.refused} refused ${count.busy} sent away, errors ${count.errors}`); for (const k in count) count[k] = 0; }, 60e3).unref();

  let over = false; const stop = async () => { if (over) return; over = true; server.close(); server.closeIdleConnections(); setTimeout(() => process.exit(0), 6000).unref(); await Promise.all([runs.close(), look.close()]); server.closeAllConnections(); process.exit(0); };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, stop); if (process.send) { process.on('message', m => { if (m === 'stop') stop(); }); process.on('disconnect', stop); }   // Windows knows no signals: whoever has started this program says stop
}

if (isMainThread) await main(); else await work();
