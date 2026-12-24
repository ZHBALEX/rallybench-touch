// The wet windscreen in the layer of the car. In front of it: shared code, car_common, the glass shader of src/rain (group 2), the constants PANE_LO and PANE_SIZE.
struct PaneOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) uv: vec2f, @location(2) rel: vec3f, @location(3) slope: vec2f /* of the crazed pane where it hangs or its frame is bent */ }
/** Without the jitter of the anti-aliasing: the drops are smooth already, and the picture behind the glass is finished. */
@vertex fn pane_vertex(@location(0) q: vec4f, @location(3) uv: vec2f) -> PaneOut { var o: PaneOut; o.p = PANE_LO + PANE_SIZE * q.xyz; o.rel = to_world(o.p - C.cam); o.pos = V.viewProjStill * vec4f(o.rel, 1); o.uv = uv; return o; }
/** Alpha 0 = "no part of the car": the anti-aliasing of the cabin lets it through as it is. */
@fragment fn pane_fragment(i: PaneOut) -> @location(0) vec4f {
  let to = i.p - C.cam; let n = ws_n(ws_plane(i.uv)); let mirror = inside_mirror(i.p, reflect(normalize(to), n), .04); var s = 0.0;
  if (C.sun > 0) { s = own_shadow(i.p + n * .012, n, i.pos.xy) * sun_visible(i.rel, vec3f(0), i.pos.xy); }
  return vec4f(glass_shade(i.uv, to, i.pos.xy * V.size.zw, mirror, s), 0);
}

/** Seen from outside: forest and sky in the glass, bent by the drops; the cabin shines through. */
@vertex fn shell_vertex(@location(0) q: vec4f, @location(3) uv: vec2f) -> PaneOut { var o: PaneOut; o.p = PANE_LO + PANE_SIZE * q.xyz; o.rel = to_world(o.p - C.cam); o.pos = V.viewProj * vec4f(o.rel, 1); o.uv = uv; return o; }
@fragment fn shell_fragment(i: PaneOut) -> @location(0) vec4f {
  let v = normalize(C.cam - i.p); let m = ws_plane(i.uv); let N = ws_n(m); let w = glass_water(i.uv); let n = normalize(N - ws_ex(m) * w.slope.x - ws_ey(m) * w.slope.y); if (dot(N, v) < 0) { return vec4f(0, 0, 0, .1); }
  let NoV = max(dot(n, v), .05); let f = fresnel1(.04, NoV) * 1.6; var c = outside_mirror(reflect(-v, n), .015 + .12 * w.mist) * sat(f + .03 * w.mist);
  if (C.sun > 0) { let NoL = dot(n, C.sunDir); if (NoL > 0) { c += C.sunColor * C.sun * NoL * sun_visible(i.rel, vec3f(0), i.pos.xy) * f * ggx(sat(dot(n, normalize(C.sunDir + v))), NoL, NoV, .07); } }
  return vec4f(c, 1 - (1 - sat(f)) * (.90 - .12 * w.mist));
}

// ---------------------------------------------------------------- broken: up to four stars, their cracks as thin sheets inside of the glass (src/rain/cracks.ts makes them), a hard blow sends them through the whole pane. The glass between them stays clear. Then it is out
struct Broken {
  star: array<vec4f, 5>,                                                  // middle on the unrolled pane, mm; seconds since it is there, < 0 = not yet; radius of the crushed glass, mm; the fifth: cracks over the whole pane that start at an older star
  count: f32, crazed: f32, out: f32, seed: f32,                           // seconds since the whole pane is crazed and since it fell out, < 0 = not yet
  at: vec2f, sag: f32, fold: f32,                                         // blow that did it, mm; how far the crazed pane hangs inwards there and the upper edge of the frame is bent, m
  bend: array<vec4f, 91>,                                                 // how far the frame has given way: 13 columns, 7 rows over the unrolled pane, m
}
@group(3) @binding(0) var<uniform> B: Broken;
@group(3) @binding(1) var tiles: texture_2d_array<f32>;                    // 1 mm per texel around every star: which way the piece of glass turns a ray aside (xy)
const TILES = 320.0;
/** The lens is sharp far away and the pane is near: half the width of the blur, as a share of the width of the picture (as GLASS_SOFT for the drops). Never less than a pixel: a thinner line would break up into dots. */
const SOFT = .00055;
fn soft() -> f32 { return max(SOFT * V.size.x, 1.0); }
const LEAN = .026;                                                         // most that a piece turns a ray aside, rad
/** Broken glass has no colour of its own but a trace of green: it mixes the light of all directions, so what it gives back is greyer than the sky. */
fn glassy(c: vec3f) -> vec3f { return mix(vec3f(dot(c, vec3f(.25, .60, .15))), c, .45) * vec3f(.95, 1.0, .97); }
/** Crumbs of glass: the edge of a pane is green, so are they where it is thick. */
const CRUMB_GREEN = vec3f(.82, 1.0, .91);

