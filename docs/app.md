# Application

`src/app/`, `src/main.ts`: start, loading, the loop, speed control, test parameters. One loop does everything:

`input → Game.update(dt) → cameras, weather → FrameInput → Renderer.render → interface → sound`

| File | What it does |
|---|---|
| `app.ts` | life of the page: load, warm up, measure, menu, drive, pause, finish, replay, faults |
| `scene.ts` | canvas, renderer and the parts that hook into it (`PARTS`); size of the picture |
| `frame.ts` | state of the game → `FrameInput`: lens, sun, haze, wind, shutter, look, plane of the road |
| `pace.ts` | how often a picture is drawn and how fine |
| `files.ts` | downloads with real progress, lasting store of the browser |
| `gate.ts` | pictures are decoded and compressed in turn, at most 67 million pixels at a time |
| `guard.ts` | tries every part out before it stays |
| `film.ts` | camera, car and weather of a frame of the film |
| `loading.ts` `sound.ts` `machine.ts` `robot.ts` `params.ts` `stats.ts` `regions.ts` | progress, adapter for the audio, built-in graphics units, scripted keys, address, numbers, regions for `compare.py` |

## Start

1. WebGPU first, then the download. Without WebGPU, without a graphics card, with a missing file or a lost driver a page of the interface says so in plain words.
2. All files come side by side (8 at a time, first what is needed first). Every part of the picture is loaded and draws two small test pictures inside of error scopes. A broken part is taken out again with everything that it has hooked in, one line in the console names it (`<name> is broken and stays out`), the game goes on without it.
3. Seven places of the stage are drawn behind the loading screen, so that no shader and no texture arrives while somebody drives. Until the measurement is over the picture has at most 1920 x 1080 pixels: the targets of a full Retina window would come on top of the peak of memory while loading.
4. `App.calibrate()` measures three sizes of the picture and `Pace` learns the cost of this machine. As long as nobody has chosen graphics or sharpness, the preset follows from that too, anew at every visit.

## The loop

* **Pictures in flight are limited to two** (three on displays above 80 Hz) with `queue.onSubmittedWorkDone()`. Without the limit Chrome lets a page queue more than a hundred pictures, answers late to the wheel and then stands still for half a second.
* The physics has its own fixed step inside of the game. `Pace.smooth()` turns the trembling clock of the browser into whole refreshes and gives the difference back slowly.
* In the pause the picture stays; it is drawn again only when something has changed. A hidden tab and a window without focus pause the drive.
* Nothing is allocated per picture in `src/app/`.

## Speed control (`pace.ts`)

Time of a picture = `fixed + output · size² + world · (size · scale)²`. `size` is the size of the output / pixels of the window (chosen behind the loading screen; during a drive it changes only when nothing else helps, or when it is much too coarse), `scale` the size of the world in front of the anti-aliasing (moves while driving, in steps of .05). `load` = measured / expected time: how heavy the place is and how busy the machine is.

* The start measurement stands at the start line. The heaviest places (low sun) cost up to 1.3 times as much, so `size` is chosen for them with the smallest scale; the scale then uses what is left in the lighter places.
* Too slow for .1–.35 s: the scale goes down to what fits. Enough room for 1.5–8 s: it goes up, large steps sooner than small ones. When the smallest scale is still too slow, `size` goes down, and only when the smallest size is too slow as well, every second refresh is used. 12 % of the time stay free.
* The machine may have been busy with something else while it was measured. So the three times are kept to shares that a graphics card can have (`shares`). When pictures out of the seat cost less than .8 of the expected time for two seconds, the costs are corrected (`relearn`) and a finer preset may follow, never a coarser one. With room for .1 more, `size` grows during a drive, by .25 at most at once; when a growth has to be taken back, the next one waits longer.
* Seat, outside and replay have a `load` each: from outside the cabin is missing and everything is cheaper, which says nothing about the next drive.
* Displays above 60 Hz: more than 60 pictures a second only when that costs hardly any sharpness.
* Presets: `PRESETS` holds the limits of scale and size, coarseness of the plants, size of the mirror picture in the road, steps through the sun beams, shape of the car in its shadow.
* Six seconds of slow pictures at the coarsest size on Windows with a graphics unit inside of the processor: a hint how to choose the real card.

