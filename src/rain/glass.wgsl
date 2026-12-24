// The wet windscreen: what the eye sees through glass and water. Needs the functions of surface.ts in front; import GLASS_WGSL from src/rain/glass.ts, it contains both.
// All directions in car space. The path of the ray is exact: Snell at the inner face, Snell or total reflection at the surface of the water. So every drop turns the forest upside down by itself.

struct GlassU {
  right: vec3f, tanX: f32,                 // camera: unit vectors in car space, half extents of the picture at distance 1
  up: vec3f, tanY: f32,
  forward: vec3f, exposure: f32,
  envX: vec3f, time: f32,                  // axes of the car in the space of the surroundings cube
  envY: vec3f, haze: f32,
  envZ: vec3f, sunGain: f32,
  sunDir: vec3f, scratches: f32,           // towards the sun
  sunColor: vec3f, film: f32,              // irradiance on a plate that faces the sun
  turns: vec4f,                            // times of the last turning points of the wiper, newest first
  size: vec4f,                             // width and height of the world picture, levels of the blurred one, texels per mm of the water texture
  side: vec4f,                             // other windows: way of the running drops in mm, share of the glass that carries drops, speed of the car, distance of the near plane
  pos: vec4f,                              // camera
}
@group(2) @binding(0) var<uniform> GU: GlassU;
@group(2) @binding(1) var glassSmp: sampler;
@group(2) @binding(2) var waterTex: texture_2d<f32>;              // slope of the water along X and Y, curvature (1/mm), height (mm), blurred levels
@group(2) @binding(3) var waterField: texture_2d<f32>;            // exposure at the last cleaning, time of the last wipe
@group(2) @binding(4) var glassGrime: texture_2d<f32>;            // R smears, G scratches of the wiper, B noise
@group(2) @binding(5) var world: texture_2d<f32>;                 // finished picture behind the pane, linear, alpha = 1 where the world was drawn
@group(2) @binding(6) var worldBlur: texture_2d<f32>;             // the same from half size on, premultiplied with alpha, blurred levels
@group(2) @binding(7) var env: texture_cube<f32>;                 // surroundings of the car; level = 6 * roughness of a GGX mirror that shows them
@group(2) @binding(8) var dropLight: texture_2d<f32>;             // light through the water (drops.wgsl), in the picture; alpha = share of water
@group(2) @binding(9) var dropSun: texture_2d<f32>;               // sunlight in the drops

struct GlassWater { slope: vec2f, thickness: f32, coverage: f32, mist: f32 }

const GLASS_TINT = vec3f(.86, .915, .875);
const GLASS_N = 1.333;
const GLASS_EDGE = vec2f(1.15, 1.7);                             // from here to there the picture behind the pane gives way to the surroundings, 1 = border of the picture
const GLASS_SOFT = 0.00028;                                      // blur of the drops: offset of its four samples / width of the picture, 0.54 pixels of 1920

fn gw_uv(m: vec2f) -> vec2f { let q = (m - WS_X0) / WS_SIZE; return vec2f(q.x, 1.0 - q.y); }

/** Water at a place of the pane, uv = texture coordinates of WS_GLASS. slope: gradient of the height along X and Y of the unrolled glass; thickness in mm. */
fn glass_water(uv: vec2f) -> GlassWater {
  let m = ws_plane(uv); let t = textureSampleLevel(waterTex, glassSmp, gw_uv(m), 0.0); var o: GlassWater; o.slope = t.xy; o.thickness = t.w; o.coverage = smoothstep(0.004, 0.02, t.w);
  let f = textureLoad(waterField, vec2i(gw_uv(m) * vec2f(textureDimensions(waterField))), 0); o.mist = 1.0 - exp(-max(GU.exposure - f.r, 0.0) / 9.0); return o;
}

/** Surroundings in the direction d, mean over a beam of this angle (radians). */
fn gw_env(d: vec3f, angle: f32) -> vec3f { return textureSampleLevel(env, glassSmp, GU.envX * d.x + GU.envY * d.y + GU.envZ * d.z, min(2.32 * sqrt(angle), 6.0)).rgb; }

/** What a ray from the point p of the pane sees in the direction d; angle = width of the beam in radians. The picture behind the pane where it shows that place, else the surroundings.
    Bonnet and road are near: their place in the picture is that of the point the ray hits, not that of its direction. */