fn lean_at(m: vec2f) -> vec2f { var o = vec2f(0); for (var k = 0u; k < u32(B.count); k++) { let s = B.star[k]; let q = m - s.xy; if (s.z < 0 || max(abs(q.x), abs(q.y)) > TILES * .5 - 2) { continue; } o += textureSampleLevel(tiles, linearClamp, q / TILES + .5, k, 0.0).xy; } return o; }
/** Where the blow was the glass is crushed to crumbs of 2 to 3 mm: each one shows another part of the light. Close together in the middle, ever fewer towards the edge, which is ragged. Alpha = there is one, colour times alpha. e = light on it, mean of all directions. */
const CRUSHED = 2.5;
fn crushed(m: vec2f, e: vec3f) -> vec4f {
  var most = 0.0; for (var k = 0u; k < u32(B.count); k++) { let s = B.star[k]; let q = m - s.xy; let l = length(q); if (s.z < 0 || l > s.w * 3.6) { continue; } let a = atan2(q.y, q.x) + f32(k) * 2.1; let r = l * (1 + .22 * sin(2 * a + B.seed * 40) + .16 * sin(3 * a + 1.7) + .10 * sin(7 * a)) / s.w; most = max(most, .85 * smoothstep(1.5, .5, r + .9 * (pane_noise(m / 9.0) - .5)) + .22 * smoothstep(2.9, 1.0, r)); }
  if (most <= 0) { return vec4f(0); } let k = pane_piece(m, vec2f(0), CRUSHED, .37); return grit(m, k, most * 1.15 - k.own.w, e * .92);
}
/** One crumb: some let the light through, some mirror it, a few flash. there > 0 = it is there. */
fn grit(m: vec2f, k: PanePiece, there: f32, e: vec3f) -> vec4f {
  let z = fract(k.own.z * 7.3 + k.own.x); let a = smoothstep(-.1, .1, there) * (.38 + .54 * fract(k.own.x * 5.7)); let facet = dot(m - k.middle, k.own.wz - .5) / CRUSHED;
  return vec4f(e * CRUMB_GREEN * (a * mix(.20, max(.20 + .85 * z * z + .9 * smoothstep(.955, 1.0, z) + .5 * facet, .1), smoothstep(.0, .5, k.seam))), a);
}

