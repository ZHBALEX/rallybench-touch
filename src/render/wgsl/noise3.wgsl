// Chance that hangs on a place, for bent metal, cracks and scratches, and how sheet metal buckles.
fn hash3(p: vec3i) -> f32 { var x = (u32(p.x) * 73856093u) ^ (u32(p.y) * 19349663u) ^ (u32(p.z) * 83492791u); x = (x ^ (x >> 15u)) * 2246822519u; x = (x ^ (x >> 13u)) * 3266489917u; return f32((x ^ (x >> 16u)) >> 8u) / 16777216.0; }
fn hash33(p: vec3i) -> vec3f { var x = (u32(p.x) * 73856093u) ^ (u32(p.y) * 19349663u) ^ (u32(p.z) * 83492791u); x = (x ^ (x >> 15u)) * 2246822519u; x = (x ^ (x >> 13u)) * 3266489917u; x ^= x >> 16u; return vec3f(f32(x & 1023u), f32((x >> 10u) & 1023u), f32(x >> 20u) * .25) / 1023.0; }
/** -1 … 1, smooth, one hill per unit. */
fn noise(p: vec3f) -> f32 {
  let i = vec3i(floor(p)); let f = fract(p); let w = f * f * (3 - 2 * f); let e = vec2i(0, 1);
  return mix(mix(mix(hash3(i), hash3(i + e.yxx), w.x), mix(hash3(i + e.xyx), hash3(i + e.yyx), w.x), w.y), mix(mix(hash3(i + e.xxy), hash3(i + e.yxy), w.x), mix(hash3(i + e.xyy), hash3(i + e.yyy), w.x), w.y), w.z) * 2 - 1;
}
/** Pieces of about one unit: something random for each (0 … 1), distance to the next piece (0 = on the edge). */
struct Cell { any: vec3f, edge: f32 }
fn cells(p: vec3f) -> Cell {
  let i = vec3i(floor(p)); let f = fract(p); var a = 9.0; var b = 9.0; var c = vec3i(0);
  for (var k = 0; k < 27; k++) { let g = vec3i(k % 3, (k / 3) % 3, k / 9) - 1; let v = vec3f(g) + hash33(i + g) - f; let d = dot(v, v); if (d < a) { b = a; a = d; c = i + g; } else if (d < b) { b = d; } }
  return Cell(hash33(c + 91), sqrt(b) - sqrt(a));
}
/** noise() with its slope: x = value, yzw = change per unit. */
fn noised(p: vec3f) -> vec4f {
  let i = vec3i(floor(p)); let f = fract(p); let w = f * f * (3 - 2 * f); let d = f * (1 - f) * 6; let e = vec2i(0, 1); let a = hash3(i); let b = hash3(i + e.yxx); let c = hash3(i + e.xyx); let g = hash3(i + e.yyx); let h = hash3(i + e.xxy); let j = hash3(i + e.yxy); let k = hash3(i + e.xyy); let l = hash3(i + e.yyy);
  let u = vec3f(b - a, c - a, h - a); let v = vec3f(a - b - c + g, a - c - h + k, a - b - h + j); let t = -a + b + c - g + h - j - k + l; return vec4f(a + dot(u, w) + dot(v, w * w.yzx) + t * w.x * w.y * w.z, d * (u + w.yzx * v + w.zxy * v.zxy + t * w.yzx * w.zxy)) * 2 - vec4f(1, 0, 0, 0);
}
/** Away from the middle of the car, the same for both sides of a thin sheet. */
fn outward(q: vec3f) -> vec3f { let e = q - clamp(q, vec3f(-.5, -1.35, .42), vec3f(.5, 1.5, .60)); return e / max(length(e), .05); }
struct Crease { /** metres outwards */ h: f32, /** its slope */ slope: vec3f, /** 1 on a sharp edge that sticks out */ edge: f32 }
const ASKEW = mat3x3f(.0, .8, .6, -.8, .36, -.48, -.6, -.48, .64);
/** Sheet that is squeezed buckles: folds across the push where it runs along the sheet, broad hollows with sharp edges between them everywhere. Depends on the place only, so that sheets that meet in a sharp edge stay together. s = how much it is squeezed, 0 … 1. dent.wgsl moves the vertices by this, car_hurt.wgsl takes the light of the edges from it, sharper than the vertices could show them. */
fn creases(q: vec3f, way: vec3f, s: f32) -> Crease {
  let across = dot(outward(q), way); let B = vec3f(2.3, 2.9, 2.6); let b = noised(q * B + 3.7); let x = dot(q, way) / .19 + b.x * 1.35; let gx = way / .19 + b.yzw * B * 1.35; let t = 2 * fract(x) - 1; let u = abs(t); let r = sqrt(t * t + .008); let foot = max(u - .7, 0) / .3; let a = .044 * sqrt(s) * s * (.55 + .45 * noise(q * 4.1 + 17.0)) * (1 - across * across);
  let c = noised(ASKEW * q * 3.7 + 5.1); let d = noised(q.zxy * 5.3 + 2.3); let v = c.x * .7 + d.x * .4; let gv = c.yzw * ASKEW * (3.7 * .7) + d.zwy * (5.3 * .4); let k = sqrt(v * v + .0016); let A = .046 * s; let f = noised(q * 12.7 + 9.1); let F = .0028 * s;
  return Crease(a * (1 - 2 * r + .3 * foot * foot) + A * (.8 - 2 * k) + F * f.x, gx * (-4 * a * t / r * (1 - foot)) + gv * (-2 * A * v / k) + f.yzw * (F * 12.7), max((1 - smoothstep(.03, .15, u)) * smoothstep(.1, .5, s) * (1 - across * across), (1 - smoothstep(.015, .08, abs(v))) * s));
}
/** The most that creases() can move the sheet. */
fn creased(s: f32) -> f32 { return (.044 * sqrt(s) + .042) * s; }
