// Soft light of the forest, sky and fog of the film. Data: pipeline/light (docs/light.md). Needs frame.wgsl and ends.wgsl in front of it (F, V, linearClamp, linearRepeat, world_fold, stage_fold).
//
// Group 0:  10 uniform AmbientParams  (from the meta of light.pack and evening.pack, see ambient.ts)
//           11 ambientVolume  texture_3d  rgb9e5ufloat   [s, d, 6 x (h + 1)], the six sides stacked along the third axis: +X -X +Y -Y +Z -Z; last layer: sky light on the ground. Behind the end of the stage: the same for the evening, s 1040 .. 1604
//           12 openMap        texture_2d  rg8unorm       how open the sky is, density of the banks of mist in the evening; world xy, 3 m
//           13 skyMap         texture_2d  rgb9e5ufloat   upper half: sky of the film without sun, equirectangular; lower half: clouds of the evening on their plane
//           14 groundMap      texture_2d  rgba8unorm     sky light on the ground / a number for the strip, square root, strips of (s, d); the last strip is for the evening
// All of it works in vertex, fragment and compute shaders (explicit levels). Light comes back as irradiance / pi in film units: multiply with the albedo.
// F.sky scales everything; F.sun also dims the sky as in the film (x .75 when the first sun is fully out).
//
// Two skies: the closed one of the film's drive with the first sun behind it, and the evening after the rain of its last shot (ext_b.dress_final) with the second sun. evening() passes from one to the other.

struct AmbientParams {
  s: vec4f,          // volume: u = s * x + y; z = depth of one side; w = share of the ground mist that is left out, for the driver's view (sun.ts)
  d: vec4f,          // v = .5 + asinh(d * x) * y; free
  h: vec4f,          // slice = min(log2(1 + max(height - x, 0) * y) * z, w)
  hs: vec4f,         // depth coordinate = slice * x + y; z = light on the ground of the wood / light from above just over its plants, on average; free
  open: vec4f,       // x0, y0, 1 / width, 1 / height of the openness map in metres
  ground: vec4f,     // strips: metres of s per strip, 1 / strips, texels per metre, half width in metres that is used
  groundUV: vec4f,   // u = (s in the strip) * x + y; v = (strip + d * z + w) / strips
  up: vec4f,         // irradiance / pi of an open horizontal plate; w = strength of the haze in front of the first sun (.8 = cockpit shot of the film)
  late: vec4f,       // evening: u = max(s, x) * y + z in the volume; w = its strip of the ground (number of the row)
  lateGround: vec4f, // number behind the square roots of this strip; w = s where it begins
  lateUp: vec4f,     // irradiance / pi of an open horizontal plate under the evening sky; w = 1 / reach of the picture of the clouds
}
@group(0) @binding(10) var<uniform> A: AmbientParams;
@group(0) @binding(11) var ambientVolume: texture_3d<f32>;
@group(0) @binding(12) var openMap: texture_2d<f32>;
@group(0) @binding(13) var skyMap: texture_2d<f32>;
@group(0) @binding(14) var groundMap: texture_2d<f32>;

// ---------------------------------------------------------------- the last part of the stage: the evening of the film's last shot
/** How much of the evening there is: strength of the second sun, 0..1. The two suns never shine at the same time, the direction tells which one it is. */
fn evening() -> f32 { return select(0.0, F.sun, F.sunDir.x < -.8); }
/** Share of the sun that the wet ROAD mirrors. The film turns it down to .14 in its last shot, as if thin cloud stood before the sun, or half of the picture would burn out. Only for the mirror image of the sun in the road, not for its light. */
fn sun_glitter() -> f32 { return 1.0 - .86 * evening(); }
/** Factor on the colours of plants and land. The film paints them brighter in the cockpit shot (the game's colours) than in its last shot. k: small plants, ferns and moss 1, land beside the road .9, leaves of trees and shrubs .55, needles .4, bark, stone and road 0. */
fn shot_tone(k: f32) -> f32 { return exp2(-.585 * k * evening()); }

