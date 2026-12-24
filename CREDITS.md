# Credits

**Trollvei 84** is by [@matthewabides](https://x.com/matthewabides), made with Claude, the AI model of Anthropic: first a film in Blender, then this game from the film. Code, shapes, textures, light, physics, sound and letters are its work, unless they stand below.
All brands, names, number plates and places are invented; if one of them exists, that is chance.

## Scans and sky: Poly Haven

From [Poly Haven](https://polyhaven.com), public domain ([CC0](https://polyhaven.com/license)). Every page names the people who made the scan. Thank you!

| In the game | Scans |
| --- | --- |
| Sky (`public/assets/sky`) | [mud_road_puresky](https://polyhaven.com/a/mud_road_puresky) |
| Verge, ditch and forest floor (`public/assets/stage/tex`) | [leaves_forest_ground](https://polyhaven.com/a/leaves_forest_ground), [forrest_ground_01](https://polyhaven.com/a/forrest_ground_01), [forest_leaves_02](https://polyhaven.com/a/forest_leaves_02), [brown_mud_rocks_01](https://polyhaven.com/a/brown_mud_rocks_01), [rocky_gravel](https://polyhaven.com/a/rocky_gravel) |
| Bark, timber, stones (`public/assets/veg`) | [pine_bark](https://polyhaven.com/a/pine_bark), [knotted_pine_bark](https://polyhaven.com/a/knotted_pine_bark), [bark_brown_02](https://polyhaven.com/a/bark_brown_02), [mossy_rock](https://polyhaven.com/a/mossy_rock) |

They were cropped, mixed, tinted and packed anew. The tarmac, the paint, the mud on the car, the cloth of the suit and everything else were computed.

## Crash sounds: Freesound

The crashes sound from recordings by people on [Freesound](https://freesound.org), public domain ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)): [all 64 with their authors](docs/sounds.md). Thank you! Engine, road, rain and everything else is synthesised.

## Letters

* Menu, instruments and signs use **Trollvei**, a typeface that a program drew for this game (`src/ui/build/`). Licence as the other assets.
* The display on the steering wheel is a text of the Blender scene. Its 54 characters (`src/ui/dashfont.ts`) have the outlines of the font that Blender gives to every new text object; it is part of Blender and carries no licence text of its own.
* Lettering on car, suit and cabin came into the textures as pictures, set with typefaces of macOS. No typeface file is included.
* The X logo beside the links to the author belongs to X Corp. and is not part of our licence.

## Code

| | Licence | |
| --- | --- | --- |
| [meshoptimizer](https://github.com/zeux/meshoptimizer), Arseny Kapoulkine | MIT | unpacks triangles and vertices; the only foreign code inside of the game |
| [Vite](https://vite.dev), [TypeScript](https://www.typescriptlang.org), [@webgpu/types](https://github.com/gpuweb/types), [puppeteer-core](https://pptr.dev) | MIT, Apache 2.0, BSD 3-Clause, Apache 2.0 | only to build and to test |
| [Blender](https://www.blender.org) with Cycles, [Python](https://www.python.org), [NumPy](https://numpy.org), [SciPy](https://scipy.org), [Pillow](https://python-pillow.org) | GPL 3, and others | only to make the assets; not included |

The notice of meshoptimizer travels with every build: `public/licences.txt`.

## Methods

Written for this game, but not invented for it: GGX reflection, ambient cubes, precomputed light transport, temporal anti-aliasing, billboards seen from eight sides, XPBD cloth (in the film), a grip curve over the combined slip, impulse responses. Thanks to everybody who has written about them in the open.

## Licence of what is ours

Code (`src`, `pipeline`, `test`, `tools`, `functions`): MIT, see [LICENSE](LICENSE). Scripts that use Blender's Python interface (`bpy`) may also be used under the [GNU GPL](https://www.gnu.org/licenses/gpl-3.0.html), version 3 or later.
Everything in `public/assets`, the pictures in `docs/` and the film: [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Name "Trollvei 84 by @matthewabides" and link to this repository.
