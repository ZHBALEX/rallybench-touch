/** The innermost loop of the convolutions as a tiny WebAssembly module. It takes a third of the time of the whole sound in plain JavaScript, which has no way to multiply four numbers at once.
 *  The module is so small that it is written here instruction by instruction; no compiler, no file. Without WebAssembly the same loop runs in JavaScript. */

/** sum += x0 · h0 + x1 · h1 for complex numbers with separate real and imaginary parts. Addresses and length in bytes, all of them multiples of 16. */
type Mac = (sumRe: number, sumIm: number, x0Re: number, x0Im: number, h0Re: number, h0Im: number, x1Re: number, x1Im: number, h1Re: number, h1Im: number, bytes: number) => void;

function assemble(): Uint8Array<ArrayBuffer> {
  const I32 = 0x7f, V128 = 0x7b, uint = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...uint(n >>> 7)]), vec = (items: number[][]) => [...uint(items.length), ...items.flat()], section = (id: number, body: number[]) => [id, ...uint(body.length), ...body], text = (s: string) => [...uint(s.length), ...[...s].map(c => c.charCodeAt(0))];
  // parameters 0 … 10 as in Mac, 11 = position in bytes, 12 … 19 = four numbers each of x0, h0, x1, h1 (real, imaginary)
  const get = (i: number) => [0x20, i], set = (i: number) => [0x21, i], address = (p: number) => [...get(p), ...get(11), 0x6a], load = (p: number) => [...address(p), 0xfd, 0x00, 4, 0], store = [0xfd, 0x0b, 4, 0], add = [0xfd, 0xe4, 0x01], sub = [0xfd, 0xe5, 0x01], times = (a: number, b: number) => [...get(a), ...get(b), 0xfd, 0xe6, 0x01], order = [2, 3, 4, 5, 6, 7, 8, 9];
  const loop = [
    ...order.flatMap((p, i) => [...load(p), ...set(12 + i)]),
    ...address(0), ...load(0), ...times(12, 14), ...add, ...times(13, 15), ...sub, ...times(16, 18), ...add, ...times(17, 19), ...sub, ...store,
    ...address(1), ...load(1), ...times(12, 15), ...add, ...times(13, 14), ...add, ...times(16, 19), ...add, ...times(17, 18), ...add, ...store,
    ...get(11), 0x41, 16, 0x6a, 0x22, 11, ...get(10), 0x49, 0x0d, 0,                                 // position += 16; again while position < bytes
  ], code = [2, 1, I32, 8, V128, 0x03, 0x40, ...loop, 0x0b, 0x0b];
  return Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...section(1, vec([[0x60, ...vec(Array.from({ length: 11 }, () => [I32])), 0]])), ...section(2, vec([[...text('m'), ...text('m'), 2, 0, 1]])), ...section(3, vec([[0]])), ...section(7, vec([[...text('mac'), 0, 0]])), ...section(10, vec([[...uint(code.length), ...code]]))]);
}
let module: WebAssembly.Module | null | undefined;

/** A piece of memory that the loop can reach. */
export class Heap {
  readonly mac: Mac; readonly fast: boolean; private buffer: ArrayBuffer; private used = 0;
  constructor(bytes: number, fast = true) {
    const pages = Math.ceil(bytes / 65536) + 1; if (module === undefined) try { module = new WebAssembly.Module(assemble()); } catch { module = null; }
    if (module && fast) { const m = new WebAssembly.Memory({ initial: pages, maximum: pages }); this.buffer = m.buffer; this.mac = new WebAssembly.Instance(module, { m: { m } }).exports.mac as Mac; this.fast = true; return; }
    this.buffer = new ArrayBuffer(pages * 65536); this.fast = false; const f = new Float32Array(this.buffer);
    this.mac = (sr, si, ar, ai, br, bi, cr, ci, dr, di, bytes) => {
      sr >>= 2; si >>= 2; ar >>= 2; ai >>= 2; br >>= 2; bi >>= 2; cr >>= 2; ci >>= 2; dr >>= 2; di >>= 2; const n = bytes >> 2;
      for (let k = 0; k < n; k++) { const p = f[ar + k], q = f[ai + k], c = f[br + k], d = f[bi + k], u = f[cr + k], v = f[ci + k], e = f[dr + k], g = f[di + k]; f[sr + k] += p * c - q * d + u * e - v * g; f[si + k] += p * d + q * c + u * g + v * e; }
    };
  }
  /** `length` numbers, filled with 0. Their address is byteOffset. */
  floats(length: number): Float32Array { const a = new Float32Array(this.buffer, this.used, length); this.used += (length * 4 + 15) & ~15; return a; }
}
