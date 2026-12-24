// The world mirrored at the plane of the road: finish the picture (fog, distance) and blur it for water films of different roughness. Used by probes.ts, read by around.wgsl. Needs the shared text in front of it.
struct FullOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full_vertex(@builtin(vertex_index) i: u32) -> FullOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FullOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }

@group(1) @binding(0) var mirrorColor: texture_2d<f32>;
@group(1) @binding(1) var mirrorDepth: texture_depth_2d;
/** The land from below (alpha -1): the plane of the road lies inside a slope here, no reflection starts at this place. */
fn covered(p: vec2i) -> bool { return textureLoad(mirrorColor, p, 0).a < -.5; }
fn open_sky(p: vec2i) -> bool { return textureLoad(mirrorDepth, p, 0) <= 0; }
/** First row below p that is not covered (or not sky): steps that double, then halving. */
fn first_other(p: vec2i, last: i32, reach: i32, cover: bool) -> i32 {
  var lo = 0; var hi = 1; while (hi < reach && p.y + hi < last) { let q = vec2i(p.x, p.y + hi); if (!select(open_sky(q), covered(q), cover)) { break; } lo = hi; hi *= 2; }
  for (var k = 0; k < 7 && hi - lo > 1; k++) { let m = (lo + hi) / 2; let q = vec2i(p.x, min(p.y + m, last)); if (select(open_sky(q), covered(q), cover)) { lo = m; } else { hi = m; } } return min(p.y + hi, last);
}
/** Colour with fog; alpha = 1 / distance from the mirrored camera (0 = sky). The way through the fog starts at the plane of the road, not at the mirrored camera. */
@fragment fn mirror_finish(i: FullOut) -> @location(0) vec4f {
  let size = vec2i(textureDimensions(mirrorColor)); var p = vec2i(i.pos.xy);
  // covered places get the picture of what stands at the foot of the slope, so that the blurred levels find something sensible there. The end of the land behind a slope (sky close to the horizon, above covered places) counts as covered.
  let last = size.y - 1; let ray = V.forward + V.right * (i.uv.x * 2 - 1) * V.tanX + V.up * (1 - i.uv.y * 2) * V.tanY; var fill = covered(p);
  if (!fill && dot(V.mirrorClip.xyz, ray) < .12 && open_sky(p)) { let q = first_other(p, last, 64, false); if (covered(vec2i(p.x, q))) { fill = true; p.y = q; } }
  if (fill) { p.y = first_other(p, last, size.y, true); }
  let c = textureLoad(mirrorColor, p, 0); let z = textureLoad(mirrorDepth, p, 0); if (z <= 0) { return vec4f(c.rgb, 0); }
  let rel = rel_from_depth((vec2f(p) + .5) / vec2f(size), z); let n = V.mirrorClip.xyz; let below = dot(n, V.cam) + V.mirrorClip.w; let rise = dot(n, rel); let t = sat(-below / max(rise, 1e-4));
  let f = fog_between(V.cam + rel * t, V.cam + rel); return vec4f(mix(c.rgb, f.sky + f.sun, f.amount), 1 / max(length(rel), .1));
}

@group(1) @binding(2) var blurIn: texture_2d<f32>;
@group(1) @binding(3) var blurOut: texture_storage_2d<rgba16float, write>;
// Level k = 1, 2, … is blurred in the vertical with a normal distribution of sqrt(2 (4^k - 1)) pixels of level 0, so 2.4, 5.5, 11, 23, 45, 90 (mirror_level() in around.wgsl knows it).
/** Half width across for a film that smears by v (radians) in the vertical, where the mirror shows the height e (sine). A rough film spreads the light by alpha * (sin(in) + sin(out)) to the side: close to the horizon the reflections stay sharp across and become long streaks. */
fn across(v: f32, e: f32) -> f32 { let m = min(v / .52, .5); let a = m / (2 - 3.2 * m); let u = 1.05 * m; return a * (e + sqrt(sqrt(max(e * e * e * e - u * u * u * u, 0)))); }
/** Next level: half the size. */
@compute @workgroup_size(8, 8) fn mirror_blur(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(blurOut)); if (any(vec2f(id.xy) >= size)) { return; } let src = vec2f(textureDimensions(blurIn)); let uv = (vec2f(id.xy) + .5) / size; let k = round(log2(V.size.x / size.x)); let px = V.size.x / src.x;
  let wide = sqrt(2 * (exp2(2 * k) - 1)); let had = sqrt(max(2 * (exp2(2 * k - 2) - 1), 0));
  // height above the road of the rays, linear in uv: the row of the horizon in every column
  let N = V.mirrorClip.xyz; let a = dot(N, V.forward - V.right * V.tanX + V.up * V.tanY); let b = 2 * dot(N, V.right) * V.tanX; let c = -2 * dot(N, V.up) * V.tanY; let flat = c < 1e-3;
  let horizon = select(-(a + b * uv.x) / c, -9.0, flat); let y = max(uv.y, horizon + .5 / size.y); let ray = V.forward + V.right * (uv.x * 2 - 1) * V.tanX + V.up * (1 - y * 2) * V.tanY; let l2 = dot(ray, ray);
  let f = V.size.x * .5 / V.tanX; let e = max(dot(N, ray), 0) / sqrt(l2); let w1 = across(wide / (f * l2), e) * f; let w0 = select(0.0, across(had / (f * l2), e) * f, k > 1.5);
  let sx = sqrt(max(w1 * w1 - w0 * w0, 0) + .3 * px * px) / px; let sy = sqrt(wide * wide - had * had) / px; let step = vec2f(sx * 1.1, sy * .85) / src; let most = select(2, 1, k < 2.5);
  var s = vec4f(0); var sum = 0.0;
  for (var i = -most; i <= most; i++) {
    let x = uv.x + f32(i) * step.x; let gx = exp(-.605 * f32(i * i)); let top = select(-(a + b * x) / c, -9.0, flat) + .5 / src.y;
    for (var j = -3; j <= 3; j++) { let v = y + f32(j) * step.y; let g = gx * exp(-.361 * f32(j * j)) * sat((v - top) / step.y + .5); if (g > 0) { s += textureSampleLevel(blurIn, linearClamp, vec2f(x, max(v, top)), 0) * g; sum += g; } }
  }
  if (sum <= 0) { s = textureSampleLevel(blurIn, linearClamp, vec2f(uv.x, y + .5 / src.y), 0); sum = 1; } textureStore(blurOut, id.xy, s / sum);
}
