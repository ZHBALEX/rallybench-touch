/** The looks of the film as numbers. They are the presets of the film's grade as the final cut used them (test/post.html compares them with the film's own table in film.pack). */

/** One setting of lens, film stock and print. Everything is a number, so two looks can be mixed. */
export interface FilmLook {
  /** exposure in stops when the light in front of the camera is at the level `key` (metered level in stops above 1.0) */
  ev: number; key: number;
  /** how much of a change of the light the camera man follows (0 = fixed exposure); `close` times as much when it gets brighter; seconds he takes */
  auto: number; close: number; tau: number;
  /** 1 = the film as it is; a harder print, richer colours */
  contrast: number; sat: number;
  /** white balance: + warmer, + greener */
  temp: number; tint: number;
  /** opens large dark areas: stops per stop below `openFrom`, at most about `openMax`; `window` = 1 leaves the windows of the cockpit alone; `clarity` = local contrast */
  open: number; openFrom: number; openMax: number; window: number; clarity: number;
  /** share of the light that the lens scatters: with a bright heart, and evenly over the picture; light coming back from the film base */
  bloom: number; veil: number; halo: number;
  /** star, streak and glow of spots brighter than `flareFrom`, mirror pictures inside of the lens */
  flare: number; flareFrom: number; ghost: number;
  /** lateral colour (pixels at the edge of a 2560 wide picture), darker and softer corners, edge effect of the emulsion */
  ca: number; vignette: number; corner: number; sharpen: number;
  /** strength of the film grain */
  grain: number;
}

const FILM: FilmLook = {
  ev: 0, key: -4.5, auto: .3, close: 2.2, tau: .7, contrast: 1, sat: 1, temp: 0, tint: 0, open: .18, openFrom: -1.8, openMax: 1.8, window: 0, clarity: .1,
  bloom: .022, veil: .003, halo: .02, flare: .5, flareFrom: 5, ghost: .5, ca: .6, vignette: .32, corner: .55, sharpen: .4, grain: .04,
};

/** Cockpit: the main shot of the film. */
export const HERO: Readonly<FilmLook> = { ...FILM, ev: 2.93, contrast: 1.9, sat: 1.18, temp: .07, tint: -.12, auto: .28, close: 2.8, key: -5.5, open: .06, window: 1, vignette: .24, bloom: .04, veil: .007, flare: 1, flareFrom: 34, clarity: .15 };
/** Outside of the car: exposure of the shot from the air, which suits the open road as well as the wood; colours and contrast of the shots beside the road (hairpin, side). */
export const OUTSIDE: Readonly<FilmLook> = { ...FILM, ev: 2.48, key: -5.5, contrast: 1.6, sat: 1.12, temp: .06, tint: 0 };
/** The last shot: against the low sun, brighter and warmer. */
export const FINAL: Readonly<FilmLook> = { ...FILM, ev: -.1, key: -1.5, contrast: 1.45, sat: 1.12, temp: .08, tint: .03, flare: 1, bloom: .045 };

const KEYS = Object.keys(FILM) as (keyof FilmLook)[];

/** t = 0: a, t = 1: b, in between every number moves evenly. */
export function mixLooks(a: Readonly<FilmLook>, b: Readonly<FilmLook>, t: number, out: Partial<FilmLook> = {}): FilmLook { for (const k of KEYS) out[k] = a[k] + (b[k] - a[k]) * t; return out as FilmLook; }

/** Everything the lens and the film need to know about one picture. */
export interface FilmParams extends FilmLook {
  /** seconds, drives the grain, which changes `grainRate` times a second (default 30, the rate of the film) */
  time: number; grainRate?: number;
  /** running number of the picture */
  frame: number;
  /** seconds since the last picture (default 1/60), for the exposure */
  dt?: number;
  /** multiplies `auto`: 1 = the camera man of the film (default), 0 = `ev` as it is. Largest change of the exposure in stops (default 1.5) */
  autoExposure?: number; exposureRange?: number;
  /** The sun as a light point: place in the picture 0…1 from the top left, share that is not covered 0…1. It flares without flickering behind leaves. Leave it out if the sun is not in the picture. */
  sunScreen?: ArrayLike<number>;
  /** radiance of the sun disc in the units of the picture, and its radius as a part of the picture height */
  sunColor?: ArrayLike<number>; sunRadius?: number;
  /** horizontal field of view in degrees of a 16 : 9 picture, only for the cockpit: the look leaves its windows alone and has to know where they are (default: the camera of the film) */
  fov?: number;
  /** 0 = no noise against steps in dark gradients (default 1) */
  dither?: number;
}

/** White balance as light on the set, on cone responses; greys keep their brightness. Rows of a 3 x 3 matrix. */
export function whiteBalance(temp: number, tint: number): number[][] {
  const mul = (a: number[][], b: number[][]) => a.map(r => b[0].map((_, j) => r.reduce((s, x, k) => s + x * b[k][j], 0)));
  const M = mul([[.4002, .7076, -.0808], [-.2263, 1.1653, .0457], [0, 0, .9182]], [[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]]);
  const [a, b, c] = M, x = (p: number[], q: number[]) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], cols = [x(b, c), x(c, a), x(a, b)], det = a.reduce((s, v, i) => s + v * cols[0][i], 0);
  const inv = [0, 1, 2].map(i => cols.map(k => k[i] / det)), k = [1 + .045 * temp - .02 * tint, 1 + .02 * tint, 1 - .17 * temp - .04 * tint], m = mul(inv, M.map((r, i) => r.map(v => v * k[i])));
  const n = [.2126, .7152, .0722].reduce((s, w, i) => s + w * (m[i][0] + m[i][1] + m[i][2]), 0); return m.map(r => r.map(v => v / n));
}
