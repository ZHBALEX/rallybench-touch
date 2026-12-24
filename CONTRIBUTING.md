# Changing something

Bug reports with a picture are gold. Please add your browser, its version, the graphics card and the lines of the console (`F12`); `/?stats=1` shows the times of a picture.

## Start

```sh
npm install
npm run dev                          # http://localhost:5199
npm run typecheck
node test/physics.test.ts            # 140 measurements of car, clock and replay, without a browser
node test/track.test.ts              # the road against the numbers of the film
node test/scores.test.ts             # the board of times: names, rules, server
node test/wheel.test.ts              # steering wheel and pedals, without a device
node test/online.test.ts             # how many are online: browser and server
node tools/shot.mjs "/?film=150" shots/a.png        # a picture from an installed Chrome without a window
node tools/drive.mjs                 # a robot plays from the menu to the finish and tries to break things
```

A computer with a stronger graphics card can take the pictures too: see the head of `tools/browser.mjs`.

## Good first changes

* The numbers of the car: `src/physics/params.ts`. Drive, then run the tests.
* Look of the picture: `src/render/post/looks.ts`.
* Your own version of the game: put your name into `src/ui/author.ts`.
* A page for one part: every part has one in `test/`, so that nobody has to load the whole game to look at a puddle.
* Phones: the page sends them away, because there are no buttons on the screen and 220 MB are a lot of a data plan. Both can be changed.

## House style

* TypeScript without a framework, WGSL in files of its own, no new package without a very good reason. Long lines are fine, empty words are not.
* A comment says why, with the unit and, where it matters, with the number that was measured. Metres, seconds, radians, z up; the rest is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
* No allocation per picture in the loop. A pass that costs more than .3 ms on a laptop has to be worth it: `node tools/cost.mjs` shows what each part costs.
* The film decides in questions of taste. `tools/compare.py` puts both pictures side by side.
* Invented brands only.

## Before a pull request

1. `npm run typecheck` and the tests above.
2. For anything that can be seen: one picture before, one after, the same address.
3. `node tools/check_release.mjs`: looks for names, addresses of computers, keys, paths and hidden data in pictures. Your own words can go into `.release-private` (one per line, stays with you).
4. New data in `public/assets` need the script in `pipeline/` that made them, and a line in [docs/ASSETS.md](docs/ASSETS.md). Data of others need a free licence and a line in [CREDITS.md](CREDITS.md). Files stay below 100 MB, better below 20.

What you send in is published under the licences of this project: MIT for code, CC BY 4.0 for everything else.
