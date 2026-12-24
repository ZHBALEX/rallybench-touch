// Microfacet terms (GGX, Smith) and the split-sum approximation for light from the surroundings.
fn fresnel(f0: vec3f, c: f32) -> vec3f { let m = 1 - c; let m2 = m * m; return f0 + (1 - f0) * m2 * m2 * m; }
fn fresnel1(f0: f32, c: f32) -> f32 { let m = 1 - c; let m2 = m * m; return f0 + (1 - f0) * m2 * m2 * m; }
/** D · G / (4 NoL NoV), for a light of small size. */
fn ggx(NoH: f32, NoL: f32, NoV: f32, rough: f32) -> f32 {
  let a = max(rough * rough, .0016); let a2 = a * a; let d = (NoH * a2 - NoH) * NoH + 1; let D = a2 / (PI * d * d);
  let G = .5 / max(NoL * sqrt(NoV * NoV * (1 - a2) + a2) + NoV * sqrt(NoL * NoL * (1 - a2) + a2), 1e-5); return D * G;
}
/** Share of the surroundings that is reflected: x · f0 + y (Karis' fit). */
fn env_brdf(rough: f32, NoV: f32) -> vec2f { let r = rough * vec4f(-1, -.0275, -.572, .022) + vec4f(1, .0425, 1.04, -.04); let a = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y; return vec2f(-1.04, 1.04) * a + r.zw; }
/** Rotation-free tangent frame. */
fn basis(n: vec3f) -> mat3x3f { let s = select(-1.0, 1.0, n.z >= 0); let a = -1 / (s + n.z); let b = n.x * n.y * a; return mat3x3f(vec3f(1 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n); }
