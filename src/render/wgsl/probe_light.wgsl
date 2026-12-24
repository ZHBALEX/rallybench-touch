// Light for the cabin: the 24 lobes of docs/ARCHITECTURE.md out of the cube around the car, and the picture of the cabin in its present light. Used by probes.ts. Needs the shared text in front of it.
fn cube_dir(face: u32, q: vec2f) -> vec3f {
  switch face { case 0u: { return vec3f(1, -q.y, -q.x); } case 1u: { return vec3f(-1, -q.y, q.x); } case 2u: { return vec3f(q.x, 1, q.y); } case 3u: { return vec3f(q.x, -1, -q.y); } case 4u: { return vec3f(q.x, -q.y, 1); } default: { return vec3f(-q.x, -q.y, -1); } }
}
fn to_car_space(v: vec3f) -> vec3f { return vec3f(dot(v, F.carX), dot(v, F.carY), dot(v, F.carZ)); }

/** b_i of a direction in car space. */
fn lobe_share(i: u32, d: vec3f) -> f32 {
  let turn = fract(atan2(d.x, d.y) / (2 * PI) - f32(i & 7u) / 8 + .5) - .5; let a = cos(PI / 2 * min(abs(turn) * 8, 1.0)); let el = asin(clamp(d.z, -1, 1)) * 57.29577951; let band = i >> 3u;
  let low = cos(PI / 2 * sat((el + 25) / 33)); let high = sin(PI / 2 * sat((el - 8) / 37)); var b = low * low; if (band == 2u) { b = high * high; } if (band == 1u) { b = 1 - low * low - high * high; } return a * a * b;
}

struct LobeU { share: f32, directed: f32, points: f32, free: f32, eyes: array<vec4f, 8> }   // share of the new value; 1 = direction weighted with the light; number of points; points of the windows in car space where the sun is tested
@group(1) @binding(0) var<uniform> Q: LobeU;
@group(1) @binding(1) var around: texture_2d_array<f32>;                      // three levels of the cube, 64 - 16 texels wide
@group(1) @binding(2) var<storage, read_write> lobes: array<vec4f, 96>;

struct Sum { light: vec3f, sum: f32, dir: vec3f, bright: vec3f }
var<workgroup> sums: array<Sum, 64>;
fn add(a: u32, b: u32) { sums[a].light += sums[b].light; sums[a].sum += sums[b].sum; sums[a].dir += sums[b].dir; sums[a].bright += sums[b].bright; }
/** One group per lobe; its 64 threads share the texels of the cube. Groups 24 - 31 look at the lowest eight lobes once more, only at what lies above the horizon: second set of colours for light maps that already contain the ground. */
@compute @workgroup_size(64) fn gather(@builtin(workgroup_id) lobe: vec3u, @builtin(local_invocation_index) t: u32) {
  let above = lobe.x >= 24u; let i = lobe.x % 24u; let n = textureDimensions(around, select(2u, 0u, above)).x; var o: Sum;
  let low = n * 9u / 32u; let rows = n - 2 * low; let many = select(6u * n, 4u * rows, above) * n;          // near the horizon: rows up to 24 degrees from the middle of the four upright faces (sideways on +X and -X)
  for (var k = t; k < many; k += 64u) {
    var face = k / (n * n); var p = vec2u(k % n, (k / n) % n); if (above) { face = k / (n * rows); p = vec2u(k % n, low + (k / n) % rows); if (face < 2u) { p = p.yx; } }
    let q = (vec2f(p) + .5) / f32(n) * 2 - 1; let l = inverseSqrt(1 + dot(q, q)); let d = to_car_space(cube_dir(face, q) * l); var b = lobe_share(i, d) * l * l * l; if (above) { b *= sat(d.z * f32(n) * .5 / l - .5); } if (b <= 0) { continue; }
    let c = max(textureLoad(around, p, face, select(2u, 0u, above)).rgb, vec3f(0)); o.light += c * b; o.sum += b; o.dir += d * b; o.bright += d * (b * lum(c));
  }
  sums[t] = o; workgroupBarrier(); if (t < 8u) { for (var k = 1u; k < 8u; k++) { add(t, t + k * 8u); } } workgroupBarrier(); if (t != 0u) { return; }
  for (var k = 1u; k < 8u; k++) { add(0u, k); } o = sums[0]; let light = o.light / max(o.sum, 1e-6); let slot = select(i, 72u + i, above); let old = lobes[slot];
  let now = select(light, mix(old.rgb, light, Q.share), old.w >= 0 && all(old.rgb < vec3f(1e4))); lobes[slot] = vec4f(now, lum(now)); if (above) { return; } if (i >= 8u) { lobes[72u + i] = vec4f(now, lum(now)); }
  let area = o.sum * 4 / f32(n * n); var dir = normalize(o.dir); let bl = length(o.bright); if (bl > 1e-6) { dir = normalize(mix(dir, o.bright / bl, Q.directed)); } lobes[24u + i] = vec4f(dir, area);   // area = solid angle of the lobe
  let part = lobe_share(i, to_car_space(F.sunDir)) * F.sun; var sun = 0.0; if (part > 0) { for (var k = 0u; k < u32(Q.points); k++) { let e = Q.eyes[k].xyz; sun += sun_visible_vertex(world_fold(F.carPos + F.carX * e.x + F.carY * e.y + F.carZ * e.z) - V.cam); } sun /= Q.points; }
  let s = F.sunColor * (sun * part / area); let olds = lobes[48u + i].rgb; lobes[48u + i] = vec4f(select(s, mix(olds, s, Q.share), all(olds < vec3f(1e4))), sun);
}

