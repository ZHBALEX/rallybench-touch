// Temporal anti-aliasing of the world layer, with upscaling: the history has the size of the output.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var depth: texture_depth_2d;
@group(1) @binding(2) var history: texture_2d<f32>;
struct T { reset: f32, sharp: f32, outSize: vec2f, carStep: mat4x4f, ghostStep: mat4x4f }       // carStep: position relative to the camera now -> relative to the camera of the last frame, for things that move with the car; ghostStep: the same for the car of the best run
@group(1) @binding(3) var<uniform> P: T;

fn squash(c: vec3f) -> vec3f { return c / (1 + 6 * max(c.r, max(c.g, c.b))); }
fn unsquash(c: vec3f) -> vec3f { return c / max(1 - 6 * max(c.r, max(c.g, c.b)), 1e-4); }
fn ycc(c: vec3f) -> vec3f { return vec3f(dot(c, vec3f(.25, .5, .25)), c.r - c.b, dot(c, vec3f(-.5, 1, -.5))); }
fn rgb(c: vec3f) -> vec3f { let t = c.x - c.z * .5; return vec3f(t + c.y * .5, c.x + c.z * .5, t - c.y * .5); }

/** Catmull-Rom with five bilinear reads. */
fn history_at(uv: vec2f, size: vec2f) -> vec4f {
  let p = uv * size; let c = floor(p - .5) + .5; let f = p - c; let w0 = f * (-.5 + f * (1 - .5 * f)); let w1 = 1 + f * f * (-2.5 + 1.5 * f); let w2 = f * (.5 + f * (2 - 1.5 * f)); let w3 = f * f * (-.5 + .5 * f);
  let w12 = w1 + w2; let t0 = (c - 1) / size; let t3 = (c + 2) / size; let t12 = (c + w2 / w12) / size;
  var s = textureSampleLevel(history, linearClamp, vec2f(t12.x, t0.y), 0) * (w12.x * w0.y); s += textureSampleLevel(history, linearClamp, vec2f(t0.x, t12.y), 0) * (w0.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t12.x, t12.y), 0) * (w12.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t3.x, t12.y), 0) * (w3.x * w12.y); s += textureSampleLevel(history, linearClamp, vec2f(t12.x, t3.y), 0) * (w12.x * w3.y);
  return s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y);
}

struct Out { @location(0) color: vec4f, @location(1) motion: vec4f }        // motion: way of the pixel since the last frame in uv, distance, kind (1 = world, .875 = ghost, up to .5 = car, 0 = nothing)
@fragment fn taa(i: FsOut) -> Out {
  let size = V.size.xy; let at = (i.uv + V.jitter.xy) * size; let base = vec2i(floor(at)); let hi = vec2i(size) - 1;
  var sum = vec3f(0); var ws = 0.0; var m1 = vec3f(0); var m2 = vec3f(0); var n = 0.0; var zn = -1.0; var zp = base; var kind = 0.0; var lo = vec3f(1e9); var up = vec3f(-1e9);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let p = clamp(base + vec2i(x, y), vec2i(0), hi); let c = textureLoad(color, p, 0); if (c.a <= 0) { continue; }
    let q = ycc(squash(max(c.rgb, vec3f(0)))); let d = vec2f(p) + .5 - at; let w = exp(-dot(d, d) * P.sharp); sum += q * w; ws += w; m1 += q; m2 += q * q; n += 1; lo = min(lo, q); up = max(up, q);
    let z = textureLoad(depth, p, 0); if (z > zn) { zn = z; zp = p; kind = c.a; }
  } }
  var o: Out; if (n < .5) { o.color = vec4f(0); o.motion = vec4f(0); return o; }
  let now = sum / max(ws, 1e-5); let mean = m1 / n; let dev = sqrt(max(m2 / n - mean * mean, vec3f(0)));
  // where was this point one frame ago
  let quv = (vec2f(zp) + .5) / size; var rel = rel_from_depth(quv, max(zn, 1e-7)); var prev: vec3f; if (kind < .75) { prev = (P.carStep * vec4f(rel, 1)).xyz; } else if (kind < .95) { prev = (P.ghostStep * vec4f(rel, 1)).xyz; } else { prev = rel + V.camStep; }
  let c0 = V.viewProjStill * vec4f(rel, 1); let c1 = V.prevViewProj * vec4f(prev, 1); let u0 = vec2f(c0.x, -c0.y) / c0.w * .5 + .5; let u1 = vec2f(c1.x, -c1.y) / max(c1.w, 1e-4) * .5 + .5; let step = u0 - u1;
  o.motion = vec4f(step, length(rel), kind);
  let back = i.uv - step; var a = 1.0; var h = now;
  if (P.reset < .5 && all(back > vec2f(0)) && all(back < vec2f(1)) && c1.w > 0) {
    let old = history_at(back, P.outSize);
    if (old.a > .02) {
      let px = length(step * P.outSize); let g = mix(1.35, 1.0, sat(px / 24)); let q = ycc(squash(max(old.rgb / old.a, vec3f(0)))); let e = max(dev * g, vec3f(1e-4)); let r = (q - mean) / e; let k = max(abs(r.x), max(abs(r.y), abs(r.z))); h = select(q, mean + (q - mean) / k, k > 1); h = clamp(h, lo, up);
      a = mix(.075, .2, sat(px / 40)); a = mix(a, 1, .0);
    }
  }
  o.color = vec4f(max(unsquash(rgb(mix(h, now, a))), vec3f(0)), 1); return o;
}
