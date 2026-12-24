// Part 4: drawing over the finished picture of the world. Mist goes into a small picture first: sums of optical depth, light, distance and its square, so the order does not matter and the mist fades softly behind and in front of things.
struct Streak { a: vec4f, b: vec4f, c: vec4f }
struct Blob { a: vec4f, b: vec4f, c: vec4f }
@group(1) @binding(1) var<storage, read> streaks: array<Streak>;
@group(1) @binding(2) var<storage, read> blobs: array<Blob>;
@group(1) @binding(3) var worldDepth: texture_depth_2d;
@group(1) @binding(4) var frontDepth: texture_depth_2d;
@group(1) @binding(5) var mistLight: texture_2d<f32>;                      // light * optical depth, optical depth
@group(1) @binding(6) var mistWhere: texture_2d<f32>;                      // log2 of the distance against that of the car * optical depth, the square of it * optical depth

/** Distance (along the view) of what stands in the picture at this place: world, or the bonnet in front of it. */
fn solid_at(uv: vec2f) -> f32 {
  let p = vec2i(clamp((uv + V.jitter.xy) * X.inner.xy, vec2f(0), X.inner.xy - 1)); var z = X.inner.z / max(textureLoad(worldDepth, p, 0), 1e-8);
  let n = textureDimensions(frontDepth); if (n.x > 1u) { z = min(z, X.inner.w / max(textureLoad(frontDepth, vec2i(uv * vec2f(n)), 0), 1e-8)); } return z;
}

// ---------------------------------------------------------------- mist
struct BlobOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) c: vec4f, @location(2) @interpolate(flat) z: vec2f, @location(3) @interpolate(flat) seed: vec3f }
@vertex fn blob_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> BlobOut {
  let b = blobs[k]; let q = (vec2f(f32(i & 1u), f32(i >> 1u)) * 2 - 1) * 2.6; var o: BlobOut; let hs = X.mist.xy * .5; let e = normalize(b.b.xy * hs + vec2f(1e-6, 0)); o.pos = vec4f(b.a.xy + b.b.xy * q.x + vec2f(-e.y, e.x) * (b.b.z * q.y) / hs, .5, 1); o.at = q; o.c = b.c; o.z = b.a.zw; o.seed = vec3f(fract(b.b.w * vec2f(1, 7.31)), floor(b.b.w)); return o;
}
struct BlobSum { @location(0) light: vec4f, @location(1) way: vec4f }
@fragment fn blob_fragment(i: BlobOut) -> BlobSum { var g = exp(-.5 * dot(i.at, i.at)) - .034; if (g <= 0) { discard; }
  // torn outline, so that no parcel can be seen as a ball
  let n = textureSampleLevel(pattern, wrap, i.at * .060 + i.seed.xy, 5).yz * .6 + textureSampleLevel(pattern, wrap, i.at * .17 + i.seed.yx, 4).yz * .4; g *= mix(sat((n.x - .30) * 2.4 + (n.y - .24) * 1.6) * 1.5, .8, i.seed.z * .4); let t = i.c.w * g; var o: BlobSum; o.light = vec4f(i.c.rgb * t, t); o.way = vec4f(i.z.x * t, (i.z.x * i.z.x + i.z.y * i.z.y) * t, 0, 0); return o; }

struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn over_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
/** Mist behind the car without any structure: a soft body in its wake, summed up along the ray. */
@fragment fn veil_fragment(i: FsOut) -> BlobSum {
  let d = V.forward + V.right * ((i.uv.x * 2 - 1) * V.tanX + 1e-5) + V.up * ((1 - i.uv.y * 2) * V.tanY + 1e-5); let v = length(X.carVel.xy); let a = select(-normalize(F.carY.xy), -X.carVel.xy / max(v, .01), v > 2.5); let s = vec2f(-a.y, a.x);
  let c = V.cam - F.carPos; let p0 = vec3f(dot(c.xy, s), dot(c.xy, a), c.z); let pd = vec3f(dot(d.xy, s), dot(d.xy, a), d.z) + 1e-6;
  let lo = (vec3f(-4.6, 1.1, -.3) - p0) / pd; let hi = (vec3f(4.6, X.veil.w, 3.2) - p0) / pd; let n0 = min(lo, hi); let n1 = max(lo, hi); let t0 = max(max(n0.x, max(n0.y, n0.z)), .3); let t1 = min(n1.x, min(n1.y, n1.z)); if (t1 <= t0) { discard; }
  let dt = (t1 - t0) / 10; var sum = vec4f(0); var way = vec2f(0); var sun = 0.0;
  for (var k = 0; k < 10; k++) {
    let t = t0 + (f32(k) + .5) * dt; let q = p0 + pd * t; let y = q.y - 1.1; let w = vec2f(.78 + 1.15 * (1 - exp(-y / 9)), .38 + .85 * (1 - exp(-y / 4.5))); let e = vec2f(q.x - X.veil.y * .5 * q.y * q.y, q.z - .10) / w; let n = noise3((V.cam + d * t) / 1.9);
    let r = smoothstep(0, 2.4, y) * smoothstep(X.veil.w - 1.1, (X.veil.w - 1.1) * .5, y) * exp(-y / (.55 * max(X.veil.z, 6.0)) - .5 * dot(e, e)) / (w.x * w.y) * max(1 + .9 * n.x + .5 * n.y, 0); let l = log2(t) - X.lens.z; sum += vec4f(d * t, 1) * r; way += vec2f(l, l * l) * r; if (F.sun > 0) { sun += r * sun_visible_vertex(d * t); }
  }
  let m = X.veil.x * .31831 * dt * length(d); let tau = sum.w * m; if (tau < .0015) { discard; } let rel = sum.xyz / sum.w; let p = V.cam + rel; var o: BlobSum; o.light = vec4f(in_fog(air_lit(p, rel, max(p.z - F.carPos.z, .1), .55, sun / sum.w), p) * tau, tau); o.way = vec4f(way * m, 0, 0); return o;
}
/** Share of the mist that lies in front of the distance z (log2). */
fn before(z: f32, w: vec2f) -> f32 { let s = sqrt(max(w.y - w.x * w.x, 4e-4)); return 1 / (1 + exp(-1.7 * (z - w.x) / s)); }
@fragment fn mist_over(i: FsOut) -> @location(0) vec4f {
  let m = textureSampleLevel(mistLight, linearClamp, i.uv, 0); if (m.a < .0004) { discard; } let w = textureSampleLevel(mistWhere, linearClamp, i.uv, 0).xy / m.a;
  let t = exp(-m.a * before(log2(solid_at(i.uv)) - X.lens.z, w)); return vec4f(m.rgb / m.a * (1 - t), t);
}

// ---------------------------------------------------------------- drops
struct StreakOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) size: vec3f, @location(2) @interpolate(flat) c: vec4f, @location(3) dist: f32 }
@vertex fn streak_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> StreakOut {
  let s = streaks[k]; let hs = X.size.xy * .5; let a = s.a.xy * hs; let b = s.b.xy * hs; let way = a - b; let l = length(way); let e = select(vec2f(1, 0), way / max(l, 1e-4), l > .01); let hl = l * .5; let hw = s.a.w; let side = f32(i & 1u) * 2 - 1; let end = f32(i >> 1u) * 2 - 1;
  let rim = hw + s.c.w + .5; let at = vec2f(end * (hl + rim), side * rim); let p = (a + b) * .5 + e * at.x + vec2f(-e.y, e.x) * at.y; var o: StreakOut; o.pos = vec4f(p / hs, .5, 1); o.at = at; o.size = vec3f(hl, hw, s.c.w); o.dist = mix(s.b.z, s.a.z, end * .5 + .5);
  // mist in front of the drop
  let uv = vec2f(.5 + (a.x + b.x) / hs.x * .25, .5 - (a.y + b.y) / hs.y * .25); let m = textureSampleLevel(mistLight, linearClamp, uv, 0); var t = 1.0; if (m.a > .001) { let w = textureSampleLevel(mistWhere, linearClamp, uv, 0).xy / m.a; t = exp(-m.a * before(log2(s.a.z) - X.lens.z, w)); }
  o.c = vec4f(s.c.rgb, s.b.w * t); return o;
}
@fragment fn streak_fragment(i: StreakOut) -> @location(0) vec4f {
  let q = vec2f(max(abs(i.at.x) - i.size.x, 0), i.at.y); let r = length(q); var c = sat((i.size.y - r) / (2 * i.size.z) + .5); c = c * c * (3 - 2 * c); c *= smoothstep(0, .055 + .004 * i.dist, solid_at(i.pos.xy * X.size.zw) - i.dist); let a = c * i.c.a; if (a < .002) { discard; } return vec4f(i.c.rgb * a, a);
}
