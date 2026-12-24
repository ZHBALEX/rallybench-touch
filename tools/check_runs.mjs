#!/usr/bin/env node
/**
 * Drives the best runs of a leaderboard again with the physics of this copy of the game and finds the ones that nobody can have driven.
 *
 *   node tools/check_runs.mjs https://your-game.pages.dev/ [n=100] [out=check.sql] [remove=3,17]
 *
 * It only reads. The changes are written into a file as SQL (right runs are marked as checked, wrong ones and the places after remove= taken out), the last step is yours:
 *   npx wrangler d1 execute trollvei84-board --remote --file check.sql
 * On this computer (dev server or preview) the server does all this by itself with every run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { checkRun } from '../src/game/check.ts';
import { fingerprint } from '../src/game/record.ts';
import { cut } from '../src/net/rules.ts';
import { MAKE } from '../src/net/table.ts';
import { Track } from '../src/world/track.ts';

const [site, ...rest] = process.argv.slice(2), o = Object.fromEntries(rest.map(a => a.split('='))), n = Number(o.n ?? 100), out = o.out ?? 'check.sql', away = new Set((o.remove ?? '').split(',').filter(Boolean).map(Number)); if (!/^https?:/.test(site ?? '')) { console.log('node tools/check_runs.mjs https://address-of-the-game/ [n=100] [out=check.sql] [remove=3,17]'); process.exit(2); }
const stage = path.join(import.meta.dirname, '../public/assets/stage/'), read = f => parsePack(new Uint8Array(fs.readFileSync(stage + f)), f), track = await Track.from(read('track.pack'), read('run.pack')), board = fingerprint(track);
const get = async q => { const r = await fetch(new URL('api/scores?board=' + board + q, site)); if (!(r.headers.get('content-type') ?? '').includes('json')) throw new Error('no leaderboard at ' + r.url); return r.json(); };
const { top, n: all } = await get(''), sql = [], text = s => `'${String(s).replace(/'/g, "''")}'`, clock = t => (t / 1000).toFixed(3); let wrong = 0; console.log(`board ${board}, ${all} drivers, checking ${Math.min(n, top.length)}`);
for (const [i, l] of top.slice(0, n).entries()) {
  const r = await get('&record=' + l.tag), c = r.record ? checkRun(track, r.record) : { ok: false, why: 'no record' }, time = c.ok ? cut(c.result.time) : 0, right = c.ok && Math.abs(time - l.time) <= 1, stay = right && !away.has(i + 1); if (!right) wrong++;
  if (!stay || !l.ok) console.log(`${String(i + 1).padStart(4)}  ${clock(l.time).padStart(8)}  ${right ? stay ? 'right' : 'right, taken out' : `WRONG (${c.ok ? 'the record needs ' + clock(time) : c.why})`}  ${l.name}`); const where = `board = ${board} AND tag = ${text(l.tag)}`;
  if (stay) { if (!l.ok) sql.push(`UPDATE runs SET ok = 1 WHERE ${where} AND time = ${l.time};`); } else sql.push(`UPDATE hist SET n = n - 1 WHERE board = ${board} AND bin = ${Math.floor(l.time / 100)} AND EXISTS (SELECT 1 FROM runs WHERE ${where} AND time = ${l.time});`, `DELETE FROM records WHERE ${where} AND EXISTS (SELECT 1 FROM runs WHERE ${where} AND time = ${l.time});`, `DELETE FROM runs WHERE ${where} AND time = ${l.time};`);
}
if (sql.length) { sql.push(MAKE.replaceAll('?1', board).replaceAll('?2', Date.now()) + ';'); fs.writeFileSync(out, sql.join('\n') + '\n'); } console.log(`${wrong} wrong${sql.length ? `, changes in ${out}` : ', nothing to change'}`); process.exit(wrong ? 1 : 0);
