/**
 * Short form of the light volume, made while loading: what a leaf or a piece of bark needs from the six sides of the ambient cube, in three reads instead of six (soft_fetch in wgsl/light.wgsl).
 *
 *   light(n) = e · (1 + g·n + w (n.z² − ⅓)) · (1 + n.z (r, 0, b))
 *
 * e = mean of the six sides in the colour of the light from the horizon, g = half differences of opposite sides / mean, w = above and below against the horizon, r and b = how much redder and bluer the light from above is.
 * Behind the six sides come three more blocks of the same size: e; g / 4 + ½; (w / 4 + ½, r + ½, b + ½). The spare layer of the last block stays the light on the ground.
 * So the texture gets half as deep again, and the numbers for the third axis (AmbientParams s.z, hs.x, hs.y) have to be divided by 1.5.
 */
const LR = .2126, LG = .7152, LB = .0722;

/** amb = rgb9e5 [z, y, x] with the six sides along z → the same with 1.5 z layers. */
export function shortLight(amb: Uint32Array, [z, y, x]: readonly number[]): Uint32Array {
  const n = z / 6, page = x * y, out = new Uint32Array(page * z * 1.5), scale = new Float64Array(32).map((_, e) => 2 ** (e - 24)), c = new Float64Array(18), l = new Float64Array(6), q = new Float32Array(1), bits = new Uint32Array(q.buffer);
  const pack = (r: number, g: number, b: number) => {                      // to rgb9e5
    const m = Math.max(r, g, b, 2 ** -16); q[0] = m; let e = Math.max(0, (bits[0] >>> 23) - 111), k = 2 ** (24 - e); if (Math.round(m * k) > 511) { e++; k /= 2; } return ((e << 27) | (Math.round(Math.max(b, 0) * k) << 18) | (Math.round(Math.max(g, 0) * k) << 9) | Math.round(Math.max(r, 0) * k)) >>> 0;
  };
  out.set(amb); const unit = (v: number) => Math.min(Math.max(v, 0), .998);
  for (let h = 0; h < n - 1; h++) for (let i = 0; i < page; i++) {
    let m = 0; for (let k = 0; k < 6; k++) { const w = amb[(k * n + h) * page + i], s = scale[w >>> 27], r = (w & 511) * s, g = (w >>> 9 & 511) * s, b = (w >>> 18 & 511) * s; c[k * 3] = r; c[k * 3 + 1] = g; c[k * 3 + 2] = b; m += l[k] = r * LR + g * LG + b * LB; }
    m = Math.max(m / 6, 1e-6); const sr = c[0] + c[3] + c[6] + c[9], sg = c[1] + c[4] + c[7] + c[10], sb = c[2] + c[5] + c[8] + c[11], sl = Math.max(sr * LR + sg * LG + sb * LB, 1e-6), a = .5 / m, up = Math.max(l[4], 1e-6), at = h * page + i;
    // colour of the light from above against that from the horizon, both with the same green: only red and blue change with n.z
    const g0 = sg / sl, ug = c[13] / up, r = (c[12] / up) / (sr / sl) * (g0 / ug), b = (c[14] / up) / (sb / sl) * (g0 / ug);
    out[z * page + at] = pack(sr / sl * m, g0 * m, sb / sl * m); out[(z + n) * page + at] = pack(unit((l[0] - l[1]) * a * .25 + .5), unit((l[2] - l[3]) * a * .25 + .5), unit((l[4] - l[5]) * a * .25 + .5));
    out[(z + 2 * n) * page + at] = pack(unit((l[4] + l[5] - .5 * (l[0] + l[1] + l[2] + l[3])) * a * .25 + .5), unit(r - .5), unit(b - .5));
  }
  out.set(amb.subarray((z - 1) * page, z * page), (z * 1.5 - 1) * page); return out;
}
