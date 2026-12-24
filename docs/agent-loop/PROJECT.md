# RallyBench Touch

[Play](https://zhbalex.github.io/rallybench-touch/) · [Repository](https://github.com/ZHBALEX/rallybench-touch) · [Trollvei 84 by @matthewabides](https://github.com/matthewthedude/rallybench)

The supplied archive matches the 613-file upstream tree at 331b87d. Branch `main` keeps the source and attribution. Branch `gh-pages` contains only the full static build. This edition changes the browser entry, input, mobile image and render budgets, local time board and credits. Original assets and simulation are unchanged. See [licences](../../public/licences.txt) and [credits](../../CREDITS.md).

## Reproduce

Use Node 22.18 or newer. With npm use `npm ci` and `npm run build`. For this release the machine used Node 24 and `pnpm install --offline --ignore-scripts --lockfile=false` followed by `pnpm run build`. No environment variables are needed. Keep the optional network leaderboard off on Pages. The release script splits the vegetation pack, produces the manifest, and checks the build for private data. Publish the contents of `dist/`, including .nojekyll, at the root of `gh-pages`. Run `pnpm run preview` to test locally.

## Verification

- `node --test test/touch.test.mjs` checks device mode, overrides and texture mip selection.
- Run `node test/NAME.test.ts` for each of wheel, pace, track, physics, body, crash and damage. All passed including 141 physics, 25 crash and 67 damage checks.
- The build passed type checking and release scanning. It produced 162 files (227.3 MB). The mobile budget reduces decoded image and rendering costs. The source asset download is still substantial.
- Local static build tested in desktop Edge with WebGPU at the Pages subpath. Desktop keyboard acceleration and emulated two-pointer input passed. Start, accelerate, turn, release, change camera, pause, continue, rotate, cancel brake, and check for UI overlaps at 844×390, 390×844 and 1024×768. The local checks covered GPU compressed and uncompressed texture paths. Physical iPhone, iPad and Android testing remains outstanding.
- Supported devices must expose WebGPU with indirect-first-instance, at least 32 sampled textures per shader stage, and sufficient memory. Use HTTPS outside localhost. Use `?touch=1` to preview touch controls on a computer. The default desktop controls are unchanged.

This delivery covers only the requested standalone edition and its initial Pages deployment. Further changes follow explicit owner instructions.

## Mobile rendering revision

[Matched screenshots](https://zhbalex.github.io/rallybench-touch/compare/) compare the initial release with the optimized runtime. Capture credit goes to the Touch Edition of [Trollvei 84 by @matthewabides](https://github.com/matthewthedude/rallybench), with the original CC BY 4.0 terms. Only the comparison page requests these images.

In desktop Edge with a WebGPU desktop adapter, the test selected a touch profile with an 844 × 390 CSS viewport at DPR 2. Both builds ran the same fixed steps from 285 m with automatic driving, Low, scale 0.75, audio off, 1280 × 591 output and 960 × 444 world. The camera changed to cockpit after frame 120 and back to chase after frame 430. The table counts triangles submitted by the main vegetation scatter pass, including road litter. Counts come from multiplying each nonzero indirect draw's vertex or index count by instance count and dividing by three. The measurement excludes the car, road, shadow, reflection and post-processing passes.

| Frame | Distance | Camera | Before | After |
|---|---:|---|---:|---:|
|120|343.42 m|Chase|845,549|298,538|
|430|480.16 m|Cockpit|883,710|319,169|
|815|668.36 m|Chase|879,402|334,191|
|1330|856.40 m|Chase|833,696|284,197|

Total triangles in the four samples fell 64.1%. Geometry vertex and index buffer sizes for the scatter renderer fell from 70,899,644 to 15,838,912 bytes. The build now contains two vegetation packs. The loader picks one per device before prefetch, so the mobile geometry transfer falls from 24,941,480 to 6,258,416 bytes. Texture, lighting, road and vehicle data still dominate the first download. The desktop release keeps the full pack and the original rendering path.

The mobile profile keeps the original film grade, moving road reflections and camera simulation. It reduces detail on vegetation, tiny debris, shadow maps, cabin water and indirect reflections. Wheel blur now reads the appropriate temporal history. Exterior views avoid full cockpit buffers, rendering extra world mipmaps and frequent dashboard texture uploads. Dynamic frame sizing remains active. Under Settings, Frame limit offers a 60 FPS target by default, optional 30 FPS and Auto for faster screens. Actual frame cadence depends on refresh intervals, GPU time and thermal limits.

Run `node --test test/touch.test.mjs`, `pnpm run build` and `node test/mobile-pack.mjs` to check refresh scheduling and compare all 232,960 retained triangles against the source. Browser coverage includes mobile and desktop asset requests, changing the frame cap, camera switches, resizing, multi-touch and cancellation. The results measure simulated handheld workloads on a PC. No physical device measurements are available.

## First load and asset reuse

The original scene uses repeated vegetation models and placement records. See `src/render/scatter.ts` and [the scan credits](../../CREDITS.md). A large part of the previous mobile startup cost came from decoding source-resolution images before reducing them for the GPU.

- The build sizes 62 AVIF maps ahead of time at the existing mobile mip limits. It preserves independent mask channels, alpha and atlas seams, with linear-light averaging for albedo. These maps go from 105.8 to 21.8 MB. Re-encoding is lossy. Desktop retains original maps by default.
- Track fields use neighbour differences. The road uses the previous row as a predictor. The driver has 108,746 vertex trajectories across 23 steering poses. Only 67,532 displacement and 70,918 normal trajectories need to be stored. The three packs drop from 30,912,120 to 19,789,248 bytes. Every decoded array, including separate grip records, is byte-identical to its original.
- The generated `assets/boot.json` resolves logical file names to one transfer per asset or bundle. Phones and tablets use mobile variants automatically. [Fast download](https://zhbalex.github.io/rallybench-touch/?fast=1) selects them on desktop while retaining keyboard controls. The previous manifest remains available to cached clients. The two profiles can coexist in Cache Storage.
- Material layers share byte ranges, mip views, parameters and a reusable GPU scratch buffer per texture. The cabin and its occlusion hull read one physical pack. The film grade and rain use the same cache as other materials. Damage detail begins loading on menu entry. Each optional renderer module still has isolated validation. Mobile keeps the three-size adaptive performance measurement with a shorter warm-up.

### Measurements

Local production builds of the previous Pages release (9c6ff59) and this release ran in desktop Edge with hardware WebGPU, an 844 × 390 touch viewport and a phone user agent. CDP network emulation used 50 Mbps downstream and 25 ms latency. A new browser context loaded the regular menu with sound enabled. The same context then navigated again after the damage model loaded. Each column shows a single instrumented run. Timings vary and do not measure a physical phone or iPad.

| Metric | Previous | Current |
|---|---:|---:|
| First menu | 39.64 s | 21.94 s |
| All damage resources ready | 40.69 s | 24.03 s |
| Second menu | 13.99 s | 7.39 s |
| Completed asset response bodies at first menu | 207.16 MB | 106.89 MB |
| Asset requests completed at first menu | 125 | 49 |
| Completed asset response bodies at second menu | 4.12 MB | 0.11 MB |
| GPU buffer creations to first menu | 2,435 | 581 |
| GPU bind group creations to first menu | 4,030 | 1,688 |

Resource Timing covers paths under `/assets/` including the manifest and still, excluding JS, CSS and HTML. GPU counts are API calls, not resident memory. The mobile plan including crash detail has 111,928,667 bytes. The normal desktop plan is 214.60 MB. A first visit still depends on bandwidth and local GPU compilation. Private browsing, storage pressure and cleared site data can prevent reuse.

[Four matched captures](https://zhbalex.github.io/rallybench-touch/compare/?load=1) use the route and frame numbers in the preceding table. The track positions and visible vegetation triangle counts matched exactly. Mean absolute RGB differences measured on the 844 × 390 JPEG captures range from 0.55 to 1.47 on a 0–255 scale. These are screen comparisons, not a guarantee of identical pixels.

Run `pnpm run build`, `node --test test/touch.test.mjs test/startup.mjs test/compact-packs.mjs`, `node test/mobile-pack.mjs` and `node test/mobile-textures.mjs`. The latter two inspect the production output. The loader test verifies the two delivery plans and bounded requests with a simulated cache-free mobile load.
