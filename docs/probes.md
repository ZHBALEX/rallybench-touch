# Live pictures of the surroundings: mirror, cube, light for the cabin

The wet road lives from what it mirrors, the cabin from the light that falls through its windows. Both change with every metre, so they are drawn anew while driving.

| File | Contents |
|---|---|
| `src/render/probes.ts` | `class Probes`: draws and blurs the pictures, once per frame before the main view |
| `src/render/wgsl/around.wgsl` | what the ground shaders call: `film_at`, `shine_at`, `ray_at`, `cube_at` (bind group 1) |
| `src/render/wgsl/probe_mirror.wgsl` | fog, repair and blur of the mirrored picture |
| `src/render/wgsl/probe_cube.wgsl` | puts the six faces together for the present place of the car, blurred levels |
| `src/render/wgsl/probe_light.wgsl` | the 24 lobes, the picture of the cabin in its present light |
| `test/probes.html` | proof page, options at the top of `test/probes.ts` |

```ts
const P = new Probes(R); await P.load(loader);   // registers itself in R.before, gives the pictures to road and car
```
`FrameInput.road` = plane of the road in front of the camera (normal up), `cut: true` after a jump. `P.options`: `mirror`, `cube`, `pano` switch parts off, `mirrorScale` = size of the mirrored picture (.5 = half of the screen).

## The mirror in the road

A second camera, mirrored at the plane of the road, half the size of the screen, with coarse plants. Its near plane is the road itself (oblique projection), so nothing below the road is drawn. The picture is 16 % wider than the screen and starts at the horizon, because nothing above it is ever looked up; `mirror_uv()` leads from the screen to it. Alpha = 1 / distance.

*Levels.* Level k is blurred by sqrt(2 (4^k - 1)) pixels in the vertical and much less across: a rough film seen at a flat angle smears into upright streaks. `mirror_level(w)` is the inverse.

*Slopes.* Where the plane of the road runs inside a slope, the camera behind the mirror looks at the land from below. These places (alpha -1) and the sky right above them are filled from further down in their column, otherwise white sky leaks into the blurred levels.

*Lookup.* The road is not a plane. `ray_at()` follows the reflected ray to the thing that it meets (distance out of the picture itself), mirrors this place at the plane and looks there. Outside of the picture the cube takes over.

## What a wet road shows

A film of water is no blurred mirror. Seen at a flat angle a rough film is a stack of small tilted mirrors, and those that lean towards the eye cover more of the picture: at a view of 4 degrees and roughness .3 the light comes from 2 to 28 degrees above the ground, in the middle 9. So a rough road shines with the sky above the trees, a puddle beside it shows the dark trunks. Bumps that are too small to be seen spread the light too, but a good part of it down to the foot of the wood.

`film_heights(c, r, s2)` gives the heights of the lower, middle and upper third of the reflected light for the cosine of the view, the roughness and the variance of the hidden slopes. It is a network of four units, fitted to 1,300 simulations with the rules of Cycles (GGX with visible normals, Fresnel, normals moved back above the horizon) and the measured slopes of the stones in the tarmac: .3 degrees off for the lower two, .5 for the upper one at flat views. Above 25 degrees of view it is only roughly right, but there water reflects next to nothing.

- `film_at(rel, n, geo, rough, s2, pix)`: light in a film of water, three looks, one per third. Eight texture reads.
- `shine_at(rel, n, geo, rough, s2)`: the weak shine of the ground itself, one look into the cube.

Neither contains the share that is reflected; the road shader multiplies with `film_share()`.

Brightness of the road against the film (same camera, 25 fields per picture, 0 to 60 m, frames 150, 270, 420): most fields are within 10 %, single ones up to 20 %. Two exceptions: right in front of the car the road is up to a third darker, because the game has the shadow of the car and the reference has no car; the left edge next to the camera in 420 is too bright. A film that was treated like bumps alone had been up to 50 % too dark in the wood (270).

## The cube around the car

128 pixels per face, middle in car space (0, .3, 1.35) = top of the windscreen, the car itself is left out. One face is drawn per frame, the one that has waited longest (up and down half and a quarter as often); after a jump two per frame until all six exist. Every frame all six are put together again for the present place: each direction follows the stored distance, so nothing sticks to a moving car, and the result is mixed with the last one (35 ms). Level = roughness * 6.

The road in the cube (`road_simple`) takes its shine from the cube of the last frame. That matters: half of what the lower side of the car and the cabin roof see is wet road.

## Light for the cabin

`lobes`, a storage buffer of 96 `vec4f`, car space, i = 8 * band + direction (0 = ahead, clockwise):

| Index | Contents |
|---|---|
| 0-23 | mean colour of the world in this lobe, w = brightness |
| 24-47 | mean direction, w = solid angle |
| 48-71 | sunlight in this lobe, w = share of the windows that the sun reaches |
| 72-95 | colours for light maps that already contain the ground: 0-7 only what lies above the horizon, the rest as above |

Changes are smoothed with 30 ms: trees at 35 m/s make the cabin flicker softly.

`pano` = the cabin seen from its middle, 256 x 128, for everything that shines inside: light transport of the 24 lobes (`car/pano.pack`) times the lobes, windows show the cube. Level = roughness * 7.5 - .6.

## Checks

`/test/probes.html?check=lobes`: a world of one colour gives 1.00 in every lobe; mean colours are within 1.4 % and directions within .1 degrees of an integration on the processor. `coat=.3` turns the road into a pure film of water for comparison with a render of the same.

## Worth knowing

- Do not add up the times of single passes on Apple graphics: they overlap. Whole frame with and without mirror and cube at 1080p on an M4 Pro: about .7 ms (best times; before `film_at` came in).
- Known fault: from 0 to 10 degrees above the horizon the cube is too bright in the wood (frames 150, 300, 495: .040, .098, .086; film .031, .020, .058). Its faces draw trees up to 120 m only, and the fixed alpha limit of .5 (`imp_fragment` in `scatter_shade.wgsl`) drops trunks thinner than a pixel, so white sky stands under the crowns.
- Proposed, not built in: `maxDist: 320, far: 400` for the faces in `probes.ts` (+.05 ms per picture on an M4 Pro) and a limit of its own for every tree, `select(.5, clamp(noise4(i.pos.xy, select(F.frame + 3, bitcast<u32>(i.misc.x), V.kind == 2)).x, .04, .96), V.kind != 1)`, also in `test/plants_lab/`, from which the shader is made. Measured with `i.tone.x` as the seed: .029, .027, .058, cabin at most .05 stops darker in the middle of its parts. That seed changes in the evening light, `i.misc.x` does not but is untested; one limit for all trees makes it worse (.114 in 300).
- Moss, leaves and stones on the ground are left out of both pictures: they cost most of the vertices and cannot be seen there.
- Places in the world go through `world_fold()` before anything is looked up, so the pictures are right behind start and finish too.
