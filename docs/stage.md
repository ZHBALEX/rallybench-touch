# The stage: track, plants in their places, things beside the road

`public/assets/stage/{track,run,scatter,litter,props}*` are made from the film project by `pipeline/stage/`. The byte layout of every file stands in [ASSETS.md](ASSETS.md) and, complete, in the `note` of its `meta`.
Coordinates: `s` = metres along the centre line, 0…1604; `d` = metres to the right of it. World: X east, Y north, Z up; heading 0 = north, clockwise.

| file | MB | content |
| --- | --- | --- |
| `track.pack` | 5.7 | centre line, height that the wheels feel, water, dirt, softness, 11,994 solid things, map world → (s, d) |
| `run.pack` | 1.0 | the drive of the film at 120 Hz and all its cameras at 30 Hz, with exposure and sun |
| `scatter.pack` | 8.1 | 695,696 plants, trees, stones, leaves: place, turn, size, variant in 16 bytes, and (s, d) |
| `litter.pack` | .17 | shapes of the small things on the road |
| `props.pack` + 3 pictures | 1.6 | posts, snow poles, tape, boards, signs, fences, culverts, timber: 96,533 vertices |

## `src/world/track.ts`
`Track.load(url)`; no function makes objects when it gets an `out`. `sample(s)` centre line · `toWorld(s, d)` · `project(x, y, hint)` → (s, d), exact and continuous even in the hairpin · `height`, `normal`, `surface` (water, dirt, soft) · `solidsNear(x, y, r)` · `runAt(t)`, `runAtS(s)`, `filmCamera(shot, frame)` the film.
* The fine noise of the tarmac (3.5 mm) that the car of the film felt is **not** in `h_road`; its numbers are in `meta.rough`.
* `h_road` is the tarmac inside the broken edge and the visible ground outside of it, with shoulder and ditch. `h_land` holds means over its cells.
* `meta.solidInfo` says for every type whether it is fixed, breaks or bends, and its mass.
* Compared with the functions of the film at 100,000 places (`check_track.py`): tarmac 0.12 mm off in the mean, 99 % below 1.1 mm; land beyond 4 m 8 mm in the mean.

## The world behind the ends (`src/world/ends.ts`, `src/render/wgsl/ends.wgsl`, `pipeline/stage/ends.py`)
The film ends at s = 0 and s = 1604. The game shows both ends, so the world goes on there for 300 m as its own **mirror image**; the mirrors are upright planes across the road. (s, d) with s < 0 is the image of (−s, d), s > 1604 that of (3208 − s, d), at the same height and on the same side of the road.
* Nothing of light, sun, water or ground had to be made again: look it up at the folded place (`world_fold(p)`, `stage_fold(s)`; `foldS(s)`). Meshes are drawn once more with `world_image(rel, end)`; a reflection turns the winding of triangles round.
* `Track` goes on by itself: `project` gives s < 0 or > 1604 there, all other functions take such an s. `track.length` stays 1604.
* `scatter.pack` holds 74,000 images (small plants only as far as they can be seen), its first 10 m cell begins at `10 · meta.firstCell` = −300 m. `sd` of an image is that of its original. Seventy metres of dense spruces close the view 225 m behind each end: of 241 rays at eye height within 20° of the road none leaves the world, from seven places between s = 1380 and 1600 and four at the start, looking back. The game draws trees up to 320 m away: with that limit, too, a tree stands in every direction within 6° of the road while a car rolls out from s = 1545 to 1720.
* `solids` 10121… are the images: trees, stones, bushes for 130 m, posts, poles and culverts for 230 m. No boards, signs, fences and stacks.
* The images of posts and signs are turned, not reflected, so that their reflectors look at the driver.

## Start, finish, stop (`race.py`)
The film shows none of them. Boards: start s = 17, yellow warning 1402, finish 1500 (each at d = ±3.3), stop 1603.4 (right); tape on both sides 1479…1501. They are solids 10104–10120, behind everything that the film has.

## Things beside the road (`src/render/props.ts`, `wgsl/props.wgsl`)
* One mesh in world space, cut into stretches of 50 m, two levels of detail. 392 `pieces` can fall; each has a row in a table of matrices, so a fallen post costs nothing.
* Poles, posts and wires are **axes with a radius**, not tubes: the shader makes them at least about a pixel wide and takes the same share of their colour away. That is why they do not sparkle.
* Tape and wires know the two posts between which they hang: they follow a falling post and tear when it is too far away.
* `Flight` moves what was hit: rigid body at 240 steps per second with air, ground friction, bumper, bonnet and windscreen of the car. The path is stored, so the replay shows the same accident, forwards and backwards. A new run calls `reset()`; without it the class notices by itself that the clock went back.
* Sky light on them comes from the light volume times the openness of the thing itself; the ground below is **not** in this factor (the volume knows it already).

## How it is made
```
export FILM_DIR=… BUILD_DIR=…                                   # film project, folder for intermediate files; numpy, scipy, pillow
blender -b --python pipeline/stage/measure.py                   # how thick trees and stones are at the height of a bumper
python pipeline/stage/make_track.py                             # track.pack; then check_track.py
python pipeline/stage/make_run.py                               # run.pack
python pipeline/stage/make_litter.py && python pipeline/stage/make_scatter.py
blender -b --python pipeline/stage/props_bake.py                # materials of the film on the light shapes
python pipeline/stage/make_props.py
python pipeline/stage/publish.py track.pack scatter.pack …      # only if the steps above ran without node: squeeze and copy
```
`track.pack` and `run.pack` are gzip only, never with "vertex" or "index" hints: the server of the leaderboard drives every run again with them and cannot load the WebAssembly decoder of the mesh codecs.
The scripts do not copy the generators of the film, they call them or repeat their random draws in the same order. Places of plants are rounded to 2 mm (on the road 1 mm), otherwise no codec could pack them.

## Proofs
* `node test/track.test.ts` – `Track` against values of the film (`track.ref.json`), the ends, speed of every function.
* `test/stage.html?s=850&zoom=6` – map of everything: ground, plants, solids, driving line. Drag, wheel, keys 1–4, text under the pointer.
* `test/stage_props.html?view=s:d:h:yaw:pitch:fov` – things beside the road alone, as linear light, to be compared with `props_ref.py` (Cycles); `hit=post:3:25:.4` stages an accident, `calm=1` measures flicker.
* `look.py -- check` – every instance against the matrices of the film's geometry nodes.
