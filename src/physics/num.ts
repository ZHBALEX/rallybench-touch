/** Sine, cosine, arc tangent, exponential and logarithm made of + − × ÷ and square roots only.
 *
 * Those of the browser may differ in the last digit from one browser to the next, and after a minute of driving such a digit has become metres. With these a run that is driven again from its inputs ends at the same place on every machine,
 * so that a time on the leaderboard can be checked. Error below 1e-15 of the value, like the ones they replace; the coefficients are the well known ones of fdlibm (Sun Microsystems, free to use). */

const TWO_PI = .6366197723675814, HI = 1.5707963267341256, LO = 6.077100506506192e-11;
/** rest of x after whole quarter turns, and their number */
let n = 0; const rest = (x: number) => { n = Math.round(x * TWO_PI); return x - n * HI - n * LO; };
const kernelS = (r: number) => { const z = r * r; return r + r * z * (-.16666666666666632 + z * (.00833333333332249 + z * (-.0001984126982985795 + z * (2.7557313707070068e-6 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10))))); };
const kernelC = (r: number) => { const z = r * r; return 1 - .5 * z + z * z * (.0416666666666666 + z * (-.001388888888887411 + z * (2.480158728947673e-5 + z * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 + z * -1.1359647557788195e-11))))); };
export function sin(x: number): number { const r = rest(x), q = n & 3; return q === 0 ? kernelS(r) : q === 1 ? kernelC(r) : q === 2 ? -kernelS(r) : -kernelC(r); }
export function cos(x: number): number { const r = rest(x), q = n & 3; return q === 0 ? kernelC(r) : q === 1 ? -kernelS(r) : q === 2 ? -kernelC(r) : kernelS(r); }
export function tan(x: number): number { const r = rest(x), s = kernelS(r), c = kernelC(r); return n & 1 ? -c / s : s / c; }

const A_HI = [.4636476090008061, .7853981633974483, .982793723247329, 1.5707963267948966], A_LO = [2.2698777452961687e-17, 3.061616997868383e-17, 1.3903311031230998e-17, 6.123233995736766e-17];
export function atan(v: number): number {
  const a = v < 0 ? -v : v; let x = a, i = -1;
  if (a >= .4375) { if (a < .6875) { i = 0; x = (2 * a - 1) / (2 + a); } else if (a < 1.1875) { i = 1; x = (a - 1) / (a + 1); } else if (a < 2.4375) { i = 2; x = (a - 1.5) / (1 + 1.5 * a); } else { i = 3; x = -1 / a; } }
  const z = x * x, w = z * z, s = x * (z * (.3333333333333293 + w * (.14285714272503466 + w * (.09090887133436507 + w * (.06661073137387531 + w * (.049768779946159324 + w * .016285820115365782))))) + w * (-.19999999999876483 + w * (-.11111110405462356 + w * (-.0769187620504483 + w * (-.058335701337905735 + w * -.036531572744216916)))));
  const y = i < 0 ? x - s : A_HI[i] - (s - A_LO[i] - x); return v < 0 ? -y : y;
}
export function atan2(y: number, x: number): number { if (x === 0) return y > 0 ? A_HI[3] : y < 0 ? -A_HI[3] : 0; const a = atan(y / x); return x > 0 ? a : y >= 0 ? a + Math.PI : a - Math.PI; }
export function asin(x: number): number { return atan2(x, Math.sqrt(Math.max(0, (1 - x) * (1 + x)))); }

/** powers of two, 2^−1022 … 2^1023 */
const POW2 = new Float64Array(2046); { let p = 1; for (let i = 0; i < 1024; i++) { POW2[1022 + i] = p; p *= 2; } p = 1; for (let i = 0; i <= 1022; i++) { POW2[1022 - i] = p; p *= .5; } }
export function exp(x: number): number {
  if (x < -708) return 0; if (x > 709) return Infinity; const k = Math.round(x * 1.4426950408889634), hi = x - k * .6931471803691238, lo = k * 1.9082149292705877e-10, r = hi - lo, t = r * r, c = r - t * (.16666666666666602 + t * (-.0027777777777015593 + t * (6.613756321437934e-5 + t * (-1.6533902205465252e-6 + t * 4.1381367970572385e-8))));
  return (1 - (lo - r * c / (2 - c) - hi)) * POW2[1022 + k];
}
const F = new Float64Array(1), U = new Uint32Array(F.buffer);
export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN; F[0] = x; let k = (U[1] >>> 20) - 1023; U[1] = (U[1] & 0xfffff) | 0x3ff00000; let m = F[0]; if (m > 1.4142135623730951) { m *= .5; k++; }
  const f = m - 1, s = f / (2 + f), z = s * s, w = z * z, R = z * (.6666666666666735 + w * (.2857142874366239 + w * (.1818357216161805 + w * .14798198605116586))) + w * (.3999999999940942 + w * (.22222198432149784 + w * .15313837699209373)), h = .5 * f * f; return k * .6931471803691238 - (h - (s * (h + R) + k * 1.9082149292705877e-10) - f);
}
/** x ≥ 0 */
export function pow(x: number, y: number): number { return x > 0 ? exp(y * log(x)) : y === 0 ? 1 : 0; }
export function hypot(x: number, y: number, z = 0): number { return Math.sqrt(x * x + y * y + z * z); }