## Address of the page

| Parameter | Meaning |
|---|---|
| `film=1…560` | frame of the main shot: camera and car of the film, time stands still, 40 pictures, then `window.__ready` |
| `shot=NAME&f=N` | the other shots: `front side wheel rear hairpin jump drone final` |
| `mb=1` | motion blur; with `film=` the drive runs up to that frame |
| `s=300` | car standing on the road at 300 m; `cam=cockpit bonnet chase trackside free` |
| `ghost=12` | with `s=`: the car of a best run stands 12 m ahead |
| `auto=1` | the computer drives, starts at once (with `s=` from there) |
| `keys=ArrowUp:0-9,KeyC:4` | scripted keys, seconds after the start |
| `out=215&dist=6&up=1.6` | camera around the car: degrees, distance, height |
| `w= h= scale= quality=` | fixed size, fixed scale, `low medium high ultra` |
| `sun= rain= fog= lod= grain=` | instead of the values of the stage |
| `ui=0 audio=0 stats=1` | without interface, without sound, small table of times |
| `frames= live=1 step=60 hz=60` | pictures until ready; goes on afterwards; fixed time per picture; refresh rate of a display that does not exist |
| `no=ground,props,sun,outside,probes,rain,fx,ghost,plants,car,film` | leaves parts out |
| `car=FOLDER` | other data of the car |

For tests: `__ready`, `__fail`, `__stats`, `__frames` (times of every picture), `__dump('world' | 'frame')` (linear picture, rgba16float as base64), `__regions(w)`, `__app`, `__R`. Pages with test parameters neither read nor write settings and best times.

## Tools

Unless it says otherwise, they need the development server (or `BASE=` address of a build) and use `tools/browser.mjs`.

* `node tools/bench.mjs [on=local] [hz=60] [s=10] [w= h= dpr=] [quality=] [scale=1]`: the computer drives, prints rate, 1 % low, late and longest pictures with their place, time of every pass. `hz=0` = as fast as possible. Times are only worth something when nobody else uses the graphics card. On Apple the passes overlap, there only `(gpu)` counts.
* `node test/pace.test.ts` (no server, no browser): the speed control with a pretended graphics card, heavy places and other programs that take their share.
* `node tools/drive.mjs [stage keys sizes tabs pad pages memory]`: a robot with real key events plays from the menu to the finish and back, tries wild keys, sizes of the window, other tabs, a gamepad that is pulled out, missing WebGPU, missing files, a lost driver, five restarts. Pictures in `shots/app/`, exit code 1 when a check fails. `skip=1250` shortens the stage; `slow=6 "more=&step=40"` for a computer that draws only a few pictures a second.
* `BUILD_DIR=… python tools/compare.py world 150 270`: film | game | difference with the same exposure and numbers per region.
* `node tools/manifest.mjs dist/assets`: part of the build, see below.

## Build

`npm run build` → `dist/`, works from any folder of a web server. `manifest.mjs` writes the list of the data files (size, fingerprint), cuts files above 20 MB into pieces of 16 MB (many hosts refuse more than 25 MB) and drops test data; `check_release.mjs` looks for things that must not be published. The page asks for `file?v=fingerprint` and keeps the files in the Cache API (`trollvei-84`): the second visit loads nothing but the list, old versions are removed. `npm run preview` shows the result.

## Good to know

* `SHUTTER` keeps the blur of the film per second of movement: 1/60 s in the car, 1/100 s outside, × setting, × slow motion.
* Lens: 66° at 16 : 9 as in the film. The height stays, wide windows show more on both sides (up to 113°), tall ones more above and below.
* Outside, the colours go from the shot in the air to the last shot of the film with the second sun; the exposure follows the metered light on one curve, for up to 4 stops.
* Runs of the computer and of tests never count: `game.counts = false`, nothing is read from or written to the best times.
* A new part of the picture: a class with `load(loader)` and hooks into the renderer, one line in `PARTS`.