/** What is there while the pane falls and after that. crumb = sticks to the seal when all the rest has gone. line = share of the pixel that open cracks fill, grain = brightness of this piece, mean 1; lean = how it lies, -1 .. 1. */
struct Rest { there: bool, crumb: bool, line: f32, grain: f32, lean: vec2f }
const NET_CUBE = 5.0;
fn rest(m: vec2f, pixel: f32) -> Rest {
  var o: Rest; o.there = true; if (B.out < 0) { return o; } let f = pane_piece(m, vec2f(0), 42.0, B.seed); let r = distance(f.middle, B.at); o.crumb = B.out > r / 14000.0 + .05 * f.own.w; if (!o.crumb) { return o; }
  // it falls from the blow to the edges; crumbs stick to the seal, in some places whole tongues of them, more at the bottom; where the frame has folded none
  let k = pane_piece(m, vec2f(0), NET_CUBE, B.seed); let t = mix(m, k.middle, .45); let edge = ws_inset(t) - WS_SEAL; let c = t - vec2f(0, 395); let foot = c / max(max(abs(c.x) / 650.0, abs(c.y) / 395.0), .1);
  if ((B.fold > .03 && k.middle.y > 215.0 + 80.0 * k.own.w) || edge > 5.0 * k.own.z - 1.0 + mix(26.0, 46.0, smoothstep(-300.0, -390.0, foot.y)) * pane_tear(foot, B.seed)) { o.there = false; return o; }
  let step = max(pixel, .2); let calm = smoothstep(.55, 1.6, pixel / NET_CUBE); o.line = mix(clamp((.45 + .5 * step - k.seam) / step, 0.0, 1.0) * min(1.0, .9 / step), .3, calm) * (.4 + .6 * k.own.w); o.grain = .4 + 1.2 * k.own.z; o.lean = k.own.xy - .5; return o;
}
/** The pane goes with its frame. The crazed one is held by its film alone: it hangs into the cabin where the blow was. */
fn sunk(m: vec2f) -> vec3f {
  let g = clamp((m - BEND_LO) / BEND_STEP, vec2f(0), vec2f(11.999, 5.999)); let c = vec2u(g); let f = g - floor(g); let k = c.y * 13u + c.x; let bend = mix(mix(B.bend[k].xyz, B.bend[k + 1u].xyz, f.x), mix(B.bend[k + 13u].xyz, B.bend[k + 14u].xyz, f.x), f.y);
  let d = m - B.at; return bend + ws_n(m) * (-B.sag * exp(-dot(d, d) / 58000.0) * smoothstep(0.0, 110.0, ws_inset(m)));
}
fn sunk_vertex(q: vec4f, uv: vec2f) -> PaneOut {
  var o: PaneOut; let m = ws_plane(uv); let N = ws_n(m); let x = vec2f(15, 0); o.p = PANE_LO + PANE_SIZE * q.xyz + sunk(m); o.rel = to_world(o.p - C.cam); o.uv = uv; o.slope = vec2f(dot(sunk(m + x) - sunk(m - x), N), dot(sunk(m + x.yx) - sunk(m - x.yx), N)) / .030; return o;
}
fn sunk_normal(m: vec2f, slope: vec2f) -> vec3f { return normalize(ws_n(m) - ws_ex(m) * slope.x - ws_ey(m) * slope.y); }
@vertex fn pane_broken_vertex(@location(0) q: vec4f, @location(3) uv: vec2f) -> PaneOut { var o = sunk_vertex(q, uv); o.pos = V.viewProjStill * vec4f(o.rel, 1); return o; }
@vertex fn shell_broken_vertex(@location(0) q: vec4f, @location(3) uv: vec2f) -> PaneOut { var o = sunk_vertex(q, uv); o.pos = V.viewProj * vec4f(o.rel, 1); return o; }

