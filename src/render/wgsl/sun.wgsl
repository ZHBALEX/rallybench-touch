// The low sun: how much of its disc can be seen from a place (baked for the whole stage, docs/sun.md), the shadow of the car, the share of the sun in the haze. Needs frame.wgsl and ends.wgsl (behind the ends of the stage the shadows of the mirrored forest are read at the original place).
//
// Group 0:  6 carSunMap   the car seen from the sun, reversed depth, new in every frame
//           7 S           SunU, written by src/render/sun.ts; all zero = no trees and no car in front of the sun
//           8 sunVolume   [u, a, layer]: visibility 0..1 up to 24 m above the ground; u = metres across the sun, a = metres towards the sun, layers = uneven steps of the height above the ground
//           9 sunGround   the same just above road and land, much finer
//          15 sunHeight   height of the smoothed ground in metres
// All of it works in vertex, fragment and compute shaders. rel = world - V.cam as everywhere.
@group(0) @binding(6) var carSunMap: texture_depth_2d_array;
@group(0) @binding(8) var sunVolume: texture_3d<f32>;
@group(0) @binding(9) var sunGround: texture_2d<f32>;
@group(0) @binding(15) var sunHeight: texture_2d<f32>;

/** A part of the stage: corner (u, a) and 1 / size in metres; corner and size inside of the volume and of the heights. */
struct SunBox { box: vec4f, vol: vec4f, hgt: vec4f }
/** 256 bytes */
struct SunU {
  right: vec4f,          // xy = horizontal unit vector to the right of the sun; z = 1: this sun is baked, 0: it is not; w = layers per log(1 + height)
  ahead: vec4f,          // xy = horizontal unit vector towards the sun; z = 1 / number of layers; w = metres that solid things look ahead (their own shadow is in the volume too)
  fine: SunBox,          // where this sun shines in the game
  wide: SunBox,          // the whole stage, coarse
  mean: vec4f,           // the wide box once more, blurred over 16 m: place in the volume
  grd: vec4f,            // the fine box in the map of the ground: corner and size
  edge: vec4f,           // 1 / width of the soft border of the fine box, in parts of the box; half a texel of the wide box
  car: mat4x4f,          // world to the map of the car
  carSize: vec4f,        // width of the map in metres, depth of the map in metres, 1 = there is a map, half angle of the sun
}
@group(0) @binding(7) var<uniform> S: SunU;

// ---------------------------------------------------------------- shadows of the forest
fn sun_ua(p: vec3f) -> vec2f { return vec2f(dot(p.xy, S.right.xy), dot(p.xy, S.ahead.xy)); }
fn sun_read(q: vec2f, vol: vec4f, height: f32) -> f32 { return textureSampleLevel(sunVolume, linearClamp, vec3f(vol.xy + q * vol.zw, (log(1 + max(height, 0)) * S.right.w + .5) * S.ahead.z), 0).r; }
fn sun_land(q: vec2f, hgt: vec4f) -> f32 { return textureSampleLevel(sunHeight, linearClamp, hgt.xy + q * hgt.zw, 0).r; }
/** Place in the fine box, 0..1 inside; 1 in its middle, 0 at its border. */
fn sun_fine(ua: vec2f) -> vec2f { return (ua - S.fine.box.xy) * S.fine.box.zw; }
fn sun_inside(q: vec2f) -> f32 { let e = min(q, 1 - q) * S.edge.xy; return sat(min(e.x, e.y) - .15); }
fn sun_wide(ua: vec2f) -> vec2f { return clamp((ua - S.wide.box.xy) * S.wide.box.zw, S.edge.zw, 1 - S.edge.zw); }
/** Share of the disc that the trees leave free at a place in the world. */
fn sun_baked(p: vec3f) -> f32 {
  if (S.right.z <= 0) { return 1; }
  let ua = sun_ua(world_fold(p)); let q = sun_fine(ua); let t = sun_inside(q); var v = 0.0;
  if (t > 0) { v = sun_read(q, S.fine.vol, p.z - sun_land(q, S.fine.hgt)) * t; }
  if (t < 1) { let w = sun_wide(ua); v += sun_read(w, S.wide.vol, p.z - sun_land(w, S.wide.hgt)) * (1 - t); }
  return v;
}
/** The same without detail: mean over about 16 m. */
fn sun_baked_mean(p: vec3f) -> f32 { if (S.right.z <= 0) { return 1; } let w = sun_wide(sun_ua(world_fold(p))); return sun_read(clamp(w, vec2f(.008), vec2f(.992)), S.mean, p.z - sun_land(w, S.wide.hgt)); }

