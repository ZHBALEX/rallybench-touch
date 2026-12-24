/** The web of cracks that a blow leaves in the windscreen. Laminated glass: two panes with a tough film between them, it cracks but stays where it is. Lengths in mm on the unrolled pane (surface.ts).
 *
 * After photos of real ones, seen from the seat. A light blow leaves a small star: a handful of straight cracks that taper to a point, one or two of them run on for a long way and have a kink.
 * A hard one leaves a fan: cracks run outwards on all sides and keep about the same distance from each other, so ever more of them begin the farther out they come. Short pieces from one to the next make rings around the blow, close together inside, rare outside.
 * Where the pane has bent farther a crack has ground its edges: a rope of green crumbs, some mm wide, with a jagged crack in it. Against the sky it is dark, against the wood light. The glass between the cracks stays clear.
 * Everything comes from the blows and their order: a replay gets the same web again. */
import { BOX, inset, planeOfCar } from './surface';
import { Random } from './rain';

export interface Blow { x: number; y: number; z: number; /** .35 … 1 */ force: number; /** 0 … 1 */ seed: number }
/** Numbers per piece of a crack: from (2), to (2) · way of the crack from the middle of the star to `from` · width of the gap at both ends · tangent of half the bend at both ends · how deep the faces reach into the glass, −1 = a rope of crumbs, the gap is half its width · seed of the crack · number of the star. */
export const PIECE = 12;
/** Stars at most; number of the web that comes when an older star is not enough and the whole pane goes. */
export const STARS = 4, WHOLE = 4;
const TAU = Math.PI * 2, CELL = 16, COLUMNS = Math.ceil((BOX[2] - BOX[0]) / CELL) + 1, turn = (a: number) => a - TAU * Math.round(a / TAU);

interface Crack { x: number[]; y: number[]; run: number[]; gap: number; deep: number; seed: number }
/** How a crack finds its way: back to the direction `aim` over `home` mm, trembling, swaying in long bends (1/mm), with a kink every so many mm. */
interface Way { aim: (x: number, y: number) => number; home: number; shake: number; sway?: number; kink?: number }
/** One crack of a fan: its direction from the middle, the last two places on it. */
interface Ray { a: number; bend: number; c: Crack; was: Place; now: Place; /** it ended here */ done: boolean; rope: boolean }
type Place = [number, number];
/** A fan between two distances from the blow: how far apart its cracks are at a distance, how many of the gaps a ring closes there (0 … 1), how many of its rings and of its cracks are ropes (0 … 1). */
interface Fan { from: number; to: number; space: (d: number) => number; ring: (d: number) => number; ropes: number; rough: number }
/** Middle on the pane, radius of the crushed glass, how far the dense part of the web reaches. */
export interface Star { x: number; y: number; core: number; reach: number; force: number }
/** Side of the square around a star, mm = texels, for which tiles() tells how the pieces between the cracks lie. */
export const TILES = 320;

export class Web {
  readonly pieces: number[] = []; readonly stars: Star[] = []; /** way of the longest crack of every star, WHOLE = of the net over the whole pane */ readonly way = new Array<number>(STARS + 1).fill(0);
  private lines: number[] = []; private near = new Map<number, number[]>(); private R = new Random(1); /** the star whose cracks are being made: they do not stop each other */ private now = 0;

  /** One more blow. whole: it was so hard that its cracks go through the whole pane. */
  add(h: Blow, whole = false) {
    const R = this.R = new Random(Math.floor((h.seed + Math.abs(h.x) * 7.7) % 1 * 2 ** 32)), f = h.force, [x, y] = planeOfCar(h.x, h.z), hard = Math.min(1, Math.max(0, (f - .72) / .16)), k = this.stars.length, S: Star = { x, y, core: 5 + 5 * f + 10 * hard + (whole ? 6 : 0), reach: 40 + 150 * f + 60 * hard, force: f }; this.stars.push(S); this.now = k;
    if (whole) this.fan(k, S, { from: S.core, to: 1700, space: d => 5 + .029 * d, ring: d => .95 * Math.exp(-((d / 270) ** 2)) + .10, ropes: .26, rough: .15 });
    else if (hard > R.next()) this.fan(k, S, { from: S.core, to: 1700, space: d => 6 + .035 * d + 60 * Math.max(0, d / S.reach - .55) ** 2, ring: d => .9 * Math.exp(-((d / (.6 * S.reach)) ** 2)), ropes: .10, rough: .08 });
    else this.star(k, S);
  }
  /** The pane gives way at a star that is there already: its cracks go on to all edges. */
  craze(k: number) { const S = this.stars[k]; this.now = WHOLE; this.R = new Random(Math.floor(Math.abs(S.x * 31.7 + S.y * 17.3) * 977) + 1); this.fan(WHOLE, S, { from: Math.max(.45 * S.reach, 40), to: 1700, space: d => 8 + .031 * d, ring: d => .7 * Math.exp(-((d / 230) ** 2)) + .12, ropes: .26, rough: .14 }); }

