// Which plants and trees are in the picture, and with which level of detail. One dispatch per range of instances and view.
// Inst and plantId are supplied by the placement layout in scatter.ts.
struct Variant { lo: vec3f, radius: f32, size: vec3f, height: f32, until: vec4f, first: vec4u, count: vec4u, misc: vec4f, tint0: vec3f, thin: f32, tint1: vec3f, pad: f32, bright: vec2f, first4: u32, count4: u32 }  // misc: class, largest distance, impostor or -1, step of the tilt
struct Part { zlo: f32, zhi: f32, base: u32, cap: u32 }
struct Range { first: u32, count: u32, lodMin: u32, lodMax: u32, maxDist: f32, minSize: f32, useMask: f32, small: u32, fade: f32 }                 // small: coarsest level allowed to be the finest for plants without impostor
@group(1) @binding(0) var<storage, read> inst: array<Inst>;
@group(1) @binding(1) var<storage, read> variants: array<Variant>;
@group(1) @binding(2) var<storage, read> parts: array<Part>;
@group(1) @binding(3) var<storage, read_write> args: array<atomic<u32>>;
@group(1) @binding(4) var<storage, read_write> list: array<u32>;
@group(1) @binding(5) var<uniform> R: Range;
@group(1) @binding(6) var mask: texture_2d<f32>;

/** Is a ball in the frustum? rel = centre - camera. */
fn in_view(rel: vec3f, r: f32) -> bool {
  for (var i = 0u; i < 5u; i++) { if (dot(V.planes[i].xyz, rel) + V.planes[i].w < -r) { return false; } } return true;
}
/** Can a ball be seen through a window? The mask holds 1 where the cabin is open, its mip levels the maximum. */
fn in_window(rel: vec3f, r: f32) -> bool {
  let z = dot(rel, V.forward); if (z < r + .3) { return true; }
  let c = vec2f(dot(rel, V.right) / V.tanX, -dot(rel, V.up) / V.tanY) / z * .5 + .5; let e = vec2f(r / V.tanX, r / V.tanY) / (z - r) * .5;
  let s = vec2f(textureDimensions(mask)); let lo = clamp((c - e) * s, vec2f(0), s - 1); let hi = clamp((c + e) * s, vec2f(0), s - 1); let w = max(hi.x - lo.x, hi.y - lo.y);
  let m = i32(ceil(log2(max(w, 1)))); let lv = min(m, i32(textureNumLevels(mask)) - 1); let a = vec2i(lo) >> vec2u(u32(lv)); let b = vec2i(hi) >> vec2u(u32(lv));
  return max(max(textureLoad(mask, a, lv).r, textureLoad(mask, b, lv).r), max(textureLoad(mask, vec2i(a.x, b.y), lv).r, textureLoad(mask, vec2i(b.x, a.y), lv).r)) > .02;
}

@compute @workgroup_size(64) fn cull(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= R.count) { return; }
  let index = R.first + g.x; let I = inst[index]; let id = plantId(I, index);
  if (R.fade < 1.0 && hash1(id * 7u + 5u) > R.fade) { return; }
  let vi = I.w >> 24u; let v = variants[vi]; let scale = f32((I.w >> 8u) & 255u) * .01;
  let foot = vec3f(I.x, I.y, I.z) - V.cam; let rad = v.radius * scale; let mid = foot + vec3f(0, 0, (v.lo.z + v.size.z * .5) * scale); let dist = length(mid);
  if (dist - rad > min(R.maxDist, v.misc.y) || rad < R.minSize * dist) { return; }
  if (!in_view(mid, rad)) { return; }
  let masked = R.useMask > .5; if (masked && !in_window(mid, rad)) { return; }
  // the change of level is spread a little, so that it never happens for a whole row of plants at once
  let away = length(foot.xy); if (v.thin > 0 && hash1(id * 5u + 3u) * away > v.thin) { return; }   // far away fewer and larger ones do, see place()
  let d = away * V.lodScale / max(scale, .3) * (.93 + .14 * hash1(id));
  var lod = select(select(select(3u, 2u, d < v.until.z), 1u, d < v.until.y), 0u, d < v.until.x);
  let plant = v.misc.z < 0; lod = clamp(lod, max(R.lodMin, select(0u, min(R.small, 3u), plant)), R.lodMax); if (v.count[lod] == 0u) { if (lod == 3u) { lod = 2u; } else { return; } }
  var first = v.first[lod]; var n = v.count[lod]; if (lod == 3u && plant && v.count4 > 0u && (d >= v.until.w || R.small > 3u)) { first = v.first4; n = v.count4; }
  for (var k = 0u; k < n; k++) {
    let p = parts[first + k];
    if (n > 2u) {                                                          // trees: every slice on its own
      let h = (p.zhi - p.zlo) * .5 * scale; let c = foot + vec3f(0, 0, (p.zhi + p.zlo) * .5 * scale); let r = length(vec2f(h, min(rad, v.size.x * .5 * scale)));
      if (!in_view(c, r)) { continue; } if (masked && !in_window(c, r)) { continue; }
    }
    let at = atomicAdd(&args[(first + k) * 5u + 1u], 1u); if (at < p.cap) { list[p.base + at] = index; }
  }
}

/** The number of instances never exceeds the room in the list. */
@compute @workgroup_size(64) fn finish(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= arrayLength(&parts)) { return; } let n = atomicLoad(&args[g.x * 5u + 1u]); if (n > parts[g.x].cap) { atomicStore(&args[g.x * 5u + 1u], parts[g.x].cap); }
}