// ---------------------------------------------------------------- shadow of the car on the world
fn sun_car_place(p: vec3f) -> vec3f { let q = (S.car * vec4f(p, 1)).xyz; return vec3f(q.x * .5 + .5, .5 - q.y * .5, q.z); }
/** The map ends 3 m in front of the car and 3 m behind it. Behind it the shadow goes on: there every texel that is not empty (0) throws one. */
fn sun_car_misses(q: vec3f) -> bool { return S.carSize.z <= 0 || q.z >= 1 || q.z < -4 || any(q.xy <= vec2f(0)) || any(q.xy >= vec2f(1)); }
fn sun_car_depth(uv: vec2f) -> f32 { let n = vec2f(textureDimensions(carSunMap)); return textureLoad(carSunMap, vec2i(clamp(uv * n, vec2f(0), n - 1)), 0, 0); }
/** Point k of n on a disc, turned by cs. */
fn sun_disc(k: f32, n: f32, cs: vec2f) -> vec2f { let b = k * 2.399963; let r = sqrt(k / n); let v = vec2f(cos(b), sin(b)) * r; return vec2f(v.x * cs.x - v.y * cs.y, v.x * cs.y + v.y * cs.x); }
/** Soft edge that widens with the distance to the part of the car that throws the shadow. */
fn sun_car(p: vec3f, pix: vec2f) -> f32 {
  let q = sun_car_place(p); if (sun_car_misses(q)) { return 1; }
  let k = S.carSize.y * S.carSize.w / S.carSize.x; let z = max(q.z + .012 / S.carSize.y, 0); let wide = clamp((1 - q.z) * k, .003, .05); let nz = noise4(pix, F.frame); let a = nz.x * 2 * PI; let cs = vec2f(cos(a), sin(a)); var block = 0.0; var n = 0.0;
  for (var i = 0.0; i < 6; i += 1) { let d = sun_car_depth(q.xy + sun_disc(i + nz.y, 6, cs) * wide); if (d > z) { block += d; n += 1; } }
  if (n < .5) { return 1; }
  let r = max((block / n - q.z) * k, .0012); var s = 0.0; for (var i = 0.0; i < 9; i += 1) { s += step(sun_car_depth(q.xy + sun_disc(i + nz.z, 9, cs) * r), z); } return s / 9;
}
/** One read, for vertices. */
fn sun_car_vertex(p: vec3f) -> f32 { let q = sun_car_place(p); if (sun_car_misses(q)) { return 1; } return step(sun_car_depth(q.xy), max(q.z + .02 / S.carSize.y, 0)); }

// ---------------------------------------------------------------- for materials: 0 = shadow, 1 = the whole sun. F.sun (the hole in the clouds) is not in it.
/** Solid things: trunks, stones, props, the car. n = smooth normal, or 0 for the car itself, which has its own shadows. */
fn sun_visible(rel: vec3f, n: vec3f, pix: vec2f) -> f32 {
  if (F.sun <= 0) { return 0; }
  let p = rel + V.cam; let v = sun_baked(p + F.sunDir * S.ahead.w + n * .12); if (v <= 0 || dot(n, n) < .5) { return v; } return v * sun_car(p + n * .02, pix);
}
/** Leaves, needles, grass: per vertex, already soft. */
fn sun_visible_vertex(rel: vec3f) -> f32 {
  if (F.sun <= 0) { return 0; }
  let p = rel + V.cam; return sun_baked(p) * sun_car_vertex(p);
}
/** Road, land and the water on them. */
fn sun_visible_ground(rel: vec3f, n: vec3f, pix: vec2f) -> f32 {
  if (F.sun <= 0) { return 0; }
  let p = rel + V.cam; var v = 1.0;
  if (S.right.z > 0) {
    let ua = sun_ua(world_fold(p)); let q = sun_fine(ua); let t = sun_inside(q); v = 0; if (t < 1) { v = sun_read(sun_wide(ua), S.wide.vol, 0) * (1 - t); }
    if (t > 0) {
      // what one pixel covers on the flat ground, without derivatives, so that this also works after a branch
      let l = max(length(rel), .1); let dir = rel / l; let dz = select(-1.0, 1.0, dir.z >= 0) * max(abs(dir.z), .015); let ex = V.right * (2 * V.tanX * V.size.z * l); let ey = V.up * (2 * V.tanY * V.size.w * l); let k = S.fine.box.zw * S.grd.zw;
      v += textureSampleGrad(sunGround, linearRepeat, S.grd.xy + q * S.grd.zw, sun_ua(ex - dir * (ex.z / dz)) * k, sun_ua(ey - dir * (ey.z / dz)) * k).r * t;
    }
  }
  if (v <= 0) { return 0; } return v * sun_car(p + n * .01, pix);
}

// ---------------------------------------------------------------- haze
/** Share of the sun that reaches the air between the eye and a point `dist` metres away (1 = the film's value). t: half size picture from shaft.wgsl (share, distance), uv: place in the picture. */
fn shaft_at(t: texture_2d<f32>, uv: vec2f, dist: f32) -> f32 {
  let size = vec2f(textureDimensions(t)); if (size.x < 2) { return 1; }
  let x = uv * size - .5; let f = fract(x); let g = (floor(x) + 1) / size; let s = textureGather(0, t, linearClamp, g); let d = textureGather(1, t, linearClamp, g);
  let w = vec4f((1 - f.x) * f.y, f.x * f.y, f.x * (1 - f.y), (1 - f.x) * (1 - f.y)) + .02; let k = w / (.02 + abs(log2(max(d, vec4f(.1)) / max(dist, .1)))); return dot(s, k) / dot(k, vec4f(1));
}
