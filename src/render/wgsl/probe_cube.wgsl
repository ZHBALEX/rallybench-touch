// The live cube around the car: one face is drawn per frame, every frame all six are put together for the present place of the car, then blurred for rough surfaces. Used by probes.ts. Needs the shared text in front of it.
struct FullOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full_vertex(@builtin(vertex_index) i: u32) -> FullOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FullOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }

@group(1) @binding(0) var faceColor: texture_2d<f32>;
@group(1) @binding(1) var faceDepth: texture_depth_2d;
/** One face: colour with fog, alpha = 1 / distance (0 = sky). */
@fragment fn face_finish(i: FullOut) -> @location(0) vec4f {
  let p = vec2i(i.pos.xy); let c = textureLoad(faceColor, p, 0); let z = textureLoad(faceDepth, p, 0); if (z <= 0) { return vec4f(c.rgb, 0); }
  let rel = rel_from_depth(i.uv, z); return vec4f(fog_apply(c.rgb, rel, 1.0), 1 / max(length(rel), .1));
}

// ---------------------------------------------------------------- directions and faces, WebGPU order +X -X +Y -Y +Z -Z
fn cube_dir(face: u32, q: vec2f) -> vec3f {
  switch face { case 0u: { return vec3f(1, -q.y, -q.x); } case 1u: { return vec3f(-1, -q.y, q.x); } case 2u: { return vec3f(q.x, 1, q.y); } case 3u: { return vec3f(q.x, -1, -q.y); } case 4u: { return vec3f(q.x, -q.y, 1); } default: { return vec3f(-q.x, -q.y, -1); } }
}
fn cube_side(d: vec3f) -> u32 { let a = abs(d); if (a.x >= a.y && a.x >= a.z) { return select(1u, 0u, d.x > 0); } if (a.y >= a.z) { return select(3u, 2u, d.y > 0); } return select(5u, 4u, d.z > 0); }

struct CubeU { off: array<vec4f, 6>, step: vec4f, taps: array<vec4f, 24> }   // centre now - place from where face k was drawn, w = 1 when the face exists; centre now - centre of the last frame, w = share of the new picture; directions and level of the samples for one roughness
@group(1) @binding(0) var<uniform> Q: CubeU;
@group(1) @binding(1) var cubeA: texture_cube<f32>;
@group(1) @binding(2) var cubeB: texture_cube<f32>;
@group(1) @binding(3) var cubeOut: texture_storage_2d_array<rgba16float, write>;
@group(1) @binding(4) var levelIn: texture_2d_array<f32>;

/** Every direction looks up the point that the faces have seen there and follows it to the present place of the car. cubeA = faces, cubeB = result of the last frame. */
@compute @workgroup_size(8, 8) fn resolve(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(cubeOut).x; let dir = normalize(cube_dir(id.z, (vec2f(id.xy) + .5) / f32(size) * 2 - 1)); let was = textureSampleLevel(cubeB, linearClamp, dir, 0); var w = was.a; var k = id.z; var c = vec4f(0); var known = 1.0;
  for (var i = 0; i < 2; i++) { let d = dir + Q.off[k].xyz * min(w, .5); k = cube_side(d); known = Q.off[k].w; c = textureSampleLevel(cubeA, linearClamp, d, 0); w = c.a; }
  if (known < .5) { c = vec4f(sky_color(normalize(vec3f(dir.xy, max(dir.z, .02)))) * (.06 + .5 * openness(world_fold(F.carPos).xy)), .05); }
  let old = textureSampleLevel(cubeB, linearClamp, dir + Q.step.xyz * min(c.a, .5), 0); textureStore(cubeOut, id.xy, id.z, mix(old, c, Q.step.w));
}
/** Mean of four texels. */
@compute @workgroup_size(8, 8) fn shrink(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(cubeOut))) { return; } let p = id.xy * 2u; textureStore(cubeOut, id.xy, id.z, (textureLoad(levelIn, p, id.z, 0) + textureLoad(levelIn, p + vec2u(1, 0), id.z, 0) + textureLoad(levelIn, p + vec2u(0, 1), id.z, 0) + textureLoad(levelIn, p + vec2u(1, 1), id.z, 0)) * .25);
}
/** The lobe of a rough surface that is seen from straight above (the usual approximation), few samples from the blurred levels of cubeA. */
@compute @workgroup_size(8, 8) fn prefilter(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(cubeOut); if (any(id.xy >= size)) { return; } let n = normalize(cube_dir(id.z, (vec2f(id.xy) + .5) / f32(size.x) * 2 - 1)); let b = basis(n); var s = vec4f(0); var w = 0.0;
  for (var i = 0u; i < 24u; i++) { let t = Q.taps[i]; s += textureSampleLevel(cubeA, linearClamp, b * vec3f(t.xy, sqrt(max(1 - dot(t.xy, t.xy), 0))), t.w) * t.z; w += t.z; }
  textureStore(cubeOut, id.xy, id.z, s / w);
}
