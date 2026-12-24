// Shade of the lost parts on the ground (src/render/lying.ts): how much of the sky the boxes of a part hide from a place, as outside_light.wgsl does it for the car.

/** how: number of boxes, strength, share of the carpet that is margin (along, across) · box: middle x, y, lower, upper side; direction x, y, half sizes */
struct Slot { how: vec4f, box: array<array<vec4f, 2>, SLICES> }
@group(1) @binding(0) var<uniform> slots: array<Slot, PARTS>;
struct Lying { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) uv: vec2f, @location(2) @interpolate(flat) part: u32 }

@vertex fn lying_vertex(@location(0) p: vec3f, @builtin(vertex_index) i: u32, @builtin(instance_index) part: u32) -> Lying {
  let rel = p - V.cam; let at = i % (ROW * ROW); var o: Lying; o.rel = rel; o.uv = vec2f(f32(at % ROW), f32(at / ROW)) / f32(ROW - 1); o.part = part;
  // a little towards the eye: the triangles of the road do not lie exactly where the heights are
  o.pos = V.viewProj * vec4f(rel * .996 + vec3f(0, 0, .012), 1); return o;
}
@fragment fn lying_shade(o: Lying) -> @location(0) vec4f {
  let how = slots[o.part].how; let p = o.rel + V.cam; var open = 1.0;
  for (var i = 0u; i < u32(how.x); i++) {
    let c = slots[o.part].box[i][0]; let d = slots[o.part].box[i][1]; let e = p.xy - c.xy; let q = vec2f(dot(e, d.xy), e.y * d.x - e.x * d.y); let h = vec2f(max(c.z - p.z, .012), c.w - p.z); if (h.y < .02) { continue; } let past = abs(q) - d.zw;
    var hid = beside_plate(-d.zw - q, d.zw - q, h.x); if (past.x > 0) { hid += beside_wall(past.x + .002, vec2f(-d.w - q.y, d.w - q.y), h); } if (past.y > 0) { hid += beside_wall(past.y + .002, vec2f(-d.z - q.x, d.z - q.x), h); } open *= 1 - sat(hid);
  }
  // it ends softly at the edge of the carpet and far away, and the sky that the wet road mirrors flat stays
  let rim = min(o.uv, 1 - o.uv) / how.zw; let far = length(o.rel); let flat = 1 - sat(abs(o.rel.z) / far); let hidden = (1 - open) * how.y * smoothstep(0.0, .8, rim.x) * smoothstep(0.0, .8, rim.y) * (1 - smoothstep(60.0, 100.0, far));
  return vec4f(vec3f(1 - .97 * hidden * (1 - .55 * flat * flat * flat * flat * (1 - hidden))), 1);
}