// ---------------------------------------------------------------- light from the six sides
/** Light that arrives from +X, -X, +Y, -Y, +Z, -Z (world axes): irradiance / pi on small plates that face these sides. */
struct AmbientCube { xp: vec3f, xn: vec3f, yp: vec3f, yn: vec3f, zp: vec3f, zn: vec3f }

/** Brightness of the closed sky: 1 in the film, .75 when its sun is fully out. */
fn closed_gain() -> f32 { return 1.0 - .25 * (F.sun - evening()); }

/** Light of the bright clouds around the first sun on the side c (sky closed) that looks at the sun with this cosine; open = the side's value on open land. Seen through the trees with the power 2.5 of the side's openness:
    on average within 8 % of traced light on the road, on the verge and in the wood (check_sun.py). */
fn glow_on(c: vec3f, open: f32, cosine: f32, glow: vec3f) -> vec3f { let v = min(c.g / open, 1.0); return c + glow * (max(cosine, 0.0) * v * v * sqrt(v)); }

fn volume_uv(sd: vec2f) -> vec2f { let x = sd.y * A.d.x; return vec2f(stage_fold(sd.x) * A.s.x + A.s.y, .5 + sign(x) * log(abs(x) + sqrt(x * x + 1.0)) * A.d.y); }
/** The same place in the volume of the evening. */
fn evening_uv(sd: vec2f) -> vec2f { return vec2f(max(stage_fold(sd.x), A.late.x) * A.late.y + A.late.z, volume_uv(sd).y); }

fn six_sides(p: vec3f) -> AmbientCube {
  let side = vec3f(0, 0, A.s.z); var c: AmbientCube;
  c.xp = textureSampleLevel(ambientVolume, linearClamp, p, 0.0).rgb;
  c.xn = textureSampleLevel(ambientVolume, linearClamp, p + side, 0.0).rgb;
  c.yp = textureSampleLevel(ambientVolume, linearClamp, p + side * 2.0, 0.0).rgb;
  c.yn = textureSampleLevel(ambientVolume, linearClamp, p + side * 3.0, 0.0).rgb;
  c.zp = textureSampleLevel(ambientVolume, linearClamp, p + side * 4.0, 0.0).rgb;
  c.zn = textureSampleLevel(ambientVolume, linearClamp, p + side * 5.0, 0.0).rgb; return c;
}
/** a * k + b * l */
fn cube_sum(a: AmbientCube, k: f32, b: AmbientCube, l: f32) -> AmbientCube { return AmbientCube(a.xp * k + b.xp * l, a.xn * k + b.xn * l, a.yp * k + b.yp * l, a.yn * k + b.yn * l, a.zp * k + b.zp * l, a.zn * k + b.zn * l); }

/** sd = metres along the stage and to the right of the centre line, height = metres above the ground. */
fn ambient_fetch(sd: vec2f, height: f32) -> AmbientCube {
  let w = evening(); let z = min(log2(1.0 + max(height - A.h.x, 0.0) * A.h.y) * A.h.z, A.h.w) * A.hs.x + A.hs.y; var c: AmbientCube; var e: AmbientCube;
  if (w < 1.0) {
    c = six_sides(vec3f(volume_uv(sd), z));
    if (F.sun > w) {
      let l = sun_tint() * (haze() * .174); let d = F.sunDir;
      c.xp = glow_on(c.xp, .2, d.x, l); c.xn = glow_on(c.xn, .2, -d.x, l); c.yp = glow_on(c.yp, .2, d.y, l); c.yn = glow_on(c.yn, .2, -d.y, l); c.zp = glow_on(c.zp, .4, d.z, l);
    }
  }
  if (w > 0.0) { e = six_sides(vec3f(evening_uv(sd), z)); }                                           // holds the light of the bright clouds and what trees and ground throw back of the sun
  return cube_sum(c, closed_gain() * (1.0 - w) * F.sky, e, w * F.sky);
}

