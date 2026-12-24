# Asset formats

Binary data comes in `.pack` files (`pipeline/lib/pack.py` writes them, `pipeline/lib/squeeze.mjs` compresses them as the last step, `src/core/pack.ts` reads them).
Pictures are `.avif`, 4:4:4, 8 bit (Pillow writes them: `im.save(p, quality=85, subsampling="4:4:4", speed=4)`). Colour is sRGB encoded, data is linear. Sizes are multiples of 4 (block compression on the GPU).
Shapes are written `[rows, columns]`. "oct16" = octahedral unit vector as 2 × snorm16, "oct8" = 2 × snorm8 (`pack.oct_encode`).
`stage/track.pack` and `stage/run.pack` never get the hints `vertex` or `index`: the server that checks the times reads them too, and it cannot run the WebAssembly that unpacks these.
`meta` may contain more than what is listed here; anything a reader needs to know (scales, names, ranges) belongs there, not into code.

---

## `car/` – cabin, driver, steering wheel, outside

One *set* = one `.pack` + its atlas pictures. Sets: `cabin`, `driver`, `wheel`, `exterior`.

**`car/<set>.pack`**

* `vb` u8 `[verts, 20]`, hint vertex:
  | bytes | type | content |
  | --- | --- | --- |
  | 0–7 | unorm16x4 | xyz inside the box of its node (`pos = lo + size · v`), w = bone (driver only): chain · 8192 + place · 1024, 0 = moves with its node |
  | 8–11 | snorm16x2 | normal, oct16, car space of the rest pose |
  | 12–15 | snorm8x4 | tangent oct8 (xy), handedness ±1 (z), free (w) |
  | 16–19 | unorm16x2 | atlas uv, v = 0 at the top of the picture |
* `ib` u32 `[tris · 3]`, hint index.
* `meta.nodes`: list of `{name, parent, lo:[3], size:[3], pivot:[3], axes:[[3],[3],[3]], draws:[…]}`. Vertices are in the car space of the rest pose; a moving node is turned about `pivot` / `axes` (columns x, y, z of its own frame in car space).
* `draws`: `{kind, first, count, hero, name}`: `first`/`count` in indices. `kind`:
  `opaque` | `glass` (see-through pane, `meta` says which window) | `visor` | `screen` (the display, uv 0…1 over the visible screen) | `led` (`index` 0…9) | `emissive` (`color`, `strength`) | `cutout`.
  `hero` = 1 if any of it can be seen from the hero camera or by turning the head ±40° there. Opaque triangles of one node are sorted so that all `hero` ones come first.
* Optional morphs: `meta.morph = {nodes:[names], angles:[…degrees], scale, first, count, grip:{first, count, shapes}}`, `morph_pos` i16 `[rows, 4]` (offset from the rest pose in units of `scale`, w unused), `morph_nrm` i8 `[rows, 2]` oct8. Row = `angle · count + vertex − first`; behind these `angles · count` rows come the shapes of the right glove off the steering wheel (`grip.shapes` = open, lever, handbrake): `angles · count + shape · grip.count + vertex − grip.first`. All shapes are in the pose of the straight wheel, the bones come after them.
* Bones of the driver: place 2.3 = 70 % bone 2 and 30 % bone 3 of the chain. Chains of 8 bones: 1 right arm, 2 left arm, 3 right leg, 4 left leg, 5 neck (`meta.bones` says it too). `meta.body` = numbers of the skeleton: joints and lengths, the hand on the rim for every steering angle, on the gear lever and on the handbrake, legs; right arm only, the left one is its mirror image at the opposite steering angle. What the bones do comes from `src/render/body.ts`.
* `occ_vb` f32 `[n, 3]`, `occ_ib` u16/u32: (cabin only) occluder hull: at most 6000 triangles, everywhere *inside* the silhouettes of the opaque parts by at least 5 mm, windows open.

**Atlas pictures of a set** (`A` = `cabin`, `driver`, …)

| File | Content |
| --- | --- |
| `A_base.avif` | base colour, sRGB |
| `A_nrm.avif` | tangent-space normal incl. all bump of the material: `xy · .5 + .5` in R, G; B = cavity / micro occlusion |
| `A_orm.avif` | R = clear coat weight, G = roughness (perceptual, as in the Principled BSDF), B = metalness |
| `A_prt0…7.avif` | light transport: lobes 0–23, three per picture (RGB); value = `sqrt(T_i / meta.prtScale[i])` |
| `A_ind0…7.avif` | the same without the first hit of the light (bounces only), small (512²), `meta.indScale` |
| `A_fill.avif` | inside sets only: light of the film's four soft lamps in the cabin (irradiance / π, RGB, all bounces, gain 1), `sqrt(value / meta.fillScale)` |
| `A_emit.avif` | only if needed: emitted colour of lit keys and labels, sRGB, times `meta.emitScale` |

