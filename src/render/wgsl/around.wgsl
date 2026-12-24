// Group 1 of road, ditch water and other wet ground: pictures of the surroundings.
@group(1) @binding(0) var mirrorTex: texture_2d<f32>;                      // the world mirrored at the plane of the road, fog included, blurred levels, alpha = 1 / distance from the mirrored camera (1 x 1 in the views where it does not exist)
@group(1) @binding(1) var aroundCube: texture_cube<f32>;                   // the world around the car, world axes, blurred levels (roughness * 6), alpha = 1 / distance

/** Place in the mirrored picture for a place on the screen (0 .. 1, without jitter; also beyond the borders). The picture shows more than the screen: a strip at both sides and what lies below, but nothing above the horizon. */
fn mirror_uv(still: vec2f) -> vec2f { return still * V.mirrorClip.xz + V.mirrorClip.yw; }
/** Pixels of the mirrored picture per radian in its middle. */
fn mirror_px() -> f32 { return f32(textureDimensions(mirrorTex).x) * V.mirrorClip.x * .5 / V.tanX; }
/** Level of the mirrored picture that is blurred by w pixels (standard deviation in the vertical, less across). */
fn mirror_level(w: f32) -> f32 { let v = w * w * .5; let k = floor(.5 * log2(1 + v)); let a = exp2(2 * k); return k + (v + 1 - a) / (3 * a); }

/** The cube seen from the place rel instead of the middle of the cube. */
fn cube_at(rel: vec3f, r: vec3f, lv: f32) -> vec3f { let c = F.carPos + F.carY * .3 + F.carZ * 1.35 - V.cam; let q = textureSampleLevel(aroundCube, linearClamp, r, max(lv, 1.0)).a; return textureSampleLevel(aroundCube, linearClamp, r + (rel - c) * min(q, .12), lv).rgb; }
/** Level of the cube that is blurred by w (standard deviation in radians). */
fn cube_level(w: f32) -> f32 { return min(4.45 * sqrt(w), 6.0); }

/** What the ray r (unit vector) sees that leaves the ground at rel, blurred by w (radians, in the vertical); alpha = 1 / distance of it. near0 = the same as a first guess, steps = how often the guess is improved.
    The mirrored picture belongs to the plane of the road, the point does not lie in it and the ray is another one: follow the ray to the thing that it meets, mirror this place at the plane and see where it lies in the picture. */
fn ray_at(rel: vec3f, ray: vec3f, w: f32, near0: f32, steps: i32) -> vec4f {
  let lv = cube_level(w); if (V.kind != 0 || textureDimensions(mirrorTex).x < 2u) { return vec4f(cube_at(rel, ray, lv), near0); }
  let N = F.mirrorPlane.xyz; let h = dot(N, V.cam) + F.mirrorPlane.w; let lean = dot(ray, N); let r = select(ray, normalize(ray + N * (.004 - lean)), lean < .004); let dist = length(rel); let px = mirror_px();
  var near = near0; var uv = vec2f(0); var ok = 0.0; var c = vec4f(0);
  for (var k = 0; k < steps; k++) {
    let q = near / max(1 - dist * near, .06); let p = rel * q + r; let e = V.viewProjStill * vec4f(p - N * (2 * (dot(N, p) + h * q)), q); if (e.w <= 0) { ok = 0; break; }
    uv = mirror_uv(vec2f(.5 + e.x / e.w * .5, .5 - e.y / e.w * .5)); ok = smoothstep(-.03, .0, min(uv.x, 1 - uv.x)) * smoothstep(1.3, 1.02, uv.y); if (ok <= 0) { break; }
    // things close to the reflecting place stay sharper; the picture is stretched towards its border
    let y = ((uv.y - V.mirrorClip.w) / V.mirrorClip.z * 2 - 1) * V.tanY; c = textureSampleLevel(mirrorTex, linearClamp, uv, mirror_level(w * px * (1 + y * y) * clamp(1 - dist * near, .1, 1.0))); near = c.a;
  }
  // nothing can be nearer to the mirrored eye than the place that reflects: there the eye looks at the car from below
  let real = smoothstep(-.12, -.02, 1 - dist * near); ok *= real; if (real < .5) { near = near0; }
  if (ok < 1) { return vec4f(mix(cube_at(rel, r, lv), c.rgb, ok), near); } return vec4f(c.rgb, near);
}

