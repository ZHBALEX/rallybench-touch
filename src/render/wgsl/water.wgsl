// Dark peaty water in the ditches: mirrors sky and trees, rings from the rain. Port of water_material() of the film; comes after road_common.wgsl.
struct WaterVertex { @location(0) pos: vec3f, @location(1) depth: f32, @location(2) sd: vec2f }                    // rows of water_vb in land.pack: world place, depth in metres, stage coordinates
struct WaterIn { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) xy: vec2f, @location(2) k: vec3f }
fn water_vertex(v: WaterVertex, id: u32) -> WaterIn { var o: WaterIn; o.rel = world_image(v.pos - V.cam, id >> END_SHIFT); o.pix = V.viewProj * vec4f(o.rel, 1); o.xy = v.pos.xy; o.k = vec3f(v.depth, v.sd); return o; }

fn water_ground(i: WaterIn) -> Ground {
  let p = i.xy; let dx = dpdx(p); let dy = dpdy(p); let t = F.time * .11; let a = textureSampleGrad(noiseTex, softRepeat, p * .5 + vec2f(.35, .9) * t, N_WATER, dx * .5, dy * .5); let b = textureSampleGrad(noiseTex, softRepeat, p * .5 + vec2f(-.31, .22) * t + .37, N_WATER, dx * .5, dy * .5);
  let shallow = 1 - smoothstep(-.004, .018, i.k.x + (a.w - .5) * .036); var g = (a.xy + b.zw - 1) * .012; let near = 1 - smoothstep(6.0, 16.0, length(i.rel)); var fine = 0.0; if (near > 0 && F.rain > 0) { let k = rain_rings(p - 64 * floor(p / 64), dx, dy, F.time, F.rain); g += k.xy * near * .8; fine = k.z * near * near * .64; }
  var o: Ground; o.glitter = 1; var s = surface_default(); let up = vec3f(0, 0, 1); s.geo = up; s.normal = up; s.albedo = mix(vec3f(.0085, .0068, .0042), vec3f(.030, .023, .014), shallow); s.rough = .9; s.f0 = 0; s.coat = 0; o.s = s; o.sheet = 1; o.sheetF0 = .0201; o.sheetNormal = normalize(vec3f(-g, 1)); o.sheetRough = sqrt(sqrt(sq(sq(mix(.03, .22, shallow))) + fine)); return o;
}
fn water_surface(i: WaterIn) -> Surface { let g = water_ground(i); var s = g.s; s.coat = 1; s.coatNormal = g.sheetNormal; s.coatRough = g.sheetRough; return s; }

@vertex fn water_vs(v: WaterVertex, @builtin(instance_index) id: u32) -> WaterIn { return water_vertex(v, id); }
@fragment fn water_fs(i: WaterIn) -> @location(0) vec4f { return vec4f(shade_ground(water_ground(i), i.rel, i.k.yz, i.pix.xy, 0), 1); }
@fragment fn water_far(i: WaterIn) -> @location(0) vec4f { let v = normalize(i.rel); let f = fresnel1(.02, max(-v.z, .02)); return vec4f(vec3f(.0085, .0068, .0042) * ground_light(i.k.yz, 1) + sky_color(normalize(vec3f(v.xy, max(-v.z, .05)))) * openness(i.xy) * f, 1); }
