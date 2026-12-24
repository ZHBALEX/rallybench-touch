/** Grain of the paper and worn ink of the stamps, computed once when the first sheet is shown. */
let made = false;

/** Smooth noise that repeats at the edges, 0…1. */
function noise(n: number, cells: number, rnd: () => number): Float32Array {
  const g = Float32Array.from({ length: cells * cells }, rnd), o = new Float32Array(n * n), e = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < n; y++) { const v = y / n * cells, j = Math.floor(v), fy = e(v - j), a = j * cells, b = (j + 1) % cells * cells; for (let x = 0; x < n; x++) { const u = x / n * cells, i = Math.floor(u), k = (i + 1) % cells, fx = e(u - i); o[y * n + x] = (g[a + i] * (1 - fx) + g[a + k] * fx) * (1 - fy) + (g[b + i] * (1 - fx) + g[b + k] * fx) * fy; } }
  return o;
}

/** Sets --grain and --wear on the element. */
export function paper(el: HTMLElement) {
  if (made) return; made = true; const n = 256, c = document.createElement('canvas'), q = c.getContext('2d')!; c.width = c.height = n; let s = 84; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, im = q.createImageData(n, n), d = im.data;
  const url = (f: (i: number) => number, shade: number) => { for (let i = 0; i < n * n; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = shade; d[i * 4 + 3] = Math.max(0, Math.min(255, f(i) * 255)); } q.putImageData(im, 0, 0); return `url(${c.toDataURL()})`; };
  const fine = noise(n, 128, rnd), mid = noise(n, 40, rnd), big = noise(n, 7, rnd);
  el.style.setProperty('--grain', url(i => .012 + .05 * fine[i] * fine[i] + .035 * mid[i] + .03 * big[i], 70)); el.style.setProperty('--wear', url(i => .72 + .5 * big[i] - .55 * Math.max(0, mid[i] - .55) - .9 * Math.max(0, fine[i] - .72), 0));
}
