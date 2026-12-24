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
