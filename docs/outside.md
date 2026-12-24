# The car seen from outside

What the car does to its surroundings, and the cameras that show it from outside. The car itself is drawn by the car layer (`src/render/cabin.ts`), spray, smoke and the exhaust flame by the effects (`src/fx`).

| file | what |
| --- | --- |
| `src/render/outside.ts` | the world part `outside`: all passes below, options `shade`, `glow`, `wheels`, `tracks` |
| `src/render/outside_tracks.ts` | writes the strip with the tracks of the tyres |
| `src/render/wgsl/outside_light.wgsl` | library, part of `SHARED`: shade of the car, light of its lamps, lit lenses |
| `src/render/wgsl/outside.wgsl` | shade as a pass of its own, glow of the lamps in the mist |
| `src/render/wgsl/outside_wheels.wgsl` | wheels in motion |
| `src/render/wgsl/outside_tracks.wgsl`, `outside_tracks_draw.wgsl` | reading and writing the tracks |
| `src/render/ghost.ts`, `src/render/wgsl/ghost.wgsl` | the world part `ghost`: the car of the best run |
| `src/game/cameras.ts` | chase camera, tripods beside the road (`SHOTS`), menu (`MENU`, `POSTER`) |
| `test/outside.html` | the whole game with a version of these files under work |

There is no pipeline and no asset: everything is worked out from a few numbers of the car.

## Shade under the car

The sky is closed, so the shadow of the car is soft and has no direction. `beside_shade(p)` (p in car space) treats the car as a plate above the ground, plus four tyres that touch it: the share of the sky that they hide has a closed form. It gets softer and weaker when a wheel or the body lifts off.
The ground shader calls `beside_sky(rel)` and multiplies its soft light with it. As long as the text of the ground does not contain that call, `outside.ts` darkens the finished picture instead. The pixels of the car are left out by their place in car space, not by a mask. A wet road at a flat angle shows mostly what it mirrors, therefore the pass takes back a part of the shade there.

## Lamps

- `F.lamps` = head lamps, lamp pod, brake lamps, tail lamps, 0 to 1.
- `beside_lamps_ground()` and `beside_lamps()` light the ground and the plants. The four front beams have the lobes of the film. The long streaks on the wet road are a stretched highlight for each lamp. The picture in the puddles comes from the mirrored car, so both do not count the same light twice.
- `beside_lens()` draws a burning lens: reflector behind ribbed glass. The hot place wanders with the eye, the ribs disappear when they get finer than a pixel. The baked emission is the same from every side and would be a white disc.
- `outside_air` adds the light that the mist scatters towards the eye. Single scattering, along the ray only the angle seen from the lamp counts: the beams of the front lamps have a closed form, the halo of tail lamps, flame and lenses is taken at four places along the ray. The mist behind the car gets thicker with its speed. The pass runs before the fog, which would dim the glow a second time: the result is divided by what the fog lets through.
- A backfire lights the mist for .13 s. `Outside.flame` holds the length of the flame in metres.

## Wheels in motion

The motion blur of the world knows how the car moves, not how its wheels turn. `wheel_blur` runs over the rectangles of the four wheels after that blur and before the spray. For every pixel on a wheel (found by its place in car space) it averages 28 places along the way around the axle during the exposure. A place counts only if the same part of the wheel is seen there: a wheel half hidden by its arch stays clean. The rim is treated as one flat disc: what the eye sees there turns on the plane where its ray meets the disc, whether it is a spoke or the brake behind the gap. That is why the spokes melt into a ring and leave no sharp gaps.
A wheel is drawn at most 10 cm up in its arch (`ARCH`), there the metal begins; the physics goes a little further in a ditch.

## Tracks

A strip of 12 x 102.4 m that repeats along the stage (384 x 1024, rgba16float). Every frame old marks fade, the stretch in front of the car is emptied, and each wheel adds the piece it has rolled. Channels:

| | meaning | gone after |
| --- | --- | --- |
| r | share of the water that is pushed away | 1.6 s |
| g | foam | .55 s |
| b | scraped: rubber on tarmac, torn earth beside it | 40 s |
| a | water pushed onto both borders of the mark | .9 s |

The ground reads it with `tyre_tracks(vec2f(d, s))` and lowers its water level by it. So a track on damp tarmac looks dull and dark, and in a deep puddle it only breaks the mirror. A tyre that goes sideways leaves a wider mark. The strip forgets everything when the car jumps to another place.

## The ghost

The best run drives along as a car that one can look through. `game.ghost` is its car and `game.ghostShow` how clearly it may be seen (0 up to 4.5 m from the own car, 1 from 11 m), the setting `ghost` turns it off. `?s=300&cam=chase&ghost=12` puts one on the road without a best run.

- It is the coarse shape of the outside (45,000 triangles) in the main picture only: no mirror, no shadow, no spray, no tracks. Wheels steer and roll, flaps hang in the wind. The tape has no travel of the springs, so the body does not move on its wheels.
- Two draws, both after everything that is not transparent. The first writes depth and a mark, the second light only where the depth is the same. So only its nearest surface is seen, not the far side through the doors.
- The mark is the alpha of the picture: up to .5 is the own car, .875 the ghost, 1 the world. The anti-aliasing takes the movement of the ghost from `ghostStep` for it, otherwise a car that drives along would leave a trail. Below 40 % it counts as world.
- Two thirds of what lies behind a body panel are hidden, one third behind a pane. It is lit half by its place and half evenly from above, and never darker than three quarters of the air around it: against the low sun it would be a dark spot otherwise. Its lamps are off, so that nobody takes it for a car that is really there.
- In front of the lens it dissolves between 5 and 1.5 m.
- It costs .15 to .4 ms of a picture of 8 to 10 ms (12 m ahead, 1920 x 1080, preset high, RTX 4060 of a laptop, before it was lit by the air). On an Apple chip nothing could be measured: 0 ± .15 ms of 12.8.
- Known limit: the mist is put on by depth, and the depth is that of the ghost. What shines through it in thick mist is a little too clear.

## Chase camera

- Its place is always worked out from the car and the line of the road, never kept in the world. That is why the car cannot tremble in the picture, at any frame rate.
- The road carries the camera, not the body: the horizon stays calm, and a car that jumps rises in the picture.
- Limits that were kept while tuning, over the whole stage: lower edge of the tyres at 79 to 90 % of the height of the picture, width of the car about 26 %, horizon at 32 to 45 %.
- `clear()` keeps the camera on the strip where nothing grows and out of the trunks. If that would bring it closer to the car, it goes along the road instead. It never enters an oval 1.2 m outside of the body.
- `node test/physics.test.ts replay` checks for four drives, good and bad ones, that no camera stands in the car, in the ground or behind a trunk.

## Tripods and menu

`SHOTS` lists the cameras of the replay. The director moves a tripod along the road when a post or a trunk stands in its way. When a car slides towards the tripod, the operator steps aside in time, further when the car comes sideways. Behind the menu the car stands at `MENU`; the camera `POSTER` moves so slowly that one hardly sees it. The left third of the picture is dark wood, for the text.

## Working on it

`/test/outside.html` is the whole game with its usual parameters. Shader files in `test/outside_wip/wgsl/` take the place of those with the same name in `src/render/wgsl/` (`wip=0`: they do not). Also `off=shade,glow,wheels,tracks`, `lamps=0..1`, `brake=0..1`.
