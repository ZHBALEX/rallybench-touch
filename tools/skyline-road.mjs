/**
 * node tools/skyline-road.mjs
 * Repack the millimetre-scale maps from Trollvei 84 by @matthewabides
 * https://github.com/matthewthedude/rallybench (CC BY 4.0, see CREDITS.md).
 * Precompute narrow cracks before filtering so their coverage survives at
 * driving distances. Flatten height into the grain tone to keep both maps
 * RGB-only and avoid browser alpha premultiplication on data channels.
 */
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const output = new URL('../public/skyline/', import.meta.url);
await mkdir(output, {recursive: true});

async function read(name) {
  const url = new URL('../public/assets/stage/tex/road_' + name + '.avif', import.meta.url);
  const {data, info} = await sharp(await readFile(url))
    .raw().toBuffer({resolveWithObject: true});
  return {data, ...info};
}

const clamp = v => Math.min(255, Math.max(0, Math.round(v)));
async function pack(name, source, width, height, quality, pixel) {
  const data = Buffer.alloc(source.width * source.height * 3);
  for (let i = 0; i < data.length / 3; ++i) pixel(data, 3 * i, i);
  const image = await sharp(data, {raw:{width:source.width, height:source.height, channels:3}})
    .resize(width, height)
    .jpeg({quality, chromaSubsampling:'4:4:4', optimiseCoding:true})
    .toBuffer();
  await writeFile(new URL(name + '.jpg', output), image);
  console.log(name, image.length);
}

const stone = await read('agg_n'), color = await read('agg_c');
if (stone.width !== color.width || stone.height !== color.height) throw Error('Mismatched aggregate maps');
await pack('aggregate', stone, 512, 512, 84, (buffer, p, i) => {
  const n = i * stone.channels;
  // Preserve the physical variation after 4x reduction in resolution.
  const shade = color.data[i * color.channels + 1];
  const height = stone.data[n + 3];
  buffer[p] = clamp(128 + 1.65 * (stone.data[n] - 128));
  buffer[p+1] = clamp(128 + 1.65 * (stone.data[n + 1] - 128));
  buffer[p+2] = clamp(128 + 1.55 * (shade - 93) + .64 * (height - 154));
});

const cracks = await read('crack');
await pack('patches', cracks, 448, 1792, 88, (buffer, p, i) => {
  const k = i * cracks.channels, d = cracks.data;
  const edge = (80 * d[k] - 14 * d[k+1]) / 255;
  buffer[p] = clamp(255 * (.5 - edge / 9));
  buffer[p+1] = clamp((166 - d[k+3]) * 4);
  buffer[p+2] = d[k+2];
});