/** Once the pane has fallen out only this strip along the frame can still hold glass, mm. */
const RIM = 90.0;
/** Crumbs in the frame, seen from the seat; e = light on them. */
fn crumb(i: PaneOut, m: vec2f, d: vec3f, e: vec3f, g: Rest) -> vec3f { return mix(gw_look(i.p, normalize(d + (ws_ex(m) * g.lean.x + ws_ey(m) * g.lean.y) * .16), .05) * GLASS_TINT, e * CRUMB_GREEN * mix(.30 * g.grain, .62, g.line), mix(.25 + .35 * g.grain, .9, g.line)); }
/** What is left when the pane is out; plain = the picture without glass. */
fn rim(i: PaneOut, m: vec2f, mx: vec2f, my: vec2f, d: vec3f, n: vec3f, plain: vec3f) -> vec3f {
  if (ws_inset(m) > RIM) { return plain; } var e = glassy(gw_env(n, 6.0)); if (C.sun > 0) { e += C.sunColor * C.sun * (.25 * sun_visible(i.rel, vec3f(0), i.pos.xy)); } var sum = vec3f(0);
  for (var k = 0u; k < 6u; k++) { let r = .8 * sqrt((f32(k) + .5) / 6.0); let a = f32(k) * 2.39996; let g = rest(m + mx * (r * cos(a)) + my * (r * sin(a)), .3 * (length(mx) + length(my))); if (g.there) { sum += crumb(i, m, d, e, g); } else { sum += plain; } } return sum / 6.0;
}
@fragment fn pane_broken(i: PaneOut) -> @location(0) vec4f {
  let to = i.p - C.cam; let d = normalize(to); let m = ws_plane(i.uv); let mx = dpdx(m); let my = dpdy(m); let pixel = .5 * (length(mx) + length(my)); let n = sunk_normal(m, i.slope); let plain = textureLoad(world, vec2i(i.pos.xy), 0).rgb; if (B.out > .5) { return vec4f(rim(i, m, mx, my, d, n, plain), 0); }
  let mirror = inside_mirror(i.p, reflect(d, n), .04); var s = 0.0; if (C.sun > 0) { s = own_shadow(i.p + n * .012, n, i.pos.xy) * sun_visible(i.rel, vec3f(0), i.pos.xy); }
  let lean = lean_at(m); let g = rest(m, pixel); let aside = (ws_ex(m) * lean.x + ws_ey(m) * lean.y) * LEAN; let shift = vec2f(dot(aside, GU.right) / GU.tanX, -dot(aside, GU.up) / GU.tanY) * .5 / max(dot(d, GU.forward), .2);
  var c = glass_shade(i.uv, to, i.pos.xy * V.size.zw + shift, mirror, s); let e = glassy(gw_env(n, 6.0)) + C.sunColor * C.sun * s * .22; if (g.crumb) { return vec4f(select(plain, crumb(i, m, d, e, g), g.there), 0); }
  var p = vec4f(0); for (var k = 0u; k < 4u; k++) { p += crushed(m + mx * (f32(k & 1u) - .5) * .5 + my * (f32(k >> 1u) - .5) * .5, e); } p *= .25; return vec4f(c * (1 - p.a) + p.rgb, 0);
}
@fragment fn shell_broken(i: PaneOut) -> @location(0) vec4f {
  let v = normalize(C.cam - i.p); let m = ws_plane(i.uv); let pixel = .5 * (length(dpdx(m)) + length(dpdy(m))); let N = sunk_normal(m, i.slope); if (B.out > .5 && ws_inset(m) > RIM) { discard; } let g = rest(m, pixel); if (!g.there) { discard; }
  if (dot(N, v) < 0) { return vec4f(0, 0, 0, .1); } let w = glass_water(i.uv); let lean = lean_at(m) * .06 + g.lean * .05; let n = normalize(N - ws_ex(m) * (w.slope.x + lean.x) - ws_ey(m) * (w.slope.y + lean.y));
  let NoV = max(dot(n, v), .05); let f = fresnel1(.04, NoV) * 1.6; var c = outside_mirror(reflect(-v, n), select(.05, .3, B.crazed >= 0) + .12 * w.mist) * sat(f + .03 * w.mist); var sun = 0.0; let NoL = dot(n, C.sunDir); if (C.sun > 0 && NoL > 0) { sun = NoL * sun_visible(i.rel, vec3f(0), i.pos.xy) * C.sun; c += C.sunColor * sun * f * ggx(sat(dot(n, normalize(C.sunDir + v))), NoL, NoV, .07); }
  let e = glassy(outside_mirror(N, 1.0)) + C.sunColor * sun * .3; var a = 1 - (1 - sat(f)) * (.90 - .12 * w.mist); if (g.crumb) { return vec4f(e * CRUMB_GREEN * mix(.32 * g.grain, .70, g.line), .8); }
  let p = crushed(m, e * .9); return vec4f(c * (1 - p.a) + p.rgb, 1 - (1 - a) * (1 - p.a));
}

