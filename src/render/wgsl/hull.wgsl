// A simple hull inside the opaque parts of the cabin: hides the world behind it before anything expensive is drawn, and tells which part of the picture is window.
struct HullOut { @builtin(position) pos: vec4f }
@vertex fn hull(@location(0) p: vec3f) -> HullOut { var o: HullOut; o.pos = V.viewProj * vec4f(F.carX * p.x + F.carY * p.y + F.carZ * p.z + (F.carPos - V.cam), 1); return o; }
@fragment fn hull_nothing() -> @location(0) vec4f { return vec4f(0); }
@fragment fn hull_mask() -> @location(0) vec4f { return vec4f(0); }
@group(1) @binding(0) var src: texture_2d<f32>;
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fs_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
/** One texel wider, because a texel counts as closed when its middle is. */
@fragment fn mask_grow(i: FsOut) -> @location(0) vec4f { let p = vec2i(i.pos.xy); let m = vec2i(textureDimensions(src)) - 1; var v = 0.0; for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { v = max(v, textureLoad(src, clamp(p + vec2i(x, y), vec2i(0), m), 0).r); } } return vec4f(v); }
@fragment fn mask_down(i: FsOut) -> @location(0) vec4f { let p = vec2i(i.pos.xy) * 2; let m = vec2i(textureDimensions(src)) - 1; return vec4f(max(max(textureLoad(src, min(p, m), 0).r, textureLoad(src, min(p + vec2i(1, 0), m), 0).r), max(textureLoad(src, min(p + vec2i(0, 1), m), 0).r, textureLoad(src, min(p + vec2i(1, 1), m), 0).r))); }
