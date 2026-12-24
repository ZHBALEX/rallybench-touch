// Run after Vite and before tools/manifest.mjs. Preserve the original VPK1
// files for old clients. New clients can pick the smaller, lossless versions.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { parsePack } from '../src/core/pack.ts';

// Store voxel heights relative to neighbours on both axes. Road attributes
// have strong correlation along the road and driver poses across wheel angles.
// width = bytes per word, steps = offsets in words, stride = meshopt bytes
// per vertex (zero for plain gzip). No fields are converted to floats.
const profiles = {
  'stage/road.pack': p => {
    const stride = p.entry('vb').stride;
    return { vb: { width: 2, steps: [p.meta.cols * stride / 2], stride } };
  },
  'stage/track.pack': p => ({
    h_road: { width: 2, steps: [1, p.shape('h_road')[1]], stride: 4 },
    h_land: { width: 2, steps: [1, p.shape('h_land')[1]], stride: 4 },
    sdmap: { width: 2, steps: [p.shape('sdmap')[1] * 2], stride: 4 },
    surf: { width: 1, steps: [p.shape('surf')[1] * 4], stride: 4 },
  }),
  'car/driver.pack': p => {
    const { angles, count } = p.meta.morph;
    const track = { vertices: count, poses: angles.length };
    return {
      morph_pos: { width: 2, stride: 8, track: { ...track, record: 8 } },
      morph_nrm: { width: 1, stride: 0, track: { ...track, record: 2 } },
    };
  },
};
export const paths = Object.keys(profiles);

// Deduplicate only complete steering trajectories. Seams may share positions
// while their normals move differently, so they get independent dictionaries.
// The grip shapes after the pose table are copied verbatim.
function compactTracks(raw, { vertices, poses, record }) {
  const end = vertices * poses * record;
  if (end > raw.length) throw Error('Driver pose table exceeds record size');
  const key = Buffer.alloc(poses * record), seen = new Map();
  const first = [], codes = new Uint32Array(vertices);
  for (let v = 0; v < vertices; v++) {
    for (let p = 0; p < poses; p++) {
      const from = (p * vertices + v) * record;
      for (let b = 0; b < record; b++) key[p * record + b] = raw[from + b];
    }
    // Latin-1 gives an exact key even for embedded NULs and non-UTF8 bytes.
    const signature = key.toString('latin1'), index = seen.get(signature);
    if (index === undefined) {
      seen.set(signature, first.length);
      first.push(v);
    } else codes[v] = first.length - index;
  }
  const unique = first.length, size = unique * poses * record;
  const result = new Uint8Array(size + raw.length - end + codes.byteLength);
  for (let p = 0; p < poses; p++) for (let k = 0; k < unique; k++) {
    const from = (p * vertices + first[k]) * record, at = (p * unique + k) * record;
    for (let b = 0; b < record; b++) result[at + b] = raw[from + b];
  }
  result.set(raw.subarray(end), size);
  result.set(new Uint8Array(codes.buffer), result.length - codes.byteLength);
  return { result, unique, size };
}

function encode(raw, { width, steps, stride, track }) {
  let size = raw.length;
  if (track) {
    const compact = compactTracks(raw, track);
    if (compact.result.length >= raw.length) return null;
    raw = compact.result;
    size = compact.size;
    track.unique = compact.unique;
    steps = [track.unique * track.record / width];
  }
  const words = width === 1 ? raw.subarray(0, size) : new Uint16Array(raw.buffer, raw.byteOffset, size / 2);
  for (const step of [...steps].reverse()) {
    if (!Number.isSafeInteger(step) || step < 1) throw Error('Invalid sample stride');
    for (let i = words.length - 1; i >= step; i--) words[i] -= words[i - step];
  }
  const delta = { width, steps, track };
  if (!stride) return { fields: { delta, codec: 'gz' }, data: gzipSync(raw) };
  const count = Math.ceil(raw.length / stride);
  let padded = raw;
  if (raw.length !== count * stride) {
    padded = new Uint8Array(count * stride);
    padded.set(raw);
  }
  const data = gzipSync(MeshoptEncoder.encodeVertexBuffer(padded, count, stride));
  return { fields: { delta, codec: 'mvgz', count, stride }, data };
}

const padding = (b, value = 0) => Buffer.alloc((8 - b.length % 8) % 8, value);
export async function compactPack(path, input) {
  const pack = parsePack(input, path), targets = profiles[path](pack);
  const start = 8 + input.readUInt32LE(4);
  const blocks = [], arrays = {};
  await MeshoptEncoder.ready;
  let offset = 0;
  for (const [key, entry] of Object.entries(pack.entries)) {
    let fields = entry;
    let data = input.subarray(start + entry.offset, start + entry.offset + entry.bytes);
    if (targets[key]) {
      const encoded = encode(await pack.bytes(key), targets[key]);
      if (encoded && encoded.data.length < data.length) {
        data = encoded.data;
        fields = { ...entry, ...encoded.fields };
      }
    }
    arrays[key] = { ...fields, offset, bytes: data.length };
    const pad = padding(data);
    blocks.push(data, pad);
    offset += data.length + pad.length;
  }
  const json = Buffer.from(JSON.stringify({ meta: pack.meta, arrays })), pad = padding(json, 32);
  const header = Buffer.alloc(8);
  header.write('VPK1');
  header.writeUInt32LE(json.length + pad.length, 4);
  return Buffer.concat([header, json, pad, ...blocks]);
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? 'dist/assets');
  if (basename(dirname(root)) !== 'dist') throw Error('Expected a dist assets directory');
  for (const path of paths) {
    const input = readFileSync(join(root, path)), output = await compactPack(path, input);
    const target = join(root, 'shared', path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, output);
    console.log('Lossless', path, input.length, '->', output.length, 'bytes');
  }
}
