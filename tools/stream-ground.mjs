// Split the visual meshes only. Simulation heights, grip and collision remain
// in the resident track pack. The original files are still available for tests.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { parsePack } from '../src/core/pack.ts';

const stride = { road: 36, land: 20, water: 24 };
const padding = (b, value = 0) => Buffer.alloc((8 - b.length % 8) % 8, value);
const bytes = a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

function writer(meta) {
  const arrays = {}, blocks = [];
  let offset = 0;
  function put(key, data, type, step, row) {
    const b = bytes(data), count = b.byteLength / step;
    const codec = type === 'vertex' ? 'mvgz' : type === 'index' ? 'migz' : 'gz';
    const dtype = data instanceof Float32Array ? 'f32' : data instanceof Uint32Array ? 'u32' : data instanceof Uint16Array ? 'u16' : 'u8';
    const shape = type === 'index' ? [count] : [count, step / data.BYTES_PER_ELEMENT];
    const entry = { dtype, shape, offset, rawBytes: b.byteLength, codec };
    if (codec !== 'gz') Object.assign(entry, { count, stride: step });
    if (row) {
      // Same reversible difference as tools/compact-packs.mjs, but restart
      // the predictor at each sector so it can be fetched in any order.
      const words = new Uint16Array(b.buffer, b.byteOffset, b.byteLength / 2);
      for (let i = words.length - 1; i >= row; i--) words[i] -= words[i - row];
      entry.delta = { width: 2, steps: [row] };
    }
    const payload = gzipSync(type === 'vertex' ? MeshoptEncoder.encodeVertexBuffer(b, count, step)
      : type === 'index' ? MeshoptEncoder.encodeIndexBuffer(b, count, step) : b);
    arrays[key] = { ...entry, bytes: payload.length };
    const pad = padding(payload);
    blocks.push(payload, pad);
    offset += payload.length + pad.length;
  }
  function finish() {
    const json = Buffer.from(JSON.stringify({ meta, arrays })), pad = padding(json, 32);
    const header = Buffer.alloc(8);
    header.write('VPK1');
    header.writeUInt32LE(json.length + pad.length, 4);
    return Buffer.concat([header, json, pad, ...blocks]);
  }
  return { put, finish };
}

// Keep every locked border and original LOD transition. Only vertex numbers
// and the offsets used by the draw calls change.
function roadBase(road, vb, ib, count) {
  const step = road.rows * road.cols;
  const far = ib.subarray(road.lods[2].first);
  const ids = [...new Set(far)].sort((a, b) => a - b);
  const local = new Uint16Array(step);
  ids.forEach((id, i) => { local[id] = i; });
  for (let i = 0; i < far.length; i++) far[i] = local[far[i]];
  const base = new Uint8Array(ids.length * count * stride.road);
  let cursor = 0;
  for (let i = 0; i < count; i++) for (const id of ids) {
    const at = (i * step + id) * stride.road;
    base.set(vb.subarray(at, at + stride.road), cursor);
    cursor += stride.road;
  }
  return { vb: base, step: ids.length };
}

// One compact vertex set per sector for all its land draws. Building the
// remap in original vertex order keeps neighbouring attributes compressible.
function landMesh(vb, ib, draws, chunks) {
  const remap = new Int32Array(vb.length / stride.land).fill(-1);
  let n = 0, indices = 0;
  for (const index of draws) {
    const count = chunks[index + 1], first = chunks[index];
    for (let k = first; k < first + count; k++) {
      const v = ib[k];
      if (remap[v] < 0) { n++; remap[v] = 0; }
    }
    indices += count;
  }
  const vertices = new Uint8Array(n * stride.land);
  let next = 0;
  for (let i = 0; i < remap.length; i++) if (remap[i] >= 0) {
    const at = i * stride.land;
    vertices.set(vb.subarray(at, at + stride.land), next * stride.land);
    remap[i] = next++;
  }
  // Keep the byte size divisible by 4 for GPUQueue.writeBuffer, and the
  // index count divisible by 3 for meshopt. Extra indices are never drawn.
  const out = n <= 65536 ? new Uint16Array(indices + 3 * (indices & 1)) : new Uint32Array(indices);
  let offset = 0;
  for (const index of draws) {
    const count = chunks[index + 1], first = chunks[index];
    chunks[index] = offset;
    for (let k = first; k < first + count; k++) out[offset++] = remap[ib[k]];
  }
  return { vb: vertices, ib: out };
}