  /** A light blow. */
  private star(k: number, S: Star) {
    const R = this.R, r = () => R.next(), f = S.force, n = Math.round(6 + 6 * f + 2 * r()), a0 = TAU * r(), outward = (x: number, y: number) => Math.atan2(y - S.y, x - S.x), from = (a: number, d: number, length: number, w: Way, gap: number) => { const c = this.grow(S.x + d * Math.cos(a), S.y + d * Math.sin(a), a, d, length, w, gap, .7 + .5 * r()); if (c.x.length > 1) this.put(c, k); return c; };
    const long = new Set([Math.floor(r() * n), f > .5 ? Math.floor(r() * n) : -1, f > .7 && r() < .6 ? Math.floor(r() * n) : -1]);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i + .75 * (r() - .5)) * TAU / n, far = long.has(i), length = far ? S.reach * (1.6 + 3 * r()) : S.reach * (.22 + .85 * r() ** 1.4), c = from(a, S.core * (.3 + .5 * r()), length, { aim: outward, home: far ? 420 : 200, shake: .0016, sway: far ? .0022 : .001, kink: far ? 150 : 260 }, (.16 + .22 * r()) * (.7 + .6 * f));
      // now and then the end stands alone, a little beside the crack
      if (!c.met && r() < .3) { const e = c.x.length - 1, b = outward(c.x[e], c.y[e]) + .1 * (r() - .5), d = 5 + 12 * r(), q = this.grow(c.x[e] + d * Math.cos(b), c.y[e] + d * Math.sin(b), b, c.run[e] + d, 6 + 20 * r(), { aim: outward, home: 200, shake: .002 }, .10 + .1 * r(), .6 + .4 * r()); if (q.x.length > 1) this.put(q, k); }
    }
    for (let m = Math.round(12 + 14 * f), i = 0; i < m; i++) from(a0 + (i + r()) * TAU / m, S.core * (.2 + .7 * r()), S.core * (.4 + 1.5 * r() ** 2), { aim: outward, home: 60, shake: .006 }, .07 + .1 * r());
    // pieces of a ring around the crushed glass
    for (let i = 0, a = a0; i < 5; i++) { const wide = .3 + .9 * r(); a += .3 + r(); if (r() < .7) this.link(k, S, [S.x + 1.5 * S.core * Math.cos(a), S.y + 1.5 * S.core * Math.sin(a)], [S.x + 1.5 * S.core * Math.cos(a + wide), S.y + 1.5 * S.core * Math.sin(a + wide)], false); a += wide; }
  }

  /** A hard blow: from ring to ring. */
  private fan(k: number, S: Star, q: Fan) {
    const R = this.R, r = () => R.next(), e = 1 + .22 * r(), tilt = Math.PI * r(), ct = Math.cos(tilt), st = Math.sin(tilt), p1 = TAU * r(), p2 = TAU * r(), a0 = TAU * r();
    // no ring is round: the web is wider in one direction and has a few dents
    const place = (d: number, a: number): Place => { const D = d * (1 + .07 * Math.sin(2 * a + p1) + .05 * Math.sin(3 * a + p2)), u = D * Math.cos(a - tilt) * e, v = D * Math.sin(a - tilt) / e; return [S.x + u * ct - v * st, S.y + u * st + v * ct]; };
    const begin = (a: number, d: number, p = place(d, a)): Ray => ({ a, bend: .00016 * R.gauss(), c: { x: [p[0]], y: [p[1]], run: [d], gap: .09 + .16 * r(), deep: .7 + .5 * r(), seed: r() }, was: p, now: p, done: false, rope: false });
    const n = Math.max(9, Math.round(TAU * q.from / q.space(q.from))); let d = q.from, rays = Array.from({ length: n }, (_, i) => begin(a0 + (i + .7 * (r() - .5)) * TAU / n, q.from * (.3 + .6 * r()))); const all = [...rays];
    while (d < q.to && rays.length > 1) {
      const next = d + (3 + .125 * d) * (.75 + .5 * r()), want = q.space(next), was = rays; rays = [];
      for (const c of was) c.a += c.bend * (next - d) + .11 * want / next * (r() - .5) * 2;
      for (let pass = 0; pass < 2; pass++) for (let i = 0, m = was.length; i < m; i++) { const A = was[i], B = was[(i + 1) % m], less = .34 * want / next - (B.a - A.a + (i + 1 === m ? TAU : 0)); if (less > 0 && m > 2) { A.a -= less / 2; B.a += less / 2; } }
      for (const c of was) { c.was = c.now; this.go(c, place(next * (1 + .02 * (r() - .5)), c.a), next); }
      // too close to each other: one ends. Too far apart: another one begins between them
      const wide = (i: number, j: number) => { const g = was[j % was.length].a - was[i].a + (j >= was.length ? TAU : 0); return g * next; };
      const rope = r() < q.ropes && next > 70, r0 = TAU * r(), r1 = 1 + 3.4 * r(); let carry = -1;
      for (let i = 0; i < was.length; i++) {
        const A = was[i], B = was[(i + 1) % was.length], g = wide(i, i + 1); rays.push(A); let M: Ray | null = null; if (g > want * (1.35 + .5 * r())) { const a = A.a + g / next * (.35 + .3 * r()), p = place(next, a), how = r(), F = how < .3 ? A : how < .55 ? B : null; if (inset(p[0], p[1]) > 6) { if (F && !F.done) { const t = .1 + .7 * r(); M = begin(a, d + (next - d) * t, [F.was[0] + (F.now[0] - F.was[0]) * t, F.was[1] + (F.now[1] - F.was[1]) * t]); this.go(M, p, next); } else M = begin(a, next, p); rays.push(M); all.push(M); } }
        if (A.done && B.done) { carry = -1; continue; }
        // the ring from here to the next crack
        const inRope = rope && ((turn(A.a - r0) + TAU) % TAU) < r1, close = inRope ? .93 : q.ring(next) * (M ? 1.25 : 1); if (r() > close || g > want * 4) { carry = -1; continue; }
        const t0 = carry >= 0 && r() < .8 ? carry : .55 + .45 * r(), t1 = .55 + .45 * r(), P: Place = [A.was[0] + (A.now[0] - A.was[0]) * t0, A.was[1] + (A.now[1] - A.was[1]) * t0], Q: Place = [B.was[0] + (B.now[0] - B.was[0]) * t1, B.was[1] + (B.now[1] - B.was[1]) * t1]; carry = t1; if (M) { this.link(k, S, P, M.now, inRope); if (r() < .75) this.link(k, S, M.now, Q, inRope); else carry = -1; } else this.link(k, S, P, Q, inRope);
      }
      const m = rays.length; rays = rays.filter((c, i) => { if (c.done) return false; const A = rays[(i + m - 1) % m], B = rays[(i + 1) % m], g = ((((B.a - A.a) % TAU) + TAU) % TAU || TAU) * next * .5; if (r() > 1.6 * (.62 - g / want)) return true; const F = Math.hypot(A.now[0] - c.now[0], A.now[1] - c.now[1]) < Math.hypot(B.now[0] - c.now[0], B.now[1] - c.now[1]) ? A : B; if (r() < .7) this.go(c, [F.now[0] + (F.now[0] - F.was[0]) * .5, F.now[1] + (F.now[1] - F.was[1]) * .5], next * 1.03); c.done = true; return false; }); d = next;
    }
    for (const { c } of all) {
      const n = c.x.length; if (n < 2) continue; const from = Math.max(70 + 170 * r(), c.run[0]), i = c.run.findIndex(d => d >= from); if (r() >= q.rough || i < 0 || c.run[n - 1] - c.run[i] < 110) { this.put(c, k); continue; }
      const cut = (a: number, b?: number): Crack => ({ ...c, x: c.x.slice(a, b), y: c.y.slice(a, b), run: c.run.slice(a, b) }), e = r() < .85 ? n : Math.min(n, i + 4 + Math.floor(r() * (n - i))); if (i) this.put(cut(0, i + 1), k); this.rope(k, cut(i, e)); if (e < n) this.put(cut(e - 1), k);
    }
    // next to the middle everything is broken small
    for (let m = Math.round(50 + 50 * S.force); m > 0; m--) { const o = TAU * r(), s = q.from * 1.9 * r() ** 1.1, a = o + (r() < .6 ? Math.PI / 2 : 0) + .5 * R.gauss(), c = this.grow(S.x + s * Math.cos(o), S.y + s * Math.sin(o), a, s, 1.5 + q.from * .4 * r(), { aim: () => a, home: 1e9, shake: .02 }, .08 + .12 * r(), .7 + .6 * r()); if (c.x.length > 1) this.put(c, k); }
  }
  /** On to the next place, long ways in several pieces that are not quite straight; the crack ends at the edge of the pane, and mostly where an older one lies. */
  private go(q: Ray, to: Place, run: number) {
    const R = this.R, c = q.c, [x0, y0] = q.now, from = c.run[c.run.length - 1], l = Math.hypot(to[0] - x0, to[1] - y0), n = Math.max(1, Math.round(l / 34)); let x = x0, y = y0;
    for (let i = 1; i <= n; i++) {
      const s = i / n, off = i < n ? .010 * l * R.gauss() : 0; let nx = x0 + (to[0] - x0) * s - (to[1] - y0) / l * off, ny = y0 + (to[1] - y0) * s + (to[0] - x0) / l * off; const t = this.meet(x, y, nx, ny, 0); if (t < 1) { nx = x + (nx - x) * t; ny = y + (ny - y) * t; q.done = true; } c.x.push(nx); c.y.push(ny); c.run.push(from + (run - from) * s); x = nx; y = ny; if (inset(x, y) < 5) q.done = true; if (q.done) break;
    }
    q.now = [x, y];
  }
  /** A piece of a ring from one crack to the next, bowed outwards. */
  private link(k: number, S: Star, [x0, y0]: Place, [x1, y1]: Place, rope: boolean) {
    const R = this.R, l = Math.hypot(x1 - x0, y1 - y0); if (l < 1) return; const mx = (x0 + x1) / 2 - S.x, my = (y0 + y1) / 2 - S.y, d = Math.max(Math.hypot(mx, my), 1), bow = Math.min(l * l / (8 * d), .3 * l), n = l > 9 ? 2 + Math.floor(l / 30) : 1, c: Crack = { x: [], y: [], run: [], gap: .06 + .15 * R.next(), deep: .6 + .6 * R.next(), seed: R.next() };
    for (let i = 0; i <= n; i++) { const s = i / n, o = 4 * s * (1 - s) * bow + (i && i < n ? .045 * l * R.gauss() : 0), x = x0 + (x1 - x0) * s + mx / d * o, y = y0 + (y1 - y0) * s + my / d * o; if (inset(x, y) < 3) break; c.x.push(x); c.y.push(y); c.run.push(d + s); } if (c.x.length < 2) return;
    if (rope) this.rope(k, c); else this.put(c, k);
  }
  /** A crack that has ground its edges: crumbs in a band that swells and thins out along the way, a jagged strand in it, here and there a splinter across. */
  private rope(k: number, c: Crack) {
    const R = this.R, r = () => R.next(), one: Crack = { x: [], y: [], run: [], gap: .16 + .12 * r(), deep: .9 + .4 * r(), seed: r() }, most = 1.3 + 2.2 * r(), n = c.x.length - 1, all = c.run[n] - c.run[0] || 1; let wide = .3, x0 = 0, y0 = 0, run0 = 0, w0 = 0;
    for (let i = 0; i < n; i++) {
      const dx = c.x[i + 1] - c.x[i], dy = c.y[i + 1] - c.y[i], l = Math.hypot(dx, dy), m = Math.max(1, Math.round(l / 6.5)), ux = dx / Math.max(l, 1e-3), uy = dy / Math.max(l, 1e-3);
      for (let j = i ? 1 : 0; j <= m; j++) {
        const s = j / m, o = .30 * wide * R.gauss() + .4 * R.gauss(), x = c.x[i] + dx * s - uy * o, y = c.y[i] + dy * s + ux * o, run = c.run[i] + (c.run[i + 1] - c.run[i]) * s, ends = Math.min(1, 6 * (run - c.run[0]) / all, 6 * (c.run[n] - run) / all + .15); wide = Math.max(.3, wide + .8 * R.gauss() + .3 * (most * (.25 + .75 * ends) - wide)); one.x.push(x); one.y.push(y); one.run.push(run);
        if (r() < .16) { const a = 1.2 * R.gauss(), q = (r() < .5 ? -1 : 1) * wide * (.8 + 1.4 * r()); this.put({ x: [x, x - uy * q + ux * a * q], y: [y, y + ux * q + uy * a * q], run: [run, run + .1], gap: .07 + .1 * r(), deep: .8, seed: r() }, k); }
        if (one.x.length > 1) this.pieces.push(x0, y0, x, y, run0, w0, wide, 0, 0, -1, one.seed, k); x0 = x; y0 = y; run0 = run; w0 = wide;
      }
    }
    this.put(one, k);
  }

  /** Runs from x, y in the direction a for `length` mm, or until it meets another crack or the edge. */
  private grow(x: number, y: number, a: number, run: number, length: number, w: Way, gap: number, deep: number): Crack & { met: boolean } {
    const R = this.R, c = { x: [x], y: [y], run: [run], gap, deep, seed: R.next(), met: false }, end = run + length; let kink = w.kink ? -Math.log(1 - R.next()) * w.kink : 1e9, sway = 0, first = true;
    while (run < end) {
      const s = Math.min((3 + .035 * run) * (.7 + .6 * R.next()), 12, end - run), last = Math.exp(-s / 45); if (s < .3) break; sway = sway * last + (w.sway ?? 0) * Math.sqrt(1 - last * last) * R.gauss(); a += turn(w.aim(x, y) - a) * Math.min(1, s / w.home) + w.shake * Math.sqrt(s) * R.gauss() + sway * s; if ((kink -= s) < 0) { a += (R.next() < .5 ? -1 : 1) * (.04 + .16 * R.next()); kink = -Math.log(1 - R.next()) * w.kink!; }
      let nx = x + s * Math.cos(a), ny = y + s * Math.sin(a); const t = this.meet(x, y, nx, ny, first ? .35 : 0); if (t < 1) { nx = x + (nx - x) * t; ny = y + (ny - y) * t; c.met = true; } run += s * Math.min(t, 1); c.x.push(nx); c.y.push(ny); c.run.push(run); x = nx; y = ny; first = false; if (c.met || inset(x, y) < 5) break;
    }
    return c;
  }
  /** How far along the way from 0 to 1 the first crack lies, 1 = the way is free. Closer than `skip` mm is the crack it comes from. */
  private meet(x0: number, y0: number, x1: number, y1: number, skip: number) {
    let best = 1; const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), L = this.lines, i0 = Math.floor((Math.min(x0, x1) - BOX[0]) / CELL), i1 = Math.floor((Math.max(x0, x1) - BOX[0]) / CELL), j0 = Math.floor((Math.min(y0, y1) - BOX[1]) / CELL), j1 = Math.floor((Math.max(y0, y1) - BOX[1]) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const k of this.near.get(j * COLUMNS + i) ?? []) { const ax = L[k], ay = L[k + 1], ex = L[k + 2] - ax, ey = L[k + 3] - ay, D = dx * ey - dy * ex; if (Math.abs(D) < 1e-9) continue; const t = ((ax - x0) * ey - (ay - y0) * ex) / D, u = ((ax - x0) * dy - (ay - y0) * dx) / D; if (u < -.01 || u > 1.01 || t * l < skip + .02 || t >= best) continue; if (L[k + 4] === this.now || this.pass(k)) continue; best = t; }
    return best;
  }
  /** Lies this older piece in the other one of the two panes? */
  private pass(k: number) { return (Math.imul(k + 7, 0x9E3779B1) >>> 0) / 4294967296 < .65; }

  /** How the pieces of glass between the cracks lie, one row of texels after the other, 1 mm each: which way a ray is turned aside there (x, y, 1 = most), how much of the piece is crushed to powder, way of the cracks up to there (1 = TILES). Large pieces far away keep still. */
  tiles(star: number): Int8Array<ArrayBuffer> {
    const S = this.stars[star], N = TILES, L = this.lines, x0 = Math.round(S.x) - N / 2, y0 = Math.round(S.y) - N / 2, of = new Int32Array(N * N), out = new Int8Array(N * N * 4), stack = new Int32Array(N * N), R = new Random(star + 5), WALL = -1;
    for (let k = 0; k < L.length; k += 5) { const l = Math.hypot(L[k + 2] - L[k], L[k + 3] - L[k + 1]), n = Math.ceil(l / .45); for (let i = 0; i <= n; i++) { const u = Math.floor(L[k] + (L[k + 2] - L[k]) * i / n - x0), v = Math.floor(L[k + 1] + (L[k + 3] - L[k + 1]) * i / n - y0); if (u >= 0 && v >= 0 && u < N && v < N) of[v * N + u] = WALL; } }
    const lie: number[][] = [[0, 0, 0, 0]]; let last = 0;
    for (let i = 0; i < N * N; i++) {
      if (of[i]) continue; let n = 0, sx = 0, sy = 0, cells = 0, open = false; const id = ++last; stack[n++] = i; of[i] = id;
      while (n) { const q = stack[--n], u = q % N, v = (q - u) / N; sx += u; sy += v; cells++; if (!u || !v || u === N - 1 || v === N - 1) open = true; if (u && !of[q - 1]) { of[q - 1] = id; stack[n++] = q - 1; } if (u < N - 1 && !of[q + 1]) { of[q + 1] = id; stack[n++] = q + 1; } if (v && !of[q - N]) { of[q - N] = id; stack[n++] = q - N; } if (v < N - 1 && !of[q + N]) { of[q + N] = id; stack[n++] = q + N; } }
      if (open || cells > 5000) { lie.push(lie[0]); continue; } const dx = sx / cells - N / 2, dy = sy / cells - N / 2, far = Math.hypot(dx, dy), k = (.4 + .6 * S.force) * Math.exp(-far / (10 + 20 * S.force)), a = TAU * R.next(), b = .8 * Math.sqrt(R.next()), white = Math.exp(-((far / (S.core * (.6 + .5 * R.next()))) ** 2)); lie.push([k * (.45 * dx / Math.max(far, 1) + b * Math.cos(a)), k * (.45 * dy / Math.max(far, 1) + b * Math.sin(a)), white, Math.min(1, far / N)]);
    }
    // the cracks themselves lie like the piece next to them
    for (let i = 0; i < N * N; i++) { let q = of[i]; if (q === WALL) { q = 0; for (const d of [1, N, -1, -N, N + 1, -N - 1, 2, 2 * N]) { const o = of[i + d]; if (o > 0) { q = o; break; } } } const t = lie[q]; for (let k = 0; k < 4; k++) out[i * 4 + k] = Math.round(t[k] * 127); } return out;
  }

  /** A finished crack: into the list for the picture, and into the way of all that come after it. */
  private put(c: Crack, star: number) {
    const n = c.x.length - 1, L = this.lines, end = c.run[n], way = (i: number) => Math.atan2(c.y[i + 1] - c.y[i], c.x[i + 1] - c.x[i]), bend = (i: number) => i <= 0 || i >= n ? 0 : Math.max(-1, Math.min(1, Math.tan(turn(way(i) - way(i - 1)) / 2))), thin = (i: number) => .25 + .75 * Math.sqrt(Math.max(0, 1 - (c.run[i] - c.run[0]) / Math.max(end - c.run[0], 1e-6))), gap = (i: number) => c.gap * thin(i); this.way[star] = Math.max(this.way[star], end);
    for (let i = 0; i < n; i++) {
      const k = L.length, x0 = c.x[i], y0 = c.y[i], x1 = c.x[i + 1], y1 = c.y[i + 1]; if (Math.hypot(x1 - x0, y1 - y0) < 1e-3) continue; L.push(x0, y0, x1, y1, star); this.pieces.push(x0, y0, x1, y1, c.run[i], gap(i), gap(i + 1), bend(i), bend(i + 1), c.deep * thin(i + 1), c.seed, star);
      for (let v = Math.floor((Math.min(y0, y1) - BOX[1]) / CELL); v <= Math.floor((Math.max(y0, y1) - BOX[1]) / CELL); v++) for (let u = Math.floor((Math.min(x0, x1) - BOX[0]) / CELL); u <= Math.floor((Math.max(x0, x1) - BOX[0]) / CELL); u++) { const q = v * COLUMNS + u, l = this.near.get(q); if (l) l.push(k); else this.near.set(q, [k]); }
    }
  }
}
