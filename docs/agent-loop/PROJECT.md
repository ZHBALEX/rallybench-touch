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

## Stage streaming and windscreen startup

[Play with streaming](https://zhbalex.github.io/rallybench-touch/?stream=1) · [Compare matched frames](https://zhbalex.github.io/rallybench-touch/compare/?stream=1) · [Recovery without windscreen effects](https://zhbalex.github.io/rallybench-touch/?no=rain)

Normal gameplay streams by default. The menu now sits at 42 m so that the same two detailed sectors cover it and the start. A low-detail surface, distant terrain, water and 36,165 larger placements remain available across the stage. The physics and collision tables remain complete and independent of network timing. The detail window spans ten possible sectors of 160 m each, with the last extending to the end of the runout. Its leading distance is 290 m plus six seconds of current speed, capped at 585 m. The trailing distance is 275 m with a 60 m retention margin. The window reverses with movement along the road.

A worker decodes the next pair of packs. In play, uploads are sliced into at most 1 MiB per animation frame. Each layer publishes a page after its uploads finish. Old terrain buffers are destroyed and old forest slots return to a seven-slot reusable pool. Downloaded bytes may remain in browser Cache Storage. When connectivity falls behind, a continuous base remains visible. Late ground cover fades in over 550 ms. The full preloaded renderer is available with `?stream=0`. Use `?stream=1` to include the streamer in scripted driving tests.

### Observations

Desktop Edge on the same WebGPU machine, mobile profiles emulated. Devices under test were 844 × 390 CSS pixels at DPR 2 with BC compression and 1024 × 768 at DPR 2 with BC texture compression disabled. A physical Safari device is still needed to confirm behavior on the tablet that reported the stall.

| Mobile measurement | Previous | Streaming |
|---|---:|---:|
| Initial road, terrain and placements | 24.44 MB | 8.07 MB |
| Planned assets to first menu | 106.77 MB | 90.40 MB |
| First menu at 50 Mbps and 25 ms latency | 21.94 s | 19.51 s |
| Second menu | 7.39 s | 7.21 s |
| GPU queue submissions to first menu | 933 | 277 |
| Full-stage asset plan with damage | 111.93 MB | 114.07 MB |

The extra 2.14 MB across a complete drive comes from permanent distant geometry and independently encoded sectors. The time and GPU counts are single runs. Initial load is still dominated by shared vehicle, texture and lighting work.

Run the built site with `?auto=1&cam=chase&stream=1`. The tests sampled each presented game frame from the start through 1499 m at about 120 km/h peak, applying downstream limits and 45 ms latency after startup. Read `window.__app.files.route.stats` for ready sectors, current request, releases and failures. Both runs loaded all ten sectors, held at most six together and retired seven by the finish. No missing detail sector came within 190 m of the car. The checks use along-track distance. They exclude startup and cannot predict frame times on other GPUs.

| Touch profile | Mid-drive throttle | Frames sampled | p99 interval during loads | Longest during loads |
|---|---:|---:|---:|---:|
| Phone | 6 Mbps | 3391 | 17.2 ms | 17.8 ms |
| Tablet | 12 Mbps | 3391 | 17.1 ms | 17.4 ms |

The four matched views use identical fixed-step camera settings as the previous captures. With and without streaming, geometry counts match for all four frames. The tests additionally verify 5,177,966 triangles at all detail levels and 695,696 placements including mirror ends.

### Rain recovery

The loading label alone does not establish the exact cause of a stall. The hidden mobile probe used to pre-roll 225 batches of rain and calibration redundantly reset the drops. Mobile production now skips both redundant passes. Real seven-second rain pre-roll preserves the simulation steps and uses 44 submissions instead of 175. Wiper mipmaps use the shared GPU texture upload path.

A test left the rain insert pipeline promise unresolved. The 10-second deadline cancelled the optional setup, and the menu and driving controls worked without dynamic windscreen effects. In a second test a WebGPU error scope never returned. A separate link appeared after the loading stall and restarted with `?no=rain`. Normal runs kept rain enabled. This protects asynchronous startup. A frozen browser process cannot run a JavaScript watchdog.

Run `pnpm run build`, `node --test test/startup.mjs test/route-stream.mjs test/rain-startup.mjs test/touch.test.mjs test/compact-packs.mjs`, `node test/stream-ground.mjs dist/assets` and `node test/stream-forest.mjs dist/assets`. The controller tests exercise a synthetic forward and reverse traversal at 64 m/s, a restart during download and an interrupted upload.

## Start Stage touch and frame recovery

The initial hosted menu tap succeeded in a desktop Edge tablet profile. With two deliberately unresolved WebGPU completion callbacks, the previous build stopped drawing on the menu after two frames even though the input was received. A later queue fence now covers all preceding submissions. If none returns, a recovery link appears without submitting more frames. Touch releases on driving actions no longer require a synthesized click, and the mobile menu and countdown skip repeated windscreen simulation bursts. The glass collects drops in real time.

Recheck with `node --test test/stage-start.mjs` and `pnpm run typecheck`. In local Edge touch emulation, withholding those callbacks and separately suppressing synthesized menu clicks both allowed manual starts past 100 m with the throttle held. These fault injections demonstrate two failure modes. The triggering condition on a particular iOS device remains unknown.

## Skyline Drive test scene

[Drive the park](https://zhbalex.github.io/rallybench-touch/skyline/) · [Six forest pairs](https://zhbalex.github.io/rallybench-touch/skyline/compare/?woods=2) · [Four lighting pairs](https://zhbalex.github.io/rallybench-touch/skyline/compare/?light=1) · [Start the original stage directly](https://zhbalex.github.io/rallybench-touch/?drive=1)

The WebGL2 scene imports the Shenandoah route, terrain, cover, landmarks and garage from HikerForest. It uses the Trollvei Car and Driver on four terrain contacts. All 21 body choices share a rally powertrain so grip and damping can be evaluated on a common baseline. It is a road test with basic obstacle stops, a 22 m recovery corridor and no score, multiplayer, sound or detailed collision damage. The original WebGPU game keeps its own controls and assets. The new drive query bypasses the stage menu and enters a manual countdown.

Run `node tools/import-park.mjs ../HikerForest` to refresh the local extraction, `node test/sky-physics.mjs --sync` to resync the solver and `node tools/skyline-road.mjs` to refresh the grain maps. Checked-in outputs allow `pnpm run build` without a second checkout. Run `node test/sky-physics.mjs` to verify the 480 Hz integration, hill hold, rain and braking. Verify the original stage with `node --test test/stage-start.mjs test/startup.mjs test/route-stream.mjs test/rain-startup.mjs test/touch.test.mjs test/compact-packs.mjs` and both stream asset checks.

The park bundle is 1.20 MB gzipped. Two asynchronous asphalt maps total 390 KB. The scene requests no rally stage packs. The first lighting build delivered roughly 3.6 MB uncompressed for play, before adding the forest below. A 48 m rolling terrain grid prepares up to one additional incoming tile per moving frame. A small projected canopy reflection and lower-resolution scattering run on the touch profile. The comparison page alone loads the paired screenshots. Generate corresponding 1366 × 768 views using `?hud=0&at=41929&weather=rain`, adding `&original=1` for the same harness with Park pavement and lighting. Other pairs use 41391 rain, 82000 dusk and 2600 day.

On a desktop GPU with Edge touch emulation, driving under sustained throttle in rain at Skyland for about 7.2 seconds reached ~128 km/h, near 60 animation callbacks per second in both 844 × 390 and 1024 × 768 layouts. A phone-profile run saw a single 84 ms interval before the terrain prefetch change. A later run peaked at 19 ms. These short samples cannot establish a hardware frame guarantee or causality. Additional checks exercised two simultaneous touch contacts, braking, recovery, car and camera selection, changing weather, 390 × 844 portrait layout, and the four comparison destinations. No physical iOS devices were connected. In the repeatable physics test the 108 km/h braking runs to below 1.8 km/h took 45.12 m dry and 55.02 m in rain.

### Skyline Drive forest

The independent [forest test](https://zhbalex.github.io/rallybench-touch/skyline/?woods=2) starts on the woodland climb at 41.929 km. The tree positions, clearings, roads, terrain and obstacle index come from Park Explore. Five Trollvei tree forms use eight views per species for distant trees and wet-road reflections, with instanced crown and bark detail up to 24 m on touch screens or 34 m on desktop. Nine ground-cover forms, four rock meshes and six land layers replace the old roadside treatment. These are artistic substitutions for the Shenandoah biome. The atlas and bark have a 4.5 s timeout, after which the scene keeps the park trees. The larger compressed tree geometry downloads independently of play. See [asset credits](../../public/skyline/park-credits.txt).

Regenerate from the supplied stage assets with `node tools/skyline-forest.mjs`, `node tools/skyline-verge.mjs`, `node tools/skyline-floor.mjs` and `node tools/skyline-outcrops.mjs`. Run the build before the startup suite above, which reads the finished release. Include `test/sky-forest.mjs` in the suite for the late-arriving mesh and restoration checks. The build, 22 tests and the separate Skyland drive and braking run passed.

For comparisons use `?hud=0&at=41929&weather=rain&orbit=-.873` with and without `&forest=0`. Rain on the climb, roadside, daylight, dusk and the original lighting comparisons are in the gallery. Checked the six forest pairs, slider and direct return to the parked car in Edge. A local 844 × 390 touch simulation with a 4.7 s delay on timber.bin started on the atlas, reached 140 km/h and recorded a 33 ms longest animation interval over about 8 s. A 1024 × 768 touch simulation at Skyland reached 138 km/h. These are desktop GPU measurements. Real device testing is still needed.
