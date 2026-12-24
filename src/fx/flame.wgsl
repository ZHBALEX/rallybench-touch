// Part 7: unburnt fuel that goes off behind the exhaust: a small glowing cloud, summed up along the ray.
struct FlameOut { @builtin(position) pos: vec4f, @location(0) at: vec2f }
fn flame_mouth() -> vec3f { return F.carPos - V.cam + F.carX * .4125 - F.carY * 1.985 + F.carZ * .318; }
@vertex fn flame_vertex(@builtin(vertex_index) i: u32) -> FlameOut {
  var o: FlameOut; o.pos = vec4f(0, 0, -1, 1); let a = V.viewProjStill * vec4f(flame_mouth(), 1); let b = V.viewProjStill * vec4f(flame_mouth() - F.carY * X.flame.x, 1); if (a.w < .1 || b.w < .1) { return o; }
  let r = .20 / min(a.w, b.w) * vec2f(1 / V.tanX, 1 / V.tanY); let p = a.xy / a.w; let q = b.xy / b.w; let c = vec2f(f32(i & 1u), f32(i >> 1u)); o.at = mix(min(p, q) - r, max(p, q) + r, c); o.pos = vec4f(o.at, .5, 1); return o;
}
@fragment fn flame_fragment(i: FlameOut) -> @location(0) vec4f {
  let d = normalize(V.forward + V.right * (i.at.x * V.tanX) + V.up * (i.at.y * V.tanY)); let m = flame_mouth(); let L = X.flame.x; let mid = m - F.carY * (L * .5); let t0 = dot(mid, d) - L * .5 - .12; let n = 18; let dt = (L + .24) / f32(n); let wall = solid_at(vec2f(i.at.x * .5 + .5, .5 - i.at.y * .5)) / dot(d, V.forward); dice = hash_u(u32(i.pos.x) * 1973u + u32(i.pos.y) * 9277u); let shift = roll(); var c = vec3f(0);
  for (var k = 0; k < n; k++) {
    let t = t0 + (f32(k) + shift) * dt; if (t > wall) { break; } let p = d * t - m; let u = -dot(p, F.carY); if (u < 0 || u > L) { continue; } let s = u / L; let q = vec3f(dot(p, F.carX), u, dot(p, F.carZ) - .35 * u * u); let w = noise3(q * vec3f(17, 8, 17) + vec3f(X.flame.y, -X.flame.y * 7, 0)); let v = noise3(q * vec3f(41, 19, 41) + vec3f(0, X.flame.y * 3, 1)); let r = length(q.xz + (w.xz * .035 + v.xz * .014) * (.25 + s));
    let R = (.030 + .085 * sqrt(s)) * (1 - .55 * s) * (1 + .45 * w.y + .2 * v.y); let e = sat(1 - r / max(R, .004)) * sat(1.35 - s - .3 * v.y); let hot = mix(vec3f(1, .10, .012), vec3f(1, .62, .24), smoothstep(.05, .75, e)); c += hot * (pow(e, 1.7) * 105 * dt);
  }
  // blue root right at the mouth
  return vec4f(c * X.flame.z, 0);
}
