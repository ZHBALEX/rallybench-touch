/** Numbers as text. Times are cut, not rounded, as timekeepers do; the minus is a real one. */
const pad = (n: number, k = 2) => String(n).padStart(k, '0');

/** Seconds → "1:02.41"; below a minute "42.30", with min = true "0:42.30". */
export function clock(t: number, digits = 2, min = false): string {
  if (!Number.isFinite(t)) return '–'; const k = 10 ** digits, n = Math.floor(Math.max(0, t) * k + 1e-6), s = Math.floor(n / k), m = Math.floor(s / 60);
  return (m || min ? m + ':' + pad(s % 60) : String(s)) + (digits ? '.' + pad(n % k, digits) : '');
}

/** Difference in seconds → "+0.31" / "−0.31". */
export function delta(d: number, digits = 2): string { const a = Math.abs(d).toFixed(digits); return (Number(a) === 0 ? '±' : d < 0 ? '−' : '+') + a; }

export type Units = 'km/h' | 'mph';
/** Metres per second → whole km/h or mph. */
export const speed = (v: number, u: Units) => Math.round(Math.abs(v) * (u === 'mph' ? 2.236936 : 3.6));

/** Metres → "0.84 km" or "420 m"; with mph "0.52 mi". */
export const distance = (m: number, u: Units) => u === 'mph' ? (m / 1609.344).toFixed(2) + ' mi' : (m / 1000).toFixed(2) + ' km';

export const clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
