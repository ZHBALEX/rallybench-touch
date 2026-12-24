# Lens and film, motion blur of the cabin

The last step of every picture is the grade of the film (`post.py`) in real time: `src/render/post/`. It gets the picture in linear HDR and draws the finished one into the canvas.

```ts
const film = await FilmPost.create(device, 'assets', format, { quality: 1 });
film.resize(w, h, outW, outH);                                   // HDR picture, canvas
film.render(encoder, hdrView, canvasView, { ...HERO, time, frame, dt });
film.cut();                                                      // at every cut: the exposure is right at once
```

| File | |
| --- | --- |
| `film.ts` | the class, its passes and buffers |
| `looks.ts` | `HERO` (cockpit), `OUTSIDE`, `FINAL` (low sun), `mixLooks`, every number explained |
| `light.wgsl` | small picture, exposure meter, local contrast, pyramid for the glare |
| `flare.wgsl` | star, streak, glow and mirror pictures of light spots |
| `picture.wgsl` | the two passes in full size: negative and print |
| `public/assets/grade/film.pack` | 2.95 MB: film table, star, window mask, grain, looks |

## Steps

1. White balance and exposure; broken pixels (not a number, infinite, negative) are caught.
2. Local contrast with a guided filter on a small picture of 360 rows; opens dark areas, leaves the windows of the cockpit alone (mask, scaled with `fov`).
3. Lateral colour, cubic towards the corners.
4. Glare: bloom with a bright heart, veil over the whole picture, halation, and for spots above `flareFrom` star, streak, glow and three mirror pictures. Pass `sunScreen`, `sunRadius` and `sunColor` for the sun: it then flares without flickering behind leaves.
5. Vignette, softer corners, edge effect of the emulsion, grain in stops, 30 times a second.
6. Development: coupling of the three layers and density curve, then hues, then sRGB.

The table has 64³ nodes over log₂ exposure, unevenly spaced and fitted by least squares. Contrast and coupling stay in the shader, so one table serves all looks.

The exposure lives on the graphics card. It follows the metered light like the camera man of the film: `auto` stops per stop, `close` times as much towards bright light, at most `exposureRange` stops.

## How close it is

Raw renders of the film through `post.py` and through this pass, without grain, difference in steps of 1/255 (`test/post.html`, float target, M4 Pro). Wanted were at most 1.0 on average and 5 for 99 % of the pixels.

| Picture | mean | 99 % | 99.9 % | largest |
| --- | --- | --- | --- | --- |
| cockpit, six frames | .15 – .17 | .56 – .75 | .9 – 2.6 | 14 – 22 |
| cockpit at 2560 x 1440, two frames | .16 – .19 | .9 – 1.0 | 1.7 – 2.6 | 17 – 21 |
| finale / from the air / from behind | .13 / .12 / .15 | .81 / .88 / .66 | 2.3 / 1.1 / .8 | 15 / 18 / 2 |
| `quality: 0`, finale / frame 528 | 1.19 / 1.17 | 7.3 / 10.3 | 16 / 24 | 149 / 162 |

A fast graphics card of another maker gives the same within .01 on average. The exposure stays within .15 stop of the film's own track. Light flickering by two stops at 2 Hz or faster moves it by less than .05 stop.

Cost on an M4 Pro: .94 ms at 1920 x 1080, 1.19 ms at 2560 x 1440, `quality: 0` .45 ms. The cheap mode leaves out local contrast, lateral colour and sharpening.

Known differences: the veil is about a tenth too weak 130 to 260 pixels away from a light. The water on the front lens of the film is left out, the game has its own rain.

Two pictures with different numbers in one command buffer both get the numbers of the second one: submit in between.

## Looks

`HERO` and `FINAL` are the presets of the film as the final cut used them. `OUTSIDE` serves many cameras, so it is a choice: exposure of the shot from the air, contrast, saturation and tint of the shots beside the road (tint 0), a warmth of .06 between both.

## Make the data again, compare

```sh
export FILM_DIR=<film> BUILD_DIR=<folder>
python pipeline/grade/exposure.py                                # track of the exposure, for the test
python pipeline/grade/build.py                                   # film.pack
node pipeline/lib/squeeze.mjs $BUILD_DIR/grade/film.pack public/assets/grade/film.pack
python pipeline/grade/reference.py test/post_data hero528=<picture.exr>,hero,frame=528
```

Then open `/test/post.html?ref=hero528&view=diff`. All parameters stand at the top of `test/post.ts`.

## Motion blur of hands, wheel and helmet

`src/render/motion_blur.ts` with `wgsl/motion_blur.wgsl` runs after the anti-aliasing of the cabin, with the shutter of the film (180 degrees at 30 pictures a second, so the length does not depend on the frame rate). It takes the way of every pixel (`CarLayer.move`) and the depth.

Tiles of 16 pixels hold the strongest way that crosses them; without one the picture is only copied. Else nine long and five short steps follow the way of the pixel itself, or of something nearer that comes by. Still parts stay sharp and do not bleed into moving ones.

Against a shutter of 32 steps (film frames 200, 275, 285): cabin 1.7 to 2.1 of 255 on average, edges 7.7 to 8.7, most of it from the anti-aliasing before it. Its cost has not been measured.

## Open: anti-aliasing of the world

`wgsl/taa.wgsl` is the first version. In motion the outline of the car seen from outside breaks into steps and single dots, worst at a picture scale below 1, and thin dark lines such as the window frame turn into dotted ones at full scale too.

A successor exists as a working copy and is not part of this repository. It keeps world and car as two layers with a memory of their own, so the outline is a coverage that settles over time. At half scale it shows about twice the detail in the scenery and a mostly smooth outline. Still wrong there: dark specks along the edge of the coverage, lettering on the car too soft, larger errors than the old one in fast scenery from the seat (11.5 against 9.1 of 255 at full scale).
