# Rain on the glass

Water on the windscreen that moves by itself, the wiper that clears it, drops on the other windows and the rings of the drops in puddles; and what is left of the glass after a crash. Everything in the air (spray, smoke, streaks) is not here, see `src/fx`.

## Files

| file | what |
|---|---|
| `src/rain/rain.ts` | class `Rain`: simulation, water texture, light in the drops, bindings; `sides()` for the other windows |
| `src/rain/sim.wgsl` | drops as particles (compute) |
| `src/rain/splat.wgsl` | draws the drops into the water texture, keeps the field "when was this spot last wiped" |
| `src/rain/glass.wgsl` | `glass_shade()`: the look of the windscreen. `glass_water()`: slope, thickness, cover for other uses |
| `src/rain/drops.wgsl` | first half of that look: light that comes through the water, one ray per pixel |
| `src/rain/sides.wgsl` | drops on door, quarter and rear windows, a pattern without a simulation |
| `src/rain/behind.wgsl`, `mips.wgsl` | blurred levels of the picture behind the glass and of the water |
| `src/rain/wiper.ts` | when and how the wiper moves (off, interval, slow, fast), angle over time |
| `src/rain/wiper_view.ts`, `wiper.wgsl` | draws arm and blade: `draw()` through the glass with the blur of the shutter, `solid()` from outside |
| `src/rain/cracks.ts` | class `Web`: the cracks that a blow leaves in the windscreen |
| `src/render/wgsl/windscreen.wgsl` | the pane in the picture, whole and cracked, from inside and outside; the cracks themselves |
| `src/render/wgsl/cracks.wgsl` | `pane()`: what one sees at a place of a burst side or rear window. Plain functions without bindings |
| `src/render/wgsl/panes.wgsl` | light on it for the view from outside |
| `src/rain/rings.wgsl` | `rain_rings()`: slope of the rings in puddles, used by the road |
| `src/rain/surface.ts`, `surface.json` | maps between the texture coordinates of the pane, its unrolled plane in millimetres, car space and the plane of the wiper |
| `public/assets/rain/` | `glass.pack` (pane and wiper), `wiper_*.avif` (its atlas), `panes.json` (outer faces of the other windows, and the outer skin of the body around the doors) |

## Every frame

1. `rain.update(encoder, input)`: wiper, up to eight steps of the simulation (at most 9 ms each, so 30 and 144 pictures per second look the same), drops into the texture, blurred levels.
2. `rain.view(view)`: camera and light in car space.
3. `rain.prepare(encoder, picture, w, h, world)`: `picture` = everything behind the glass (world, bonnet, wiper), `world` = the same size, its alpha tells where the world was drawn. Makes blurred levels, then the light in the drops.
4. `glass_shade()` in the pass that draws the pane, with `rain.bind(picture, cube)` as group 2; then `rain.sides(pass, formats)`.

After `reset()` the first `update()` with rain runs nine seconds of weather at once, so the first picture is wet already. `cube` is the surroundings of the car, level = 6 x roughness.

## Simulation

Lengths in millimetres on the unrolled pane, volumes in cubic millimetres. A drop has a place, a wetted radius, a volume and a tail. Gravity, the acceleration of the car and the wind pull at it; the contact line holds it. Threshold and speed are measured in the solver of the film (`rain_sim.c`: a free surface on a 0.22 mm grid, far too slow for a game): small drops stick much longer than the plain balance of forces says, big ones creep with 5 to 20 cm/s. Drops that touch flow together, running ones leave beads, the dirt on the glass makes them wind their way. The blade takes away what it passes, pushes a ridge, throws water over its end and leaves drops where it turns round. Tiny beads that never move are not simulated: they are a pure function of the place and of the time since it was wiped last.

The texture (2688 x 1536, 0.53 mm) holds slope, curvature and height. All four are linear in the height, so drops that touch grow a bridge and blurred levels stay correct.

## Look

The path of the ray is exact (Snell at both faces, total reflection), so every drop turns the forest upside down by itself. The curvature says how wide the beam of one pixel is; that picks the blurred level of the picture or of the cube. What lies next to the picture or behind the roof is taken from the nearest open part of the picture.

The light in the drops has a picture of its own; `glass_shade()` softens it with four samples. That was the main step to the look of the film: its lens is sharp far away, the pane is near, and small bright drops become soft discs instead of single white pixels. The sun in a drop is limited to about the brightness of the sky.

Drops on the side windows stay inside of the free openings: `SIDE_EDGES` in `sides.wgsl`, straight lines fitted to rubber and frames, on the pane in millimetres. Next to dark wood they are never much brighter than the wood. The same draw closes the gaps between door frame, pillar and roof with the outer skin of the body, dark (pane 9 of `panes.json`): the cabin is drawn without the outside of the car, and one would see the world through them.

