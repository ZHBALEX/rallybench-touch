// Passes of src/render/outside.ts: the shade of the car on ground and plants around it.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fs_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
@group(1) @binding(0) var depth: texture_depth_2d;
struct OutsideU {
  heave: vec4f,                         // how far the wheels stand above their place at rest: front left, front right, rear left, rear right
  air: vec4f,                           // light per steradian x mist: front lamps of one side, one tail lamp, exhaust flame
  thin: vec4f,                          // how fast the mist behind the car gets thinner, 1 / m
  flame: vec4f                          // place of the exhaust flame in car space, its strength
}
@group(1) @binding(1) var<uniform> O: OutsideU;

/** Is p (car space) a place on the car itself? Its own shade is baked. */
fn on_car(p: vec3f) -> bool {
  let a = abs(p.xy - vec2f(0, .085)); if (a.x > .98 || a.y > 1.97) { return false; } if (p.z > .165) { return true; }
  let heave = O.heave[select(0u, 1u, p.x > 0) + select(2u, 0u, p.y > 0)]; return p.z > heave + .035 && abs(abs(p.x) - .78) < .115 && abs(abs(p.y) - 1.23) < .34;
}

/** Multiplies the picture. The car itself is left out by its place. */
@fragment fn outside_shade(i: FsOut) -> @location(0) vec4f {
  let z = textureLoad(depth, vec2i(i.pos.xy), 0); if (z <= 0) { discard; }
  let rel = rel_from_depth(i.uv, z); let p = beside(rel); if (p.z > .8 || p.z < -2.5 || abs(p.x) > 4.4 || abs(p.y) > 6) { discard; }
  if (on_car(p)) { discard; }
  // what a wet road mirrors is not dimmed by the shade: at flat angles most of its light comes from there. Below the car the mirror shows the floor of the car, which is dark as well
  let o = beside_shade(p); let flat = 1 - sat(abs(rel.z) / length(rel)); let k = 1 - .55 * flat * flat * flat * flat * (1 - o); return vec4f(vec3f(1 - .97 * k * o), 1);
}

// ---- glow of the lamps in the mist: light that a ray collects on its way past a lamp. Closed form of the film (lamps.py: beams): single scattering, along the ray only the angle seen from the lamp counts.
fn hg(c: f32) -> f32 { let g = .35; let q = 1 + g * g - 2 * g * c; return .0795775 * (1 - g * g) / (q * sqrt(q)); }
fn erf(x: f32) -> f32 { return tanh(clamp(x * 1.2025, -9, 9)); }
/** Main beam and its wide part. at = lamp, axis = its direction (both relative to the camera, world axes), ray, length of the ray. thin = how fast the mist gets thinner around the lamp (1 / m). */
fn mist(at: vec3f, axis: vec3f, ray: vec3f, len: f32, size: f32, thin: f32) -> f32 {
  let b = -dot(at, ray); let n = -at - ray * b; let h = sqrt(dot(n, n) + size * size); let na = dot(n, axis) / h; let da = dot(ray, axis); let A = sqrt(na * na + da * da); let s = atan2(da, na); let t0 = atan(b / h); let t1 = atan((len + b) / h); let m = clamp(s, t0, t1);
  let fade = exp(-h / max(cos(m), .05) * thin); var beam = 0.0; let LOBE = array<vec2f, 2>(vec2f(1, .0453), vec2f(.07, .124)); for (var k = 0; k < 2; k++) { let w = sqrt(A * .5) / LOBE[k].y; let x = (A - 1) / (LOBE[k].y * LOBE[k].y); if (x > -30) { beam += exp(x) * (erf(w * (t1 - s)) - erf(w * (t0 - s))) * LOBE[k].x * LOBE[k].y * 1.2533; } }
  return beam * hg(-sin(m)) * fade / h;
}
/** Halo of a lamp that shines everywhere to its front: four places along the ray, evenly spread over the angle seen from the lamp. */
fn halo(at: vec3f, axis: vec3f, ray: vec3f, len: f32, size: f32, thin: f32) -> f32 {
  let b = -dot(at, ray); let n = -at - ray * b; let h = sqrt(dot(n, n) + size * size); let na = dot(n, axis) / h; let da = dot(ray, axis); let t0 = atan(b / h); let t1 = atan((len + b) / h); if (h > 6) { return 0; }
  var sum = 0.0; for (var k = 0; k < 4; k++) { let f = mix(t0, t1, .125 + .25 * f32(k)); let c = max(cos(f), .02); let q = sin(f); sum += hg(-q) * max(c * na + q * da, 0) * exp(-h / c * thin); } return sum * .625 * (t1 - t0) / h;
}
/** What the mist adds to the picture. It is drawn before the fog of the world, which would dim it once more: therefore divided by what the fog lets through. */
@fragment fn outside_air(i: FsOut) -> @location(0) vec4f {
  let z = textureLoad(depth, vec2i(i.pos.xy), 0); let ray = ray_dir(i.uv - V.jitter.xy); var len = 70.0; var through = 1.0; if (z > 0) { let rel = rel_from_depth(i.uv, z); len = length(rel); through = 1 - fog_between(V.cam, V.cam + rel).amount; }
  let car = F.carPos - V.cam; var c = vec3f(0); let k = O.air;
  for (var s = -1.0; s < 2; s += 2) {
    if (k.x > 0) { let a = normalize(F.carY + F.carX * (.022 * s) - F.carZ * .02); let at = car + F.carX * (.36 * s) + F.carY * 2.03 + F.carZ * .63; c += vec3f(1, .895, .745) * ((mist(at, a, ray, min(len, 70), .075, .003) + halo(at, a, ray, min(len, 70), .10, .003) * .0019) * k.x); }
    if (k.y > 0) { c += vec3f(1, .035, .012) * (halo(car + F.carX * (.62 * s) - F.carY * 1.97 + F.carZ * .67, normalize(-F.carY - F.carZ * .05), ray, min(len, 30), .20, O.thin.x) * .35 * k.y); }
  }
  if (k.z > 0) { c += vec3f(1, .40, .10) * (halo(car + F.carX * O.flame.x + F.carY * O.flame.y + F.carZ * O.flame.z, -F.carY, ray, min(len, 30), .12, O.thin.x) * .5 * k.z); }
  return vec4f(c / max(through, .02), 0);
}
