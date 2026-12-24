/**
 * Run after Vite and before manifest.mjs. Both the desktop originals and the
 * mobile/<relative path> variants go into the manifest. For a dry run use
 * node tools/mobile-textures.mjs public/assets ../mobile-check/assets
 */
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { firstMip, mobileSide } from '../src/core/texture-budget.ts';

// Match the renderer labels, including its eight separate PRT files per set.
// Skip impostors, lighting tables and other maps addressed in source pixels.
export function texture(file) {
  const car = /^car\/(cabin|driver|exterior|under|wheel)_(base|nrm|orm|fill|emit|prt[0-7])\.avif$/.exec(file);
  if (car) return car[1] + ' ' + car[2].replace(/\d$/, '');
  if (file === 'car/scratch.avif') return 'scratches';
  if (/^stage\/props_(base|nrm|orm)\.avif$/.test(file)) return 'props ' + path.basename(file, '.avif').slice(6);
  if (file.startsWith('stage/tex/')) return path.basename(file, '.avif');
  if (file.startsWith('veg/')) return path.basename(file);
  return '';
}

// Same box filter as the GPU mip chain. Average albedo and lamp RGB in
// linear light. Every other channel is independent, including alpha (often
// a height or mask) and blue in some two-component normals (cavity).
// Resizing premultiplied pixels or renormalising RGB corrupts these maps.
const linear = Float64Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
});
const srgb = Uint8Array.from({ length: 65536 }, (_, i) => {
  const x = i / 65535;
  return Math.round(255 * (x <= .0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - .055));
});

export function isColour(label) {
  return / (base|emit)$|^bark_base|^(tile|road_agg)_c$/.test(label);
}

export function mip(src, width, height, channels, step, colour) {
  const dst = Buffer.allocUnsafe(width * height * channels / (step * step));
  const count = step * step, stride = width * channels;
  let i = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < step; dy++) {
        const start = (y + dy) * stride + x * channels;
        for (let k = start; k < start + step * channels; k += channels) {
          r += colour ? linear[src[k]] : src[k];
          g += colour ? linear[src[k + 1]] : src[k + 1];
          b += colour ? linear[src[k + 2]] : src[k + 2];
          if (channels === 4) a += src[k + 3];
        }
      }
      dst[i++] = colour ? srgb[Math.round(65535 * r / count)] : Math.round(r / count);
      dst[i++] = colour ? srgb[Math.round(65535 * g / count)] : Math.round(g / count);
      dst[i++] = colour ? srgb[Math.round(65535 * b / count)] : Math.round(b / count);
      if (channels === 4) dst[i++] = Math.round(a / count);
    }
  }
  return dst;
}

async function convert(source, output, file) {
  const label = texture(file);
  const cap = mobileSide(label, true); // Keep the 2048 paint livery for BC-capable devices.
  if (!cap) return;
  const input = path.join(source, file), target = path.join(output, file);
  const image = sharp(input, { ignoreIcc: true });
  const { width, height, channels } = await image.metadata();
  // Tile, noise and bark arrays are vertically stacked squares. Dividing
  // each layer by an exact power of two keeps their borders independent.
  const stacked = /^(tile_[cn]|noise|bark_.*)$/.test(label);
  const layerHeight = stacked ? width : height;
  const step = 2 ** firstMip(width, layerHeight, cap);
  if (step === 1) return;
  if (width % step || layerHeight % step || height % layerHeight || ![3, 4].includes(channels)) {
    throw new Error('Unexpected mobile texture layout: ' + file);
  }
  const colour = isColour(label);
  const src = await image.raw().toBuffer();
  if (src.length !== width * height * channels) throw new Error('Unexpected decoded size: ' + file);
  const pixels = mip(src, width, height, channels, step, colour);
  const raw = { width: width / step, height: height / step, channels };
  const avif = await sharp(pixels, { raw }).avif({
    quality: colour ? 83 : 87, effort: 3, chromaSubsampling: '4:4:4', bitdepth: 8,
  }).toBuffer();
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, avif);
  return [(await stat(input)).size, avif.length];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = path.resolve(process.argv[2] ?? 'dist/assets');
  const output = path.resolve(process.argv[3] ?? source, 'mobile');
  if (path.dirname(output) === source && path.basename(path.dirname(source)) !== 'dist') {
    throw new Error('Supply a separate output directory when reading outside dist.');
  }

  // Serial per file to bound peak memory while decoding 4096² images.
  let before = 0, after = 0, n = 0;
  for (const entry of (await readdir(source, { recursive: true })).sort()) {
    if (!entry.endsWith('.avif')) continue;
    const result = await convert(source, output, entry.split(path.sep).join('/'));
    if (result) { before += result[0]; after += result[1]; n++; }
  }
  const mb = bytes => (bytes / 1e6).toFixed(1);
  console.log(`Mobile textures: ${n} files, ${mb(before)} MB → ${mb(after)} MB (${mb(before - after)} MB saved)`);
}
