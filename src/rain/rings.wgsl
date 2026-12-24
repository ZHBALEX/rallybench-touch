// Rings of the rain in standing water, for the shaders of road and ditches. Self-contained: no bindings, all names start with rr_ or rain_.

fn rr_hash(p: u32) -> u32 { var x = p * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }

/** Every cell of four turned grids gets a drop at its own time and at a new place each time; its ring dies before it reaches the border of the cell.
    p: place on the water in metres (may be wrapped, not larger than a few hundred metres); dx, dy: change of p from pixel to pixel; time in s; rain 0 ... 1.
    Result: xy = slope of the water, z = mean square slope of the waves that are too fine for this pixel (for a GGX mirror: alpha^2 += z). Nothing has to be faded out by distance. */
fn rain_rings(p: vec2f, dx: vec2f, dy: vec2f, time: f32, rain: f32) -> vec3f {
  const CELL = array<vec4f, 4>(vec4f(0.31, 0.52, 0.955336, 0.295520), vec4f(0.27, 0.46, 0.453596, 0.891207), vec4f(0.35, 0.60, -0.323290, 0.946300), vec4f(0.23, 0.40, -0.856889, 0.515501));   // size in m, period in s, cosine and sine of the turn
  const K = 502.65;                                                         // waves of 12.5 mm
  let foot = max(dot(dx, dx), dot(dy, dy)); let mean = 0.00029 * rain; if (rain <= 0.0) { return vec3f(0.0); } let near = 1.0 - smoothstep(0.005, 0.04, foot); if (near <= 0.0) { return vec3f(0.0, 0.0, mean); }
  var g = vec2f(0.0); var lost = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let k = CELL[i]; let q = vec2f(k.z * p.x - k.w * p.y, k.w * p.x + k.z * p.y) / k.x + 64.0; let c = floor(q); let id = rr_hash(bitcast<u32>(i32(c.x)) * 73u + rr_hash(bitcast<u32>(i32(c.y)) + i * 977u)); let t = time / k.y + f32(id & 65535u) / 65536.0; let age = fract(t); let n = rr_hash(id ^ (u32(floor(t)) * 2654435761u)); let m = rr_hash(n);
    if (f32(m >> 16u) / 65536.0 > rain) { continue; } let size = smoothstep(0.30, 0.95, f32(m & 65535u) / 65536.0); let v = (q - c - 0.5 - (vec2f(f32(n & 65535u), f32(n >> 16u)) / 65536.0 - 0.5) * (1.0 - 0.23 / k.x)) * k.x; let l = length(v); let x = 0.006 + age * k.y * 0.20 - l; if (x < -0.004) { continue; }   // x = distance behind the front
    let e = vec2f(k.z * v.x + k.w * v.y, k.z * v.y - k.w * v.x) / max(l, 0.006); let w = K * (abs(dot(dx, e)) + abs(dot(dy, e))); let keep = exp(w * w * -0.0417);      // e: away from the middle of the ring; w: angle of the wave within the pixel
    let a = 0.42 * pow(1.0 - age, 1.6) * size * smoothstep(-0.004, 0.002, x) * exp(max(x, 0.0) * -58.0); g += e * (a * keep * sin(x * K)); lost += 0.5 * a * a * (1.0 - keep * keep);
  }
  return vec3f(g * near, mix(mean, lost, near));
}
