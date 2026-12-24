# Water, smoke and dirt in the air

Everything that flies around the car: sheets out of puddles, spray of the tyres, mist behind the car, exhaust, dirt, rain in the air, and after a blow sparks, glass, shards, dust and steam. The water on the glass and the rings on the road belong to `src/rain`.

| file | what |
| --- | --- |
| `src/render/fx.ts` | class `Effects`: buffers, pipelines, the passes; hooks into `renderer.over` |
| `src/fx/emit.ts` | turns the state of the car into a short list of jobs (CPU, no graphics) |
| `src/fx/common.wgsl` | data, flight of a drop, how a wheel throws water, chance and noise |
| `src/fx/birth.wgsl` | makes single drops, solid bits and parcels of mist out of the jobs |
| `src/fx/move.wgsl` | where everything is now and one exposure earlier, its light, what is in the picture |
| `src/fx/light.wgsl` | light on water in the air: sky and wood, sun from behind, tail and head lamps, exhaust flame |
| `src/fx/draw.wgsl`, `sheet.wgsl`, `rain.wgsl`, `flame.wgsl` | drawing |
| `src/render/bits.ts`, `src/render/wgsl/bits.wgsl` | class `Bits`: solid bits after a blow, a part of the world of its own |
| `src/fx/throws.ts` | turns the bursts of the damage model into throws: what flies, how many, from where (CPU, no graphics) |
| `src/fx/clouds.ts`, `cloud.wgsl` | dust and spray after a blow, drawn as parcels of the mist; the few numbers of the steam |
| `src/fx/steam.wgsl` | steam out of the engine, puffs with folds at the full size of the picture |
| `src/fx/make.wgsl` | pattern in which a sheet of water tears and the folds of the steam, made on the graphics card at the start |
| `test/fx.html` | the whole game with another version of the effects: `?fx=/path/fx.ts`, all parameters of the game work |

There is no pipeline and no asset.

## Principle

- **No simulation from picture to picture.** A drop has a birth (place, velocity, drag); where it is later follows in closed form (`fly`). So a slow computer sees the same water as a fast one.
- **Births come in fixed steps** of 1/240 s of the car's clock `state.t`, all chance comes from the number of the step. A replay throws the same water as the drive. If the clock jumps (new run, other place) everything in the air is gone.
- **After a blow there is not even a birth.** Bits, dust and steam follow from the bursts of the damage and its clock `damage.t` alone, up to three flights and a slide in closed form. A replay can run backwards, stand and jump.
- **Two places in the picture**: `early` runs before the world is drawn (births, movement, light, picture of the mist), `late` draws over it.
- **Drawn over the finished picture** of the world, after anti-aliasing and motion blur: drops are thinner than a pixel and would be washed out. They bring their own soft edges, their own streaks (way during the exposure), their own focus and fog. In the cockpit this happens between bonnet and glass. Only colour is written, the alpha of the picture belongs to the anti-aliasing.

## What there is

