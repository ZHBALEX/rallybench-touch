# TROLLVEI 84 – architecture

A rally stage that you drive in the browser. It is the playable version of a film that was modelled and rendered in Blender/Cycles (about 5 s per frame on a desktop with a fast graphics card).
The goal is to lose as little of the film's picture as possible at 60 frames per second. Long loading is fine. The main view is the cockpit camera of the film.

Stack: TypeScript + WebGPU (WGSL), no engine, no framework. Vite for development. Blender (Cycles) and Python for the offline pipeline that bakes the film scene into game data.

## Conventions

* Metres, seconds, radians. World: X east, Y north, Z up. Heading / yaw: 0 = +Y, clockwise positive (to the right).
* Car space: X right, Y forward, Z up, origin on the ground midway between the axles (`hardpoints.py` of the film). Left-hand drive: driver at x < 0.
* `body_matrix = T(x, y, zb) · Rz(-yaw) · Rx(pitch) · Ry(roll)`; right turn, right side, nose up, roll to the right are positive.
* Stage coordinates: `s` = metres along the centre line (0 … 1604), `d` = metres to the right of it. Everything beside the road was laid out in (s, d).
* Colours are linear Rec.709 in shaders. Colour textures are stored sRGB encoded, data textures linear. Light is in the units of the film (sky of the film = 1 × its HDRI × 0.62).
* Matrices in TypeScript are column-major `Float32Array`/`Float64Array` (WGSL order). Reversed depth: near = 1, far = 0, `depth32float`, compare `greater`.
* Positions in shaders are relative to the camera ("rel" = world − camera) so that nothing trembles 1 km away from the origin.

## Folders

| Path | Content | Owner |
| --- | --- | --- |
| `src/core` | device, buffers, textures, packs, math, WGSL includes | renderer |
| `src/render` | frame graph, all passes, world and cabin shaders | renderer |
| `src/world` | stage data at runtime (`track.ts`), scatter | stage / game |
| `src/physics` | car physics, engine, gearbox | physics |
| `src/game` | session, timer, ghost, cameras, input | physics |
| `src/audio` | engine, tyres, wind, rain, wiper | audio |
| `src/rain` | water on the windscreen, wiper, rain in the air, spray | rain |
| `src/ui` | menu, HUD, loading screen, settings (DOM + CSS) | ui |
| `pipeline/<part>` | offline scripts that make `public/assets/<part>` from the film scene | per part |
| `public/assets/<part>` | finished data: `.pack`, `.avif`, audio | per part |
| `test/*.html` | small test pages, one per module | everyone |
| `test/*.test.ts` | checks that run in node, without a browser | everyone |
| `tools/shot.mjs` | picture of a page from headless Chrome | shared |

Every module owns its folders and does not reach into those of the others.

## The frame (cockpit view)

The picture has two layers with completely different motion, so they are rendered, anti-aliased and blurred separately:

1. **World layer**: what is seen through the windows. HDR, own TAA (upscaling), own motion blur (film shutter), because the world rushes past while the cabin stands still in the picture.
   A small occluder hull of the cabin is drawn first, so only the ~40 % of the screen inside the windows is shaded.
2. **Cabin layer**: cabin, driver, wheel, bonnet at full resolution, drawn over the finished world layer. Window glass samples the blurred world layer and refracts it through the drops.
3. **Lens and film**: exposure, bloom, veil, star and streak of the sun, vignette, halation, the film's own density curve (`post.py`) as a 3D table, grain.

Outside cameras draw the car inside the world layer.

Passes in order:

| Pass | Notes |
| --- | --- |
| `cull` (compute) | instances of the scatter window → LOD lists and indirect draws |
| `envcube` | 2 faces per frame of a 128² cube around the car with the simplest LODs: live reflections on helmet, visor, paint, bonnet, drops; its mean radiance in 24 lobes lights the cabin |
| `mirror` | the world from the camera reflected at the road plane, half size, blurred mips: reflections in the wet road |
| `shadow` | sun only: one map around car and cabin, cascades for the forest |
| `world` | occluder, road, land, plants, trees, props, sky; colour + velocity |
| `fog` | height fog of the film with the "openness" map, sun scattering with shadow shafts (froxels) |
| `worldTAA`, `motionBlur` | |
| `rain` (compute) | water on the windscreen, wiper |
| `cabin` | baked materials + light transport (below), glass last |
| `finalTAA`, `post` | |

## Light

**Sky and forest.** The film was lit by an HDRI sky, thinned by the forest. The pipeline bakes with Cycles, with every tree in place: a light map for road and ground (sky light incl. bounces, relative to open sky), and an *ambient cube* volume along the
stage (light arriving from ±X ±Y ±Z at points of a grid). Plants, trees, props and the car take their ambient light from it. So the wood is dark where it was dark in the film.

**Sun.** Low sun through a gap in the clouds. Its strength is a function of `s` and of the weather script; shadows are real time.

**Cabin: precomputed light transport.** Light enters the cabin only through the windows. The sphere of directions around the car is split into 24 smooth lobes (below). For every texel of the cabin, Cycles bakes how much light arrives if only lobe *i* shines with radiance 1,
all bounces included. At run time the 24 colours of the lobes come from the live cube around the car, and `light = Σ T_i · L_i`. The cabin therefore gets path-traced soft light that flickers when trees go past. Direct sun is added with a shadow map.

### The 24 lobes

Direction ω in car space, `az = atan2(ω.x, ω.y)` (0 = ahead, + = right), `el = asin(ω.z)`.

* 8 azimuth windows, centres `45° · j`, `j = 0…7`: `A_j = cos²(π/2 · min(|Δaz| / 45°, 1))`, Δaz wrapped to ±180°.
* 3 elevation bands with centres −25°, +8°, +45°: between two neighbouring centres `t = (el − e_k) / (e_{k+1} − e_k)`, the lower band gets `cos²(π t / 2)`, the upper one `sin²(π t / 2)`; below −25° band 0 is 1, above +45° band 2 is 1.
* Lobe `i = j + 8 · band`, `b_i(ω) = A_j · B_band`. The lobes add up to 1 everywhere.

`T_i(x)` = outgoing radiance of a white diffuse surface at x when the world has the radiance `b_i(ω)` (grey), i.e. irradiance / π; with a uniform world of radiance 1 and nothing in the way `Σ T_i = 1`.

## Files

See `ASSETS.md` for every format.