Glints on the wiper are limited to about twice the sky, else the blur of the shutter draws each of them out to a bright line.

## Broken glass

The windscreen is laminated and gives way in three steps. The damage model adds up what every blow does to it (`torn` in `model.ts`): first up to four single stars, then the whole pane is one net of cracks. All of that is there in the picture of the blow. The cracked pane stays in its frame until something throws it out: one more blow (`AGAIN`), a hard landing (`JOLT`, the speed upwards that the car gains within .06 s), a very hard blow (`OUT`) or a frame that folds by more than 3 cm at the roof. It never falls out by itself.

Every star of the damage state becomes a web once, when it is new (`Web.add()` and `tiles()`, 8 to 10 ms on the processor for a whole pane). A light blow makes a small star: 6 to 13 tapered rays, one to three of them long and with a kink. A hard one makes a fan: rays that start at a crushed middle, fork wherever the gap between them grows too wide, and short arcs from ray to ray, close together at the blow and far apart at the edge. About a tenth to a quarter of the cracks are ropes: there the glass is ground to crumbs of 2 to 3 mm, dark green against the sky and pale in front of the dark. Everything follows from the numbers of the star, so a replay gets the same web again. A crack is a thin upright sheet inside of the glass: `crack_fragment` draws one strip per piece over the finished pane, bends the view into the glass, mirrors it in the sheet and lets it out again. The sheet leans and twists along the way, that makes the same crack bright here and dark there, instead of a white line. The glass between the cracks stays clear, it only turns the picture a little aside close to the middle (`tiles()`, 1 mm per texel).

The colour comes from the light around, a little greyer than the sky and with a trace of green (`glassy()`): blue glass looks like ice. The pane hangs inwards a little where the blow was. When it falls, piece after piece goes from the blow to the edges; a ragged rim stays in the seal, crumbs lie on the dashboard and in the gutter in front of the glass (`crumb_vertex`, each falls once in the time that it takes). From the seat the picture without glass is then passed on as it is, the drops are not simulated any more and the wiper parks (`RainInput.bare`). All of it follows from the seconds since the pane was crazed and since it fell out. The glass goes with its frame: `Windscreen.bend()` works out the dents at 91 places of the pane, with the limits of the metal beside it (`cage()` in `pipeline/car/hurt.py`); whoever changes those changes both.

Side windows and rear window are tempered: they burst into pieces of 4 to 9 mm and fall out with the blow, but for a ragged rim 2 to 7 cm wide (`pane_tear()`: small straight cuts, no spikes, always joined to the frame). The rim is pale and finely cracked, lighter than the dark cabin behind it, and one sees through it. `pane()` answers for a single place: is anything left there, how much does it hide, how bright is it. It needs the place in car space before the crash and `PaneNow` (place of the blow, seconds since it burst and since it fell out, a seed), nothing from the pictures before, so time may run in any direction. No two pieces have the same shape: each has a weight and a direction in which it is long, most of them away from the blow, and slow bends keep the cracks from running dead straight. A few cracks are bright, many hardly to be seen; where the view enters through one piece and leaves through another, a broken side lies in between and is lighter. Pieces smaller than a pixel melt into one calm colour, they would only flicker. The rim follows `PANE_EDGES`, the outlines as they are seen from outside. From inside `sides_broken` in `sides.wgsl` draws the panes, from outside the damaged car (`car_hurt.wgsl`) through `pane_light()`; the panes are drawn from the farthest to the nearest.

As long as the glass is whole the old pipelines run. Those for broken glass are compiled while the game loads and used in every other one of the first pictures behind the loading screen (`Windscreen.trial`).

## Assets

    blender -b $FILM_DIR/assets/rain.blend --python pipeline/rain/glass_pack.py -- out=public/assets/rain
    python pipeline/rain/surface.py          # surface.json: polynomials for the maps, error below 0.1 mm
    node pipeline/rain/panes.mjs             # panes.json, again whenever car/exterior.pack changes (new openings: also SIDE_EDGES)

`wiper_atlas.py` bakes the material of the wiper. `ref_film.py` renders the pictures of the film that the look was compared with (with and without water, what lies behind the glass, a panorama); `test_pictures.py` turns them into the pictures of the test page.

## Test pages

* `test/rain.html?t=8&rain=.6&speed=30`: the pane alone in front of a picture of the film. `wiper=`, `sun=`, `film=` (water map of the film instead of the simulation), `pics=` (folder with other pictures), `zoom=`, `view=left` or `right` (side window).
* `test/rain_rings.html?t=3&rain=.8`: the rings; `fine=8` = 64 rays per pixel for comparison.
