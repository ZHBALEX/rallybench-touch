// Picture of the world behind the pane for the refraction: half size, premultiplied with "the world is visible here", blurred levels.
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(3) var open: texture_2d<f32>;                  // alpha > 0: here the world was drawn (may be the same picture as src)
@compute @workgroup_size(8, 8) fn first(@builtin(global_invocation_id) g: vec3u) {
  let s = textureDimensions(dst); if (any(g.xy >= s)) { return; } let full = vec2i(textureDimensions(src)); let r = vec2f(full) / vec2f(s); let p = vec2i(vec2f(g.xy) * r); var c = vec4f(0.0);
  for (var i = 0; i < 4; i++) { let at = min(p + vec2i(i & 1, i >> 1), full - 1); let q = textureLoad(src, at, 0); let a = select(clamp(textureLoad(open, at, 0).a, 0.0, 1.0), 1.0, q.a > 0.0); c += vec4f(min(max(q.rgb, vec3f(0.0)), vec3f(4000.0)) * a, a); } textureStore(dst, g.xy, c * 0.25);
}
@compute @workgroup_size(8, 8) fn down(@builtin(global_invocation_id) g: vec3u) {
  let s = textureDimensions(dst); if (any(g.xy >= s)) { return; } let t = 1.0 / vec2f(s); let u = (vec2f(g.xy) + 0.5) * t; var c = textureSampleLevel(src, smp, u, 0.0) * 0.4; for (var i = 0u; i < 4u; i++) { c += textureSampleLevel(src, smp, u + (vec2f(f32(i & 1u), f32(i >> 1u)) - 0.5) * t, 0.0) * 0.15; } textureStore(dst, g.xy, c);
}