**`car/pano.pack`** – the cabin seen from its middle, for reflections: `lobes` u8 `[24, 128, 256]` (equirectangular, car space, row 0 = straight up, column 0 = straight back, to the right = clockwise; `sqrt(value / scale[i])`), `mask` u8 `[128, 256]` (255 = open window), `tint` u8 `[128, 256, 3]` sRGB mean colour. `meta.pos` = the point.

---

## `veg/` – plants, trees, rocks, dead wood

**`veg/veg.pack`**

* `vb` u8 `[verts, 20]`, hint vertex:
  | bytes | type | content |
  | --- | --- | --- |
  | 0–7 | unorm16x4 | xyz inside the box of the variant, w = flexibility 0…1 (wind) |
  | 8–11 | snorm8x2 + unorm8x2 | normal oct8, sky visibility inside the plant (ambient occlusion), translucency |
  | 12–15 | unorm8x4 | base colour sRGB, roughness |
  | 16–19 | float16x2 | uv of bark / rock textures (tiles), unused for foliage |
* `ib` u32, hint index.
* `meta.variants[name] = {kind, height, radius, lo:[3], size:[3], lods:[{tris, until, parts:[{mat, zlo, zhi, first, count}]}], impostor: id | null}`
  `name` = object names of the film without the LOD suffix (`spruce_edge_a`, `grass_tall_c`, `boulder_b` …). `mat`: `leaf` (two-sided, vertex colours) | `bark` | `rock` | `wood`, with `tex` = layer of the texture array.
  Trees are cut into slices of 2–3 m height (`zlo`, `zhi`), because from the cockpit only the lowest part of near trees is in the picture. `until` = suggested distance in metres at which the next LOD takes over.
* `veg/bark_base.avif`, `veg/bark_nrm.avif`: square tiles stacked vertically (one tile per layer), `meta.bark = [{name, uvTile}]`.

**Impostors** for distances from about 45 m: `veg/imp_base.avif` … as pages, `meta.impostors[id] = {page, x, y, w, h, views, azimuth0, lo:[3], size:[3], center:[3], radius}`.
`views` = 8 pictures from the side (elevation 0°, every 45°, orthographic), next to each other in a 4 × 2 grid. Channels: `imp_base` RGB = base colour sRGB (dilated), A = coverage. `imp_nrm` RGB = normal in the space of the view (x right, y up, z to the viewer) · .5 + .5,
A = depth 0…1 over the diameter (1 = nearest). `imp_ao` R = sky visibility, G = translucency, B = roughness.

---

## `stage/` – road, land, scatter, light, physics

**`stage/track.pack`** (physics and game): per sample of the centre line every `meta.ds` = 0.25 m, f32 `[n]`: `x y z head k bank edgeL edgeR open line_d line_v`.
`h_road` i16 `[ns, nd]` height of the surface that the wheels feel above `z(s)`, units `meta.road.unit` m, grid `meta.road = {ds, d0, dd, unit}` (|d| ≤ 4, dd = 1/16 m, ds = 1/8 m).
`h_land` i16 the same for the land (|d| ≤ 24, dd = .25, ds = .5). `surf` u8 `[ns, nd, 4]`, grid `meta.surf`: R = depth of standing water in 0.25 mm, G = loose dirt / gravel 0…255, B = 0 tarmac … 255 soft ground, A = patch.
`solids` f32 `[n, 5]`: x, y, radius, top (z), type (`meta.solidTypes`: tree, boulder, stack, post, board, fence, tape …). From 10121 on they are the mirror images behind the start and behind the finish ([stage.md](stage.md)).
`sdmap` i16 `[h, w, 2]` = round(s · 20), round(d · 200) of the nearest point of the centre line on a regular world grid, `meta.sdmap = {x0, y0, step, w, h}` (centre of texel [0, 0]; rows go up in y): stage coordinates of any place.
`meta.pools`, `meta.zones` … as useful. `meta.length`.

