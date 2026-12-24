// What car and windscreen share: uniforms of the car (group 1), reflections of the cabin and of the world, shadow of the car on itself.
// All positions and directions in car space (X right, Y forward, Z up). Needs frame, ambient, brdf, surface, sun, light in front of it.
struct Node { lo: vec4f, size: vec4f, m0: vec4f, m1: vec4f, m2: vec4f, p0: vec4f, p1: vec4f, p2: vec4f }                // from number 64 on: bones of the driver, m = what the bone has done since the straight wheel, p = the same one frame ago
@group(1) @binding(0) var<storage, read> nodes: array<Node>;
@group(1) @binding(1) var<storage, read> lobes: array<vec4f>;              // 0-23: radiance of the world in the lobes, w = brightness; 24-47: directions; 48-71: sunlight spread over the lobes; 72-95: radiance again for things outside, where the lowest eight see only what lies above the horizon
@group(1) @binding(2) var envCube: texture_cube<f32>;                      // the world around the car, world axes, blurred levels
@group(1) @binding(3) var panoLit: texture_2d<f32>;                        // the cabin seen from its middle in its present light, windows included, blurred levels
@group(1) @binding(4) var carShadow: texture_depth_2d;
struct CarU { cam: vec3f, fill: f32, sunDir: vec3f, sun: f32, sunColor: vec3f, steer: f32, shadow: mat4x4f, leds: u32, screenGain: f32, wetGlass: f32, brake: f32, panoPos: vec3f, ground: f32, camPrev: vec3f, dashLight: f32, prevClip: mat4x4f, steerPrev: f32, arm: f32, armPrev: f32, spare: f32, grip: vec4f, gripPrev: vec4f }   // prevClip: car space of the last frame -> its picture; arm: steering shape that the right sleeve shows; grip: shares of the right glove open, on the gear lever, on the handbrake (the rest: on the rim)
@group(1) @binding(5) var<uniform> C: CarU;
@group(1) @binding(6) var screenTex: texture_2d<f32>;
@group(1) @binding(7) var behind: texture_2d<f32>;                         // the finished world behind the glass
@group(1) @binding(8) var spare: texture_2d<f32>;

fn to_world(v: vec3f) -> vec3f { return F.carX * v.x + F.carY * v.y + F.carZ * v.z; }
fn to_car(v: vec3f) -> vec3f { return vec3f(dot(v, F.carX), dot(v, F.carY), dot(v, F.carZ)); }

fn pano_uv(d: vec3f) -> vec2f { return vec2f(.5 + atan2(d.x, d.y) * .15915494, .5 - asin(clamp(d.z, -1, 1)) * .31830989); }
/** What a mirror at p shows in the direction r, inside the cabin: the surroundings are a box. */
fn inside_mirror(p: vec3f, r: vec3f, rough: f32) -> vec3f {
  let lo = vec3f(-.72, -1.15, .12); let hi = vec3f(.72, 1.05, 1.42); let a = (lo - p) / r; let b = (hi - p) / r; let t = max(a, b); let k = clamp(min(t.x, min(t.y, t.z)), .05, 3.0); let d = normalize(p + r * k - C.panoPos);
  let uv = pano_uv(d); let size = vec2f(textureDimensions(panoLit)); return textureSampleLevel(panoLit, linearRepeat, clamp(uv, vec2f(0), vec2f(1)), max(rough * 7.5 - .6, 0)).rgb;
}
fn outside_mirror(r: vec3f, rough: f32) -> vec3f { return textureSampleLevel(envCube, linearClamp, to_world(r), max(rough * 6.0, 0)).rgb; }

/** Shadow of the car's own parts on itself; the sun is a disc, so the edge gets softer with distance. */
fn own_shadow(p: vec3f, g: vec3f, pix: vec2f) -> f32 {
  let q = (C.shadow * vec4f(p + g * .004, 1)).xyz; let uv = vec2f(q.x * .5 + .5, .5 - q.y * .5); if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return 1; }
  let size = vec2f(textureDimensions(carShadow)); let nz = noise4(pix, F.frame); let a = nz.x * 2 * PI; let cs = vec2f(cos(a), sin(a)); var block = 0.0; var cnt = 0.0;
  for (var i = 0; i < 6; i++) { let r = sqrt((f32(i) + nz.y) / 6) * .02; let b = f32(i) * 2.399963; let o = vec2f(cos(b) * cs.x - sin(b) * cs.y, cos(b) * cs.y + sin(b) * cs.x) * r; let z = textureLoad(carShadow, clamp(vec2i((uv + o) * size), vec2i(0), vec2i(size) - 1), 0); if (z > q.z) { block += z; cnt += 1; } }
  if (cnt == 0) { return 1; } let gap = (block / cnt - q.z) * 6.0; let w = clamp(gap * .028 / 5.0, .0008, .02); var s = 0.0;
  for (var i = 0; i < 10; i++) { let r = sqrt((f32(i) + nz.z) / 10) * w; let b = f32(i) * 2.399963; let o = vec2f(cos(b) * cs.x - sin(b) * cs.y, cos(b) * cs.y + sin(b) * cs.x) * r; s += textureSampleCompareLevel(carShadow, shadowCompare, uv + o, q.z); }
  return s / 10;
}

