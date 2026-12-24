// Part 2: light on water in the air, and the way of a point during the exposure.
/** How much light a small cloud sends on in a direction with this cosine to its way, per steradian. */
fn phase(c: f32, g: f32) -> f32 { let q = 1 + g * g - 2 * g * c; return (1 - g * g) / (12.566371 * q * sqrt(q)); }
/** Light that water in the air at p sends to the camera, for full coverage: sky and wood through it and from all sides, sun mostly from behind, tail lamps. g = how much it goes straight on. */
fn air_light(p: vec3f, rel: vec3f, height: f32, g: f32) -> vec3f { var sun = 0.0; if (F.sun > 0) { sun = sun_visible_vertex(rel); } return air_lit(p, rel, height, g, sun); }
fn air_lit(p: vec3f, rel: vec3f, height: f32, g: f32, sun: f32) -> vec3f {
  let dir = normalize(rel); let off = p - F.carPos; let sd = F.carSD + vec2f(dot(off.xy, X.along), dot(off.xy, vec2f(X.along.y, -X.along.x))); let amb = ambient_fetch(sd, max(height, .1));
  var c = ambient_mean(amb) * .5 + ambient_eval(amb, dir) * .5;
  if (F.sun > 0) { let cs = dot(dir, F.sunDir); c += F.sunColor * (F.sun * sun * (phase(cs, g) * select(.32, .55, g > .6) + phase(cs, .2) * .22)); }
  let q = vec3f(dot(off, F.carX), dot(off, F.carY), dot(off, F.carZ));
  if (q.y < -1.7 && q.y > -9 && F.lamps.z + F.lamps.w > 0) { for (var s = -1.0; s < 2; s += 2) { let to = q - vec3f(s * .62, -1.84, .74); let d2 = dot(to, to) + .45; let back = max(-to.y / sqrt(d2), 0.0); c += vec3f(1, .035, .012) * (((.040 * F.lamps.w + .10 * F.lamps.z) * select(1.0, .45, g > .6)) * back * (.3 + .7 * back) * .16 * (1 + dot(to, vec3f(dot(dir, F.carX), dot(dir, F.carY), dot(dir, F.carZ))) * -.6 / sqrt(d2)) / d2); } }
  if (q.y > 2.0 && F.lamps.x + F.lamps.y > 0) { let to = q - vec3f(clamp(q.x, -.5, .5), 1.95, .62); let d2 = dot(to, to) + .3; let cone = to.y / sqrt(d2); c += vec3f(1, .86, .66) * ((F.lamps.x + 1.5 * F.lamps.y) * 5 * exp(-(1 - cone) * 60) / d2); }
  if (X.lens.w > 0) { let to = q - vec3f(.4125, -2.05, .33); let d2 = dot(to, to); let reach = max(1 - d2 / 1.44, 0.0); c += vec3f(1, .40, .10) * (X.lens.w * reach * reach / (d2 + .25)); }
  return c * vec3f(.985, .983, .975);
}
fn in_fog(c: vec3f, p: vec3f) -> vec3f { let f = fog_between(V.cam, p); return mix(c, f.sky + f.sun, f.amount); }
struct Seen { now: vec4f, old: vec4f, ok: bool }
/** Both ends of the way during the exposure, in clip space. */
fn seen(rel: vec3f, vel: vec3f) -> Seen { var s: Seen; s.now = V.viewProjStill * vec4f(rel, 1); let was = X.prevVP * vec4f(rel - vel * X.back + X.camStep, 1); s.ok = s.now.w > .06 && was.w > .06; let n = s.now.xy / s.now.w; let o = was.xy / max(was.w, .06); s.now = vec4f(n, s.now.w, 0); s.old = vec4f(n + (o - n) * X.gain, s.now.z + (was.w - s.now.z) * X.gain, 0); s.ok = s.ok && s.old.z > .05; return s; }
