// Run before manifest generation. The base contains complete tree, shrub,
// rock and log placements. Only near-field understory and litter are paged.
// node tools/stream-forest.mjs dist/assets
// node tools/stream-forest.mjs public/assets ../checks/assets
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { parsePack } from '../src/core/pack.ts';

const GROUND = /^(fern|bracken|berry|heather|grass_short|grass_tall|sedge|moss|stick|stone|leaf|litter_.+)$/;
const COUNT = 10, WIDTH = 160, RAD = 27;

// Preserve draw capacities and variant classes from the complete stage.
// These depend on all placements, not on the current camera window.
function catalogue(meta, words) {
  const near = meta.variants.map(() => 0), group = near.slice();
  meta.classes.forEach(({ cell }, ci) => {
    const per = near.map(() => new Uint32Array(cell.length - 1));
    for (let k = 0; k + 1 < cell.length; k++) {
      for (let i = cell[k]; i < cell[k+1]; i++) {
        const variant = words[4*i+3] >>> 24;
        group[variant] = ci;
        per[variant][k]++;
      }
    }
    per.forEach((counts, v) => {
      let n = 0;
      for (let k = -RAD; k < counts.length; k++) {
        n += counts[k + RAD] ?? 0;
        n -= counts[k - RAD - 1] ?? 0;
        near[v] = Math.max(near[v], n);
      }
    });
  });
  return { near, group };
}

// Original 10 m cells are already sorted by distance along the road. The
// s coordinate in the shader is mirrored beyond the stage, so use cells
// to partition and keep s and d unmodified for lighting.
export async function splitForest(source) {
  const { meta } = source;
  const [bytes, sdBytes] = await Promise.all([source.bytes('inst'), source.bytes('sd'), MeshoptEncoder.ready]);
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  const pos = new Float32Array(words.buffer, words.byteOffset, words.length);
  const sd = new Uint32Array(sdBytes.buffer, sdBytes.byteOffset, sdBytes.length / 4);
  if (meta.cellSize !== 10 || sd.length * 4 !== words.length) throw Error('Unsupported scatter data');
  const base = [], inner = Array.from({ length: COUNT }, () => []), ends = inner.map(() => []);
  meta.classes.forEach(({ name, cell }, group) => {
    for (let k = 0; k + 1 < cell.length; k++) {
      const first = cell[k], end = cell[k+1];
      if (first === end) continue;
      const s = (k + meta.firstCell) * meta.cellSize;
      const page = !GROUND.test(name) ? base : s < 0 ? ends[0] : s >= 1610 ? ends[COUNT-1]
        : inner[Math.min(COUNT-1, Math.floor(s / WIDTH))];
      page.push({ group, first, end });
    }
  });
  const size = page => page.reduce((n, c) => n + c.end - c.first, 0);
  const tree = {
    ...catalogue(meta, words), variants: meta.variants, tilt: meta.tilt,
    classes: meta.classes.map(({name}) => ({name})),
    total: sd.length, span: Math.max(...inner.map(size)),
    before: size(ends[0]), after: size(ends[COUNT-1]),
  };
  function page(id, cells, info) {
    const n = size(cells), inst = new Uint32Array(n * 5), coords = new Uint32Array(n);
    const bounds = new Float32Array(cells.length * 6);
    let at = 0;
    cells.forEach(({group, first, end}, k) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const offset = at;
      for (let i = first; i < end; i++, at++) {
        const x = pos[i*4], y = pos[i*4+1];
        x0 = Math.min(x, x0); x1 = Math.max(x, x1); y0 = Math.min(y, y0); y1 = Math.max(y, y1);
        // Original ID is part of colour, brightness, thinning and LOD noise.
        // GPU slot numbers change at runtime and must never seed these hashes.
        for (let j = 0; j < 4; j++) inst[at*5+j] = words[i*4+j];
        inst[at*5+4] = i;
        coords[at] = sd[i];
      }
      bounds.set([group, offset, at - offset, (x0+x1)/2, (y0+y1)/2, Math.hypot(x1-x0, y1-y0)/2 + 3], k*6);
    });
    return encode({ ...info, id }, { inst: [inst, 5], sd: [coords, 1], cells: [bounds, 6] });
  }
  const result = new Map([['base', page(-1, base, tree)]]);
  for (let i = 0; i < COUNT; i++) {
    result.set(i, page(i, [...inner[i], ...ends[i]], { main: size(inner[i]) }));
  }
  return result;
}

function encode(meta, data) {
  const arrays = {}, blocks = [];
  let offset = 0;
  for (const [key, [a, columns]] of Object.entries(data)) {
    const count = a.length / columns, stride = columns * 4;
    const b = gzipSync(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(a.buffer), count, stride));
    arrays[key] = { dtype: key === 'cells' ? 'f32' : 'u32', shape: [count, columns],
      offset, bytes: b.length, rawBytes: a.byteLength, codec: 'mvgz', count, stride };
    const pad = Buffer.alloc((8 - b.length % 8) % 8);
    blocks.push(b, pad); offset += b.length + pad.length;
  }
  const json = Buffer.from(JSON.stringify({ meta, arrays })), header = Buffer.alloc(8);
  const pad = Buffer.alloc((8 - json.length % 8) % 8, 32);
  header.write('VPK1'); header.writeUInt32LE(json.length + pad.length, 4);
  return Buffer.concat([header, json, pad, ...blocks]);
}

if (import.meta.main) {
  const source = resolve(process.argv[2] ?? 'dist/assets');
  const out = resolve(process.argv[3] ?? source);
  if (out === source && basename(dirname(out)) !== 'dist') throw Error('Choose a separate output folder');
  const pages = await splitForest(parsePack(readFileSync(join(source, 'stage/scatter.pack'))));
  const folder = join(out, 'stage/stream');
  mkdirSync(folder, { recursive: true });
  for (const [id, data] of pages) writeFileSync(join(folder, 'forest-' + id + '.pack'), data);
  console.log('Forest: base', pages.get('base').length, 'bytes, first two pages', pages.get(0).length + pages.get(1).length,
    'bytes, total', [...pages.values()].reduce((n, b) => n + b.length, 0), 'bytes');
}
