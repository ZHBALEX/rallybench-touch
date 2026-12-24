# Trollvei 84 · Touch Edition

[Start stage directly](https://zhbalex.github.io/rallybench-touch/?drive=1) · [Park Explore / Skyline Drive](https://zhbalex.github.io/rallybench-touch/skyline/?woods=2) · [Compare the forest](https://zhbalex.github.io/rallybench-touch/skyline/compare/?woods=2) · [Compare park lighting](https://zhbalex.github.io/rallybench-touch/skyline/compare/?light=1)

The separate Skyline Drive road test combines the HikerForest Shenandoah world and garage with Trollvei 84 driving dynamics, adapted asphalt maps and a downsampled film grade. The roadside uses Trollvei 84 trees, ferns, grass, ground layers and rocks on the park's terrain. Its WebGL2 page loads independently. The forest appears from an eight-view atlas as the nearby 3D trees arrive. See [credits](public/skyline/park-credits.txt) and [tests and limitations](docs/agent-loop/PROJECT.md#skyline-drive-test-scene).

[Play on GitHub Pages](https://zhbalex.github.io/rallybench-touch/) · [Compare four mobile frames](https://zhbalex.github.io/rallybench-touch/compare/) · [Original Trollvei 84 by @matthewabides](https://github.com/matthewthedude/rallybench) · [Attribution](CREDITS.md)

Adapted by ZHBALEX from upstream 331b87d. This independent edition adds touch steering and pedals, a mobile graphics budget and device-local scores. The original stage, car, artwork and sound retain their original credits and licences. Code is MIT and assets are CC BY 4.0 except where otherwise specified. The upstream notes below describe the desktop release.

[Stage streaming](docs/agent-loop/PROJECT.md#stage-streaming-and-windscreen-startup) is on by default. The game keeps the distant forest and terrain in view, loads nearby details ahead of the car and recycles sectors behind it. [Compare four views](https://zhbalex.github.io/rallybench-touch/compare/?stream=1). If the browser stalls at Rain, [start without dynamic windscreen effects](https://zhbalex.github.io/rallybench-touch/?no=rain).

On a compatible WebGPU device, open in landscape. The mobile frame limit starts at 60 FPS. In Settings, choose Auto to follow the display or 30 FPS to save power. Phones and tablets automatically use the smaller asset set. [Fast download on desktop](https://zhbalex.github.io/rallybench-touch/?fast=1) selects the same set with normal desktop controls and display settings. The standard desktop link keeps the full textures and geometry. [Check four matched frames](https://zhbalex.github.io/rallybench-touch/compare/?load=1) or [see the loading measurements](docs/agent-loop/PROJECT.md#first-load-and-asset-reuse). Slide with your left thumb, press the accelerator with your right and hold the brake to reverse. The P symbol is the handbrake. Upper buttons recover, switch camera or pause. Use ?touch=1 to show the touch controls on desktop. Hardware limits still apply. No game data is sent to the upstream scoreboard.

---

# RallyBench: Trollvei 84

**One rally stage, 1.5 km of wet forest road, in your browser. Nothing to install: open it and drive.**

![From the seat beside the driver: helmet, hands on the wheel, the wiper on its way, puddles on a road through an autumn forest](docs/pictures/cockpit.jpg)

**Play: <https://rallybenchbymatthewabides.xyz>** · [The film it comes from](https://github.com/matthewthedude/rallybench-film) · [How it works](#how-it-works) · Made by [Matthew Abides](https://x.com/matthewabides)

## Run it yourself

```sh
git clone https://github.com/matthewthedude/rallybench && cd rallybench
npm install
npm run dev        # http://localhost:5199
npm run build      # -> dist/, plain files for any web server, also in a sub-folder
```

Node 22.18 or newer. The finished data lie in `public/assets`, so neither Blender nor the film is needed. There is no server part except the [board of times](docs/scores.md) (`functions/`), and without it the game runs just the same. `npm run dev` brings one along that lives on your computer only. How to put it online: [docs/hosting.md](docs/hosting.md).

Two addresses to play with: [`/?film=150`](http://localhost:5199/?film=150) shows frame 150 of the film as the game draws it, [`/?auto=1`](http://localhost:5199/?auto=1) lets the computer drive. More in [docs/app.md](docs/app.md).

## How it was made

Everything here was made by Claude Opus, Anthropic's AI model, working in Claude Code and directed by [Matthew Abides](https://x.com/matthewabides): the film, the renderer, the physics, the sound, the letters of the menu. There is no game engine behind it.

It began as a film: 45 seconds, modelled in Blender by scripts and rendered with Cycles, about five seconds for one picture on a desktop with a fast graphics card. This is the same car, the same driver, the same 494,000 plants and the same rain, only that every picture now has 16 milliseconds and that you hold the wheel. Scripts and scenes of the film: [rallybench-film](https://github.com/matthewthedude/rallybench-film).

## Licence

Code: [MIT](LICENSE). Models, textures, sound data and pictures: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Scans of bark, stone and forest floor and the sky come from [Poly Haven](https://polyhaven.com) and are free for everybody (CC0): thank you! Everything that comes from others is listed in [CREDITS.md](CREDITS.md).
VARG, KESTREL, NORDLYS and all other brands on the car, the names on its windows and the road itself are invented.

## What to expect

| | |
| --- | --- |
| ![Behind the car, spray from the wheels, the forest rushes past](docs/pictures/chase.jpg) | ![The car on the wet road: white, blue and red, number 84](docs/pictures/car.jpg) |
| ![The last part of the stage: driving into the low sun through mist](docs/pictures/evening.jpg) | ![The same place from the seat, the sun in the drops on the windscreen](docs/pictures/sun.jpg) |

*Pictures of the running game, nothing is retouched.*

One stage, one car, one weather. No rivals on the road, but a board with the best times of the world, and you can watch your run again from outside. The first visit loads about 220 MB; after that the browser has everything. Before the first start the entry form asks for a name and to follow the author on X: a plain link, nothing is checked.

## What you need

| | |
| --- | --- |
| **A computer** | with a keyboard or a gamepad. Phones and tablets only get a page that says so |
| **Chrome, Edge** 113 or newer | Windows, macOS, ChromeOS. Linux from 144 (Intel) and 147 (NVIDIA, Wayland) |
| **Safari** 26 | macOS 26 |
| **Firefox** 141 (Windows), 147 (Mac with Apple chip) | |
| **Graphics** | The game measures the machine and chooses the size of the picture; *Settings* shows what it took. Made on an Apple M4 Pro and a desktop with a fast graphics card, hardly tried on weaker ones: tell us |

A laptop with two graphics units may give the browser the slow one. If the picture stutters on Windows: *Settings → System → Display → Graphics*, add the browser, choose *High performance*.

## Controls

| | Keyboard | Gamepad |
| --- | --- | --- |
| Throttle | `↑` or `W` | right trigger |
| Brake, reverse | `↓` or `S` | left trigger |
| Steer | `←` `→` or `A` `D` | left stick |
| Handbrake | `Space` | A |
| Gear up, down | `E` `Q` | bumpers |
| Back to the road (costs 5 s) | `R` | Y |
| Camera | `C` | X |
| Look back | `V` | B |
| Look around, zoom | drag with any mouse button, wheel; from outside all the way round the car | right stick |
| Instruments, full screen | `H`, `F` | |
| Pause, restart | `Esc`, `Enter` | Menu, View |

*Three hints.* Brake before the corner, not in it. For the hairpin: brake, turn in, one short pull at the handbrake, throttle. The dark water beside the line is deeper than it looks.

### Steering wheel

From the main menu or pause screen, open **Controls → Set up steering wheel** (or press W on the Controls page). Press a wheel button to make it visible to the browser. Pick the device, then follow the prompts. Hold each position and press Enter or click Capture. Use the steering range you want to drive with. The paddles and handbrake are optional. Switch Gearbox to Manual for paddle shifts.

Check the live bars before saving. Center the wheel and release the pedals before starting or resuming. Disconnecting an active wheel pauses the stage. Calibration stays in this browser until you replace it or choose Forget wheel.

The browser needs to expose steering and pedals on one Gamepad device. Separate pedal axes, opposite halves of a shared axis and analog buttons are supported. A shared axis cannot report braking and throttle together. There is no motor or force feedback output to the wheel.

## How it works

**A picture in two layers.** In a cockpit the world rushes past while the cabin stands still, and no single anti-aliasing or motion blur can do both. So the world behind the windows gets its own, smaller picture with its own history and shutter; cabin, driver and bonnet come over it in full size. Then lens, halation, film curve and grain, all with the numbers of the film's grade. → [ARCHITECTURE](docs/ARCHITECTURE.md)

**The light is baked where it can be and live where it must.** Cycles computed how the sky shines through the wood, with every one of the 494,000 plants in place, into a volume along the road. The cabin is lit through its windows only: for each of 24 directions Cycles baked what a light from there does to every spot inside, all bounces included, and while you drive a small live picture of the surroundings says how bright each direction is right now. That is why the light flickers over the driver's sleeve when trees go past. → [light](docs/light.md), [sun](docs/sun.md)

**Every leaf is geometry.** 80 plants of the film were taken apart into leaves, needles and twigs and rebuilt in three to five levels that cover the same area and have the same colour at every height. Farther away stand pictures of them. The graphics card decides which of them are seen. → [vegetation](docs/vegetation.md)

**Water.** Drops on the windscreen run, merge, are blown up the glass by the wind and wiped away, in a simulation on the graphics card; the picture of the road breaks in them. The road mirrors the wood by its wetness, puddles carry rings, and wheels throw the water that really lies under them. → [road](docs/road.md), [spray](docs/fx.md), [mirrors](docs/probes.md)

**Driving.** One rigid body, four wheels, 480 steps per second: tyre forces over the combined slip, water that lifts the tyre, turbo, three locking differentials. About 140 km/h, and 100 after four seconds. Weight and slides were tuned with rally games in mind and for fingers on a keyboard; how much the steering help catches is in *Settings*. The computer needs just under a minute for the stage. → [physics](docs/physics.md)

**The car is not a recording.** Five cylinders fire one after the other, gears whine, stones hit the floor: the sound is computed while you drive, on 3 % of one processor core. Only crashes are cut from recordings, 193 pieces from Freesound. → [audio](docs/audio.md), [sources](docs/sounds.md)

**The letters** of menu and signs were drawn by a program for this game. → [ui](docs/ui.md)

## Where is what

| Folder | |
| --- | --- |
| `src/app` | start, loading, loop, control of the picture size |
| `src/render`, `src/core` | WebGPU: passes, shaders (`wgsl/`), textures, packed data |
| `src/rain`, `src/fx` | windscreen, wiper; spray, mud, smoke |
| `src/physics`, `src/game` | car, tyres, computer driver; clock, replay, cameras |
| `src/audio` | the synthesiser |
| `src/ui` | menu, instruments, time card; `author.ts` = name and links of the author |
| `src/world` | the road as numbers |
| `functions` | the board of times (Cloudflare Pages) |
| `pipeline` | turns the film scene into `public/assets` |
| `test` | one small page per part: `/test/road.html`, `/test/rain.html`, …; without a browser `node test/physics.test.ts`, `track.test.ts`, `scores.test.ts`, `pace.test.ts` (sharpness), `body.test.ts` (the driver's right hand), `wheel.test.ts`, `online.test.ts` |
| `tools` | pictures, measurements, a robot that plays, the check before a release |

TypeScript and WGSL. The only package inside the game is [meshoptimizer](https://github.com/zeux/meshoptimizer) (it unpacks the triangles).

## From the film to the game

Every file in `public/assets` is made by a script in `pipeline/` from the scene of the film: Blender and Cycles bake the light, Python and C++ reduce the shapes, [docs/ASSETS.md](docs/ASSETS.md) describes each format. To run them you need the [film project](https://github.com/matthewthedude/rallybench-film), Blender 5.2, a graphics card with 12 GB, and two folders:

```sh
export FILM_DIR=/path/to/the/film  BUILD_DIR=/path/for/intermediate/files     # about 20 GB
blender -b --factory-startup --python pipeline/light/bake_ground.py -- …      # each document ends with its commands
```

`tools/compare.py` puts a frame of the film beside the same frame of the game and writes the difference in numbers. It was the yardstick for the whole work.

## Your data

The game has no cookies, no analytics and loads nothing from other servers. Your settings and your best run stay in your browser. While the page can be seen it says so to the server every half minute, with a random number made up for this one visit, so that the menu can show how many are online; the server forgets it after a minute and writes nothing down. The link to X is only a link: nothing goes there before you click it.
When you reach the finish, your best run goes to the board of times, which everybody can read. The server keeps the **nickname** you typed, the **time** with splits, penalties, top speed, gearbox and steering help, the **day**, for the best hundred also a **recording of wheel and pedals** (it proves the time), and a **random number** that your browser made up, so that your next run replaces the last one. Your internet address is not stored: a one-way number made of it and a secret counts how much one address sends, and is deleted soon after the hour. Nothing says who you are, so better do not take your real name. Menu, *Driver*, "Remove my times from the world table" deletes all of it.
