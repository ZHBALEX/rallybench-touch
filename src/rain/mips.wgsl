// Blurred levels of the water texture; grime of the glass (once).
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn down(@builtin(global_invocation_id) g: vec3u) { let s = textureDimensions(dst); if (any(g.xy >= s)) { return; } textureStore(dst, g.xy, textureSampleLevel(src, smp, (vec2f(g.xy) + 0.5) / vec2f(s), 0.0)); }
