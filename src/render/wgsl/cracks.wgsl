// Side windows and rear window when they break: safety glass bursts into small cubes all over and falls out with the blow, but for a ragged rim that sticks to the seal: pale, finely crackled glass, brighter than the dark cabin behind it; one still sees through.
// Plain functions without bindings, for every shader that draws one of these panes. Places in car space at rest, m; on the pane mm. Everything follows from the time since the blow, so a replay may run in any direction.

/** One of the five panes by now. */
struct PaneNow { at: vec3f /* place of the blow */, broken: f32 /* seconds since it burst, < 0 = whole */, out: f32 /* seconds since it fell out, < 0 = still in its frame */, seed: f32, spare: vec2f }

/** Straight edges of what is to be seen of each pane from outside, on the pane in mm: nx, ny, c with nx x + ny y + c = distance inwards. Five each for door, window behind it, rear window; the lower edge first, the last one of the door is the corner of the mirror. */
const PANE_EDGES = array<vec3f, 15>(
  vec3f(-0.0070, 1.0000, -920.0), vec3f(0.0176, -0.9998, 1385.9), vec3f(0.7388, -0.6739, 1053.5), vec3f(-0.9985, 0.0549, 305.5), vec3f(1.0000, 0.0000, 460.0),
  vec3f(-0.0173, 0.9999, -918.1), vec3f(0.9985, -0.0562, -431.3), vec3f(-0.9192, -0.3937, 1580.9), vec3f(-0.0323, -0.9995, 1408.5), vec3f(0.0000, 0.0000, 1000.0),
  vec3f(-1.0000, 0.0000, -12.2), vec3f(0.1636, -0.9866, 572.1), vec3f(1.0000, 0.0000, 542.7), vec3f(0.1636, 0.9866, 572.1), vec3f(0.0000, 0.0000, 1000.0));
/** Mean size of a piece, thickness of the glass, mm. */
const PANE_CUBE = 6.0; const PANE_THICK = 4.0;
/** How much of the light the broken sides give back: pale, with a trace of the green of the glass. */
const PANE_PALE = vec3f(0.55, 0.62, 0.575);