fn gw_look(p: vec3f, d: vec3f, angle: f32) -> vec3f {
  var v = d; var most = GU.size.z - 1.0; if (d.z < -0.02) {
    let t = (0.983 - 0.1465 * p.y - p.z) / min(d.z + 0.1465 * d.y, -0.01); var h = p + d * t;
    if (h.y > 1.93 || d.z + 0.1465 * d.y > -0.01 || abs(h.x) > 0.80) { h = p - d * (p.z / d.z); } else { h.y = max(h.y, 1.12); h.z = 0.983 - 0.1465 * h.y; most = 2.0; }      // from the seat only the front part of the bonnet is in the picture
    v = h - GU.pos.xyz;
  }
  let z = dot(v, GU.forward); let q = vec2f(dot(v, GU.right) / GU.tanX, -dot(v, GU.up) / GU.tanY) / max(z, 0.05); let e = gw_env(d, angle); let far = max(abs(q.x), abs(q.y)); if (z < 0.05 || far > GLASS_EDGE.y) { return e; }
  // a little outside of the picture its mirror image is a better guess than the coarse surroundings: the wood goes on
  let u = select(q, sign(q) * (2.0 - abs(q)), abs(q) > vec2f(1.0)); let lod = clamp(log2(angle * GU.size.x * 0.25 / GU.tanX), 0.0, most); var c = textureSampleLevel(worldBlur, glassSmp, u * 0.5 + 0.5, lod);
  if (c.a < 0.99) { let w = textureSampleLevel(worldBlur, glassSmp, u * 0.5 + 0.5, 6.0); c += vec4f(w.rgb / max(w.a, 0.02), 1.0) * ((1.0 - c.a) * smoothstep(0.02, 0.10, w.a)); }      // hidden by the roof: what the open part of the picture shows next to it
  let k = 1.0 - smoothstep(GLASS_EDGE.x, GLASS_EDGE.y, far); return c.rgb * k + e * (1.0 - c.a * k);
}

/** Light of the sun that a drop throws into the eye, as a share of the sun's colour: the beam of this sample is angle wide, so the energy of the sun is spread over it. Limited to about the brightness of the sky:
    the bare physics gives single pixels a thousand times brighter than their surroundings, which look like confetti and which the lens turns into coloured fringes; the film clamps and smooths them too. */
fn gw_sun(d: vec3f, angle: f32) -> f32 { let s = max(angle * 0.5, 0.008); let x = 2.0 * (1.0 - dot(d, GU.sunDir)) / (s * s); if (x > 24.0) { return 0.0; } let k = GU.sunGain * exp(-0.5 * x) / (6.2832 * s * s); return k / (1.0 + max(GU.sunColor.r, max(GU.sunColor.g, GU.sunColor.b)) * k * 4.0); }

/** One ray through a wet spot. s = slope of the water, bend = change of the slope inside of this sample. rgb = light, a = sun as in gw_sun(). What the inner side of the water mirrors is the dark cabin: a small share of the light outside. */
fn gw_ray(p: vec3f, d1: vec3f, N: vec3f, ex: vec3f, ey: vec3f, s: vec2f, bend: f32) -> vec4f {
  let cabin = vec4f(gw_env(vec3f(0.0, 0.5, 0.866), 9.0) * 0.05, 0.0); let n = normalize(N - ex * s.x - ey * s.y); let ci = dot(d1, n); let k = 1.0 - GLASS_N * GLASS_N * (1.0 - ci * ci); if (k <= 0.0 || ci <= 0.0) { return cabin; }
  let ct = sqrt(k); let d = GLASS_N * d1 + (ct - GLASS_N * ci) * n; let a = (GLASS_N * ci - ct) / (GLASS_N * ci + ct); let b = (ci - GLASS_N * ct) / (ci + GLASS_N * ct); let F = 0.5 * (a * a + b * b);
  let angle = bend * min(GLASS_N * ci / ct - 1.0, 4.0) + 0.001; return vec4f(gw_look(p, d, angle), gw_sun(d, angle)) * min((1.0 - F) * 1.045, 1.0) + cabin * F;
}

/** Colour of the pane from inside.
    uv      texture coordinates of WS_GLASS (derivatives are taken: call it outside of branches)
    dir     from the camera to this point, car space, metres
    screen  place in the picture 0 ... 1, origin at the top left
    mirror  what the inner face reflects: radiance of the cabin in the mirror direction
    sun     0 ... 1, how much of the sun reaches this point of the glass */