/** Irradiance / pi for the unit normal n. q = weights n (n + 1) / 2 for the side that n looks at and n (n - 1) / 2 for the one behind it: exact on the axes and for a half open sky at every angle, but too dark
    (even negative) where the light is very one-sided. There the result passes smoothly to a share of the classic n^2 sum s. Error against 127,000 traced plates in the forest: 11 % of the mean light (n^2 alone: 24 %),
    dark sides 27 % instead of 61 %. */
fn ambient_eval(c: AmbientCube, n: vec3f) -> vec3f {
  let p = max(n, vec3f(0)) * n; let m = min(n, vec3f(0)) * n; let e = (n - n * abs(n)) * .5;                            // squares by side, and what the light behind takes away
  let s = c.xp * p.x + c.xn * m.x + c.yp * p.y + c.yn * m.y + c.zp * p.z + c.zn * m.z; let q = s + (c.xp - c.xn) * e.x + (c.yp - c.yn) * e.y + (c.zp - c.zn) * e.z;
  let y = q - s * .4; return (y + sqrt(y * y + s * s * .09)) * .5 + s * .36459;
}

/** Short form of both. `world` is not used at the moment. */
fn ambient_cube(world: vec3f, sd: vec2f, height: f32, n: vec3f) -> vec3f { return ambient_eval(ambient_fetch(sd, height), n); }

/** Mean light from all sides (for fog, dust, spray, hair-thin things). */
fn ambient_mean(c: AmbientCube) -> vec3f { return (c.xp + c.xn + c.yp + c.yn + c.zp + c.zn) / 6.0; }

// ---------------------------------------------------------------- sky
/** The film's sky in the direction dir (unit vector) as wet things mirror it: clouds, the mix with the colour of the fog near the horizon, the glow around the sun. The disc of the second sun is only in sky_seen. */
fn sky_color(dir: vec3f) -> vec3f {
  let w = evening(); var c = vec3f(0);
  if (w < 1.0) {
    let uv = vec2f(.5 - atan2(dir.y, dir.x) * .15915494, clamp(.5 - asin(clamp(dir.z, -1.0, 1.0)) * .31830989, .0005, .9995) * .5);
    c = (textureSampleLevel(skyMap, linearRepeat, uv, 0.0).rgb + sun_glow(dir)) * closed_gain();
  }
  if (w > 0.0) { c = mix(c, evening_sky(dir), w); }
  return c * F.sky;
}
/** The sky as the camera sees it. */
fn sky_seen(dir: vec3f) -> vec3f { return sky_color(dir) + low_sun(dir); }

/** Bright clouds around the first sun, part of sky_color. */
fn sun_glow(dir: vec3f) -> vec3f {
  let c = max(dot(dir, F.sunDir), 0.0); let c2 = c * c; let c4 = c2 * c2; let c8 = c4 * c4; let c16 = c8 * c8; let c64 = c16 * c16 * c16 * c16;
  return sun_tint() * (haze() * (c64 * c16 * c8 * c2 * 3.4 + c8 * c * .55));
}
/** Colour of the sun, brightest channel = 1. */
fn sun_tint() -> vec3f { return F.sunColor / max(max(F.sunColor.r, max(F.sunColor.g, F.sunColor.b)), 1e-5); }
/** Strength of the haze in front of the first sun. */
fn haze() -> f32 { return A.up.w * pow(max(F.sun - evening(), 0.0), .8); }

