# The outside of the car

The rally car of the film (`car.blend`, 3.3 million triangles, procedural materials) as game data: one atlas, two levels of detail, light for any sky. Files in `public/assets/car/`, formats in ASSETS.md, set `exterior`:

| file | content |
|---|---|
| `exterior.pack` | vertices, triangles of both levels, nodes, draws, `meta` (every convention is written there in words) |
| `exterior_base / nrm / orm.avif` | 4096²: colour, normals + fine occlusion, clear coat or coverage / roughness / metal |
| `exterior_prt0…7.avif` | 2048²: light transport of the 24 lobes of ARCHITECTURE.md, three per picture |
| `exterior_emit.avif` | 2048²: the lamps while they burn |
| `ground_ao.avif` | 512²: sky light on the ground under and around the car |

## Pipeline

All scripts are in `pipeline/car/`, intermediate files go to `BUILD_DIR/car_out/` (another folder: `work=name` on every script). `FILM_DIR` = the film project. B = `blender -b --python script --`, P = plain Python with numpy, scipy, Pillow, N = node.

| step | script | what it does |
|---|---|---|
| 1 | B `out_source.py` | reads every mesh of the car in car space, with its own coordinates (the noise of the materials sits in them) |
| 1b | B `out_views.py` | which triangles are really seen: 90 cameras around the car and the view from the driver's eyes, in pictures with one colour per triangle |
| 2 | P `out_charts.py` | drops what nobody sees, turns wrong faces, gives sheets that are seen from behind a second side, replaces the wire meshes by painted sheets, cuts and flattens (`out_flat.py`) |
| 3 | P `out_atlas.py` | texel density per part (table `DENS`), packs the charts |
| 4 | P `out_lod.py` + N `out_lod.mjs` | reduction with meshoptimizer (allowed errors in table `ERR`, millimetres), then new vertex normals |
| 5 | B `out_bake.py` | colour, normals, roughness, coverage and occlusion, straight from the full mesh with the film's materials |
| 6 | B `out_light.py` | `part=body`, `wheel`, `ground`: light transport; several runs with other `seed=` and `tag=` can be mixed |
| 7 | B `out_lamps.py` | what one sees through the lenses, lamps off and on |
| 8 | P `out_pack.py`, N `lib/squeeze.mjs` | the files of the game |
| proof | B `out_ref.py`, `test/car_out.html` | the same views by Cycles and in WebGPU |

## Decisions worth knowing

- **The full mesh is baked, not the reduced one.** The reduction keeps the atlas coordinates of the full mesh, so nothing has to be projected and letters stay sharp. Joining the objects would shift every noise pattern of the film; therefore each vertex keeps its old object coordinates in the attribute `rest`, and `Mat` in `out_lib.py` rewires the materials to it.
- **Letters, badges and stickers on paint are painted** into the atlas in the order in which they lie on each other. Stickers on glass stay own sheets.
- **Vertex normals are fitted.** After the reduction each level gets the normals whose interpolation comes closest (least squares over all texels) to the smooth normals of the full mesh. Level 1 follows level 0, because the normal map belongs to level 0. Without this step large doors and wings show stars.
- **Light maps are baked without bump** and with grey materials of the same brightness, the real cabin and the driver behind the panes. The game adds bump and cavity from the normal map.
- **Front and rear wheels share triangles and texels.** Their light is the mean of both axles and of eight positions of the turning wheel. Tyre letters are the same on both.
- **Suspension**: `hub_xx` steers and moves up, `wheel_xx` turns on top of it, `arm_xx` swings about its inner end, `flap_xx` (mud flaps) may swing about X. Pivots are in the pack.
- **Glass** is a single outer sheet with dirt as coverage. The coverage is small: rear window .12 on average (.03 where the wiper goes, .15 to .2 outside of it), quarter windows .09, door windows .04. The grey veil on the rear window is the mirrored sky.
- **Lamps**: the draws carry `light` = head, aux, brake, rear, indicator, reverse. The film has no burning rear bulbs to look at, its chambers glow evenly; `out_pack.py` adds a bright middle and the small pictures of the bulb in the ribs of the glass.
- **Second sides** (inner side of bumpers and arches, exhaust) use the texels of the front; painted panels use one dark texel. They lie .4 mm behind the first side, so the back faces of all opaque parts can be left out.
- **Formulas of the game**: clear coat roughness = .04 + .65 · (1 − orm.r). Lamp: base · light + emit · `emitScale` · switch (0…1); `lampStrength` = radiance in the film. (The words in `meta` of the shipped pack are older in these two points.)
- **Known in the film too**: the rain gutter ends a little before the rear corner of the roof, which leaves a small dark gap.

## Proof

`test/car_out.html?view=lit|base|nrm|orm|prt|emit|back&cam=34|r34|side|front|rear|wheel|tail|lamps|hero`, orbit with the mouse; `lod=1`, `lamps=rear,brake`, `heave=.05`, `steer=20`, `dir=/other/folder`. `view=back` shows faces that are seen from behind in magenta. `out_ref.py -- what=base,nrm,lit cams=34,…` renders the same cameras (`test/car_out_cams.json`) with Cycles from the film's car under the film's sky.

Check of the light: the sum of the 24 lobes equals the bake in a white world: mean 1.0002, rms .013.

## Scripts and shipped files

The shipped files were made shortly before the last changes of the scripts. A new run gives other files in these points:

- `out_charts.py`, `out_atlas.py`, `out_lamps.py`: the head and spot lamps get their real reflector bowls behind clear glass, and sheets that are seen from behind get texels of their own. Only the charts have been made this way; atlas, bakes and light were **never run to the end**. The shipped lamps are opaque lenses with the look inside painted on (`clear=1` in `out_lamps.py`, with an atlas without bowls).
- `out_lod.py`: loose second sides below 3 cm² are left out, small gaps between them are closed, and the normals of level 0 are fitted without the weights against outliers. Meshes made, not shipped. The shipped pack still has about 50 loose dark bits near the windows.
- `out_pack.py`: the glow of the red lamps is part of the step `what=emit`. The shipped picture was made with the same formula by a separate script; the new step has not been run.
