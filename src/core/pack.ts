/** Reader for the binary data files of the game, see pipeline/lib/pack.py for the format. */
import { MeshoptDecoder } from 'meshoptimizer/decoder';

export type Typed = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array;
type Dtype = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f16';
interface TrackTable { vertices: number; poses: number; record: 2 | 8; unique: number }
export interface Entry {
  dtype: Dtype; shape: number[]; offset: number; bytes: number; rawBytes: number;
  codec: 'raw' | 'gz' | 'mvgz' | 'migz'; count?: number; stride?: number;
  /** Optional modular deltas in a shared build. Each step is a distance in words. */
  delta?: { width: 1 | 2; steps: number[]; track?: TrackTable };
}
const CTOR: Record<Dtype, any> = { u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, i32: Int32Array, f32: Float32Array, f16: Uint16Array };

async function gunzip(b: Uint8Array): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

// Wire layout: unique records in pose-major order, grip records, then one
// dictionary code per vertex. Zero introduces the next template; a positive
// code refers back to an earlier template.
function expandTracks(data: Uint8Array, track: TrackTable, rawBytes: number): Uint8Array {
  const { vertices, poses, record, unique } = track;
  const end = vertices * poses * record, packed = unique * poses * record;
  const codeStart = packed + (rawBytes - end);
  if (end > rawBytes || unique > vertices || codeStart + vertices * 4 > data.length) throw Error('Invalid pose table');
  const codes = new DataView(data.buffer, data.byteOffset + codeStart, vertices * 4);
  const ids = new Uint32Array(vertices);
  let count = 0;
  for (let v = 0; v < vertices; v++) {
    const code = codes.getUint32(v * 4, true);
    if (code > count) throw Error('Invalid pose index');
    ids[v] = code ? count - code : count++;
  }
  if (count !== unique) throw Error('Invalid pose count');
  // Meshopt already decoded the positions into an output-sized buffer.
  // Move the tail first and expand backwards: ids[v] never exceeds v.
  const out = data.length === rawBytes ? data : new Uint8Array(rawBytes);
  out.set(data.subarray(packed, codeStart), end);
  if (record === 8) {
    const src = new Uint32Array(data.buffer, data.byteOffset, packed / 4), dst = new Uint32Array(out.buffer);
    for (let p = poses - 1; p >= 0; p--) for (let v = vertices - 1; v >= 0; v--) {
      const from = (p * unique + ids[v]) * 2, to = (p * vertices + v) * 2;
      dst[to] = src[from]; dst[to + 1] = src[from + 1];
    }
  } else {
    const src = new Uint16Array(data.buffer, data.byteOffset, packed / 2), dst = new Uint16Array(out.buffer);
    for (let p = poses - 1; p >= 0; p--) for (let v = vertices - 1; v >= 0; v--) {
      dst[p * vertices + v] = src[p * unique + ids[v]];
    }
  }
  return out;
}

/** Invert the predictors from tools/compact-packs.mjs in the decoded buffer.
 * Wrapping unsigned arithmetic restores the bits even for signed and float data. */
function restore(data: Uint8Array, entry: Entry): Uint8Array {
  if (!entry.delta) return data;
  const { width, steps, track } = entry.delta;
  const size = track ? track.unique * track.poses * track.record : entry.rawBytes;
  if (size > data.length || (!track && data.length - size > 3) || size % width !== 0) throw Error('Invalid packed delta size');
  // Meshoptimizer groups samples in multiples of four bytes. A height field
  // with an odd sample count has one padding word at the end.
  const bytes = track ? data.subarray(0, size) : size === data.length ? data : data.slice(0, size);
  // Keep the two hot loops specialized for their array types. The largest
  // vertex field alone contains over 24 million 16-bit samples.
  const words = width === 2 ? new Uint16Array(bytes.buffer, bytes.byteOffset, size / 2) : null;
  for (const step of steps) {
    if (!Number.isSafeInteger(step) || step < 1) throw Error('Invalid packed delta stride');
    if (words) {
      for (let i = step; i < words.length; i++) words[i] += words[i - step];
    } else {
      for (let i = step; i < bytes.length; i++) bytes[i] += bytes[i - step];
    }
  }
  return track ? expandTracks(data, track, entry.rawBytes) : bytes;
}

export class Pack<M = any> {
  readonly url: string; readonly meta: M; readonly entries: Record<string, Entry>; private data: Uint8Array; private base: number;
  constructor(url: string, meta: M, entries: Record<string, Entry>, data: Uint8Array, base: number) { this.url = url; this.meta = meta; this.entries = entries; this.data = data; this.base = base; }
  has(k: string) { return k in this.entries; }
  shape(k: string) { return this.entry(k).shape; }
  entry(k: string): Entry { const e = this.entries[k]; if (!e) throw new Error(`${this.url}: no array "${k}" (has ${Object.keys(this.entries)})`); return e; }
  /** Decoded bytes of an array. */
  async bytes(k: string): Promise<Uint8Array> {
    const e = this.entry(k), at = this.base + e.offset, b = this.data.subarray(at, at + e.bytes);
    if (e.codec === 'raw') return b.slice();
    const z = await gunzip(b); if (e.codec === 'gz') return restore(z, e);
    await MeshoptDecoder.ready; const out = new Uint8Array(e.delta?.track ? e.rawBytes : e.count! * e.stride!);
    if (e.codec === 'mvgz') MeshoptDecoder.decodeVertexBuffer(out, e.count!, e.stride!, z); else MeshoptDecoder.decodeIndexBuffer(out, e.count!, e.stride!, z);
    return restore(out, e);
  }
  /** Decoded typed array; f16 comes as the raw 16 bit words. */
  async get<T extends Typed = Typed>(k: string): Promise<T> { const b = await this.bytes(k), C = CTOR[this.entry(k).dtype]; return new C(b.buffer, b.byteOffset, b.byteLength / C.BYTES_PER_ELEMENT) as T; }
  /** Several arrays at once. */
  async all<K extends string>(...ks: K[]): Promise<Record<K, Typed>> { const v = await Promise.all(ks.map(k => this.get(k))); return Object.fromEntries(ks.map((k, i) => [k, v[i]])) as Record<K, Typed>; }
}

export type Progress = (loaded: number, total: number, url: string) => void;

/** Download a file and report the progress. */
export async function fetchBytes(url: string, onProgress?: Progress): Promise<Uint8Array> {
  const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`);
  const total = Number(r.headers.get('content-length')) || 0; if (!r.body || !onProgress) return new Uint8Array(await r.arrayBuffer());
  const rd = r.body.getReader(), parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress(n, Math.max(total, n), url); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}

export function parsePack<M = any>(d: Uint8Array, url = 'pack'): Pack<M> {
  if (String.fromCharCode(d[0], d[1], d[2], d[3]) !== 'VPK1') throw new Error(`not a data file: ${url}`);
  const n = new DataView(d.buffer, d.byteOffset).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(d.subarray(8, 8 + n))); return new Pack<M>(url, h.meta, h.arrays, d, 8 + n);
}

export async function loadPack<M = any>(url: string, onProgress?: Progress): Promise<Pack<M>> { return parsePack<M>(await fetchBytes(url, onProgress), url); }
