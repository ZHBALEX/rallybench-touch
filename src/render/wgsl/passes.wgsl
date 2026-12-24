// Full-screen passes of the world layer.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fs_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
@fragment fn sky(i: FsOut) -> @location(0) vec4f { return vec4f(sky_seen(ray_dir(i.uv - V.jitter.xy)), 1); }

@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var depth: texture_depth_2d;
@group(1) @binding(2) var more: texture_2d<f32>;
@fragment fn fog(i: FsOut) -> @location(0) vec4f {
  let p = vec2i(i.pos.xy); let c = textureLoad(color, p, 0); let z = textureLoad(depth, p, 0); if (c.a <= 0 || z <= 0) { return c; }
  let rel = rel_from_depth(i.uv, z); return vec4f(fog_apply(c.rgb, rel, shaft_at(more, i.uv, length(rel))), c.a);
}
/** The picture in the road: the way through the fog starts at the plane of the road, not at the mirrored camera. */
@fragment fn mirror_fog(i: FsOut) -> @location(0) vec4f {
  let p = vec2i(i.pos.xy); let c = textureLoad(color, p, 0); let z = textureLoad(depth, p, 0); if (z <= 0) { return c; } let rel = rel_from_depth(i.uv, z);
  let n = V.mirrorClip.xyz; let dc = dot(n, V.cam) + V.mirrorClip.w; let dr = dot(n, rel); let t = sat(-dc / max(dr, 1e-4)); let f = fog_between(V.cam + rel * t, V.cam + rel); return vec4f(mix(c.rgb, f.sky + f.sun, f.amount), 1);
}
/** Half size with a soft kernel (13 reads), skips places without picture. */
@fragment fn down(i: FsOut) -> @location(0) vec4f {
  let t = 1 / vec2f(textureDimensions(color)); var s = vec4f(0); let o = array<vec3f, 13>(vec3f(0, 0, .125), vec3f(-1, -1, .125), vec3f(1, -1, .125), vec3f(-1, 1, .125), vec3f(1, 1, .125), vec3f(-2, 0, .0625), vec3f(2, 0, .0625), vec3f(0, -2, .0625), vec3f(0, 2, .0625), vec3f(-2, -2, .03125), vec3f(2, -2, .03125), vec3f(-2, 2, .03125), vec3f(2, 2, .03125));
  for (var k = 0; k < 13; k++) { s += textureSampleLevel(color, linearClamp, i.uv + o[k].xy * t, 0) * o[k].z; } return select(vec4f(0), vec4f(s.rgb / s.a, 1), s.a > .001);
}
@fragment fn raw(i: FsOut) -> @location(0) vec4f { return textureLoad(color, vec2i(i.pos.xy), 0); }
@fragment fn copy(i: FsOut) -> @location(0) vec4f { return textureSampleLevel(color, linearClamp, i.uv, 0); }
@fragment fn copy_world(i: FsOut) -> @location(0) vec4f { return vec4f(textureSampleLevel(color, linearClamp, i.uv, 0).rgb, 0); }
/** Simple picture for tests, until the film look is in place. */
@fragment fn show(i: FsOut) -> @location(0) vec4f { let c = textureSampleLevel(color, linearClamp, i.uv, 0).rgb * 2.0; let x = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14); let k = clamp(x, vec3f(0), vec3f(1)); return vec4f(select(1.055 * pow(k, vec3f(1 / 2.4)) - .055, k * 12.92, k <= vec3f(.0031308)), 1); }
