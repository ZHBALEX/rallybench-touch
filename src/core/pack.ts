/** Reader for the binary data files of the game, see pipeline/lib/pack.py for the format. */
import { MeshoptDecoder } from 'meshoptimizer/decoder';

export type Typed = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array;
type Dtype = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f16';
export interface Entry { dtype: Dtype; shape: number[]; offset: number; bytes: number; rawBytes: number; codec: 'raw' | 'gz' | 'mvgz' | 'migz'; count?: number; stride?: number }
const CTOR: Record<Dtype, any> = { u8: Uint8Array, i8: Int8Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, i32: Int32Array, f32: Float32Array, f16: Uint16Array };

async function gunzip(b: Uint8Array): Promise<Uint8Array> { return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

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
    const z = await gunzip(b); if (e.codec === 'gz') return z;
    await MeshoptDecoder.ready; const out = new Uint8Array(e.count! * e.stride!);
    if (e.codec === 'mvgz') MeshoptDecoder.decodeVertexBuffer(out, e.count!, e.stride!, z); else MeshoptDecoder.decodeIndexBuffer(out, e.count!, e.stride!, z);
    return out;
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