/** From where a wet ground gets the light that it mirrors: heights (sine above the ground) of the lower, middle and upper third of it. c = cosine of the view, r = roughness, s2 = variance of the slopes that are too small to be seen.
    Seen at a flat angle a rough film is a stack of small tilted mirrors: those that lean towards the eye show the sky above the trees and cover more of the picture. Bumps do the same and also mirror the foot of the wood.
    A very small network fitted to a simulation with the rules of Cycles and the real slopes of the stones: .3 degrees off for the lower two, .5 for the upper one. */
fn film_heights(c: f32, r: f32, s2: f32) -> vec3f {
  let x = vec3f(log(c + .03), clamp(r, .05, .8), sqrt(sqrt(min(s2, .15)))); let a = tanh(mat3x4f(1.118, .295, -.377, .433, -3.173, -2.54, 2.681, -3.941, -2.485, -.315, .355, 1.762) * x + vec4f(1.684, .547, -.636, -.694));
  return min(exp((mat4x3f(.853, -.532, -.04, -13.722, -21.737, -12.898, -13.191, -21.8, -11.932, -1.966, -1.401, .306) * a + mat3x3f(-.915, -.911, -.889, -.247, -.636, -.354, -.082, -.179, -.063) * x + vec3f(-2.687, -1.73, -.284)) * (1 - exp(-40 * r * r - 30 * sqrt(s2)))) * (c + .03) - .03, vec3f(.995));
}
/** Light that a film of water on bumpy ground mirrors, without the share that is reflected. n: the normal that the pixel shows, geo: smooth normal of the ground, rough: roughness of the film, s2: variance of the hidden slopes.
    Three looks, one for each third of the light; each starts its search where the one before has found something. */
fn film_at(rel: vec3f, n: vec3f, geo: vec3f, rough: f32, s2: f32, pix: vec2f) -> vec3f {
  let d = normalize(rel); let c = clamp(-dot(d, n), .012, 1.0); let t = normalize(d + n * c + vec3f(1e-5, 0, 0)); let e = max(film_heights(c, rough, s2), vec3f(.004)); let a = asin(e); let w = vec3f(.42 * (a.y - a.x), .15 * (a.z - a.x), .8 * (a.z - a.y)) + .002;
  // first guess: the mirrored picture is empty above the foot of the wood, the cube knows better how far things are in this direction
  var near = textureSampleLevel(aroundCube, linearClamp, t * sqrt(1 - e.x * e.x) + n * e.x, max(cube_level(w.x), 1.0)).a; if (V.kind == 0) { near = max(near, textureSampleLevel(mirrorTex, linearClamp, mirror_uv(pix * V.size.zw - V.jitter.xy), 2.0).a); }
  near = min(near, .97 / length(rel)); let first = near; var sum = vec3f(0);
  for (var k = 0; k < 3; k++) { var r = t * sqrt(1 - e[k] * e[k]) + n * e[k]; let rise = dot(r, geo); if (rise < .012) { r = normalize(r + geo * (.012 - rise)); } let q = ray_at(rel, r, w[k], select(first, near, near > .002), select(1, 2, k == 0)); near = q.a; sum += q.rgb; } return sum / 3;
}
/** The same for a dull ground with a wide shine: one look into the cube. */
fn shine_at(rel: vec3f, n: vec3f, geo: vec3f, rough: f32, s2: f32) -> vec3f {
  let d = normalize(rel); let c = clamp(-dot(d, n), .012, 1.0); let e = film_heights(c, rough, s2); let m = clamp((e.x + e.y + e.z) / 3, .012, .99); var r = normalize(d + n * c + vec3f(1e-5, 0, 0)) * sqrt(1 - m * m) + n * m; let rise = dot(r, geo); if (rise < .012) { r = normalize(r + geo * (.012 - rise)); } return cube_at(rel, r, cube_level(.3 * (e.z - e.x)));
}