/** Evening after the rain: torn clouds, cool grey-blue away from the sun, warm and hazy near the horizon under it, the thin edges of the clouds shine (ext_b_air.evening). Only the clouds are a picture, all the light is this formula. */
fn evening_sky(dir: vec3f) -> vec3f {
  let l = F.sunDir; let ahead = normalize(l.xy); let z = max(dir.z, .012); let q = clamp(vec2f(dir.x * ahead.y - dir.y * ahead.x, dot(dir.xy, ahead)) * (A.lateUp.w / (z + .055)), vec2f(-.999), vec2f(.999));
  let den = textureSampleLevel(skyMap, linearClamp, vec2f(q.x * .5 + .5, q.y * .25 + .75), 0.0).r;
  let c = max(dot(dir, l), 0.0); let c2 = c * c; let c4 = c2 * c2; let c16 = c4 * c4 * c4 * c4; let lc = log2(max(c, 1e-4)); let near = exp2(110.0 * lc); let side = c4 * c; let low = exp(-10.0 * z);
  let light = vec3f(1, .7551, .4767) * (7.8 * exp2(500.0 * lc)) + vec3f(1, .6, .26) * (3.9 * near) + vec3f(1, .5701, .2272) * (.9 * c16);
  let clear = mix(vec3f(.33, .43, .58), mix(vec3f(.44, .49, .56), vec3f(.82, .55, .31), side), low) + light;
  let cloud = mix(vec3f(.25, .30, .39), mix(vec3f(.34, .38, .44), vec3f(.46, .43, .42), side), low) * .65 + light * ((1.0 - den) * .70 + .18) + vec3f(1, .6, .26) * (den * (1.0 - den) * 4.0 * (near * 1.6 + c16 * .8 + .05));
  return mix(clear, cloud, den * (smoothstep(.012, .09, dir.z) * .82 + .15)) * .315;
}
/** The second sun itself with its aureole in the haze, for the camera alone: what road and car mirror of it is the light of the sun. */
fn low_sun(dir: vec3f) -> vec3f {
  let w = evening(); if (w <= 0.0) { return vec3f(0); } let a = asin(min(length(dir - F.sunDir) * .5, 1.0)) * 114.59156;                       // degrees from its middle
  return vec3f(1, .58, .24) * (((1.0 - smoothstep(.224, .3192, a)) * 24.7 + 4.5 * exp(-a / 2.6) + 7.2 * exp(-a / .728)) * .75 * w * F.sky);
}

// ---------------------------------------------------------------- fog
/** Openness 0..1 of the place: 0 = under closed crowns, 1 = open land. */
fn openness(xy: vec2f) -> f32 { return textureSampleLevel(openMap, linearClamp, (world_fold(vec3f(xy, 0)).xy - A.open.xy) * A.open.zw, 0.0).r; }
/** Density of the banks of mist at a place, .12 .. 1. */
fn mist_bank(xy: vec2f) -> f32 { return textureSampleLevel(openMap, linearClamp, (world_fold(vec3f(xy, 0)).xy - A.open.xy) * A.open.zw, 0.0).g; }
/** Density of the mist by its height (world z), 1 at 5 m. */
fn mist_level(z: f32) -> f32 { return exp(min((5.0 - z) / 2.6, .9)); }
/** Optical depth of the ground mist of the evening on the last l metres before the point p; dir = direction of the ray away from the viewer (ext_b_air.mist). */
fn ground_mist(p: vec3f, dir: vec3f, l: f32) -> f32 {
  let dz = -dir.z * l; let a = mist_level(p.z); var mean = a; if (abs(dz) >= .05) { mean = max((a - mist_level(p.z + dz)) * 2.6 / dz, 0.0); }
  let r = dir.xy * min(l, 6.24 / max(abs(dir.z), 1e-3)); return mean * l * .00325 * (mist_bank(p.xy - r * .06) + mist_bank(p.xy - r * .30) + mist_bank(p.xy - r * .56) + mist_bank(p.xy - r * .84));
}

/** Fog between an eye and a point: share of the light that it swallows, the light that it gives (sky and sun apart, so that the sun part can be shadowed). */
struct Fog { amount: f32, sky: vec3f, sun: vec3f }

