# Plants, trees, dead wood, stones

`public/assets/veg/`: the 80 plants of the film as real triangles with colours in the vertices, in three to five levels of detail, and pictures (impostors) of everything that is taller than a knee. There are no leaf textures with holes: every leaf, needle spray and blade is geometry.

## Reading `veg.pack`
Format as in ASSETS.md, plus:
* `variants[n].lods`: small plants, sticks, stones, logs, stumps have **5 levels** (`until` = 6 / 13 / 28 / 55 m, the last one 1 ... 24 triangles for everything beyond) and no impostor; single leaves and root plates 3 levels. Trees, shrubs, saplings, boulders have 3 levels: near, middle (up to 45 m) and a very simple one for shadows, mirror and cube; in the main view the impostor follows directly after the middle level. Boulders show all three (12 / 30 / 60 m) before their impostor. The distances hold for 1920 px and 66 degrees; for a longer lens multiply them with tan(half opening) / tan(33 deg).
* `variants[n].impostor` = index into `impostors[]` or null. `impostorPages` pages of 2048 x 2048 are stacked in the `imp_*.avif` files.
* `variants[n].far` = metres at which the plant is about two pixels high; `thin` > 0: from this distance on only the share `thin / d` of the instances is needed, the others 1.07 x sqrt(d / thin) larger (keeps the covered area).
* `variants[n].vary` = `{tint0, tint1, bright}`: colour of an instance = vertex colour x mix(tint0, tint1, r1) x mix(bright[0], bright[1], r2), r1 and r2 random 0..1 per instance (the film shifts its colour ramps per instance). The tints also hold the measured tone of the forest, see below.
* Vertices of `bark`, `rock`, `wood`: the vertex colour is a **factor**: base colour = texture x colour (linear) x `barkGain` (2). Byte 11 holds the texture layer (low 3 bits) and the weight of a second layer (high 5 bits / 31): `barkSecond[layer]`, read at uv x (tile of the first / tile of the second layer). So birch trunks turn black at the foot, logs and stones carry moss.
* `bark_nrm.avif`: RGB = normal in the direction of the stored uv, A = height 0..1.

## Light: what the numbers in the pack are fitted to
Everything that happens inside one plant is in the pack: own sky visibility, strength and colour of the light through leaves, light that is scattered several times. A shader multiplies nothing on top of it. E(n) = irradiance / pi of the surroundings (`ambient_eval`), S(n) its soft form (`soft_eval`), v = direction to the viewer, x, y = `env_brdf`:
* leaf: `d = dot(N, v); w = clamp(.5 + 2.5 d, 0, 1); near = mix(E(-N), E(N), w); far = mix(E(N), E(-N), w)`, colour = `(base * ((1 - trans) * near + trans * (1.45, 1.38, .80) * far) + E(reflect(-v, N)) * (.034 x + y) * .85) * vis`. The two sides of a leaf are never flipped or bent to the viewer, else the wet gloss gets 2.6 times too strong.
* bark, wood, stone: `(base * S(n) + S(normalize(mix(reflect(-v, n), n, rough^2))) * (.028 x + y) * .80) * vis`
* impostor: `(base * ((1 - trans) * S(n) + trans * tint * S(-n)) + S(reflect(-v, n)) * (.034 x + y) * .80) * vis`. Alpha is the true coverage: with temporal anti-aliasing discard with `alpha < noise`; for a plain test use `impostors[i].cut[mip level]`, thresholds that keep the covered area.

Two corrections in `build.py` come from the frames of the film itself, not from the single plant: `AMONG` (neighbours take light away and colour the rest, film / game per kind) goes into `vary`, `MIDST` (the game reads the light of a tree at its trunk, the darkest place of its crown) into the visibility of some levels.

## How it is made
`pipeline/veg/` runs the plant generators of the film scene in plain Python (`film.py`; nothing is copied, plant tables, colour ramps and gains are read from the film's files) and takes their elements: leaves, needles, blades, twigs, trunks. The target is **the plant as the cockpit shot of the film shows it** (`film.shown`: the level `mid`, or `far` where there is no `mid`), not the finest level of the film.

1. `trace.py` (Blender): sky visibility on both sides of every leaf of this plant, alone on open ground.
2. `truth.py` (Blender): Cycles pictures of the same plant under the film's closed sky, orthographic from nine sides and in perspective at the distances where the levels change. They are the truth for size, colour and light.
3. `plants.py`: which elements a level gets, how many, in which shape. Level 0 = the shown plant piece by piece. Levels 1 and 2 keep a part of the same elements (each level a part of the one before, chosen by what can be seen, evenly spread), enlarge them until the level covers as much as the film's plant in every height band, and give each of them the mean colour of the elements it stands for. Levels 3 and 4 = **cards**: the visible points of the plant are gathered into clusters, each becomes one triangle with the length, breadth, area and corner colours of its cluster.
4. `build.py`: number of triangles by size on the screen (one for 8 covered pixels at the near end of levels 1 and 2, for 5 in level 3 and for heather and tall grass, 8 ... 20 triangles in level 4). Then colour, light and gloss of each level are fitted per height band and kind of surface to the Cycles pictures with exactly the formulas above; one last factor makes the mean light of the whole plant right.
5. `solids.py`: trunks, logs, stumps, stones, moss beds with textures (`bark.py`).
6. `impostor.py`: eight pictures per plant from the shown plant, fitted in the same way.

```
export FILM_DIR=... BUILD_DIR=...          # film project, folder for intermediate files; needs numpy, scipy, pillow
python pipeline/veg/bark.py
blender -b --python pipeline/veg/trace.py -- part=0/1
python pipeline/veg/truth.py views; blender -b --python pipeline/veg/truth.py -- render; python pipeline/veg/truth.py collect
python pipeline/veg/impostor.py make && python pipeline/veg/impostor.py pack
python pipeline/veg/build.py make && python pipeline/veg/build.py pack      # VEG_OUT=folder: write somewhere else first
```
One plant takes 5 ... 60 s on one core. `make` takes names or kinds: `build.py make fern_a birch`.

## Proof
* `look.py out.png birch_a fern_b`: film (Cycles) and levels side by side with the formulas of the shader, same camera, at the distances where the levels change, with the ratios of covered area and light. `look.py out.png field heather d=55 lod=3,4`: a field of plants with two levels, difference of the mean picture.
* `test/veg.html`: the same with the game's own renderer, an open place under the closed sky (`?set=trees&lod=all`, `?proof=fern_a`; the Cycles pictures for it: `truth.py export`). Measured there for short grass, fern, birch, shrub at every distance: covered area .94 ... 1.12 of the film, light .94 ... 1.17; boulders .81 ... 1.09, as impostors 1.10 ... 1.47 (too bright).
* Known: from 6 m on short grass has visibly broader blades than the film when it stands alone; heather is closer to the film when levels 1 and 2 are cards too (`far[0]` in `floor_recipe`).
* `node tools/plants.mjs "/?film=270"`: triangles per level in a frame of the game.