struct PieceIn { @location(0) ends: vec4f, @location(1) a: vec4f /* way of the crack up to here, gap here and there, bend here */, @location(2) b: vec4f /* bend there, depth of the sheet, seed, star */ }
struct PieceOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) m: vec2f, @location(2) at: vec3f /* across the crack, way of the crack, gap: mm */, @location(3) rel: vec3f, @location(4) @interpolate(flat) own: vec4f /* across in the plane, width of the sheet as the eye sees it, seed */, @location(5) @interpolate(flat) star: u32 /* 8 more: a rope of crumbs, gap = half its width */ }
/** Every piece is a strip of the pane, wide enough for the sheet as the eye sees it: it stands about upright in the pane, so it looks the wider the more the crack lies across the view. */
fn piece(v: u32, q: PieceIn) -> PieceOut {
  var o: PieceOut; let start = q.ends.xy; let way = q.ends.zw - start; let l = max(length(way), 1e-3); let t = way / l; let s = vec2f(-t.y, t.x); let mid = start + way * .5; let N = ws_n(mid); let to = ws_pos(mid) + sunk(mid) - C.cam; let far = length(to); let d = to / far; let c = dot(d, N);
  let dt = (d - N * c) / 1.52; let k = vec2f(dot(dt, ws_ex(mid)), dot(dt, ws_ey(mid))) / (sqrt(max(1 - dot(dt, dt), .1)) * select(-1.0, 1.0, c > 0)); let rope = q.b.y < 0; let wide = select((dot(s, k) + (q.b.z - .5) * .5) * q.b.y * select(.5, 1.0, c > 0), 0.0, rope); let pixel = 2000 * V.tanX * far / V.size.x / max(abs(c), .25); let more = max(q.a.y, q.a.z) * 1.3 + 1.1 * soft() * pixel;
  let end = (v & 1u) == 1u; let x = select(min(wide, 0.0) - more, max(wide, 0.0) + more, (v >> 1u) == 1u); let y = select(clamp(x * q.a.w, -l * .5, l * .5), l + clamp(-x * q.b.x, -l * .5, l * .5), end); o.star = u32(q.b.w); if (B.star[o.star].z < 0 || (B.out >= 0 && B.out > distance(mid, B.at) / 14000.0)) { o.pos = vec4f(0, 0, -1, 1); return o; }
  o.m = start + t * y + s * x; o.p = ws_pos(o.m) + sunk(o.m); o.rel = to_world(o.p - C.cam); o.at = vec3f(x, q.a.x + y, mix(q.a.y, q.a.z, sat(y / l))); o.own = vec4f(s, wide, q.b.z); if (rope) { o.star += 8u; } return o;
}
/** The crumbs of a rope at this pixel; from far away they melt into one tone. */
fn rope(i: PieceOut, e: vec3f, mx: vec2f, my: vec2f, ax: f32, ay: f32) -> vec4f {
  let calm = smoothstep(.7, 1.8, .5 * (length(mx) + length(my)) / CRUSHED); var sum = vec4f(0);
  for (var j = 0u; j < 4u; j++) { let u = (f32(j & 1u) - .5) * .5; let v = (f32(j >> 1u) - .5) * .5; let m = i.m + mx * u + my * v; let x = abs(i.at.x + ax * u + ay * v) / max(i.at.z, .2) + .9 * (pane_noise(m / 5.0) - .5); let k = pane_piece(m, vec2f(0), CRUSHED, .37); let on = 1.05 - .75 * x * x; sum += mix(grit(m, k, on - k.own.w, e * .66), vec4f(e * CRUMB_GREEN * .19, .62) * clamp(on, 0.0, 1.0), calm); } return sum * .25;
}
@vertex fn crack_vertex(@builtin(vertex_index) v: u32, q: PieceIn) -> PieceOut { var o = piece(v, q); if (o.pos.z == 0) { o.pos = V.viewProjStill * vec4f(o.rel, 1); } return o; }
@vertex fn crack_shell_vertex(@builtin(vertex_index) v: u32, q: PieceIn) -> PieceOut { var o = piece(v, q); if (o.pos.z == 0) { o.pos = V.viewProj * vec4f(o.rel, 1); } return o; }

