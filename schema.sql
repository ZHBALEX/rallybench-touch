-- Tables of the leaderboard (functions/api/scores.ts), for Cloudflare D1 and every other SQLite.
-- board = number of the physics: a change of the car or the stage begins a new table by itself.

-- The best run of every driver: a random number that the browser has made up (id, never shown to others) together with a name.
CREATE TABLE IF NOT EXISTS runs (
  board INTEGER NOT NULL,
  id    TEXT    NOT NULL,
  name  TEXT    NOT NULL,
  tag   TEXT    NOT NULL,             -- made of id and name, public: a browser finds its own lines with it
  time  INTEGER NOT NULL,             -- milliseconds with the penalties
  s1    INTEGER NOT NULL, s2 INTEGER NOT NULL, s3 INTEGER NOT NULL,   -- splits without the penalties
  pen   INTEGER NOT NULL,             -- seconds
  top   REAL    NOT NULL,             -- metres per second
  gear  TEXT    NOT NULL,
  help  INTEGER NOT NULL,             -- per cent
  day   INTEGER NOT NULL,             -- days since 1970
  ok    INTEGER NOT NULL DEFAULT 0,   -- 1 = driven again with the real physics, the time is right
  PRIMARY KEY (board, id, name)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS runs_by_time ON runs (board, time);

-- What the driver did, only for the runs of the first page; everything that falls out is deleted.
CREATE TABLE IF NOT EXISTS records (board INTEGER NOT NULL, tag TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY (board, tag)) WITHOUT ROWID;

-- How many drivers needed how many tenths of a second: gives the place of everybody without counting all runs.
CREATE TABLE IF NOT EXISTS hist (board INTEGER NOT NULL, bin INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (board, bin)) WITHOUT ROWID;

-- The finished answer of GET, one row per board, as JSON.
CREATE TABLE IF NOT EXISTS boards (board INTEGER PRIMARY KEY, top TEXT NOT NULL, hist TEXT NOT NULL, at INTEGER NOT NULL);

-- Brake for spam: a one-way number made of address, hour and a secret; it is worthless after an hour and deleted soon after.
CREATE TABLE IF NOT EXISTS brake (who TEXT PRIMARY KEY, n INTEGER NOT NULL, hour INTEGER NOT NULL) WITHOUT ROWID;