**`stage/run.pack`**: the drive of the film at 120 Hz, f32 `[n]`: all arrays of `run.npz` (`t s d x y yaw v ax ay slide steer wheel zb pitch roll gear rpm spinf spinr hyaw hpitch hroll acz`) and `wz` `[n, 4]`; `meta.hero = {t0, n, fps, ev…}` for each shot of the film; `cam_hero` f32 `[560, 16]` world matrices of the film camera (column-major).

**`stage/road.pack`**: road mesh in chunks of 10 m along `s`, all with the same grid (`meta.rows`, `meta.cols`; rows − 1 divisible by 8, first row = last row of the chunk before; columns follow the broken edge).
* `vb` u8 `[verts, 36]`: `snorm16x4` position relative to the chunk origin × `meta.scale` (w = 0) · `snorm16x2` normal oct16 · `float32x2` (d, s) · `unorm16, snorm16 × 3` water depth (`meta.waterMax` m), over, patch, line (each × `meta.distMax` m) · `unorm8x4` dirt, severity of cracks, needles, moss · `unorm8x2` fat bitumen, free · `snorm16` heading / π.
* `chunks` f32 `[n, 8]`: origin xyz, s0, s1, bounding sphere radius, 0, 0.

**`stage/land.pack`**: terrain beside the road, in chunks. `vb` u8 `[verts, 20]`: `snorm16x4` position relative to the chunk origin × chunk scale · `snorm8x2` normal oct8 · `unorm8x2` turf, moss · `unorm8x4` bare, mud, wet, shoulder · `unorm16` (s − s0) / (s1 − s0) of the chunk · `snorm16` d / 160.
`ib` u32. `chunks` f32 `[n, 20]`: origin xyz, scale, box lo xyz, box hi xyz, lod0 first, lod0 count, lod1 first, lod1 count, lod2 first, lod2 count (whole numbers), s0, s1, free, free. Texture coordinates = world xy.
`water_vb` f32 `[n, 6]` (xyz, depth, s, d), `water_ib` u32: ditch water.

**`stage/scatter.pack`**: `inst` u32/f32 words `[n, 4]` as u8 `[n, 16]`: x, y, z f32, then u32: bits 0–7 turn about Z (256 = full circle), 8–15 scale / 2.55 (`v / 100`), 16–19 tilt about X, 20–23 tilt about Y (`(v − 8) · 0.04` rad), 24–31 variant.
`sd` i16 `[n, 2]`: round(s · 20), round(d · 200) of every instance. Sorted by class, inside a class by `s`. `meta.variants = [names]`, `meta.classes = [{name, first, count, cell: [start index of every 10 m of s, one more at the end]}]`, `meta.big` = names of tree classes (they reach out to 125 m).
The first cell begins at −300 m (`meta.firstCell` = −30, 221 cells of `meta.cellSize` = 10 m): behind both ends of the stage stand mirror images, their `sd` is that of the original.

**`stage/props.pack`** + `props_base.avif` …: posts, tape, boards, signs, fences, culverts, timber: vertex format and atlas like a car set (world space, chunks of 50 m as nodes).

**`stage/light.pack`**: `amb` u32 `[S, D, H, 6]` RGB9E5 ambient cube (+X −X +Y −Y +Z −Z = light arriving *from* that side, irradiance / π in units where the open overcast sky of the film gives its true value), grid `meta.amb = {ds, d:[…], h:[…]}` (d and h may be uneven; h above ground).
**`stage/ground_light.avif`** (+ `meta.ground` in `light.pack`): sky light on road and ground divided by that of an open horizontal surface, `sqrt` encoded, strips of the (s, d) plane stacked into one picture.

**`stage/tex/*.avif`**: textures of road and ground, list and tile sizes in `stage/tex.json`.

**`sky/sky.pack`**: `rgb9e5` u32 `[h, w]` equirectangular sky of the film (`meta.scale` applied by the reader), `sh` f32 `[9, 3]`.

---

## `audio/`, `grade/`

`audio/*` is private to `src/audio`: `audio.pack` belongs to the synthesiser, `crash.pack` holds the recordings of the crashes: `ogg` u8, one Opus file with a click in front, and in `meta` the place of the click (`mark`) and first sample and length of every version (`at`). `grade/film.pack`: `lut` f16 `[64, 64, 64, 4]`, the film curve of `post.py` over log₂ exposure of the three layers; `spark` f16 `[5, 256, 256, 2]`, the star around bright lamps; `window` u8 `[180, 320]`, where the windows are in the picture of the cockpit; `grain_<width>` i8 `[512, 512]`, grain for six widths of the picture; `meta` = range, matrices, exposure, lens, flare and the looks of the film ([film.md](film.md)).