// ---------------------------------------------------------------- picture of the cabin from its middle
struct PanoU { scale: array<vec4f, 6>, taps: array<vec4f, 24> }
@group(1) @binding(3) var<uniform> P: PanoU;
@group(1) @binding(4) var panoT: texture_2d_array<f32>;                      // light transport of the lobes, 6 x 4 channels, square root
@group(1) @binding(5) var panoTint: texture_2d<f32>;                         // colour of the things, alpha = window
@group(1) @binding(6) var<storage, read> lobesIn: array<vec4f, 96>;
@group(1) @binding(7) var world: texture_cube<f32>;
@group(1) @binding(8) var panoIn: texture_2d<f32>;
@group(1) @binding(9) var panoOut: texture_storage_2d<rgba16float, write>;

fn pano_dir(uv: vec2f) -> vec3f { let a = (uv.x - .5) * 2 * PI; let t = uv.y * PI; return vec3f(sin(a) * sin(t), cos(a) * sin(t), cos(t)); }
fn pano_at(d: vec3f) -> vec2f { return vec2f(.5 + atan2(d.x, d.y) * .15915494, .5 - asin(clamp(d.z, -1, 1)) * .31830989); }

@compute @workgroup_size(8, 8) fn relight(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(panoOut); let uv = (vec2f(id.xy) + .5) / vec2f(size); let p = vec2u(uv * vec2f(textureDimensions(panoTint))); var c = vec3f(0);
  for (var k = 0u; k < 6u; k++) { let q = textureLoad(panoT, vec2u(uv * vec2f(textureDimensions(panoT))), k, 0); let t = q * q * P.scale[k]; for (var j = 0u; j < 4u; j++) { let i = k * 4u + j; c += (lobesIn[i].rgb + lobesIn[48u + i].rgb) * t[j]; } }
  let m = textureLoad(panoTint, p, 0); c *= srgb_to_linear(m.rgb); let d = pano_dir(uv); let out = textureSampleLevel(world, linearClamp, F.carX * d.x + F.carY * d.y + F.carZ * d.z, 1.0).rgb; textureStore(panoOut, id.xy, vec4f(mix(c, out, m.a), m.a));
}
@compute @workgroup_size(8, 8) fn pano_shrink(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(panoOut))) { return; } let p = id.xy * 2u; let m = textureDimensions(panoIn) - 1u; var s = vec4f(0); for (var k = 0u; k < 4u; k++) { s += textureLoad(panoIn, min(p + vec2u(k & 1u, k >> 1u), m), 0); } textureStore(panoOut, id.xy, s * .25);
}
@compute @workgroup_size(8, 8) fn pano_blur(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(panoOut); if (any(id.xy >= size)) { return; } let n = pano_dir((vec2f(id.xy) + .5) / vec2f(size)); let b = basis(n); var s = vec4f(0); var w = 0.0;
  for (var i = 0u; i < 24u; i++) { let t = P.taps[i]; s += textureSampleLevel(panoIn, linearRepeat, clamp(pano_at(b * vec3f(t.xy, sqrt(max(1 - dot(t.xy, t.xy), 0)))), vec2f(-1, .002), vec2f(2, .998)), t.w) * t.z; w += t.z; }
  textureStore(panoOut, id.xy, s / w);
}