/** What lies in the strip: x = share of the pixel in which the faces of the sheet mirror, y = share of the dark gap beside it, z = close to the middle everything is powder. */
struct Sheet { mirror: f32, dark: f32, powder: f32, wall: vec3f }
fn sheet(i: PieceOut, N: vec3f, pixel: f32) -> Sheet {
  var o: Sheet; let foot = pixel * soft(); let core = B.star[i.star].w; let gap = i.at.z; let run = i.at.y; let seed = i.own.w * 173.0;
  // long waves only: a crack is bright for a hand's breadth and then dull, it is no dotted line
  let slow = gw_noise(vec2f(run / 95.0, seed)); let mid = gw_noise(vec2f(run / 38.0 + 40.0, seed)); let fast = gw_noise(vec2f(run / 7.0 + 90.0, seed));
  let wide = i.own.z * (.55 + .7 * mid); let lo = min(wide, 0.0) - gap * .3; let hi = max(wide, 0.0) + gap * .3; let x = i.at.x; let share = smoothstep(-foot, foot, hi - x) - smoothstep(-foot, foot, lo - x); let beside = smoothstep(-foot, foot, hi + gap - x) - smoothstep(-foot, foot, hi - x);
  o.mirror = min(share * 1.5, 1.0) * (.26 + .74 * smoothstep(.28, .72, slow)); o.dark = beside * .8; o.powder = exp(-run / (core * 1.6)) * (.4 + .6 * fast);
  // the faces of a crack are not flat: they lean and twist along the way, so the same crack is bright here and dark there
  let S = ws_ex(i.m) * i.own.x + ws_ey(i.m) * i.own.y; let T = cross(N, S); o.wall = normalize(S + N * ((slow - .5) * .8 + (mid - .5) * .25 + (i.own.w - .5) * .6) + T * ((mid - .5) * .3 + (slow - .5) * .4)); return o;
}
@fragment fn crack_fragment(i: PieceOut) -> @location(0) vec4f {
  let N = ws_n(i.m); let mx = dpdx(i.m); let my = dpdy(i.m); let ax = dpdx(i.at.x); let ay = dpdy(i.at.x); if (i.star > 7u) { var e = glassy(gw_env(N, 6.0)); if (C.sun > 0) { e += C.sunColor * (C.sun * .22 * own_shadow(i.p + N * .012, N, i.pos.xy) * sun_visible(i.rel, vec3f(0), i.pos.xy)); } return rope(i, e, mx, my, ax, ay); }
  let q = sheet(i, N, length(vec2f(ax, ay))); if (q.mirror + q.dark < .004) { discard; } let d = normalize(i.p - C.cam); let c = max(dot(d, N), .05); let dt = (d - N * c) / 1.52; let inside = dt + N * sqrt(1 - dot(dt, dt)); let r = reflect(inside, q.wall); let e = gw_env(N, 6.0); let out = dot(r, N); let t = (r - N * out) * 1.52; let s2 = dot(t, t);
  var light = e * .42; var s = 0.0; if (C.sun > 0) { s = own_shadow(i.p + N * .012, N, i.pos.xy) * sun_visible(i.rel, vec3f(0), i.pos.xy) * C.sun; }
  if (out > 0 && s2 < 1) { let dir = t + N * sqrt(1 - s2); light = mix(light, gw_look(i.p, dir, .3), .8 * smoothstep(1.0, .55, s2)); if (s > 0) { light += C.sunColor * (s * .35 * exp(-(1 - dot(dir, C.sunDir)) * 40.0)); } }
  light = glassy(mix(light, e + C.sunColor * (s * .25), q.powder)); let refl = min((.045 + .96 * pow(1 - c, 5.0)) * 1.25, 1.0); return vec4f(light * GLASS_TINT * ((1 - refl) * q.mirror) + e * CRUMB_GREEN * (.07 * q.dark), min(q.mirror + q.dark, 1.0));
}
@fragment fn crack_shell_fragment(i: PieceOut) -> @location(0) vec4f {
  let N = ws_n(i.m); let mx = dpdx(i.m); let my = dpdy(i.m); let ax = dpdx(i.at.x); let ay = dpdy(i.at.x); let foot = length(vec2f(ax, ay)); if (i.star > 7u) { if (dot(i.p - C.cam, N) > 0) { discard; } return rope(i, glassy(outside_mirror(N, 1.0)) + C.sunColor * (C.sun * .25 * sun_visible(i.rel, vec3f(0), i.pos.xy)), mx, my, ax, ay); }
  let q = sheet(i, N, foot); if (q.mirror + q.dark < .004) { discard; } let d = normalize(i.p - C.cam); let c = dot(d, N); if (c > -.02) { discard; } let dt = (d - N * c) / 1.52; let inside = dt - N * sqrt(1 - dot(dt, dt)); let r = reflect(inside, q.wall); let e = outside_mirror(N, 1.0); let out = dot(r, N); let t = (r - N * out) * 1.52; let s2 = dot(t, t);
  var light = e * .7; var s = 0.0; if (C.sun > 0) { s = sun_visible(i.rel, vec3f(0), i.pos.xy) * C.sun; } if (out > 0 && s2 < 1) { let dir = t + N * sqrt(1 - s2); light = mix(light, outside_mirror(dir, .1) * 1.2, .6); if (s > 0) { light += C.sunColor * (s * .35 * exp(-(1 - dot(dir, C.sunDir)) * 40.0)); } }
  // from some metres away a crack is much thinner than a pixel, but it shines: there it stays a thin white line. Seen along the pane it gets no brighter, only closer to the next one
  let away = foot * clamp(-1.25 * c, .15, 1.0);   light = mix(glassy(light), glassy(e) + C.sunColor * (s * .25), max(q.powder, .8 * smoothstep(1.5, 5.0, away))) * mix(.6, 1.0, clamp(-1.6 * c, 0.0, 1.0)); let share = 1 - exp(-q.mirror * (.9 + 1.9 * away)); return vec4f(light * share, min(share + q.dark * .3, 1.0));
}

