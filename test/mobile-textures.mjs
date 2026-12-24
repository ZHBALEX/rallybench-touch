// node test/mobile-textures.mjs [dist/assets] [optional separate originals folder]
// Inspect actual encoded output. This never rebuilds or writes files.
import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { isColour, mip, texture } from '../tools/mobile-textures.mjs';
import { firstMip, mobileSide } from '../src/core/texture-budget.ts';

const root = path.resolve(process.argv[2] ?? 'dist/assets');
const original = path.resolve(process.argv[3] ?? root), mobile = path.join(root, 'mobile');
const variants = new Set((await readdir(mobile, { recursive: true }))
  .filter(name => name.endsWith('.avif')).map(name => name.split(path.sep).join('/')));

// An independent two-layer fixture catches gamma mistakes, premultiplied
// alpha, and colour from an adjacent layer leaking into the first.
const pair = [255, 0, 127, 0, 0, 255, 127, 255];
const layers = Uint8Array.from([...pair, ...pair, ...Array(16).fill(64)]);
assert.deepEqual([...mip(layers, 2, 4, 4, 2, false)], [128, 128, 127, 128, 64, 64, 64, 64]);
assert.deepEqual([...mip(layers, 2, 4, 4, 2, true)], [188, 188, 127, 128, 64, 64, 64, 64]);

let count = 0, before = 0, after = 0, minPSNR = Infinity;
const worst = { colour: 0, data: 0, normal: 0, alpha: 0 };
for (const name of (await readdir(original, { recursive: true })).sort()) {
  const file = name.split(path.sep).join('/');
  if (file.startsWith('mobile/') || !file.endsWith('.avif')) continue;
  const label = texture(file), cap = mobileSide(label, true);
  if (!cap) continue;
  const input = path.join(original, file), output = path.join(mobile, file);
  const src = sharp(input, { ignoreIcc: true });
  const { width, height, channels } = await src.metadata();
  const step = 2 ** firstMip(width, width, cap); // Regular square tiles, some stacked vertically.
  if (step <= 1) continue;
  assert(variants.delete(file), 'Missing mobile variant: ' + file);
  const { data, info } = await sharp(output, { ignoreIcc: true }).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height, info.channels], [width / step, height / step, channels], file);
  const ref = mip(await src.raw().toBuffer(), width, height, channels, step, isColour(label));
  const sq = new Float64Array(channels);
  for (let i = 0; i < data.length; i++) sq[i % channels] += (data[i] - ref[i]) ** 2;

  // Measure compression error against the intended mip, never the larger original.
  const group = isColour(label) ? 'colour' : /nrm|_n$/.test(label) ? 'normal' : 'data';
  for (let k = 0; k < channels; k++) {
    const channel = k === 3 ? 'alpha' : group;
    const rms = Math.sqrt(sq[k] * channels / data.length);
    assert(rms < 4, `${file} channel ${k}: RMS error ${rms} / 255`);
    worst[channel] = Math.max(worst[channel], rms);
  }
  const psnr = -10 * Math.log10(sq.reduce((a, b) => a + b) / (data.length * 255 ** 2));
  assert(psnr >= 38, `${file}: PSNR ${psnr} dB`);
  minPSNR = Math.min(psnr, minPSNR);
  count++;
  before += (await stat(input)).size;
  after += (await stat(output)).size;
}
assert.equal(variants.size, 0, 'Unexpected variants: ' + [...variants].join(', '));
assert(count && after < before, 'Expected smaller mobile assets');
console.log(`${count} textures checked, ${((before - after) / 1e6).toFixed(1)} MB saved, minimum PSNR ${minPSNR.toFixed(2)} dB`);
console.log('Worst per-channel RMS (0–255):', worst);
