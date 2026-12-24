/** SQL that the server (functions/api/scores.ts) and the check from outside (tools/check_runs.mjs) share: makes the finished answer of GET anew. ?1 = board, ?2 = now, milliseconds */
import { TOP } from './rules.ts';

export const MAKE = `INSERT INTO boards (board, top, hist, at) SELECT ?1,
  (SELECT json_group_array(json_array(tag, name, time, s1, s2, s3, pen, top, gear, help, day, ok)) FROM (SELECT * FROM runs WHERE board = ?1 ORDER BY time, day LIMIT ${TOP})),
  (SELECT json_group_array(json_array(bin, n)) FROM (SELECT bin, n FROM hist WHERE board = ?1 AND n > 0 ORDER BY bin)), ?2
  WHERE true ON CONFLICT (board) DO UPDATE SET top = excluded.top, hist = excluded.hist, at = excluded.at`;