fn glass_shade(uv: vec2f, dir: vec3f, screen: vec2f, mirror: vec3f, sun: f32) -> vec3f {
  let m = ws_plane(uv); let dx = dpdx(m); let dy = dpdy(m); let d = normalize(dir); let N = ws_n(m); let c = max(dot(d, N), 0.05); let t = gw_uv(m);
  var dry = textureSampleLevel(world, glassSmp, screen, 0.0).rgb; let refl = min((0.045 + 0.96 * pow(1.0 - c, 5.0)) * 1.25, 1.0);
  // smears, scratches and the film behind the blade throw a small share of the light off its way: only seen next to something bright
  let grime = textureSampleLevel(glassGrime, glassSmp, t, 0.0); let f = textureLoad(waterField, vec2i(t * vec2f(textureDimensions(waterField))), 0); let age = GU.time - f.g; var film = 0.0;
  if (age < 1.0) { let b = ws_sweep(m); let r = length(b); let which = f32(age > GU.time - GU.turns.x) * 7.0 + floor(GU.turns.y * 3.0) * 0.37; film = gw_streaks(r, atan2(b.x, b.y), which) * exp(-age / (0.11 + 0.22 * grime.b)) * GU.film; }
  let off = grime.r * GU.haze + grime.g * GU.scratches + film * 0.030; let p = GU.pos.xyz + dir; let glow = gw_look(p, d, 0.30); dry += (glow - dry) * off; if (sun > 0.0) { dry += GU.sunColor * (sun * GU.sunGain * off * 0.6 * pow(max(dot(d, GU.sunDir), 0.0), 24.0)); }
  if (film > 0.02) { let k = film * 0.012; dry = mix(dry, gw_look(p, normalize(d + (ws_ex(m) - d * dot(ws_ex(m), d)) * k * (grime.b - 0.5) * 2.0), 0.004), min(film, 1.0) * 0.5); }
  var sum = dry;
  if (textureSampleLevel(waterTex, glassSmp, t, 3.0).w > 0.00001) {
    // the lens is sharp far away, the pane is near: every drop is softened over a small disc, its size belongs to the picture, not to the pixels
    let o = max(GU.size.x * GLASS_SOFT, 0.35) / GU.size.xy; let a = screen - o; let b = screen + o; let l = (textureSampleLevel(dropLight, glassSmp, a, 0.0) + textureSampleLevel(dropLight, glassSmp, b, 0.0) + textureSampleLevel(dropLight, glassSmp, vec2f(a.x, b.y), 0.0) + textureSampleLevel(dropLight, glassSmp, vec2f(b.x, a.y), 0.0)) * 0.25;
    sum = dry * (1.0 - l.a) + l.rgb;
    if (sun > 0.0) { sum += GU.sunColor * (sun * 0.25 * (textureSampleLevel(dropSun, glassSmp, a, 0.0).r + textureSampleLevel(dropSun, glassSmp, b, 0.0).r + textureSampleLevel(dropSun, glassSmp, vec2f(a.x, b.y), 0.0).r + textureSampleLevel(dropSun, glassSmp, vec2f(b.x, a.y), 0.0).r)); }
  }
  return sum * GLASS_TINT * (1.0 - refl) + mirror * refl;
}

fn gw_hash(p: vec2f) -> f32 { let q = fract(p * vec2f(.1031, .1030)); let r = q + dot(q, q.yx + 33.33); return fract((r.x + r.y) * r.x); }
fn gw_noise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(gw_hash(i), gw_hash(i + vec2f(1, 0)), u.x), mix(gw_hash(i + vec2f(0, 1)), gw_hash(i + vec2f(1, 1)), u.x), u.y); }
/** Water film that the rubber leaves: fine lines along the way of the blade, 0 ... about 1. */
fn gw_streaks(r: f32, a: f32, stroke: f32) -> f32 { let s = stroke * 17.3; let l = gw_noise(vec2f(r * 0.9 + s, a * 3.0 + s)); let b = gw_noise(vec2f(r * 0.045 - s, a * 2.0)); let q = gw_noise(vec2f(r * 0.22 + s, a * 5.0 - s)); return 0.22 + 0.45 * b * b + 1.1 * pow(l, 5.0) * (0.3 + q) + 0.9 * pow(q, 6.0); }

