/** Downloads with one common progress and a lasting cache, so that the second visit starts fast. */
import type { RouteStream } from './route-stream.ts';
import { fetchBytes, parsePack, Pack } from './pack.ts';

export interface FileInfo { path: string; bytes: number; hash?: string }

export class Loader {
  private loaded = new Map<string, number>(); private sizes = new Map<string, number>(); private running = new Map<string, Promise<Uint8Array>>(); private cache: Cache | null = null; private hashes = new Map<string, string>();
  onProgress: (part: number, file: string) => void = () => {};
  route?: RouteStream;
  readonly base: string;
  constructor(base = 'assets/') { this.base = base; }

  /** The list of files is written by tools/manifest.mjs. Without it everything works, only the progress is rough. */
  async init() {
    try { const m = await (await fetch(this.base + 'manifest.json', { cache: 'no-cache' })).json() as { files: FileInfo[] }; for (const f of m.files) { this.sizes.set(f.path, f.bytes); if (f.hash) this.hashes.set(f.path, f.hash); } } catch { /* development without a list */ }
    try { if (this.hashes.size && 'caches' in self) this.cache = await caches.open('trollvei-84'); } catch { this.cache = null; }
  }
  get total() { let t = 0; for (const v of this.sizes.values()) t += v; return t; }

  bytes(path: string): Promise<Uint8Array> {
    let p = this.running.get(path); if (!p) { p = this.fetch(path); this.running.set(path, p); const end = () => { this.running.delete(path); }; p.then(end, end); } return p;
  }
  private async fetch(path: string): Promise<Uint8Array> {
    const url = this.base + path, hash = this.hashes.get(path), key = `${url}?h=${hash}`;
    if (this.cache && hash) { const hit = await this.cache.match(key).catch(() => undefined); if (hit) { const b = new Uint8Array(await hit.arrayBuffer()); this.report(path, b.length); return b; } }
    let last: unknown; for (let k = 0; k < 3; k++) try {
      const b = await fetchBytes(url + (hash ? '?v=' + hash : ''), n => this.report(path, n)); this.report(path, b.length);
      if (this.cache && hash) this.cache.put(key, new Response(b as BlobPart, { headers: { 'content-length': String(b.length) } })).then(() => this.clean(url, key)).catch(() => {});
      return b;
    } catch (e) { last = e; if (String(e).startsWith('Error: 404')) break; await new Promise(r => setTimeout(r, 600 * (k + 1))); }
    throw last;
  }
  /** Forget old versions of a file. */
  private async clean(url: string, key: string) { for (const r of await this.cache!.keys()) { const u = new URL(r.url), k = new URL(key, location.href), a = new URL(url, location.href); if (u.pathname === a.pathname && u.search !== k.search) await this.cache!.delete(r); } }
  private report(path: string, n: number) { this.loaded.set(path, n); let a = 0, t = 0; for (const [k, v] of this.sizes) { t += v; a += Math.min(v, this.loaded.get(k) ?? 0); } this.onProgress(t ? a / t : 0, path); }

  async pack<M = any>(path: string): Promise<Pack<M>> { return parsePack<M>(await this.bytes(path), path); }
  async json<T = any>(path: string): Promise<T> { return JSON.parse(new TextDecoder().decode(await this.bytes(path))); }
}