/** Which pane a place belongs to: 0 and 1 = doors (left, right), 2 and 3 = windows behind them, 4 = rear window. */
fn pane_of(p: vec3f) -> u32 { if (p.y < -1.3 && abs(p.x) < 0.6) { return 4u; } return select(0u, 2u, p.y < -0.43) + select(0u, 1u, p.x > 0.0); }
/** Place on the pane: backwards and up at the sides, down along the slope and to the right at the back. */
fn pane_mm(p: vec3f, which: u32) -> vec2f { return select(vec2f(-p.y, p.z), vec2f(-0.494 * p.y - 0.870 * p.z, p.x), which == 4u) * 1000.0; }
fn pane_normal(which: u32) -> vec3f { return select(vec3f(select(-0.971, 0.971, (which & 1u) == 1u), 0.0, 0.237), vec3f(0.0, -0.844, 0.536), which == 4u); }
fn pane_hash(p: vec2f) -> vec4f { var q = fract(vec4f(p.xyxy) * vec4f(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
fn pane_noise(p: vec2f) -> f32 { let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f); return mix(mix(pane_hash(i).x, pane_hash(i + vec2f(1.0, 0.0)).x, u.x), mix(pane_hash(i + vec2f(0.0, 1.0)).x, pane_hash(i + vec2f(1.0, 1.0)).x, u.x), u.y); }
/** Distance to the edge of the opening; in the corners, where two edges hold the crumbs, less than it really is. */
fn pane_inset(q: vec2f, which: u32) -> f32 { var sum = 0.0; let first = 5u * (which / 2u); for (var k = first; k < first + 5u; k++) { sum += exp(-dot(PANE_EDGES[k], vec3f(q, 1.0)) / 26.0); } return -26.0 * log(max(sum, 1e-9)); }

/** Slow bends: no crack runs dead straight. */
fn pane_bend(p: vec2f) -> vec2f { let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f); return mix(mix(pane_hash(i).xy, pane_hash(i + vec2f(1.0, 0.0)).xy, u.x), mix(pane_hash(i + vec2f(0.0, 1.0)).xy, pane_hash(i + vec2f(1.0, 1.0)).xy, u.x), u.y) - 0.5; }

/** One piece: own numbers, middle, distance of the place asked for to the next crack, number of that crack (the same from both sides). */
struct PanePiece { own: vec4f, middle: vec2f, seam: f32, crack: f32 }
/** Broken glass, no tiles: every piece has a size of its own and is long in a direction of its own, most of them near to ray, length 1; 0 = in any. */
fn pane_piece(q: vec2f, ray: vec2f, size: f32, seed: f32) -> PanePiece {
  let g = q / size + floor(seed * 97.0); let c = floor(g); var near = 99.0; var next = 99.0; var a = vec2f(0.0); var other = 0.0; var o: PanePiece;
  for (var y = -1.0; y < 2.0; y += 1.0) { for (var x = -1.0; x < 2.0; x += 1.0) {
    let i = c + vec2f(x, y); let h = pane_hash(i); let d = i + 0.5 + (h.xy - 0.5) * 0.94 - g; let e = ray + (h.zw - 0.5) * 1.7; let along = dot(d, e); let u = fract(h.x * 5.3 + h.w * 3.1);
    let l = sqrt((dot(d, d) - along * along / (dot(e, e) + 1e-4) * 0.76 * sqrt(fract(h.y * 4.7 + h.z * 6.1))) * (0.65 + 1.1 * u * u)); if (l < near) { next = near; other = o.own.x; near = l; a = d; o.own = h; } else if (l < next) { next = l; other = h.x; }
  } }
  o.middle = q + a * size; o.seam = size * 0.5 * (next - near); o.crack = fract((o.own.x + other) * 17.3); return o;
}
/** Middle and half size of door, window behind it, rear window. */
const PANE_BOX = array<vec4f, 3>(vec4f(30.0, 1150.0, 400.0, 233.0), vec4f(860.0, 1145.0, 370.0, 228.0), vec4f(-277.0, 0.0, 265.0, 530.0));
/** Heights along a frame, straight from corner to corner, 0 .. 1. */
fn pane_saw(p: vec2f) -> f32 { let i = floor(p); let f = p - i; return mix(mix(pane_hash(i).x, pane_hash(i + vec2f(1.0, 0.0)).x, f.x), mix(pane_hash(i + vec2f(0.0, 1.0)).x, pane_hash(i + vec2f(1.0, 1.0)).x, f.x), f.y); }
/** The torn edge of what stays in a frame: a low ragged rim, small straight cuts and steps, no long spikes. foot = place on the frame, mm; 1 = as high as it gets. */
fn pane_tear(foot: vec2f, seed: f32) -> f32 {
  let h = max(pane_saw(foot / 120.0 + seed * 50.0) - 0.2, 0.0) * 1.25; let cut = pane_hash(floor(foot / 31.0 + seed * 31.0)).y - 0.5; let fine = pane_saw(foot / 13.0 + 7.0) - 0.5; return max(h * (1.0 + 0.5 * cut) + 0.16 * cut + 0.17 * fine, 0.0);
}
/** Is the glass at this place still in the frame? All falls at once, from the place of the blow to the edges, but for a rim two to seven centimetres wide. The tear cuts through the small pieces as well. */
fn pane_holds(k: PanePiece, q: vec2f, s: PaneNow, at: vec2f, which: u32) -> bool {
  let r = distance(k.middle, at); if (r < 14.0 + 22.0 * k.own.z) { return false; } if (s.out < r / 14000.0 + 0.045 * k.own.w) { return true; }
  let m = mix(q, k.middle, 0.45); let box = PANE_BOX[which / 2u]; let c = m - box.xy; let foot = box.xy + c / max(max(abs(c.x) / box.z, abs(c.y) / box.w), 0.05); let low = dot(PANE_EDGES[5u * (which / 2u)], vec3f(foot, 1.0));
  return pane_inset(m, which) < (9.0 + 12.0 * pane_saw(foot / 41.0 + 3.0) + 38.0 * pane_tear(foot, s.seed)) * mix(1.0, 1.55, smoothstep(120.0, 20.0, low)) + 5.0 * k.own.x;
}

/** The pane at one place, as somebody sees it who looks there. */
struct Crumbs {
  there: bool,      // false = nothing left here: no glass, no drops, no dirt, no lettering
  cracked: bool,    // false = the cracks have not come here yet
  cover: f32,       // how much of the view through the pane is hidden by the broken sides of the cubes
  light: vec3f,     // what these sides give back, 1 = all the light that falls on the pane
  spark: f32,       // the mirror image of the sun in this cube against the mean, seldom and strong
  lean: vec3f,      // how much the face of this cube leans: to be added to the normal
}
/** p = place in car space at rest, to = direction from the eye to it, pixel = width of a pixel there in mm. */
fn pane(p: vec3f, which: u32, s: PaneNow, to: vec3f, pixel: f32) -> Crumbs {
  var o: Crumbs; o.there = true; if (s.broken < 0.0) { return o; }
  let flat = pane_mm(p, which); let at = pane_mm(s.at, which); if (s.out > 0.15 && pane_inset(flat, which) > 110.0) { o.there = false; return o; }
  let q = flat + 2.2 * pane_bend(flat / 8.0 + s.seed * 30.0); let ray = normalize(q - at + 0.01); let k = pane_piece(q, ray, PANE_CUBE, s.seed); let r = distance(k.middle, at); if (r > s.broken * 28000.0) { return o; }
  // the view goes on through the glass and leaves it further on: where another piece lies there, a broken side is in between. None of these sides stands quite upright, so some are to be seen from straight ahead too
  let N = pane_normal(which); let a = select(vec3f(0.0, -1.0, 0.0), vec3f(0.0, -0.494, -0.870), which == 4u); let b = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), which == 4u); let dt = (to - N * dot(to, N)) / 1.52; let way = vec2f(dot(dt, a), dot(dt, b)) * PANE_THICK / sqrt(max(1.0 - dot(dt, dt), 0.2));
  let further = q + way * 0.55 + (k.own.xy - 0.5) * 1.3; let l = pane_piece(further, ray, PANE_CUBE, s.seed); let front = pane_holds(k, q, s, at, which); let back = pane_holds(l, further, s, at, which); o.there = front || back; o.cracked = true;
  // from far away the grain melts into one calm colour: pieces smaller than a pixel would only flicker
  let calm = smoothstep(0.55, 1.6, pixel / PANE_CUBE); let side = distance(k.middle, l.middle) > 0.01; let slope = dot(q - k.middle, k.own.wz - 0.5) / PANE_CUBE; let step = max(pixel, 0.15);
  // the glass itself stays clear; the cracks are hairlines, some of them bright, many hardly to be seen, the broken sides behind them bright or dark, just as the light meets them
  let bright = k.crack * k.crack; let seam = clamp((0.12 + 0.22 * k.crack + 0.5 * step - k.seam) / step, 0.0, 1.0) * min(1.0, (0.5 + 0.6 * k.crack) / step); let turned = fract((k.own.z + l.own.z) * 7.31);
  let crushed = exp(-r * r / 1600.0); let broken = select(0.0, 0.25 + 0.6 * turned, side || !front); let shows = max(broken, seam * (0.35 + 0.65 * bright)); let grain = mix(0.30 + 0.34 * k.own.z + 0.35 * slope, mix(0.35 + 1.45 * turned * turned, 0.8 + 1.1 * bright, select(0.0, 1.0, seam > broken)), shows);
  // along the lower edge the glass catches the light from outside: a thin bright line. Here and there one cube flashes
  let low = dot(PANE_EDGES[5u * (which / 2u)], vec3f(q, 1.0)); let edge = select(0.0, (1.0 - smoothstep(1.5, 3.0 + pixel, low)) * min(1.0, 3.0 / step), dot(to, N) < 0.0); let flash = 1.5 * smoothstep(0.95, 0.99, k.own.w) * smoothstep(-0.1, 0.25, slope) * (1.0 - calm);
  let shine = max(mix(grain, 0.85, calm), 0.08) * (1.0 + 0.7 * crushed) + 1.1 * edge + flash; o.light = PANE_PALE * shine; o.cover = mix(max(mix(0.18 + 0.24 * k.own.w * k.own.w, 0.95, shows), 0.9 * crushed), 0.55, calm);
  let w = k.own.w * k.own.w; o.spark = mix(9.0 * w * w * w * w, 1.0, max(calm, 0.1)); o.lean = (a * (k.own.z - 0.5) + b * (k.own.w - 0.5)) * 0.05 * (1.0 - calm); return o;
}
