// Wheels in motion: every point of a wheel is spread along its way around the axle while the shutter is open. Drawn over the finished picture of the world, one rectangle for each wheel. Needs SHARED in front of it.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: u32 }
@vertex fn wheel_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; o.k = k; return o; }
struct Wheel { hub: vec3f, turn: f32, axle: vec3f, pad: f32 }                 // middle in car space, angle it turns during the exposure, axle to the right
@group(1) @binding(0) var depth: texture_depth_2d;
@group(1) @binding(1) var picture: texture_2d<f32>;
@group(1) @binding(2) var<uniform> W: array<Wheel, 4>;
const TYRE = .336; const RIM = .205; const HALF = .118; const STEPS = 28;

fn wheel_in(rel: vec3f) -> vec3f { let q = rel + V.cam - F.carPos; return vec3f(dot(q, F.carX), dot(q, F.carY), dot(q, F.carZ)); }
fn wheel_out(p: vec3f) -> vec3f { return F.carPos - V.cam + F.carX * p.x + F.carY * p.y + F.carZ * p.z; }
/** Place in car space that is seen at uv; far away where there is only sky. */
fn seen(uv: vec2f) -> vec3f { let size = vec2f(textureDimensions(depth)); let t = floor(clamp((uv + V.jitter.xy) * size, vec2f(0), size - 1)); let z = textureLoad(depth, vec2i(t), 0); if (z <= 0) { return vec3f(1e4); } return wheel_in(rel_from_depth((t + .5) / size, z)); }

@fragment fn wheel_blur(i: FsOut) -> @location(0) vec4f {
  let w = W[i.k]; let eye = wheel_in(vec3f(0)) - w.hub; let there = seen(i.uv) - w.hub; let ray = normalize(wheel_in(ray_dir(i.uv)) - wheel_in(vec3f(0))); let way = length(there - eye); let out = sign(dot(eye, w.axle));
  // the spokes: all of them on one plane, so that the gaps between them turn on the same circle, whatever is seen through them
  let flat = dot(ray, w.axle); let t = (out * .055 - dot(eye, w.axle)) / flat; let q0 = eye + ray * t; let e0 = q0 - w.axle * (out * .055); let spokes = abs(flat) > .12 && t > 0 && way > t - .09 && dot(e0, e0) < RIM * RIM;
  var at = q0; if (!spokes) { let a = dot(there, w.axle); at = there; if (abs(a) > HALF || length(there - w.axle * a) > TYRE) { discard; } }
  let h = dot(at, w.axle); let e1 = at - w.axle * h; let e2 = cross(w.axle, e1); let span = min(abs(w.turn), 1.6); let j = noise4(i.pos.xy, F.frame).x - .5; var sum = vec4f(0);
  for (var k = 0; k < STEPS; k++) {
    let f = ((f32(k) + .5 + j) / f32(STEPS) - .5) * span; let l = w.axle * h + e1 * cos(f) + e2 * sin(f); let c = V.viewProjStill * vec4f(wheel_out(w.hub + l), 1); if (c.w <= .02) { continue; }
    let uv = vec2f(c.x, -c.y) / c.w * .5 + .5; if (any(uv <= vec2f(0)) || any(uv >= vec2f(1))) { continue; }
    // a place counts when the wheel is not hidden there
    let s = seen(uv) - w.hub; if (spokes) { if (length(s - eye) < length(l - eye) - .09) { continue; } } else { let b = dot(s, w.axle); if (dot(s - l, s - l) > .055 * .055 || abs(b) > HALF || length(s - w.axle * b) > TYRE + .004) { continue; } }
    sum += vec4f(textureSampleLevel(picture, linearClamp, uv, 0).rgb, 1);
  }
  if (sum.w < .5) { discard; } return vec4f(sum.rgb / sum.w, 1);
}