// ---------------------------------------------------------------- crumbs of the pane on top of the dashboard and in the gutter in front of the glass: each falls once, in the time that it takes, and stays there. Twelve of them hang together now and then.
// The first EARLY ones are splinters that every blow throws off the inner face, also when the pane stays where it is
struct CrumbOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) rel: vec3f, @location(2) @interpolate(flat) n: vec3f, @location(3) @interpolate(flat) own: vec2f }
/** Height of the dashboard under the windscreen and of the sheet between glass and bonnet, m (measured on the meshes). */
const GUTTER = .860;
const EARLY = 200u;
fn dash(x: f32, y: f32) -> f32 { let e = y - .565; return .8735 - select(.36, 1.1, e < 0) * e * e - .008 * x * x; }
fn crumb_at(v: u32, i: u32) -> CrumbOut {
  var o: CrumbOut; let early = i < EARLY; let group = pane_hash(vec2f(f32(i / 12u) + B.seed * 61.0, 3.7)); let h = pane_hash(vec2f(f32(i) + B.seed * 61.0, 9.1)); let q = pane_hash(vec2f(f32(i), 21.3)); let clump = group.w < .12 && !early; let front = group.w > .78 && !early; let turn = 6.2832 * select(h.w, group.z, clump); let half = select(vec3f(.8 + 2.4 * h.z * h.z, .7 + 1.8 * h.w * h.w, .6 + 1.0 * q.w), vec3f(.6 + 1.7 * h.z * h.z, .5 + 1.2 * h.w * h.w, .5 + .5 * q.w), early) * .001; let cs = vec2f(cos(turn), sin(turn));
  let own = vec2f(-.6 + 1.2 * h.x, .47 + .275 * h.y); let j = f32(i % 12u); let grid = vec2f(j % 4.0 - 1.5 + .5 * (floor(j / 4.0) % 2.0), floor(j / 4.0) - 1.0) * .0048;
  // the place of the pane above it, the time until it lies, a last small hop
  var at = select(own, vec2f(-.56 + 1.12 * group.x, .49 + .24 * group.y) + vec2f(grid.x * cs.x - grid.y * cs.y, grid.x * cs.y + grid.y * cs.x), clump); var high = .868 + (.79 - at.y) * .99; var floor_at = dash(at.x, at.y); if (front) { at.y = .807 + .036 * h.y; high = .93; floor_at = GUTTER; } let m = vec2f(at.x, .79 - at.y) * vec2f(1000.0, 1390.0); var low = floor_at + half.z; let deep = max(high - low, 0.0); var T = sqrt(2 * deep / 9.81); var t = B.out - distance(m, B.at) / 14000.0 - .1 * select(h.z, group.y, clump);
  if (early) {
    // half of them where the pane broke, the rest under the other stars; a light blow throws only a few
    let k = i % 4; var S = B.star[k]; if (i < EARLY / 2) { S = vec4f(B.at, B.crazed, 40); } let a = 6.2832 * h.x; let start = ws_pos(S.xy + vec2f(cos(a), sin(a)) * (S.w * 1.6 * sqrt(h.y))); let far = q.z * q.z; T = sqrt(2 * max(start.z - .872, .01) / 9.81); at = vec2f(clamp(start.x + (.5 - h.w) * (.10 + .5 * far), -.62, .62), clamp(start.y - T * (.15 + 1.3 * far), .44 + .05 * h.z, .75)); high = start.z; low = dash(at.x, at.y) + half.z; t = S.z - .02 * h.z; if (S.z < 0 || h.w * 26 > S.w) { t = -1; }
    let go = sat(t / T); at = mix(start.xy, at, go);
  }
  if (t < 0 || (front && dot(C.cam - vec3f(0, .79, .868), vec3f(0, .70, .71)) < 0)) { o.pos = vec4f(0, 0, -1, 1); return o; }
  let hop = sat((t - T) / .11); let a = max(1 - t / max(T, .01), 0.0) * (6 + 9 * q.x); let mid = vec3f(at, max(high - 4.905 * t * t, low) + .03 * q.y * hop * (1 - hop));
  let side = v / 6u; let c = v % 6u; let e = vec2f(select(-1.0, 1.0, c == 1u || c == 2u || c == 4u), select(-1.0, 1.0, c == 2u || c == 4u || c == 5u)); let sign = select(-1.0, 1.0, (side & 1u) == 1u); var l = vec3f(e, sign); var n = vec3f(0, 0, sign); if (side / 2u == 1u) { l = vec3f(sign, e); n = vec3f(sign, 0, 0); } else if (side / 2u == 2u) { l = vec3f(e.y, sign, e.x); n = vec3f(0, sign, 0); }
  let odd = pane_hash(vec2f(l.x + 2 * l.y + 4 * l.z + 11, f32(i))); let tip = vec2f(cos(a), sin(a)); var b = l * half * (.55 + .75 * odd.xyz);      // no two corners alike: splinters, no boxes
  b = vec3f(b.x, b.y * tip.x - b.z * tip.y, b.y * tip.y + b.z * tip.x); n = vec3f(n.x, n.y * tip.x - n.z * tip.y, n.y * tip.y + n.z * tip.x);
  o.p = mid + vec3f(b.x * cs.x - b.y * cs.y, b.x * cs.y + b.y * cs.x, b.z); o.n = vec3f(n.x * cs.x - n.y * cs.y, n.x * cs.y + n.y * cs.x, n.z); o.rel = to_world(o.p - C.cam); o.own = vec2f(q.z, fract(q.w * 7.0 + f32(side) * .37)); return o;
}
@vertex fn crumb_vertex(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> CrumbOut { var o = crumb_at(v, i); if (o.pos.z == 0) { o.pos = V.viewProj * vec4f(o.rel, 1); } return o; }
fn crumb_light(i: CrumbOut) -> vec3f {
  let v = normalize(C.cam - i.p); let sky = outside_mirror(vec3f(0, .62, .78), 1.0); let up = .35 + .65 * sat(dot(i.n, vec3f(0, .62, .78))); var c = sky * CRUMB_GREEN * (.10 + .75 * i.own.y * i.own.y * i.own.y) * up; c += outside_mirror(reflect(-v, i.n), .1) * fresnel1(.05, max(dot(i.n, v), .05)) * .8;
  if (C.sun > 0) { let L = sat(dot(i.n, C.sunDir)) + .25; c += C.sunColor * (C.sun * own_shadow(i.p + i.n * .004, i.n, i.pos.xy) * sun_visible(i.rel, vec3f(0), i.pos.xy) * L * .12 * (.4 + 3.0 * i.own.y * i.own.y * i.own.y)); } return c;
}
struct CrumbPixel { @location(0) color: vec4f, @location(1) moved: vec2f }
@fragment fn crumb_fragment(i: CrumbOut) -> CrumbPixel { let a = V.viewProjStill * vec4f(i.rel, 1); let b = C.prevClip * vec4f(i.p, 1); return CrumbPixel(vec4f(crumb_light(i), 1), select(vec2f(0), vec2f(a.x / a.w - b.x / b.w, b.y / b.w - a.y / a.w) * .5, b.w > 0)); }
@fragment fn crumb_shell_fragment(i: CrumbOut) -> @location(0) vec4f { return vec4f(crumb_light(i), 1); }
