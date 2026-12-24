# The leaderboard

"Best times" has two tabs. *This computer* are the ten best runs of this browser. *World* are the best 100 drivers of everybody, with the own place below them, also when that is number 4,212. The time card after the finish shows the place, the seconds to the first and to the next one. Without a server the game works the same, the world stays empty and the best run is sent another time.

| File | Content |
| --- | --- |
| `functions/api/scores.ts` | the server: one address, GET, POST, DELETE. Cloudflare Pages Function, no dependencies |
| `schema.sql` | tables for D1 (Cloudflare) and every other SQLite |
| `src/net/rules.ts`, `rude.ts`, `name.ts`, `table.ts` | shared by game, server and tests: what a run, a name and the table look like |
| `src/net/scores.ts` | the game's side: sends the best run, asks for the table, keeps what could not be sent |
| `src/ui/times.ts`, `entry.ts`, `driver.ts` | the page, the entry form with the name, what is stored about the driver |
| `tools/scores_server.ts` | the same server inside of `npm run dev` and `npm run preview`, table in `.scores/` |
| `tools/check_runs.mjs` | drives the best runs again and finds the forged ones |
| `test/scores.test.ts` | `node test/scores.test.ts`: names, rules, server, with runs that are really driven |

On your own computer there is nothing to do: `npm run dev`, drive, look. Delete `.scores/` and the table is empty. How it goes on the web: [hosting.md](hosting.md).

## The way of a run

1. While somebody drives, the game writes down what the hands do (`src/game/record.ts`): 0.6 to 3 kB with keys, about 13 kB with a gamepad.
2. At the finish line the run is sent, if it is the best one of this name on this computer. The time card comes 1.6 s later, usually the place is there by then.
3. The server looks whether the run can have happened (below), keeps the best run of every driver and answers with the table.
4. The place comes out of the table itself for the first 100, below that out of a list how many drivers needed how many tenths of a second. So nobody has to count all runs, and every answer is the same for everybody.

A *driver* is a nickname together with a random number that the browser makes up. The same nickname can therefore stand in the table several times. A *board* is the fingerprint of the physics and the stage (0 to 65535): when the car or the road changes, old times cannot be compared, and a new table begins by itself. The old one stays in the database.

Runs of the computer, of tests and films are never sent (`RunResult.driver`, `UIOptions.test`).

## What is stored

* For every driver, until it is deleted: nickname, random number (never shown), a public mark made of both, time, splits, penalties, top speed, gearbox, steering help, day, checked or not.
* For the first 100 also the record of keys and pedals. It is deleted when the run falls out of the 100.
* Against spam: a one-way number made of address, hour and the secret `SALT`, with a counter. It means nothing after the hour and is deleted soon after.
* No addresses, no user agents, no countries, no cookies, no times of day.
* In the browser (`localStorage`): `trollvei84.driver` (name, random number), `trollvei84.world` (best times that were sent, runs that wait), `trollvei84.times`, `trollvei84.settings`.

Everybody can take the own runs back: menu, *Driver*, "Remove my times from the world table". Whoever empties the browser's storage first can no longer do that alone; then the owner of the site removes the line, see below.

## What the server refuses

Names: 2 to 16 Latin letters (accents are fine) or figures, space, dot, `_` and `-`; everything else is cut out, so no markup gets in, and the page writes names only as text. Rude names become "Driver 4821".
Runs: more than 170 kB; splits that do not rise; any part of the stage faster than the car can go (44 m/s); penalties that are not a multiple of 5 s; a top speed below the average; a record of another physics, of another length than the time says, or with more "back to the road" than penalties; more than 120 better runs an hour from one address.
With `CHECK` = "1" it also drives every run again and takes the time that comes out, whatever the sender says. That takes 0.1 to 0.5 s. The local server does it always, Cloudflare with the paid plan: `"vars": { "CHECK": "1" }` in `wrangler.jsonc`. The free plan allows 10 ms, so there it stays off.

## What a cheater can still do

* **Without `CHECK`** somebody who reads this code can send a wrong time with a record that has the right length. It stands in the table until the owner checks: `node tools/check_runs.mjs https://ADDRESS/` drives the first 100 again in half a minute and writes SQL that throws the wrong ones out and marks the others as "Checked". Below place 100 no records are kept, wrong times there cannot be found; they only move the places a little.
* **With and without it** a program can drive. The game brings a computer driver along, the code is open, and the same keys always give the same run, so somebody can try until every corner is perfect. The record proves that the car can do it, not that a hand has done it.
* Take a nickname that somebody else has, change it all the time, or fill the lower places from many addresses. A line itself can only be changed by the browser that made it.

This is a table for fun. Whoever gives out prizes should let the best drive in front of witnesses.

## Take a line out

```sh
node tools/check_runs.mjs https://ADDRESS/ remove=3,17                              # places in the table; writes check.sql
npx wrangler d1 execute trollvei84-board --remote --file check.sql
```

## Limits

A look at the page is one call and one row read. A better run is one call, about ten queries and 5 or 6 rows written, so the 100,000 rows a day of the free plan are enough for some 17,000 better runs. After that the table rests until midnight UTC, the game says that it cannot be reached and sends the runs later.