// ---------------------------------------------------------------- side windows: beads and drops that the wind drives backwards, a pattern without a simulation
fn gw_hash4(p: vec2f) -> vec4f { var q = fract(vec4f(p.xyxy) * vec4f(.1031, .1030, .0973, .1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
/** Round drop: r = place seen from its middle, a = radius, h0 = height, all in mm. Slope, curvature, height. */
fn gw_cap(r: vec2f, a: f32, h0: f32) -> vec4f { let t = 1.0 - dot(r, r) / (a * a); if (t <= 0.0) { return vec4f(0.0); } let u = sqrt(t); return vec4f(r * (-3.0 * h0 * u / (a * a)), 3.0 * h0 * u / (a * a), h0 * t * u); }
/** Water on a side window. q = mm on the pane, x backwards, y upwards. Drops run in strips that lean a little; in every strip one follows the other. */
fn side_water(q: vec2f, seed: f32) -> vec4f {
  var o = vec4f(0.0); let wet = GU.side.y; let e = vec2f(0.985, -0.17); let c = vec2f(0.17, 0.985); let along = dot(q, e); let across = dot(q, c); let strip = floor(across / 17.0); let r = gw_hash4(vec2f(strip * 1.7 + seed, 5.3));
  let long = 150.0 + 330.0 * r.x; let way = GU.side.x * (0.55 + 0.9 * r.y) + r.z * 900.0; let y = across - (strip + 0.5) * 17.0 - 3.0 * (sin(along * 0.043 + r.w * 40.0) + 0.7 * sin(along * 0.097 + r.x * 60.0));
  let z = (way + 14.0 * sin(way * 0.031 + r.w * 6.0) - along) / long; let u = gw_hash4(vec2f(strip + seed, floor(z))); var x = fract(z) * long; let a = 1.2 + 1.6 * u.y * u.y; let runs = u.x < wet * 0.85; var trail = long;      // x = distance behind the drop
  if (runs) {
    if (x > long - 2.0 * a) { x -= long; } let L = a * 4.5; let k = clamp(x / L, 0.0, 1.0); let w = a * mix(1.0, 0.34, k * (2.0 - k)); let h = gw_cap(vec2f(x - clamp(x, 0.0, L), y), w, 0.40 * a * mix(1.0, 0.25, k)); o += vec4f(e * h.x + c * h.y, h.z, h.w);
    let at = along / 6.5; let v = gw_hash4(vec2f(floor(at), strip + 31.0)); if (v.x < 0.75 && x > L + a) { let b = 0.35 + 0.55 * v.z; let g = gw_cap(vec2f((fract(at) - 0.3 - 0.4 * v.y) * 6.5, y - (v.w - 0.5) * 1.2), b, 0.40 * b * exp(-x / 260.0)); o += vec4f(e * g.x + c * g.y, g.z, g.w); }
    trail = max(x, 0.0);
  }
  // resting beads of three sizes; a drop that has just passed has taken them along
  let free = min(smoothstep(1.5, 4.0, abs(y)) + smoothstep(60.0, 300.0, trail) + f32(!runs), 1.0);
  for (var i = 0u; i < 3u; i++) {
    let cell = array<f32, 3>(2.3, 4.7, 10.5)[i]; let p = q + vec2f(3.1, 7.7) * f32(i) + seed * 13.0; let id = floor(p / cell); let u = gw_hash4(id + f32(i) * 57.0); let life = GU.exposure / (9.0 + 14.0 * u.w) + u.z; let v = gw_hash4(id + floor(life) * 3.3 + f32(i) * 91.0); if (v.x > wet * array<f32, 3>(0.52, 0.42, 0.25)[i]) { continue; }
    let grown = pow(min(fract(life) * 4.0 + 0.05, 1.0), 0.34); let a = cell * (0.13 + 0.19 * v.y) * grown; let m = (vec2f(v.z, v.w) - 0.5) * (cell - 2.0 * a) * 0.95; let h = gw_cap(p - (id + 0.5) * cell - m, a, 0.42 * a * free); o += h;
  }
  return o;
}
/** Colour of a side window from inside.
    p       point of the pane in car space, n = its normal (either way), dir = from the camera to p
    screen  place in the picture 0 ... 1; mirror, sun as for glass_shade */
fn glass_side(p: vec3f, n: vec3f, dir: vec3f, screen: vec2f, mirror: vec3f, sun: f32) -> vec3f {
  let d = normalize(dir); let N = select(-n, n, dot(n, d) > 0.0); let q = vec2f(-p.y, p.z) * 1000.0; let qx = dpdx(q); let qy = dpdy(q); let c = max(dot(d, N), 0.05); let refl = min((0.045 + 0.96 * pow(1.0 - c, 5.0)) * 1.25, 1.0); let glow = gw_look(p, d, 0.30); let dry = mix(textureSampleLevel(world, glassSmp, screen, 0.0).rgb, glow, 0.03);
  let ex = normalize(vec3f(0.0, -1.0, 0.0) + N * N.y); let ey = normalize(vec3f(0.0, 0.0, 1.0) - N * N.z); let dt = (d - N * c) / GLASS_N; let d1 = dt + N * sqrt(1.0 - dot(dt, dt)); let cell = sqrt(abs(qx.x * qy.y - qx.y * qy.x)) * 0.5; var sum = vec3f(0.0); let seed = sign(p.x) * 3.0;
  for (var i = 0u; i < 4u; i++) {
    let w = side_water(q + qx * (f32(i & 1u) * 0.5 - 0.25 + f32(i >> 1u) * 0.18 - 0.09) + qy * (f32(i) * 0.25 - 0.375), seed); if (w.w > 0.002) { let r = gw_ray(p, d1, N, ex, ey, w.xy, w.z * cell); sum += r.rgb + GU.sunColor * (r.a * sun); } else { sum += dry; }
  }
  return sum * 0.25 * GLASS_TINT * (1.0 - refl) + mirror * refl;
}
