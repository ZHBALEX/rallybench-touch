# Light of the forest: volume, ground, sky, fog

Everything soft in the picture: the light that a cloudy sky throws through the trees, baked from the film scene with all 494,000 plants in place, and the film's own formulas for sky and fog. The direct sun is another part (`pipeline/sun`).

| File | Contents |
|---|---|
| `public/assets/stage/light.pack` | `amb` light volume, `open` openness map for the fog, `meta.params` = the 32 numbers of the uniform buffer |
| `public/assets/stage/ground_light.avif` | sky light on road and ground, 12.5 cm per texel, used up to 13 m on both sides |
| `public/assets/sky/sky.pack` | the film's sky without the sun, 2048 x 1024 |
| `public/assets/sky/evening.pack` | clouds, ground mist and light volume of the evening, see there |
| `src/render/wgsl/ambient.wgsl` | all functions that read them; the bindings are listed at its top |
| `test/light.html` | proof pages, see below |

All light is *irradiance / pi* in film units (multiply with the albedo), with the sky closed. `F.sun` = 0..1 is how far the sun is out: the sky gets darker (x .75 at 1), a glow of bright clouds appears around the sun, and the volume gets the light of this glow.

## The light volume

An ambient cube: light on small plates that look to +X, -X, +Y, -Y, +Z, -Z (world axes), on a grid in stage coordinates: s every 2 m, d on 39 places from -85 to 85 m (1.2 m apart on the road, 13 m at the edge), 7 heights from .15 to 25 m above the ground. The six sides lie on top of each other in one `rgb9e5ufloat` 3D texture (s, d, 6 x (7 + 1)), so one binding is enough; the heights of two sides never mix because the slice is clamped. The spare layer of the last side holds the light on the ground, see below.

*Bake.* 24 million places at random (a low-discrepancy sequence) in the space that the grid covers, six plates each, 16 light paths per plate, four bounces. Grid values = weighted least squares fit of these samples with exactly the trilinear interpolation of the graphics card (`grid.py`). So a value is the mean of its surroundings, not the light of one point that may lie in a dense crown.

*Weight.* Between the leaves of a plant it is dark because of this very plant, and the game multiplies the leaves with the plant's own sky visibility (vertex byte 10 in `veg.pack`). To avoid counting it twice every place has the weight (share of free air around it)^2: the volume describes the light in the open spaces between the plants. Checked on 110,000 places on real leaves: volume x own visibility = light of the film within 20 % for nearly every kind of plant. `plant_sky.py` traces the own visibility of all plants with Cycles.

*Reading it.* `ambient_eval(cube, n)`: weights n (n + 1) / 2 for the side in front and n (n - 1) / 2 for the side behind, which is exact for a half open sky; where the light is so one-sided that this gets too dark, it passes smoothly to 40 % of the classic n^2 sum (a hard `max` leaves a visible crease on the body of the car). Against 127,000 traced plates the error is 11 % of the mean light (n^2: 24 %), and dark sides are 27 % off instead of 61 %.

*Sun.* With the sun out `ambient_fetch` adds the light of the bright clouds around it (about a quarter more on the sides that look at the sun). The light that lit trees and ground throw back is only 3 to 6 % (28 % on the dark side that looks down, `check_sun.py`) and is left out.

## Light on the ground

Cycles bake on a plane that touches the drawn ground, smooth normal, all plants, stones and props as blockers, 1024 paths per texel. The water in the ditches throws no shadow, so that both the bed and the water can use the picture. Stored as sqrt(light / light of an open plate). The stage is cut into four strips of 508 m that lie under each other, with 16 texels of the neighbour on both ends.

Beyond 13 m the light comes from the last layer of the volume, a fit of 12 million places on the land (`bake_floor.py`): between the ground plants of the wood about 40 % of the light just above them, nearly all of it further out where the film has no such plants. `ground_light(sd, lod)` passes from one to the other between 10.5 and 12.75 m. Small levels of the picture are averages of square roots and so a little too dark where light and shadow change quickly; the function corrects this (4.6 % per level on the verge, nothing on the road).

## Light on plants

Leaves get their light per vertex, bark and stones per pixel, impostors per pixel with the light of their corners (`scatter_shade.wgsl`).

* **Short form.** Six reads per vertex are too many. While loading, `src/render/short.ts` puts three more blocks behind the six sides: mean, half differences of opposite sides, "above and below against the horizon" and the colour of the light from above. `soft_fetch` reads them, `soft_eval(e, g, n) = e max(1 + g.xyz n + g.w (n.z^2 - 1/3), .15)`. Against `ambient_eval`: mean +.3 %, single directions 3 %, colour 1 %. It saves .3 to .8 ms per picture (M4 Pro, 1080p).
* **A leaf has two sides**: `colour ((1 - t) near + t (1.45, 1.38, .80) far) + gloss`, times its own sky visibility. The same formulas stand in `pipeline/veg/build.py`, which fits colour, visibility and translucency to renders of single plants, so change both or none. Nothing else may lift or darken the visibility.
* **Among neighbours** a plant is darker than alone. This is one colour factor per kind in `veg.pack` (`vary`), measured over all six frames.
* **Sun.** Leaves in the sun light each other. `SUN_LOW` (small plants), `SUN_HIGH` (trees), `SUN_WRAP` and `SUN_GLOSS` were measured on the sunlit banks of frames 495 and 528.