export async function buildGround(root, save) {
  const pack = name => parsePack(readFileSync(join(root, 'stage', name + '.pack')));
  const road = pack('road'), land = pack('land');
  await MeshoptEncoder.ready;
  const [{ vb: rv, ib: ri, chunks: rc }, { vb: lv, ib: li, chunks: lc, water_vb, water_ib }] =
    await Promise.all([road.all('vb', 'ib', 'chunks'), land.all('vb', 'ib', 'chunks', 'water_vb', 'water_ib')]);
  const step = road.meta.rows * road.meta.cols, size = 160;
  const count = Math.round(road.meta.length / size);
  const sector = (s0,s1) => Math.min(count - 1, Math.floor((s0 + s1) / (2 * size)));
  const batches = Array.from({ length: count }, () => ({ roads: [], land: [] }));
  const roadSector = [], localRoad = [], landSector = [], residentLand = [];
  if (rc.length / 8 * step * stride.road !== rv.length || road.meta.lods.length !== 4) {
    throw Error('Unexpected road grid');
  }
  for (let i = 0; i < rc.length; i += 8) {
    const slot = sector(rc[i + 3], rc[i + 4]), list = batches[slot].roads;
    roadSector.push(slot);
    localRoad.push(list.length);
    list.push(i / 8);
  }
  for (let i = 0; i < lc.length; i += 20) {
    // Keep all levels of the outer landscape (only 17k vertices), so long
    // lenses can always see the correct distant hills across the hairpin.
    const outer = land.meta.bands[lc[i + land.meta.bandColumn]] === 'far';
    const slot = outer ? -1 : sector(lc[i + 16], lc[i + 17]);
    landSector.push(slot);
    (outer ? residentLand : batches[slot].land).push(i + 10, i + 12);
    residentLand.push(i + 14);
  }
  const base = roadBase(road.meta, rv, ri, roadSector.length);
  const distant = landMesh(lv, li, residentLand, lc);
  for (const [index, batch] of batches.entries()) {
    const mesh = landMesh(lv, li, batch.land, lc), bytesPerChunk = step * stride.road;
    if (!batch.roads.length || !mesh.vb.length) throw Error('Empty ground sector ' + index);
    const tile = writer({ index, indexBytes: mesh.ib.BYTES_PER_ELEMENT });
    const high = new Uint8Array(batch.roads.length * bytesPerChunk);
    batch.roads.forEach((i, k) => high.set(rv.subarray(i * bytesPerChunk, (i + 1) * bytesPerChunk), k * bytesPerChunk));
    tile.put('rv', high, 'vertex', stride.road, road.meta.cols * stride.road / 2);
    tile.put('lv', mesh.vb, 'vertex', stride.land);
    tile.put('li', mesh.ib, 'index', mesh.ib.BYTES_PER_ELEMENT);
    save('ground-' + index + '.pack', tile.finish());
  }
  const starter = writer({
    road: road.meta, land: land.meta, roadSector, localRoad, landSector,
    baseStep: base.step, indexBytes: distant.ib.BYTES_PER_ELEMENT,
  });
  starter.put('rv', base.vb, 'vertex', stride.road);
  starter.put('ri', ri, 'index', ri.BYTES_PER_ELEMENT);
  starter.put('rc', rc, 'array', 32);
  starter.put('lv', distant.vb, 'vertex', stride.land);
  starter.put('li', distant.ib, 'index', distant.ib.BYTES_PER_ELEMENT);
  starter.put('lc', lc, 'array', 80);
  starter.put('wv', water_vb, 'vertex', stride.water);
  starter.put('wi', water_ib, 'index', water_ib.BYTES_PER_ELEMENT);
  save('ground-base.pack', starter.finish());
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? 'dist/assets'), target = resolve(process.argv[3] ?? root, 'stage/stream');
  if (!process.argv[3] && basename(dirname(root)) !== 'dist') throw Error('Expected a dist assets directory');
  mkdirSync(target, { recursive: true });
  let total = 0, first = 0;
  await buildGround(root, (path, data) => {
    writeFileSync(join(target, path), data);
    total += data.length;
    if (/ground-(base|0|1)\.pack$/.test(path)) first += data.length;
  });
  console.log('Ground geometry (base and two sectors):', first, 'bytes at start,', total, 'bytes for all sectors');
}
