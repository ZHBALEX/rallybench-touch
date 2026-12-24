// Anti-aliasing over time for the cabin. Pixels with an alpha show the car; a second picture knows how far each of them has moved, wheels, hands and sleeves included. The world behind the windows is finished already and passes through.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var depth: texture_depth_2d;
@group(1) @binding(2) var history: texture_2d<f32>;
@group(1) @binding(3) var<uniform> U: vec4f;                               // x: 1 = there is no history
@group(1) @binding(4) var moves: texture_2d<f32>;                          // how far every point has moved since the last frame

fn squash(c: vec3f) -> vec3f { return c / (1 + 6 * max(c.r, max(c.g, c.b))); }
fn unsquash(c: vec3f) -> vec3f { return c / max(1 - 6 * max(c.r, max(c.g, c.b)), 1e-4); }
fn ycc(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(.25, .5, .25)), c.r - c.b, dot(c, vec3f(-.5, 1, -.5))); }
fn rgb(c: vec3f) -> vec3f { let t = c.x - c.z * .5; return vec3f(t + c.y * .5, c.x + c.z * .5, t - c.y * .5); }
fn history_at(uv: vec2f, size: vec2f) -> vec4f {
  let p = uv * size; let c = floor(p - .5) + .5; let f = p - c; let w0 = f * (-.5 + f * (1 - .5 * f)); let w1 = 1 + f * f * (-2.5 + 1.5 * f); let w2 = f * (.5 + f * (2 - 1.5 * f)); let w3 = f * f * (-.5 + .5 * f);
  let w12 = w1 + w2; let t0 = (c - 1) / size; let t3 = (c + 2) / size; let t12 = (c + w2 / w12) / size;
  var s = textureSampleLevel(history, linearClamp, vec2f(t12.x, t0.y), 0) * (w12.x * w0.y); s += textureSampleLevel(history, linearClamp, vec2f(t0.x, t12.y), 0) * (w0.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t12.x, t12.y), 0) * (w12.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t3.x, t12.y), 0) * (w3.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t12.x, t3.y), 0) * (w12.x * w3.y);
  return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}

@fragment fn cabin_taa(i: FsOut) -> @location(0) vec4f {
  let size = V.size.xy; let at = vec2i(i.pos.xy); let hi = vec2i(size) - 1; let mid = textureLoad(color, at, 0);
  var sum = vec3f(0); var ws = 0.0; var m1 = vec3f(0); var m2 = vec3f(0); var zn = -1.0; var zp = at; var tag = 0.0; var lo = vec3f(1e9); var up = vec3f(-1e9); let off = V.jitter.xy * size;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let p = clamp(at + vec2i(x, y), vec2i(0), hi); let c = textureLoad(color, p, 0); let q = ycc(squash(max(c.rgb, vec3f(0)))); let d = vec2f(f32(x), f32(y)) - off; let w = exp(-dot(d, d) * 2.6); sum += q * w; ws += w; m1 += q; m2 += q * q; lo = min(lo, q); up = max(up, q);
    if (c.a > .002) { let z = textureLoad(depth, p, 0); if (z > zn) { zn = z; zp = p; tag = c.a; } }
  } }
  if (tag <= 0) { return vec4f(mid.rgb, 1); }                                 // only world here
  let now = sum / ws; let mean = m1 / 9; let dev = sqrt(max(m2 / 9 - mean * mean, vec3f(0)));
  // where has this point of the car been one frame ago
  let step = textureLoad(moves, zp, 0).xy; let back = i.uv - step; var a = 1.0; var h = now;
  if (U.x < .5 && all(back > vec2f(0)) && all(back < vec2f(1))) {
    let old = history_at(back, size); let px = length(step * size); let o = ycc(squash(max(old.rgb, vec3f(0)))); let e = max(dev * mix(1.6, 1.0, sat(px / 12)), vec3f(4e-5)); let r = abs(o - mean) / e; let k = max(r.x, max(r.y, r.z)); h = select(o, mean + (o - mean) / k, k > 1); h = clamp(h, lo, up); a = mix(.07, .16, sat(px / 16));
  }
  return vec4f(max(unsquash(rgb(mix(h, now, a))), vec3f(0)), 1);
}
