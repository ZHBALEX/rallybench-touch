# Documents

| | |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Start here: axes, units, folders, the passes of a picture, how light gets into the cabin |
| [ASSETS.md](ASSETS.md) | Every file in `public/assets`, byte by byte |
| [app.md](app.md) | Start, loop, control of the picture size, all parameters of the address, tools |
| [physics.md](physics.md), [handling.md](handling.md) | The car, the clock, the computer driver, the replay; how it feels and how that is measured |
| [stage.md](stage.md), [road.md](road.md) | Where everything stands along the road; tarmac, water and land |
| [vegetation.md](vegetation.md) | 80 plants in levels of detail |
| [light.md](light.md), [sun.md](sun.md) | Light of the sky baked in Cycles, fog; low sun and its beams |
| [probes.md](probes.md) | Live pictures of the surroundings: what paint, glass and wet road reflect, how bright the cabin is |
| [rain.md](rain.md) | Water on the windscreen, wiper, drops on the other windows, rings in the puddles |
| [car_inside.md](car_inside.md) | Cabin, driver, steering wheel: how the film's scene became shapes, materials and light of the game |
| [car_outside.md](car_outside.md), [outside.md](outside.md), [fx.md](fx.md) | The car from outside: its shape and materials; shade, lamps, tracks, cameras; spray, mud, smoke |
| [film.md](film.md) | The last step of every picture: lens, exposure, halation, film curve, grain, motion blur of the cabin |
| [audio.md](audio.md) | The synthesiser |
| [sounds.md](sounds.md) | Whose recordings the crashes are made of |
| [ui.md](ui.md) | Menu, instruments, letters |
| [scores.md](scores.md) | The board of times: what is sent and kept, what is refused |
| [hosting.md](hosting.md) | Hosts and prices, steps for the first time and for every release |

How to change something: [../CONTRIBUTING.md](../CONTRIBUTING.md). Where things come from: [../CREDITS.md](../CREDITS.md).

## The film

`Trollvei 84` is first of all a film of 45 seconds: 14 shots, 1,344 frames in 1920 x 1080, modelled by about 100 Python scripts in Blender 5.2, rendered with Cycles, graded and set to sound by programs as well.
It has [a repository of its own](https://github.com/matthewthedude/rallybench-film) with all scripts, the scenes (1.2 GB) and the finished film.

You need it only to make the data of the game anew. `FILM_DIR` is that folder, with the scenes in `assets/`, the textures in `assets/tex/` and the results of its `tools/prep.py` in `sim/`.

| From the film | becomes in the game | by |
| --- | --- | --- |
| `route.py`, `env_build.py`, `sim/env_*.npz` | road, land, 494,000 plants in their places | `pipeline/stage`, `pipeline/road` |
| `veg.blend` and its plant tables | 80 plants in 3 to 4 levels, pictures for the distance | `pipeline/veg` |
| `cabin.blend`, `driver.blend`, `car.blend` | reduced shapes, baked materials, light for 24 directions | `pipeline/car` |
| the sky, the forest | light volume, light on the ground, visibility of the sun | `pipeline/light`, `pipeline/sun` |
| `rain.blend`, `wiper.py` | curved windscreen, way of the wiper | `pipeline/rain` |
| `post.py` | lens, halation, film curve | `pipeline/grade` |
| `sound*.py`, `mix.py` | impulse responses, spectra, balance | `pipeline/audio` |

## Pictures of the readme

All of them are pictures of the running game. To make them again (dev server running, macOS; anywhere else use any program that writes JPEG):

```sh
shot() { node tools/shot.mjs "$2" "shots/readme/$1.png" w=1920 h=1080 && sips -Z 1600 -s format jpeg -s formatOptions 84 "shots/readme/$1.png" --out "docs/pictures/$1.jpg"; }
shot cockpit "/?film=270"                         # frame 270 of the film, as the game draws it
shot sun     "/?film=528&mb=1"                    # the same with motion blur
shot chase   "/?s=960&cam=chase&ui=0&audio=0"     # metre 960 of the stage from behind; car and evening: other metres
```
