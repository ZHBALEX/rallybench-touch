var e=`// Textures and helpers of road.wgsl, land.wgsl and water.wgsl. Comes after SHARED_GROUND. The channels are described in public/assets/stage/tex.json, the ideas in docs/road.md.
//
// The film decides nearly everything by thresholds (a stone is wet where the water level lies above its top). Cycles averages the result over hundreds of samples per pixel. Here the textures are
// averaged first (mip levels), so every threshold gets wider by what the averaging has thrown away: keep() tells which share of the variance of a noise is left in a pixel of a given size, cov() is the
// smoothstep averaged over the rest. The same rule turns slopes that are too small to be seen into roughness.
override REF: f32 = 0;                                                     // 1 = no prefiltering (test page: the average of many frames is what the normal version has to look like)

@group(2) @binding(0) var sharpRepeat: sampler;                            // repeat, 16 x anisotropic
@group(2) @binding(1) var softRepeat: sampler;                             // repeat, 4 x anisotropic, for noise
@group(2) @binding(2) var aggColor: texture_2d<f32>;                       // stones and bitumen, 1.5 m: colour
@group(2) @binding(3) var aggShape: texture_2d<f32>;                       //   slope u, slope v, random number per stone, height -3 .. +1 mm
@group(2) @binding(4) var crackTex: texture_2d<f32>;                       // 5.6 x 22.4 m: distance to the nearest crack, half width, number of the block, distance to a sealing band
@group(2) @binding(5) var tileColor: texture_2d_array<f32>;                // layers T_*: colour, height (gravel, needles: rank)
@group(2) @binding(6) var tileShape: texture_2d_array<f32>;                //   slope u, slope v, height
@group(2) @binding(7) var noiseTex: texture_2d_array<f32>;                 // layers N_*
struct RoadChunk { origin: vec3f, s0: f32, s1: f32, radius: f32, pad: vec2f }
@group(2) @binding(8) var<storage, read> roadChunks: array<RoadChunk>;
@group(2) @binding(9) var<storage, read> landChunks: array<vec4f>;         // five per chunk, the rows of land.pack
@group(2) @binding(10) var trackTex: texture_2d<f32>;                      // what the tyres have done, see outside_tracks.wgsl

const T_LITTER = 0; const T_MOSS = 1; const T_TURF = 2; const T_MUD = 3; const T_GRAVEL = 4; const T_NEEDLES = 5; const T_ROCKY = 6;
const N_ROAD = 0; const N_WAVE = 1; const N_FINE = 2; const N_COARSE = 3; const N_WATER = 4;
/** Number of the chunk and which copy is drawn (0 = the stage, 1, 2 = its mirror image behind the start and the finish, see ends.wgsl), both in instance_index. */
const END_SHIFT = 14u;
/** -1 for the images: a reflection turns left-handed what was right-handed. */
fn hand(end: u32) -> f32 { return select(1.0, -1.0, end > 0u); }

const VU = 1.0 / 12.0;                                                     // variance of a number that is equally likely everywhere in 0 .. 1

/** Smoothstep from a to b (also downwards) of x, averaged over a normal distribution with the variance s2 around x. */
fn cov(x: f32, a: f32, b: f32, s2: f32) -> f32 { let w = .5 * (b - a); let W = select(-1.0, 1.0, w >= 0) * sqrt(w * w + 3.53 * s2); let t = sat((x - .5 * (a + b)) / (2 * W) + .5); return t * t * (3 - 2 * t); }
/** Variance of x inside the pixel because it changes from pixel to pixel. Only outside of branches. */
fn in_pixel(x: f32) -> f32 { let a = dpdx(x); let b = dpdy(x); return (a * a + b * b) * .0833 * (1 - REF); }
/** Mean of max(a, b) when a - b has the variance s2. */
fn soft_max(a: f32, b: f32, s2: f32) -> f32 { let d = a - b; return b + .5 * (d + sqrt(d * d + .6366 * s2)); }
/** Share of the variance that is left after averaging over a pixel of the size exp2(lg) metres (across, along); q, cu, cv fitted to the textures. */
fn keep(lg: vec2f, q: vec4f, cu: vec4f, cv: vec4f) -> vec4f { return 1 / ((1 + exp2(q * (lg.x - cu))) * (1 + exp2(q * (lg.y - cv)))); }
/** Saturation of the HSV node of Blender for linear colours. */
fn saturate_color(c: vec3f, k: f32) -> vec3f { let m = max(c.r, max(c.g, c.b)); return max(m - (m - c) * k, vec3f(0)); }
fn turn(v: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(c * v.x - s * v.y, s * v.x + c * v.y); }
fn slope_of(t: vec2f) -> vec2f { return t * 3.2 - 1.6; }
/** Normal bent by a slope: g.x along the unit vector t, g.y along b. */
fn tilt(n: vec3f, g: vec2f, t: vec3f, b: vec3f) -> vec3f { return normalize(n - t * g.x - b * g.y); }
/** Normal n of loose stones and rough earth without the flanks that look away from the viewer (unit vector v): in truth they hide behind the stone. Against a low sun they would be the brightest dots of all. k = share of such things. */
fn seen(n: vec3f, geo: vec3f, v: vec3f, k: f32) -> vec3f { let a = k * F.sun; if (a < .01) { return n; } return normalize(mix(geo, n, 1 - a * (1 - smoothstep(.1, .5, dot(n, v))))); }
/** Roughness that also holds the slope variance v (per axis) of what the pixel does not show. */
fn wider(rough: f32, v: f32) -> f32 { let a = rough * rough; return sqrt(sqrt(min(a * a + 2 * v, 1))); }

/** What a place on the ground looks like: the wet material below, and a closed sheet of water over a part of the pixel. lost, coatLost: variance (per axis) of the slopes below the size of a pixel. glitter: strength of the sun's mirror image. */
struct Ground { s: Surface, sheet: f32, sheetRough: f32, sheetF0: f32, sheetNormal: vec3f, lost: f32, coatLost: f32, glitter: f32 }

/** Fresnel's formula for water. */
fn water_fresnel(c: f32) -> f32 { let g = sqrt(.7689 + c * c); let a = (g - c) / (g + c); let b = (c * (g + c) - 1) / (c * (g - c) + 1); return .5 * a * a * (1 + b * b); }
/** What a film of water reflects, seen under the cosine c: r = roughness of the film itself, s2 = variance of the slopes of a bumpy ground below it. Bumps behave differently from roughness: a normal that would mirror
    into the ground is moved back to the horizon (above()), so a bumpy film stays bright at flat angles, a rough one does not. Fitted to a simulation (6 % rms). */
fn film_share(c: f32, r: f32, s2: f32) -> f32 { let m = max(.67 * r - .0192, 0); return water_fresnel(sqrt(c * c / (1 + 45.5 * s2 / (1 + 204 * s2)) + .0308 * sqrt(s2) + m * m)); }
/** Normal n moved so far back to the smooth normal g that the mirrored ray leaves the ground: the rule of Cycles. */
fn above(n: vec3f, g: vec3f, v: vec3f) -> vec3f {
  let vz = dot(v, g); let lim = min(.9 * vz, .01); if (2 * dot(n, v) * dot(n, g) - vz >= lim) { return n; }
  let x = normalize(n - g * dot(n, g) + 1e-6); let vx = dot(v, x); let a = vx * vx + vz * vz; let b = 2 * (a + vz * lim); let c = sq(lim + vz); let q = sqrt(max(b * b - 4 * a * c, 0)); let z2 = sat(.25 * select(b - q, b + q, vx < 0) / a); return x * sqrt(1 - z2) + g * sqrt(z2);
}

/** Picture of the mirror for a ray (world, unit vector) that leaves the ground at rel, dist = length(rel): near = first guess of 1 / distance from the mirrored eye to the thing it meets, better after every step; ok = how far the picture can be trusted. */
struct Mirrored { color: vec3f, near: f32, ok: f32 }
fn mirrored(rel: vec3f, dist: f32, r: vec3f, lv: f32, near: f32, steps: i32) -> Mirrored {
  let N = F.mirrorPlane.xyz; let h = dot(N, V.cam) + F.mirrorPlane.w; var o = Mirrored(vec3f(0), near, 0);
  for (var k = 0; k < steps; k++) {
    let q = o.near / max(1 - dist * o.near, .06); let p = rel * q + r; let e = V.viewProjStill * vec4f(p - N * (2 * (dot(N, p) + h * q)), q); if (e.w <= 0) { o.ok = 0; return o; }
    let uv = mirror_uv(vec2f(.5 + e.x / e.w * .5, .5 - e.y / e.w * .5)); o.ok = smoothstep(-.03, .0, min(uv.x, 1 - uv.x)) * smoothstep(1.3, 1.02, uv.y); let c = textureSampleLevel(mirrorTex, linearClamp, uv, lv); o.near = c.a; o.color = c.rgb;
  }
  o.ok *= smoothstep(-.12, -.02, 1 - dist * o.near); return o;       // nothing can be nearer to the mirrored eye than the place that reflects
}
fn has_mirror() -> bool { return V.kind == 0 && textureDimensions(mirrorTex).x > 1u; }
/** Level of the mirrored picture for a film with this roughness. */
fn blur_level(rough: f32) -> f32 { return min(mirror_level(rough * rough * .226 * mirror_px()), 6.0); }
/** What the ray r sees: mirror_at() of around.wgsl for rays far away from those of a level mirror. The picture in the mirror ends at the plane of the road: above the foot of the wood it is empty, and a low ray that starts
    its search at infinity ends there and finds sky. The distance that the cube around the car knows in this direction is a better start. near0: distance picture at this pixel. */
fn look(rel: vec3f, r0: vec3f, geo: vec3f, rough: f32, near0: f32) -> vec3f {
  let rise = dot(r0, geo); let r = select(r0, normalize(r0 + geo * (.03 - rise)), rise < .03); let far = textureSampleLevel(aroundCube, linearClamp, r, rough * 6); if (!has_mirror()) { return far.rgb; }
  let m = mirrored(rel, length(rel), r, blur_level(rough), max(far.a, near0), 2); return mix(far.rgb, m.color, m.ok * filled(m, r, far.a));
}
/** 0 where a low ray found nothing although the cube knows a thing there: the empty part of the picture. */
fn filled(m: Mirrored, r: vec3f, far: f32) -> f32 { return 1 - (1 - smoothstep(.05, .14, dot(r, F.mirrorPlane.xyz))) * (1 - smoothstep(0.0, .002, m.near)) * smoothstep(0.0, .004, far); }
fn near_at(pix: vec2f) -> f32 { return select(0.0, textureSampleLevel(mirrorTex, linearClamp, mirror_uv(pix * V.size.zw - V.jitter.xy), 2.0).a, V.kind == 0); }

fn normal_cdf(x: f32) -> f32 { return 1 / (1 + exp(-1.7 * x)); }
/** A low sun on a bumpy surface (without Fresnel, times the cosine of the light): n = normal that the pixel shows, g = smooth normal, r = roughness, s2 = variance of the slopes that the pixel does not show.
    A plain wide highlight would be far too dark: at flat angles nearly half of the bumps would mirror into the ground, Cycles moves them back to the horizon, and so they all have nearly the same normal and send the sun the same way.
    In the plane of the slopes they lie on the line x = -b / 2 (x towards the eye, b = sine of the height of the eye) with a spread like b / (2 pi (y^2 + b^2 / 4)). The rest is a normal distribution.
    Stones have flat tops and steep flanks: 70 % of what can be seen holds only 15 % of the variance (measured in the texture). Two sums instead of one: 35 % rms against the real slopes, one alone 96 %. */
fn sun_on_bumps(v: vec3f, l: vec3f, n: vec3f, g: vec3f, r: f32, s2: f32) -> f32 {
  if (REF > 0) { let q = above(n, g, v); let hw = normalize(v + l); let c = dot(q, l); if (c <= 0) { return 0; } return c * ggx(sat(dot(q, hw)), c, max(dot(q, v), .01), max(r, .08)); }
  let b = max(dot(v, g), .01); let x = normalize(v - g * dot(v, g) + 1e-5); let y = cross(g, x); let hw = normalize(v + l); let hz = max(dot(hw, g), .05); let h = vec2f(dot(hw, x), dot(hw, y)) / hz; let m = vec2f(dot(n, x), dot(n, y)) / max(dot(n, g), .2); let eye = vec2f(dot(v, x), b); let sun = vec3f(dot(l, x), dot(l, y), dot(l, g)); let a2 = max(sq(r * r), 4e-5);
  return (.7 * sun_part(eye, sun, h, m, a2, .15 * s2) + .3 * sun_part(eye, sun, h, m, a2, 2.98 * s2)) / sq(sq(hz));
}
/** One normal distribution of slopes (variance s2 around m): eye, sun = directions, h = slope that would mirror the sun, a2 = roughness^4. */
fn sun_part(eye: vec2f, sun: vec3f, h: vec2f, m: vec2f, a2: f32, s2: f32) -> f32 {
  let t = .5 * eye.y; let sg = sqrt(s2 + 1e-7); let moved = normal_cdf((-t - m.x) / sg);
  // bumps that keep their normal: mean normal of those that mirror the sun
  let w = s2 / (s2 + .5 * a2); let p = m + (h - m) * w; let keep = normal_cdf((p.x + t) / sqrt(max(s2 * (1 - w), 1e-7))); let d2 = dot(h - m, h - m); let aw = a2 + 2 * s2; let k = 1 / sqrt(1 + dot(p, p));
  let D1 = ((1 - w) * aw / sq(aw + d2) + w * exp(-d2 / aw) / aw) / PI;
  // bumps that were moved
  let A2 = a2 + sq(h.x + t); let A = sqrt(A2); let W = t * min(1, sg / max(abs(m.x), 1e-5)) + .5 * A; let e = h.y - t * m.y / max(abs(m.x), sg); let D2 = a2 / (2 * A2 * A) / (PI * W * (1 + sq(e / W))) * exp(-.5 * e * e / (s2 + A2)); let k2 = 1 / sqrt(1 + t * t);
  return keep * D1 * smith(max((p.x * eye.x + eye.y) * k, .01), (p.x * sun.x + p.y * sun.y + sun.z) * k, a2) + moved * D2 * smith(max((eye.y - t * eye.x) * k2, .01), (sun.z - t * sun.x) * k2, a2);
}
/** Shadowing of GGX over 4 NoL NoV, times NoL; 0 behind the surface. */
fn smith(NoV: f32, NoL: f32, a2: f32) -> f32 { if (NoL <= 0) { return 0; } return .5 * NoL / (NoL * sqrt(NoV * NoV * (1 - a2) + a2) + NoV * sqrt(NoL * NoL * (1 - a2) + a2)); }

/** Light on the ground. sd = place on the stage. The baked light on the ground gives the amount, the ambient cube how it changes when the bump turns the surface. */
fn shade_ground(g: Ground, rel: vec3f, sd: vec2f, pix: vec2f, lod: f32) -> vec3f {
  let s = g.s; let v = normalize(-rel); let cube = ambient_fetch(sd, .05); let base = ground_light(sd, lod) * beside_sky(rel); let gain = base / max(ambient_eval(cube, s.geo), vec3f(1e-5));
  // body and its own weak shine
  let n = above(s.normal, s.geo, v); let NoV = max(dot(n, v), .01); let e = film_share(NoV, s.rough, g.lost); let shine = s.f0 + (1 - s.f0) * max(e - .0201, 0) / .9799;
  var c = s.albedo * ambient_eval(cube, s.normal) * gain * s.ao * (1 - shine) + shine_at(rel, n, s.geo, s.rough, g.lost) * min(gain, vec3f(1)) * shine * s.ao;
  // film of water
  let near = near_at(pix);
  let m = above(s.coatNormal, s.geo, v); let NcV = max(dot(m, v), .01);
  if (s.coat > .004) { let w = film_share(NcV, s.coatRough, g.coatLost) * s.coat; c = c * (1 - w) + film_at(rel, m, s.geo, s.coatRough, g.coatLost, pix) * w; }
  let sunny = F.sun > 0; var sun = 0.0; if (sunny) { sun = sun_visible_ground(world_fold(rel + V.cam) - V.cam, s.geo, pix); } let l = F.sunDir; let h = normalize(l + v); let VoH = sat(dot(v, h)); let E = F.sunColor * F.sun * sun;
  if (sun > 0) {
    let NoL = max(dot(s.normal, l), 0) * step(0.0, dot(s.geo, l)); let f = fresnel1(.02, VoH); let cover = 1 - s.coat * f;
    c += E * cover * (s.albedo * (NoL / PI) + g.glitter * (s.f0 + (1 - s.f0) * (f - .02) / .98) * sun_on_bumps(v, l, s.normal, s.geo, s.rough, g.lost)); if (s.coat > .004) { c += E * (g.glitter * s.coat * f * sun_on_bumps(v, l, s.coatNormal, s.geo, s.coatRough, g.coatLost)); }
  }
  // standing water
  if (g.sheet > .002) {
    let w = above(g.sheetNormal, s.geo, v); let k = max(dot(w, v), .01); let f = g.sheetF0 + (1 - g.sheetF0) * (water_fresnel(k) - .0201) / .9799; var q = look(rel, reflect(-v, w), s.geo, g.sheetRough, near) * f;
    let NoL = dot(w, l); if (sun > 0 && NoL > 0) { q += E * g.glitter * NoL * fresnel1(.02, VoH) * ggx(sat(dot(w, h)), NoL, k, max(g.sheetRough, .06)); }
    c = mix(c, s.albedo * base * (1 - f) + q, g.sheet);
  }
  return c + beside_lamps_ground(rel, v, n, s.albedo, m, s.coat, wider(s.coatRough, g.coatLost), g.sheetNormal, g.sheet, g.sheetRough);
}
`;export{e as t};