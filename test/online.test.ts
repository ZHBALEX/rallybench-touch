/** Who has the game open right now, without a browser: the count, the browser's side with a pretended page, and both together over the real server.   node test/online.test.ts */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import net from 'node:net';
import { BEAT, GONE, Online } from '../src/net/online.ts';
import { Crowd } from '../tools/online.ts';

let bad = 0; const test = (what: string, ok: boolean, more: unknown = '') => { if (!ok) bad++; console.log(ok ? 'ok   ' : 'WRONG', what, ok ? '' : more); }, root = path.join(import.meta.dirname, '..');
const id = (k: number) => k.toString(16).padStart(16, '0'), say = (k: number, more = {}) => JSON.stringify({ id: id(k), ...more }), soon = () => new Promise(r => setTimeout(r));

// ------------------------------------------------------------------ the count
{
  let now = 1e6; const c = new Crowd(() => now); test('the first one', c.hear(say(1), 'a') === 1); test('a second one', c.hear(say(2), 'b') === 2); test('the same one again counts once', c.hear(say(1), 'a') === 2 && c.n === 2);
  now += BEAT; c.hear(say(1), 'a'); now += GONE - BEAT; test('whoever is silent is forgotten, the other one stays', c.n === 1); now += BEAT; test('then nobody is left, and no address either', c.n === 0 && c.from.size === 0);
  c.hear(say(1), 'a'); c.hear(say(2), 'a'); test('goodbye counts at once', c.hear(say(1, { gone: true }), 'a') === 1); test('goodbye of a stranger changes nothing', c.hear(say(9, { gone: true }), 'a') === 1);
  test('nonsense is refused', ['', 'x', 'null', '7', '{}', '{"id":7}', '{"id":"x"}', JSON.stringify({ id: id(1) + '0' }), JSON.stringify({ id: ['0'.repeat(16)] })].every(s => c.hear(s, 'a') === null) && c.n === 1);
  test('the address is not kept', !JSON.stringify([...c.visits.values(), ...c.from.keys()]).includes('"a"'));
}
{
  let now = 1e6; const c = new Crowd(() => now); for (let k = 0; k < 500; k++) c.hear(say(k), 'one'); const n = c.n; test('one address cannot drive the number up', n === 64, n); test('and shuts nobody else out', c.hear(say(1000), 'two') === n + 1);
  c.hear(say(0), 'one'); c.hear(say(1, { gone: true }), 'one'); c.hear(say(700), 'one'); test('a place that is free again can be taken', c.n === n + 1); test('whoever is here may stay', c.hear(say(0), 'one') === n + 1);
  now += GONE; const d = new Crowd(() => now); for (let k = 0; k < 120_000; k++) d.hear(say(k), 'n' + k); test('the memory has an end', d.n === 100_000, d.n);
}

// ------------------------------------------------------------------ the browser's side
{
  const sent: any[] = []; let look = () => {}, reply: () => any = () => new Response('{"n":7}'), n: any = 'nothing yet', clock: any = null; const page: any = { hidden: false, addEventListener: (_: string, f: () => void) => { look = f; }, removeEventListener: () => { look = () => {}; } };
  const real = { fetch: globalThis.fetch, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, document: globalThis.document }; Object.defineProperty(globalThis, 'document', { configurable: true, value: page }); Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (_: string, s: string) => { sent.push(JSON.parse(s)); return true; } });
  globalThis.fetch = async (_: any, o: any) => { sent.push(JSON.parse(o.body)); return reply(); }; globalThis.setInterval = (f: any, ms: number) => { clock = { f, ms }; return 1; }; globalThis.clearInterval = () => { clock = null; };
  const o = new Online(k => { n = k; }); await soon(); test('says hello and gets the number', n === 7 && sent.length === 1 && /^[0-9a-f]{16}$/.test(sent[0].id) && !sent[0].gone); test('and again every half minute', clock?.ms === BEAT); test('only the random number is sent', Object.keys(sent[0]).join() === 'id');
  reply = () => { throw new TypeError('no network'); }; clock.f(); await soon(); test('no network: no number, no error', n === null && !!clock); reply = () => new Response('<html>'); clock.f(); await soon(); test('nonsense from the server: no number', n === null); reply = () => new Response('{"n":3}'); clock.f(); await soon(); test('the network is back', n === 3);
  page.hidden = true; look(); test('a hidden page says goodbye and is silent', sent.at(-1).gone === true && sent.at(-1).id === sent[0].id && clock === null); const k = sent.length; look(); test('only once', sent.length === k); page.hidden = false; look(); await soon(); test('and is back when it is seen again', sent.length === k + 1 && !sent.at(-1).gone && !!clock);
  o.dispose(); test('the end: goodbye, no more signs of life', sent.at(-1).gone === true && clock === null);
  for (const status of [404, 405]) { n = 'nothing yet'; sent.length = 0; reply = () => new Response('', { status }); new Online(k => { n = k; }); await soon(); test(`${status}: nobody counts here, and nobody asks again`, n === null && sent.length === 1 && clock === null); }
  page.hidden = true; sent.length = 0; new Online(() => {}); await soon(); test('opened in the background: not here yet', sent.length === 0);
  Object.assign(globalThis, { fetch: real.fetch, setInterval: real.setInterval, clearInterval: real.clearInterval }); Object.defineProperty(globalThis, 'document', { configurable: true, value: real.document });
}

// ------------------------------------------------------------------ the server
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-online-')), port = await new Promise<number>(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => ok(p)); }); }); fs.writeFileSync(path.join(dir, 'index.html'), 'game');
  const child = spawn(process.execPath, [path.join(root, 'tools/serve.ts'), '--dir', dir, '--port', String(port), '--data', path.join(dir, 'data/live.db'), '--workers', '2'], { stdio: ['ignore', 'pipe', 'inherit'] }), url = `http://127.0.0.1:${port}/api/online`;
  try {
    await new Promise<void>((ok, no) => { child.stdout.once('data', () => ok()); child.once('exit', c => no(Error('the server has ended: ' + c))); setTimeout(() => no(Error('the server does not start')), 15e3).unref(); });
    const post = async (body: string, from = '1.1.1.1') => { const r = await fetch(url, { method: 'POST', body, headers: { 'CF-Connecting-IP': from } }); return { status: r.status, n: (await r.json()).n, cache: r.headers.get('cache-control') }; };
    const a = await post(say(1)), b = await post(say(2), '2.2.2.2'); test('server: counts', a.status === 200 && a.n === 1 && b.n === 2, [a, b]); test('server: no cache may keep the answer', a.cache === 'no-store', a.cache); test('server: looking does not count', (await (await fetch(url)).json()).n === 2 && (await (await fetch(url)).json()).n === 2);
    test('server: goodbye', (await post(say(1, { gone: true }))).n === 1); test('server: nonsense', (await post('x')).status === 400); test('server: other methods', (await fetch(url, { method: 'DELETE' })).status === 405); test('server: the board of times is still there', (await fetch(url.replace('online', 'scores') + '?board=1')).status === 200);
  } catch (e) { test('server', false, e); } finally { const over = new Promise(r => child.once('exit', r)); child.kill(); await over; fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log(bad ? `${bad} WRONG` : 'all fine'); process.exit(bad ? 1 : 0);