| kind | comes from |
| --- | --- |
| sheets (mesh) | standing water: every 1/120 s the wheels and their depth of water are written into a ring (`slots`). The water of one moment is one line of the sheet from low to steep; line after line makes a skin that flies outwards. Coverage = water / stretched area, so it gets thinner by itself. Its pattern goes from sheet to holes, threads, drops and keeps its size in the world |
| `tread`, `side` | film of a wet road: off the tread, squeezed out beside the tyre |
| `sheet`, `bow` | puddle: drops around the sheets, water that the front wheels push up beside the bonnet |
| `plough`, `steam` | wheels that slide or spin: water in the direction of the slide, mist where the rubber rubs |
| `mud`, `leaf` | solid bits: tread on soft ground, leaves that the car whirls up |
| `mist`, `skin`, `front` | fine mist behind the wheels, off the sheets, beside the bonnet |
| `haze`, `soot`, flame | exhaust in cold air, dark puff when the throttle opens, event `backfire` |
| sparks | a blow or a scrape, many against stone and metal, few against wood: thin streaks in a few jets, a hot head and a tail that glows out, seen in wet road too |
| glass, paint, plastic, splinters, bark, dirt, stones, leaves, water | the same blow. They leave the place of contact as a crown (`fan`): most of it up over the edge of the bonnet, the rest to both sides. Sizes follow a power law: very many crumbs, a handful of long strips after a hard blow, more than half of the plastic black. Shards of plastic and bark are boxes in which every pixel looks for a bent sheet with a broken edge, so they have a thickness and two sides. They stay on the road and throw a shadow. Pieces of glass are plates, clear in the middle, pale and bright along their broken edge (`rim_at`, `hides`), in the tone of what stays in the frames |
| dust, spray | at a wall, a stone or a tree a crown around the place of contact, open after .1 to .2 s and gone after 1 to 1.5 s; a second cloud lies low over the ground. Earth and gravel give it their own colour; on asphalt there is little, and in the wet it is mostly grey spray |
| steam | `state.steam` and `state.leak`: ten seconds with force, then a thin plume. It leaks out under the front edge of the bonnet where the nose is pushed in most, less of it at the rear corner; without bonnet it rises from radiator and engine. Up to 80 puffs a second follow the same air, as many as are needed to leave no gaps; at speed each one is stretched to its neighbours, so the plume becomes streaks over bonnet and roof. Folds and torn edges come from a pattern made at the start (`folds` in `make.wgsl`). From the seat it is thinner, the road must stay visible |
| rain | 9,000 streaks at most in a box around the camera that repeats itself |

`AMOUNT` in `emit.ts` holds all amounts. Areas are square metres of drops per second: coverage on the screen = area / area of the picture, whatever the number of drops drawn.

Mist goes into a picture of a sixth of the size: soft parcels with torn outlines, and a body without structure in the wake (`veil_fragment`, a sum along the ray). The picture holds sums of optical depth, light and distance, so the order does not matter, and from mean and spread of the distance follows how much of the mist lies in front of a thing. Distances are relative to that of the car: half floats are too coarse otherwise. The flying bits are drawn after it and look the mist up at their own distance (`through`), so a cloud hides only what is behind it.

Drops of the tyres that hang in the picture instead of making a streak are see-through and dark, and when a blow stops the car, what overtakes it fades (`hangs`, `ahead` in `move.wgsl`): otherwise they stand around the tail like snow.

## Limits

65,536 drops and 16,384 parcels alive, 163,840 streaks drawn, 2,048 pieces of sheets. Rings: when they are full the oldest things vanish. After blows 6,144 bits out of 1,024 throws within 70 m, the newest win; 24 clouds.

## Cost and tests

Names in the timer: `fx move`, `fx mist`, `fx over`. On Apple hardware these times overlap with other passes; compare whole pictures with and without the effects (`?no=fx`, or the bits of `Effects.skip`). Fewer drops for slow computers: `Emitter.room` follows `lodScale`, each drop then stands for more water.
After a blow the bits are moved inside of `fx move` and drawn inside of `fx over`, because passes of their own cost more than the work in them; `bits move` and `bits over` are there only when the water effects have nothing to do. What nobody can see is left out before it is drawn (`worth`): streaks that cover next to nothing, and from the seat all that is not in front of a window. World and mirror draw what lies from the lists of the last picture, or the world would wait for the new ones. `Effects.skip` bit 256 leaves out the clouds. Measured on an Apple computer at 1920 × 1080, every single picture of the first quarter of a second after a blow at 90 km/h (`?scale=1`, or the picture gets smaller by itself): .3 to .5 ms from outside, .25 ms from the chase camera, .5 to .8 ms from the seat, nearly all of it the shading of shards and lumps close to the camera; the clouds cannot be measured.
Good places: `?shot=wheel&f=44&mb=1`, `?shot=final&f=60&mb=1`, `?shot=jump&f=48&mb=1&out=215&dist=6&up=1.6`, `?film=546&mb=1&out=20&dist=6&up=1.3`.

## What could be better

- Cost: about 3.6 ms in the biggest splash seen from outside at 1080p; the goal is 1.2.
- The film has about three times as much soft mist behind the car. A splash when the car lands and water off the edge of the roof are missing too.
- From the cockpit a deep puddle throws hardly any water that can be seen.
