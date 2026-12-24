# Road, land and ditches

The wet, patched, cracked tarmac with its puddles, the shoulder, the forest floor beside it and the water in the ditches: meshes, textures and materials, all made from the film scene.

| file | what |
| --- | --- |
| `src/render/ground.ts` | the world part `ground`: loads the data, chooses chunks and levels of detail, draws road, land (near to far), ditch water |
| `src/render/wgsl/road_common.wgsl` | textures of the group 2, helpers for prefiltering, water film, low sun on bumps, `shade_ground()` |
| `src/render/wgsl/road.wgsl`, `land.wgsl`, `water.wgsl` | the three materials |
| `pipeline/road/` | makes `public/assets/stage/road.pack`, `land.pack`, `tex/`, `tex.json` |
| `test/road.html`, `test/road_grab.mjs` | proof page: linear pictures for the comparison with Cycles |

## Make the data again

`FILM_DIR` = folder of the film scene, `BUILD_DIR` = folder for intermediate files. Python with numpy, scipy and pillow, node.

    python pipeline/road/mesh.py                 # road.pack
    python pipeline/road/land.py prep            # land in three bands, from fine to coarse
    node --max-old-space-size=6000 pipeline/road/land.mjs      # simplified meshes, three levels
    python pipeline/road/land.py finish
    node pipeline/lib/squeeze.mjs $BUILD_DIR/road/land_raw.pack public/assets/stage/land.pack
    python pipeline/road/textures.py             # tex/ and tex.json
    python pipeline/road/reference.py ...        # pictures of Cycles to compare with (Blender)

## Meshes

- **Road**: a grid of 12 cm x 8 cm in 167 chunks of 9.6 m, four levels of detail that share their borders. Each point stores the masks of the film as numbers with a sign: level of the water minus height of the ground, distance beyond the edge of the tarmac, distance to the outline of a repair, the driven line. Puddle edges are the zero line of the first one. They stay sharp at every distance and follow the ground.
- **Land**: verge (fine), a middle band and a far band. The simplifier works on position and masks together, borders between chunks and to the road are locked. Row format: 20 bytes, see ASSETS.md. The last mask, `shoulder`, is 1 where the road mesh ends and 0 from .8 m on: there the land has the gravel of the shoulder, which runs out raggedly into moss and grass.
- **Ends of the stage**: behind the start and the finish the world is its own mirror image (`src/world/ends.ts`). `land.py` cuts the land exactly at both planes. `ground.ts` draws the last 300 m a second time, `instance_index` = number of the chunk + copy << 14, and the vertex shaders mirror place and directions. A reflection turns triangles round, so culling is off in the main view and the other winding is used for the copies in the mirror and in the cube.

## The road material

Port of `road_material()` of the film. Everything is a height in millimetres above the plane of the stone tops: bitumen, sand, moss and water are levels that drown the stones one by one. That is why puddles have a coast of single stones and cracks fill with water before the tarmac does.

**Prefiltering.** The film averages hundreds of samples per pixel, the game has one. The textures are averaged first (mip levels), so every threshold gets wider by what the averaging has thrown away: `keep()` knows which share of the variance of a noise is left in a pixel of this size (fitted to the textures), `cov()` is the smoothstep averaged over the rest, slopes too small to be seen become roughness. Check: `ref=1` on the test page draws every pixel from random points without mip levels. The mean of 500 such pictures is what the normal version has to look like.

**Water film.** Cycles moves a bump normal whose mirrored ray would go into the ground back to the horizon. At flat angles this happens to nearly half of the stones, and a plain rough film would be far too dark there. `film_share()` is fitted to a simulation of that rule, `film_at()` (around.wgsl) looks at three rays, so that a pixel can mirror dark trunks and bright sky at once.

**Low sun.** The moved normals all lie on one line in the plane of the slopes and send the sun the same way: the long bright band towards the sun. `sun_on_bumps()` is that band plus a normal distribution, as the sum of flat stone tops and steep flanks. A plain wide highlight was five times too dark on the axis.

**What is mirrored.** `mirrored()` searches along the ray in the picture of the mirror (half size, drawn from below the road), whose alpha is 1 / distance. The cube around the car gives the first guess and everything outside of that picture.

**Tyres, lamps, shade of the car** come from `outside_tracks.wgsl` and `outside_light.wgsl` (see outside.md).

## The land material

Leaf litter, moss, turf, gravel and mud from the scans of the film, each one twice (turned and scaled differently, cut together along a noise) against repetition. `land_color()` and `road_simple()` are mean colours for the mirror and the cube.

## Check a change

    node test/road_grab.mjs "frame=150&n=32&full=1" out.npy out.png
    node test/road_grab.mjs "frame=150&n=1&full=1&bench=12&many=1" out.npy on=local      # times of the versions in test/road_variants.json
    python tools/compare.py world 30 150 270 420 495 528
    node test/road_grab.mjs "view=962:0.3:2.3:0:-13:80&weather=1&n=8&full=1" out.npy out.png      # any place of the stage with the light that it has in the game
    node test/road_grab.mjs "view=170:0.4:1.25:0:-6:66&drive=28&full=1&rain=.6" out.npy out.png      # four consecutive pictures at 28 m/s: nothing may sparkle

Never judge a change of the road by one still picture. Look at it in motion: a wet road that sparkles is worse than a dull one.

## Cost

By far the most expensive part of the road is texture reading at flat angles. Vertices cost next to nothing (.06 ms). The single stones and needles are only looked up where they can be seen: below about 7 m, or where many lie together.
