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