**Tools.** `test/plants_lab/scatter_shade.wgsl` is the same shader with switches, `strip.py` makes the file of the game from it. `serve.mjs` keeps one page of it open and does jobs from a folder: finished pictures, raw pictures with haze, or the parts (base colour, light, gloss, kind). `plants_check.py compare <folder> <frame> by=kind` holds these parts against the film (`ref_views.py parts=1`), a line per kind of plant.

**State** (six frames of the film, 24 regions beside the road): 19 within .15 stops, 14 of them within .1; the others .16 to .26 too dark (far wood of 30, 495 and 528, and 2 % of frame 420), partly because far crowns still let less sky through; r/g within .07, b/g within .08. Nearly every kind of plant within .1 stops in the mean of the frames.

## Sky and fog

`sky_color`: the film mixes a cloud photograph with the fog colour near the horizon; `sky.py` evaluates exactly that node tree. The glow around the sun is a formula in the shader. Error against Cycles: .07 % closed, .09 % with the sun.
`fog_between` / `fog_apply`: the fog that every material of the film mixes in (thin everywhere, denser near z = 0, brighter where the forest is open, glowing towards the sun). `open` is the film's own map with 3 m cells. Checked in six film frames: mean error 2e-4 to 2e-3 of the light.

## The evening

The last part of the stage (second sun, s > 1085) has the sky and the air of the film's last shot. One number passes from the closed sky to it, `evening()` = strength of the second sun, for sky, fog, light and the look of the film (`src/app/frame.ts`).

* **Sky.** `evening.py` is an exact copy of the film's node tree in numpy (error against Cycles 9e-6 on average, .0013 per pixel). Only the cover of the clouds is stored, 2048 x 1024 on the plane on which the film lays them, blurred near the horizon by the size of a pixel. Everything that shines is a formula in `evening_sky`: glow in the clear parts, bright edges of thin clouds, warm haze low under the sun, cool grey-blue behind the viewer. `sky_seen` = the same with the disc and its aureole, for the camera alone; mirrors use `sky_color`, because the light of the sun already has its own mirror image.
* **Air.** The fog has the film's darker colours, golden towards the sun, and mist lies on the meadows (`ground_mist`: height formula times the film's banks, 3 m map next to the openness; four reads per pixel, none before the evening).
* **Light.** A second volume (s = 1040 ... 1604, the same grid) stands behind the first one in the same texture, a fifth strip in `ground_light.avif`. It also holds the light that sunlit trees and ground throw back. **What the game has now is an estimate, not a bake:** the closed volume and ground as dark as this sky (an open plate gets 1/6 of the light), times (.155, .172, .197), plus (.05, .03, .013) x cosine to the sun x openness^2 on each side. The part of the bake that was finished (ground, s = 1094 ... 1349) says .0217 / .0240 / .0284 on average, the estimate .0210 / .0246 / .0296. Behind s = 1040 `ambient.ts` goes on with the closed volume, made as dark.
* `sun_glitter()`: the film turns the mirror image of the sun in the wet ROAD down to 14 % in this shot. `shot_tone(k)`: it also paints plants and land darker than in the cockpit shot, k per material.

Behind start and finish the world is its own mirror image: all functions look things up at the folded place (`ends.wgsl`).

## Running the pipeline

`FILM_DIR` = the film project (assets, tex, sim), `BUILD_DIR` = folder for intermediate files. Blender 5.2, a graphics card with 12 GB; `B` = `blender -b --factory-startup --python`.

```
B pipeline/light/sky.py                                                   -> public/assets/sky/sky.pack
B pipeline/light/bake_volume.py -- n=2000000 spp=16 batch=0,1,2,...,11 tag=big    -> vol_big_<k>.npz, one minute each
python pipeline/light/fit_volume.py tag=big out=vol_fit.npz               prints the noise that is left
B pipeline/light/bake_ground.py -- spp=1024 texel=.125 half=15 tag=raw    -> ground_raw.npz, two to five minutes
B pipeline/light/bake_floor.py                                            -> floor.npz
python pipeline/light/fit_ground.py tag=raw out=ground_fit.npz
python pipeline/light/make_pack.py                                        -> light.pack, ground_light.avif
B pipeline/light/plant_sky.py                                             -> plant_sky.npz (for the plants)
B pipeline/light/bake_evening.py -- part=ground,floor gspp=1024 spp=16 ; ... part=volume n=1500000 spp=16 batch=0,1,2,3,4       alone on the card
python pipeline/light/evening_pack.py                                     -> evening.pack, fifth strip of ground_light.avif (after make_pack.py)
B pipeline/light/ref_evening.py                                           checks evening.py against the film's nodes
```

`stage_scene.py` builds the whole stage in one scene (the film only ever builds 360 m at a time) and holds the bake function, `film_light.py` the numbers of the film's lights and fog, `hdr.py` the RGB9E5 numbers.

## Proof

`ref_views.py`, `ref_spheres.py`, `check_sun.py`, `bake_volume.py` with other places (`batch=1000 n=300000 spp=256 tag=check`) and `ref_pack.py` make reference data from Cycles for `test/light.html` (`shots/light/ref`, not part of the game): `?view=sky&sun=0|1`, `?view=fog&frame=30|150|270|420|495|528`, `?view=slices&side=0..5`, `?view=ground`, `?view=spheres` (white balls at 16 places next to Cycles), `?view=places` (volume and ground light against traced places that took no part in the fit of the volume).