/** The film's fog: thin everywhere (.0006 per metre) and denser near z = 0 (.0009 e^(-z / 5)), Simpson's rule over eye, middle and point. In the evening it is darker, golden towards the sun, and mist lies on the meadows. eye and p in world coordinates. */
fn fog_between(eye: vec3f, p: vec3f) -> Fog {
  let w = evening(); let v = p - eye; let len = max(length(v), 1e-4); let dir = v / len; let l = min(len, 900.0); let a = p - dir * l;
  let e0 = exp(p.z * -.2); let e1 = exp(a.z * -.2); var depth = (.0006 + .0009 * (e0 + e1 + 4.0 * sqrt(e0 * e1)) / 6.0) * l; if (w > 0.0) { depth += ground_mist(p, dir, l) * (w * (1.0 - A.s.w)); }
  let o = max(openness(p.xy) * .45 + openness((p.xy + a.xy) * .5) * .55, 1e-4); var f: Fog; f.amount = 1.0 - exp(-depth * F.fog); f.sky = mix(vec3f(.62, .665, .70), vec3f(.2728, .2376, .2068), w) * ((o * sqrt(sqrt(o)) * .93 + .035) * F.sky);
  let c = max(dot(dir, F.sunDir), 0.0); let c2 = c * c; let c4 = c2 * c2; let c8 = c4 * c4; f.sun = (sun_tint() * haze() + vec3f(.45, .279, .135) * w) * (pow(o, .8) * (c8 * c8 * c8 * c2 * 2.6 + c4 * c * .55 + .06)); return f;
}

/** Colour of a surface at rel (= world - V.cam) as the camera sees it through the fog. shaft = share of the sun that reaches the air on the way (1 = no shadows in the fog, as in the film).
    For the picture in the mirror of the road use fog_between(point on the road, point) instead: the way starts at the road. */
fn fog_apply(color: vec3f, rel: vec3f, shaft: f32) -> vec3f { let f = fog_between(V.cam, V.cam + rel); return mix(color, f.sky + f.sun * shaft, f.amount); }

// ---------------------------------------------------------------- ground
/** Sky light on road and ground, contact shadows of plants included, as irradiance / pi for the smooth surface: from the picture near the road, beyond 13 m from the last layer of the volume. lod = level of the picture (0 = 12.5 cm). */
fn ground_light(sd: vec2f, lod: f32) -> vec3f {
  let w = evening(); let a = abs(sd.y); let far = smoothstep(A.ground.w - 2.5, A.ground.w - .25, a); let s = min(stage_fold(sd.x), 1603.99); let l = min(lod, 4.0); let last = 1.0 - A.hs.y; var c = vec3f(0); var e = vec3f(0);
  if (far < 1.0) {
    let more = 1.0 + .046 * l * smoothstep(2.6, 4.0, a); let v = sd.y * A.groundUV.z + A.groundUV.w; let k = floor(s / A.ground.x);                                 // the levels are averages of square roots, too dark where light and shadow lie side by side
    if (w < 1.0 || s < A.lateGround.w) { let q = textureSampleLevel(groundMap, linearClamp, vec2f((s - k * A.ground.x) * A.groundUV.x + A.groundUV.y, (k + v) * A.ground.y), l).rgb; c = q * q * A.up.rgb * more; e = q * q * A.lateUp.rgb * more; }
    if (w > 0.0 && s >= A.lateGround.w) { let q = textureSampleLevel(groundMap, linearClamp, vec2f((s - A.lateGround.w) * A.groundUV.x + A.groundUV.y, (A.late.w + v) * A.ground.y), l).rgb; e = q * q * A.lateGround.rgb * more; }
  }
  if (far > 0.0) {
    if (w < 1.0) { c = mix(c, textureSampleLevel(ambientVolume, linearClamp, vec3f(volume_uv(sd), last), 0.0).rgb, far); }
    if (w > 0.0) { e = mix(e, textureSampleLevel(ambientVolume, linearClamp, vec3f(evening_uv(sd), last), 0.0).rgb, far); }
  }
  if (F.sun > w) { c = glow_on(c, A.up.g, F.sunDir.z, sun_tint() * (haze() * .174)); }
  return (c * (closed_gain() * (1.0 - w)) + e * w) * F.sky;
}