/** What a water film at rel shows in the mirror. n: its normal (world), geo: smooth normal of the ground, rough: roughness of the film, pix: pixel, sd: place on the stage.
    A rough film does not blur evenly. Seen at a flat angle it is a stack of small tilted mirrors: those that lean towards the eye show the sky above the trees and cover more of the picture, so the reflection moves up, smears into vertical streaks and stays sharp across.
    The numbers are fitted to the GGX lobe with masking and Fresnel (roughness .05 - .56, view 1 - 50 degrees, share of the light above any height right to about 7 %): 89 % in a core, 11 % in a wide tail higher up. */
fn mirror_at(rel: vec3f, n: vec3f, geo: vec3f, rough: f32, pix: vec2f, sd: vec2f) -> vec3f {
  let dist = length(rel); let d = rel / dist; let s = clamp(-dot(d, n), .012, 1.0); let A = rough * rough; let m = 2 * A / (1 + 3.2 * A); let s2 = s * s; let u = 1.1 * m * m; let e = min(sqrt(sqrt(s2 * s2 + u * u)) * (1 - 2.4 * m * s * (1 - s)), .9999);
  var r = normalize(d + n * s + vec3f(1e-5, 0, 0)) * sqrt(1 - e * e) + n * e; let rise = dot(r, geo); if (rise < .012) { r = normalize(r + geo * (.012 - rise)); } let width = .52 * m * (1 + 1.4 * s);
  if (V.kind != 0 || textureDimensions(mirrorTex).x < 2u) { return cube_at(rel, normalize(r + n * (.27 * m)), sqrt(.42 * m * (1 + s)) * 6); }
  var tail = vec3f(0); let far = .113 * smoothstep(.004, .02, m); if (far > 0) { tail = textureSampleLevel(aroundCube, linearClamp, normalize(r + n * (2.4 * m)), sqrt(.4 * m * (1 + s)) * 6).rgb; }
  // The mirrored picture belongs to the plane of the road, the point does not lie in it and its normal is another one: follow the reflected ray to the thing that it meets, mirror this place at the plane and see where it lies in the picture.
  let N = F.mirrorPlane.xyz; let h = dot(N, V.cam) + F.mirrorPlane.w; let px = mirror_px(); let lean = dot(r, N); if (lean < .004) { r = normalize(r + N * (.004 - lean)); }
  let soft = clamp(.65 + .5 * mirror_level(width * px), 1.0, 4.0); var uv = mirror_uv(pix * V.size.zw - V.jitter.xy); var near = textureSampleLevel(mirrorTex, linearClamp, uv, soft).a; var ok = 0.0;
  for (var k = 0; k < 2; k++) {
    let q = near / max(1 - dist * near, .06); let p = rel * q + r; let c = V.viewProjStill * vec4f(p - N * (2 * (dot(N, p) + h * q)), q); if (c.w <= 0) { ok = 0; break; }
    uv = mirror_uv(vec2f(.5 + c.x / c.w * .5, .5 - c.y / c.w * .5)); ok = 1; if (k == 0) { near = textureSampleLevel(mirrorTex, linearClamp, uv, soft).a; }
  }
  ok *= smoothstep(-.03, .0, min(uv.x, 1 - uv.x)) * smoothstep(1.3, 1.02, uv.y); var c = vec3f(0);
  if (ok > 0) {
    // things close to the reflecting place stay sharper; the picture is stretched towards its border
    let y = ((uv.y - V.mirrorClip.w) / V.mirrorClip.z * 2 - 1) * V.tanY; let w = width * px * (1 + y * y) * clamp(1 - dist * near, .1, 1.0); c = textureSampleLevel(mirrorTex, linearClamp, uv, mirror_level(w)).rgb;
  }
  if (ok < 1) { c = mix(cube_at(rel, r, sqrt(.28 * m * (1 + 1.4 * s)) * 6), c, ok); } return mix(c, tail, far);
}
