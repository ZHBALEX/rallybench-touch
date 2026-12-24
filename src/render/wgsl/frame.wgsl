// Shared by every shader of the world and the car: uniforms of the frame and of the view, samplers, small helpers.
const PI = 3.14159265359;

struct Frame {
  sunDir: vec3f, sun: f32,              // direction to the sun (world), 0 = closed clouds .. 1
  sunColor: vec3f, sky: f32,            // irradiance of the sun at normal incidence, brightness of the sky (1 = film)
  carPos: vec3f, time: f32,             // car origin in the world, seconds
  carX: vec3f, rain: f32,               // axes of the car space in the world, rain 0..1
  carY: vec3f, wet: f32,
  carZ: vec3f, fog: f32,                // fog density factor, 1 = film
  mirrorPlane: vec4f,                   // plane of the road for the mirrored picture: n, d  (dot(n, world) + d = 0)
  wind: vec3f, frame: u32,              // wind at the plants, m/s; frame counter
  carSD: vec2f, speed: f32, dt: f32,
  lamps: vec4f,                         // head lamps, lamp pod, brake lamps, tail lamps: 0..1
}

struct View {
  viewProj: mat4x4f,                    // relative position (world - cam) to clip space, with jitter
  viewProjStill: mat4x4f,               // the same without jitter
  prevViewProj: mat4x4f,                // last frame without jitter, for positions relative to the camera of the last frame
  invViewProj: mat4x4f,                 // clip space (with jitter) to relative position
  cam: vec3f, near: f32,
  camStep: vec3f, kind: f32,            // camera now - camera of the last frame; 0 = main, 1 = mirror, 2 = cube, 3 = shadow
  right: vec3f, tanX: f32,
  up: vec3f, tanY: f32,
  forward: vec3f, lodScale: f32,        // LOD distances are multiplied with this
  size: vec4f,                          // width, height, 1 / width, 1 / height
  jitter: vec4f,                        // shift of this frame in uv, shift of the last frame
  planes: array<vec4f, 6>,              // frustum in relative space, inside: dot(p.xyz, rel) + p.w > 0
  mirrorClip: vec4f,                    // world plane, geometry below it is cut in the mirror (0 = off)
}

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<uniform> V: View;
@group(0) @binding(2) var linearClamp: sampler;
@group(0) @binding(3) var linearRepeat: sampler;
@group(0) @binding(4) var shadowCompare: sampler_comparison;
@group(0) @binding(5) var blueNoise: texture_2d<f32>;

fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn sq(x: f32) -> f32 { return x * x; }
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(.2126, .7152, .0722)); }
fn srgb_to_linear(c: vec3f) -> vec3f { return select(pow((c + .055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(.04045)); }

fn oct_decode(e: vec2f) -> vec3f { var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0); n.y += select(t, -t, n.y >= 0); return normalize(n); }

/** Four blue noise values for a pixel, another set in every frame. */
fn noise4(pix: vec2f, frame: u32) -> vec4f { let n = textureLoad(blueNoise, vec2u(pix) & vec2u(127), 0); return fract(n + f32(frame & 63u) * vec4f(.61803399, .75487767, .56984029, .8191725)); }
fn hash1(p: u32) -> f32 { var x = p * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return f32((x >> 22u) ^ x) / 4294967295.0; }
fn hash_u(p: u32) -> u32 { var x = p * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }

/** Relative position of a pixel (uv, reversed depth). */
fn rel_from_depth(uv: vec2f, z: f32) -> vec3f { let p = V.invViewProj * vec4f(uv.x * 2 - 1, 1 - uv.y * 2, z, 1); return p.xyz / p.w; }
/** Direction of the ray through a pixel. */
fn ray_dir(uv: vec2f) -> vec3f { return normalize(V.forward + V.right * (uv.x * 2 - 1) * V.tanX + V.up * (1 - uv.y * 2) * V.tanY); }
