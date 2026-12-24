/** A render path identifies content. A transfer identifies the bytes that
 * supply it. Many paths may share one transfer (material layers), and the
 * same path may use different transfers on mobile and desktop. */
import { Loader } from '../core/loader.ts';
import { compactAssets } from '../core/texture-budget.ts';

interface Item {
  path: string; bytes: number; hash: string; parts?: number;
  name?: string; members?: Record<string, [offset: number, length: number]>;
}
interface Plan { part: number; mobile: Item[]; desktop: Item[] }
interface List { part: number; files: Item[] }

const STORE = 'rallybench-touch';
const ORDER = [/^stage\/(track|run)\./, /^(grade|sky)\//, /^stage\/(light|ground_light)/,
  /^car\/.*\.pack$/, /^car\//, /^veg\/|^stage\/(scatter|litter)/, /^stage\//, /./];
const names = (q: Item) => q.members ? Object.keys(q.members) : [q.name ?? q.path];
const nameOf = (q: Item) => names(q)[0];
const rank = (q: Item) => ORDER.findIndex(r => r.test(nameOf(q)));
const late = (name: string) => /^car\/(hurt\.|under[_.]|scratch\.)/.test(name);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export class Files extends Loader {
  get unused() { return [...this.byPath.keys()].filter(k => !this.asked.has(k)); }
  network = 0; stored = 0;
  private items: Item[] = [];
  private byPath = new Map<string, Item>();
  private valid: Item[] = [];
  private part = 0;
  private queue: Item[] = [];
  private here = new Map<Item, Promise<Uint8Array>>();
  private asked = new Set<string>();
  private store: Cache | null = null;
  private keep = false;
  private sum = 0;
  private all = 0;
  private wire = false;
  private active = 0;
  private lanes = compactAssets() ? 4 : 8;
  private urgent = 0;
  private progressAt = 0;

  private async read<T>(file: string): Promise<T | undefined> {
    try {
      const r = await fetch(this.base + file, { cache: 'no-cache' });
      if (r.ok) return await r.json() as T;
    } catch { /* dev server, or try the previous release's manifest */ }
    return undefined;
  }
  override async init(sound = true) {
    const compact = compactAssets();
    const plan = await this.read<Plan>('boot.json');
    if (plan?.desktop && plan.mobile) {
      this.part = plan.part;
      this.items = compact ? plan.mobile : plan.desktop;
      this.valid = [...plan.desktop, ...plan.mobile];
    } else {
      const old = await this.read<List>('manifest.json');
      if (!old?.files) return;
      this.part = old.part;
      const veg = compact && old.files.some(q => q.path === 'veg/veg-mobile.pack');
      this.items = old.files.filter(q => !/^ui\//.test(q.path) && q.path !== (veg ? 'veg/veg.pack' : 'veg/veg-mobile.pack'));
      for (const q of this.items) if (q.path === 'veg/veg-mobile.pack') q.name = 'veg/veg.pack';
      this.valid = old.files;
    }
    for (const q of this.items) {
      for (const name of names(q)) this.byPath.set(name, q);
      const name = nameOf(q);
      // Damage starts from App.begin, after the menu. Never prefetch its
      // buffers just to discard them in release() and read them all again.
      if (late(name) || (!sound && name.startsWith('audio/'))) continue;
      this.all += q.bytes;
      this.queue.push(q);
    }
    this.queue.sort((a,b) => rank(a) - rank(b));
    await this.open();
    this.pump();
  }
  override get total() { return this.all; }
  get note() { const mb = (n: number) => (n / 1e6).toFixed(0); return this.wire && this.sum < this.all ? `${mb(this.sum)} of ${mb(this.all)} MB` : ''; }
  get online() { return this.wire; }

  override bytes(path: string): Promise<Uint8Array> {
    const q = this.byPath.get(path);
    if (!q) return this.items.length ? Promise.reject(new Error(`404 ${this.base}${path}`)) : super.bytes(path);
    this.asked.add(path);
    let p = this.here.get(q);
    if (!p) {
      const i = this.queue.indexOf(q);
      if (i >= 0) {
        // New demand has priority over speculative work, still bounded by
        // lanes. Never start all the material layers on separate connections.
        if (i >= this.urgent) {
          this.queue.splice(i, 1);
          this.queue.splice(this.urgent++, 0, q);
        }
        p = new Promise<Uint8Array>((resolve, reject) => this.starts.set(q, {resolve, reject}));
      } else p = this.load(q, false);
      this.here.set(q, p);
    }
    // The hull and the visible cabin consume different arrays of the same pack.
    // Only that pack and shared material bundles need to survive the first call.
    if (!q.members && path !== 'car/cabin.pack') {
      const drop = () => { if (this.here.get(q) === p) this.here.delete(q); };
      p.then(drop, drop);
    }
    const span = q.members?.[path];
    return span ? p.then(b => b.subarray(span[0], span[0] + span[1])) : p;
  }
  release() {
    // Let explicit requests (for example a pending audio clip) finish even
    // when the UI has already become usable. Drop only speculative work.
    this.queue.length = this.urgent;
    this.here.clear();
  }
  async tidy() {
    const s = this.store; if (!s) return;
    const good = new Set(this.valid.map(q => this.key(q))), root = new URL(this.base, location.href).href;
    try { for (const r of await s.keys()) if (r.url.startsWith(root) && !good.has(r.url)) await s.delete(r); } catch { /* next time */ }
  }
  private starts = new Map<Item, {resolve: (b: Uint8Array) => void; reject: (err: unknown) => void}>();
  private pump() {
    while (this.active < this.lanes && this.queue.length) {
      const q = this.queue.shift()!;
      if (this.urgent) this.urgent--;
      this.active++;
      const p = this.load(q, true), request = this.starts.get(q);
      if (request) {
        this.starts.delete(q);
        p.then(request.resolve, request.reject);
      } else this.here.set(q, p);
      const next = () => { this.active--; this.pump(); };
      p.then(next, next);
    }
  }

  // ---------------------------------------------------------------- one file
  private key(q: Item) { return new URL(`${this.base}${q.path}?h=${q.hash}`, location.href).href; }
  private async load(q: Item, initial: boolean): Promise<Uint8Array> {
    let last = 0;
    const tell = (n: number) => {
      if (!initial) return;
      this.sum += n - last; last = n;
      const now = performance.now();
      if (this.sum === this.all || now >= this.progressAt) {
        this.progressAt = now + 40;
        this.onProgress(this.sum / this.all, nameOf(q));
      }
    };
    if (this.store) try { const r = await this.store.match(this.key(q)); if (r) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length === q.bytes) { this.stored += b.length; tell(b.length); return b; } } } catch { /* then from the network */ }
    this.wire = true; const out = new Uint8Array(q.bytes), n = q.parts ?? 1, got = new Array(n).fill(0), url = (i: number) => `${this.base}${q.path}${q.parts ? '.' + i : ''}?v=${q.hash}`;
    await Promise.all(got.map((_, i) => this.piece(url(i), out.subarray(i * this.part * +(n > 1), n > 1 ? Math.min((i + 1) * this.part, q.bytes) : q.bytes), k => { got[i] = k; tell(got.reduce((a, b) => a + b)); })));
    this.network += q.bytes; if (this.store && this.keep) this.store.put(this.key(q), new Response(out as BlobPart as Blob, { headers: { 'content-length': String(q.bytes) } })).catch(() => { this.keep = false; }); return out;
  }
  /** Fills `out` from an address; tries again when the connection breaks. */
  private async piece(url: string, out: Uint8Array, tell: (n: number) => void) {
    let why: unknown; for (let k = 0; k < 4; k++) try {
      const r = await fetch(url, { cache: k ? 'reload' : this.keep ? 'no-store' : 'default' }); if (!r.ok) throw new Error(`${r.status} ${url}`); let n = 0; const add = (b: Uint8Array) => { if (n + b.length > out.length) throw new Error(`more than ${out.length} bytes: ${url}`); out.set(b, n); n += b.length; tell(n); };
      if (r.body) { const s = r.body.getReader(); try { for (;;) { const { done, value } = await s.read(); if (done) break; add(value); } } catch (e) { s.cancel().catch(() => {}); throw e; } } else add(new Uint8Array(await r.arrayBuffer()));
      if (n !== out.length) throw new Error(`${n} of ${out.length} bytes: ${url}`); return;
    } catch (e) { why = e; tell(0); if (/^Error: 4\d\d /.test(String(e))) break; await wait(500 * (k + 1)); }
    throw why;
  }

  /** The store of the browser: large and lasting. When the disk is full, or in a private window, the ordinary cache has to do. */
  private async open() {
    try {
      if (!('caches' in self)) return; const s = await caches.open(STORE), have = new Set((await s.keys()).map(r => r.url)); let missing = 0; for (const q of this.items) if (!have.has(this.key(q))) missing += q.bytes; this.store = s;
      const e = await navigator.storage?.estimate?.().catch(() => null); this.keep = !e?.quota || e.quota - (e.usage ?? 0) > missing * 1.2;
    } catch { this.store = null; this.keep = false; }
  }
}
