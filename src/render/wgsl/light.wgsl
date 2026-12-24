// Light on things in the world: baked sky light (ambient.wgsl) + low sun with shadows of the trees (sun.wgsl).
/** Light of the forest around a place, short form: light(n) = e (1 + g.xyz n + g.w (n.z^2 - 1/3)) (1 + n.z (tint.x, 0, tint.y)). g.w is what a wood does to the light: bright above, dark below, and the sides darker
    than the mean of both; tint: light from above is a little bluer than light from the horizon. Three reads instead of the six of ambient_fetch(); src/render/short.ts makes these layers while loading.
    Against ambient_eval(): mean .3 % brighter, single directions 3 % off, colour the same within 1 % (without the tint: 5 % too yellow from above). */
struct Soft { e: vec3f, g: vec4f, tint: vec2f }
fn soft_read(p: vec3f) -> Soft {
  let g = textureSampleLevel(ambientVolume, linearClamp, p + vec3f(0, 0, A.s.z * 7), 0.0).rgb; let w = textureSampleLevel(ambientVolume, linearClamp, p + vec3f(0, 0, A.s.z * 8), 0.0).rgb;
  return Soft(textureSampleLevel(ambientVolume, linearClamp, p + vec3f(0, 0, A.s.z * 6), 0.0).rgb, vec4f(g, w.x) * 4 - 2, w.yz - .5);
}
/** The same place as in ambient_fetch(). */
fn soft_fetch(sd: vec2f, height: f32) -> Soft {
  let w = evening(); let z = min(log2(1.0 + max(height - A.h.x, 0.0) * A.h.y) * A.h.z, A.h.w) * A.hs.x + A.hs.y; if (w >= 1) { var s = soft_read(vec3f(evening_uv(sd), z)); s.e *= F.sky; return s; }
  var s = soft_read(vec3f(volume_uv(sd), z));
  if (F.sun > w) {                                                          // bright clouds around the first sun: on the three sides that look at it
    let d = F.sunDir; let k = 1 - s.g.w * .3333; let v = clamp(s.e.g * (vec3f(k, k, k + s.g.w) + sign(d) * s.g.xyz) * vec3f(5, 5, 2.5), vec3f(0), vec3f(1)); let G = abs(d) * v * v * sqrt(v);
    let l = sun_tint() * (haze() * .174); let old = lum(s.e); s.e += l * ((G.x + G.y + G.z) / 6); let r = .5 / max(lum(s.e), 1e-5); s.g = s.g * (old * 2 * r) + vec4f(sign(d) * G, G.z - .5 * (G.x + G.y)) * (lum(l) * r);
  }
  s.e *= closed_gain() * F.sky;
  if (w > 0) { let q = soft_read(vec3f(evening_uv(sd), z)); s.e = mix(s.e, q.e * F.sky, w); s.g = mix(s.g, q.g, w); s.tint = mix(s.tint, q.tint, w); }
  return s;
}
/** Light from the direction n, without the tint. */
fn soft_eval(e: vec3f, g: vec4f, n: vec3f) -> vec3f { return e * max(1 + dot(g, vec4f(n, n.z * n.z - .3333)), .15); }

/** All light on a surface with a water film. mirror: what a smooth surface would show in the direction of reflection (already blurred for the roughness of the film). */
fn shade(s: Surface, rel: vec3f, a: AmbientCube, sun: f32, mirror: vec3f) -> vec3f {
  let v = normalize(-rel); let NoV = max(abs(dot(s.normal, v)), .02); let F0 = mix(vec3f(s.f0), s.albedo, s.metal); let body = s.albedo * (1 - s.metal);
  var c = body * ambient_eval(a, s.normal) * (1 - s.trans); if (s.trans > 0) { c += body * s.trans * ambient_eval(a, -s.normal); }
  let eb = env_brdf(s.rough, NoV); let r = reflect(-v, s.normal); c += ambient_eval(a, normalize(mix(r, s.normal, s.rough * s.rough))) * (F0 * eb.x + eb.y); c *= s.ao;
  let l = F.sunDir; let h = normalize(l + v); let e = F.sunColor * F.sun * sun;
  if (sun > 0 && F.sun > 0) {
    let NoL = dot(s.normal, l); if (NoL > 0) { c += e * NoL * (body * (1 - s.trans) / PI + fresnel(F0, sat(dot(v, h))) * ggx(sat(dot(s.normal, h)), NoL, NoV, s.rough)); } else { c += e * -NoL * body * s.trans / PI; }
  }
  if (s.coat > 0) {
    let n = s.coatNormal; let NcV = max(dot(n, v), .02); let f = fresnel1(.02, NcV) * s.coat; var w = mirror;
    c = c * (1 - f) + w * f;
    let NoL = dot(n, l); if (sun > 0 && NoL > 0) { c += e * NoL * s.coat * fresnel1(.02, sat(dot(v, h))) * ggx(sat(dot(n, h)), NoL, NcV, s.coatRough); }
  }
  return c + s.emit;
}
