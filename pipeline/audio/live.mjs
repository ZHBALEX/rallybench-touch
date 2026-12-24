/** All renders of the live sound that compare.py wants to see, four at a time.
 *
 *    BUILD_DIR=... node pipeline/audio/live.mjs [parts] [cabin] [sources] [outside]        -> BUILD_DIR/audio/live/, under a minute
 *
 * Needs test/audio_run.json and BUILD_DIR/audio/cams.json, both from film_run.py. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '../..'), build = path.join(process.env.BUILD_DIR, 'audio'), out = path.join(build, 'live'), cams = path.join(build, 'cams.json'), want = process.argv.slice(2), on = k => !want.length || want.includes(k), jobs = [];
if (on('cabin')) jobs.push(['cabin']);
if (on('parts')) for (const k of ['engine', 'turbo', 'gears', 'tyres', 'water', 'stones', 'ride', 'trim', 'wind', 'scrub', 'rain', 'wiper']) jobs.push(['part_' + k, 'solo=' + k, 'raw=1']);
if (on('sources')) for (const k of ['tail', 'bay', 'gear', 'front', 'rear', 'body']) jobs.push(['source_' + k, 'source=' + k]);
if (on('outside')) for (const k of Object.keys(JSON.parse(fs.readFileSync(cams, 'utf8')))) jobs.push(['out_' + k, 'view=trackside', `camera=${cams}:${k}`, 'pre=2']);
fs.mkdirSync(out, { recursive: true });
const run = ([name, ...o]) => new Promise((ok, bad) => spawn(process.execPath, ['--no-warnings', 'test/audio_render.ts', path.join(out, name + '.wav'), ...o], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] }).on('exit', c => { if (c) bad(new Error(name + ' failed')); else { console.log(name); ok(); } }));
await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await run(jobs.shift()); }));
