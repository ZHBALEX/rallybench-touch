// Made once: ten years of wiping. R smears (0 ... 1), G scratches of the blade (0 ... 1), B noise.
@group(0) @binding(0) var dst: texture_storage_2d<rgba8unorm, write>;
fn hs(p: vec2f) -> f32 { let q = fract(p * vec2f(.1031, .1030)); let r = q + dot(q, q.yx + 33.33); return fract((r.x + r.y) * r.x); }
fn ns(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2f(1, 0)), u.x), mix(hs(i + vec2f(0, 1)), hs(i + vec2f(1, 1)), u.x), u.y); }
fn fb(p: vec2f) -> f32 { var a = 0.0; var w = 0.5; var q = p; for (var i = 0; i < 5; i++) { a += ns(q) * w; w *= 0.5; q = q * 2.03 + 17.1; } return a; }
@compute @workgroup_size(8, 8) fn grime(@builtin(global_invocation_id) g: vec3u) {
  let s = vec2f(textureDimensions(dst)); let t = (vec2f(g.xy) + 0.5) / s; let m = WS_X0 + vec2f(t.x, 1.0 - t.y) * WS_SIZE; let p = ws_sweep(m); let r = length(p); let a = atan2(p.x, p.y);
  let w = m * 0.005; let smear = smoothstep(0.35, 0.75, fb(w + 1.2 * vec2f(fb(w + 5.0), fb(w + 9.0))));
  let swept = smoothstep(122.0, 135.0, r) * (1.0 - smoothstep(662.0, 676.0, r)) * smoothstep(WIPER_PARK, WIPER_PARK + 0.05, a) * (1.0 - smoothstep(WIPER_END - 0.05, WIPER_END, a));
  let lines = smoothstep(0.60, 0.82, ns(vec2f(r * 0.8, a * 2.0))) * smoothstep(0.44, 0.66, ns(vec2f(r * 0.07 + 40.0, a * 1.8))) + 0.6 * smoothstep(0.70, 0.86, ns(vec2f(r * 0.6 + 90.0, a * 1.3)));
  textureStore(dst, g.xy, vec4f(0.23 + 0.77 * smear, min(lines, 1.0) * swept, ns(m * 0.31) * 0.6 + ns(m * 1.1) * 0.4, 1.0));
}
