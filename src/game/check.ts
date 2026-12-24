/** Drives a recorded run again and tells what it was worth. Runs in the browser and on a server; needs the two files of the stage (track.pack, run.pack), no graphics. */
import type { RunResult } from '../types.ts';
import { DEFAULT_SETTINGS } from '../types.ts';
import type { Track } from '../world/track.ts';
import { DT } from '../physics/params.ts';
import { Game } from './game.ts';
import { fingerprint, read, type Recorded } from './record.ts';

export type Checked = { ok: true; result: RunResult; /** the game in front of its time card: game.replay() shows the run, game.tape has the car 60 times a second */ game: Game } | { ok: false; why: 'unreadable' | 'other physics' | 'countdown' | 'no finish' };

/** Two countdowns exist, in steps. */
const COUNTDOWNS = [5, 3].map(s => Math.round(s / DT));

/** `text` = RunResult.record. The time in the answer is the one that counts, whatever the sender says. */
export function checkRun(track: Track, text: string): Checked {
  const r: Recorded | null = read(text); if (!r) return { ok: false, why: 'unreadable' }; if (r.physics !== fingerprint(track)) return { ok: false, why: 'other physics' }; if (!COUNTDOWNS.includes(r.countdown)) return { ok: false, why: 'countdown' };
  const g = new Game(track, null, { ...DEFAULT_SETTINGS, steeringHelp: r.mode.help, gearbox: r.mode.gearbox }); g.counts = false; g.again(r); const q = g.hud.result; return g.phase === 'finish' && q ? { ok: true, result: { ...q, driver: 'player', record: text }, game: g } : { ok: false, why: 'no finish' };
}
