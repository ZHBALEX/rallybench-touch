// Forest floor, verge and banks: leaf litter, moss, turf, bare gravel and mud, mixed by the masks of the mesh and a few noises. Port of ground_material() of the film; comes after road_common.wgsl.

/** One row of land.pack (20 bytes), see docs/ASSETS.md. */
struct LandVertex {
  @location(0) pos: vec4f,       // snorm16x4, relative to the origin of the chunk, times its scale
  @location(1) nrm: vec2f,       // snorm8x2, octahedral
  @location(2) a: vec2f,         // unorm8x2: turf, moss
  @location(3) b: vec4f,         // unorm8x4: bare, mud, wet, shoulder
  @location(4) sd: u32,          // unorm16 (s - s0) / (s1 - s0), snorm16 d / 160
}
struct LandIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) xy: vec2f,                             // metres east and north of the origin of the chunk
  @location(3) m: vec4f,                              // turf, moss, bare, mud
  @location(4) k: vec4f,                              // wet, shoulder, s, d
  @location(5) @interpolate(flat) origin: vec2f,
  @location(6) @interpolate(flat) end: u32,           // 1, 2 = image behind an end of the stage
}
fn land_vertex(v: LandVertex, id: u32) -> LandIn {
  let end = id >> END_SHIFT; let chunk = id & ((1u << END_SHIFT) - 1u); let c = landChunks[chunk * 5u]; let e = landChunks[chunk * 5u + 4u]; let q = v.pos.xyz * c.w; var o: LandIn; o.rel = world_image((c.xyz - V.cam) + q, end); o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = world_image_dir(oct_decode(v.nrm), end); o.end = end; o.xy = q.xy; o.origin = c.xy;
  o.m = vec4f(v.a, v.b.xy); o.k = vec4f(v.b.zw, mix(e.x, e.y, unpack2x16unorm(v.sd).x), unpack2x16snorm(v.sd).y * 160); return o;
}

struct Spot { xy: vec2f, origin: vec2f, dx: vec2f, dy: vec2f, cut: f32 }
struct Scan { color: vec3f, h: f32, slope: vec2f }
/** One look at a scanned tile. M: metres to tile, unit = its rotation. */
fn scan1(p: Spot, layer: i32, scale: f32, cs: vec2f, off: vec2f) -> Scan {
  let M = mat2x2f(cs.x, cs.y, -cs.y, cs.x) * scale; let uv = M * p.xy + fract(M * p.origin + off); let a = M * p.dx; let b = M * p.dy; let c = textureSampleGrad(tileColor, sharpRepeat, uv, min(layer, 5), a, b); let n = textureSampleGrad(tileShape, sharpRepeat, uv, layer, a, b); let g = slope_of(n.xy);
  return Scan(c.rgb, n.b, vec2f(cs.x * g.x + cs.y * g.y, -cs.y * g.x + cs.x * g.y));
}
/** The same tile twice, turned and scaled differently, cut together along a noisy mask: hides the repetition. */
fn scan2(p: Spot, layer: i32, size: f32, k: f32) -> Scan {
  if (p.cut < .002) { return scan1(p, layer, 1 / size, vec2f(1, 0), vec2f(0)); } var b = scan1(p, layer, 1 / (size * k), vec2f(-.32328957, .94630009), vec2f(.37, .61)); b.slope /= k; if (p.cut > .998) { return b; }
  let a = scan1(p, layer, 1 / size, vec2f(1, 0), vec2f(0)); return Scan(mix(a.color, b.color, p.cut), mix(a.h, b.h, p.cut), mix(a.slope, b.slope, p.cut));
}
/** Slope of a height that is only known per pixel, from its neighbours on the screen; as a vector in the plane of the surface. */
fn screen_slope(rel: vec3f, n: vec3f, h: f32) -> vec3f { let a = dpdx(rel); let b = dpdy(rel); let r1 = cross(b, n); let r2 = cross(n, a); let det = dot(a, r1); return (r1 * dpdx(h) + r2 * dpdy(h)) * (sign(det) / max(abs(det), 1e-9)); }

fn land_ground(i0: LandIn) -> Ground {
  var i = i0; if (REF > 0) { let q = fract(noise4(i.pix.xy, F.frame).xy + fract(f32(F.frame) * vec2f(.7548777, .5698403))) - .5; i.xy += dpdx(i0.xy) * q.x + dpdy(i0.xy) * q.y; i.m += dpdx(i0.m) * q.x + dpdy(i0.m) * q.y; i.k += dpdx(i0.k) * q.x + dpdy(i0.k) * q.y; }
  let near = 1 - REF; var p: Spot; p.xy = i.xy; p.origin = i.origin; p.dx = dpdx(i0.xy) * near; p.dy = dpdy(i0.xy) * near; let foot = max(vec2f(length(vec2f(p.dx.x, p.dy.x)), length(vec2f(p.dx.y, p.dy.y))), vec2f(1e-6)); let lg = log2(foot); let geo = normalize(i.normal);
  let fine = textureSampleGrad(noiseTex, softRepeat, p.xy * .1 + fract(p.origin * .1), N_FINE, p.dx * .1, p.dy * .1); let big = textureSampleLevel(noiseTex, softRepeat, (p.xy + p.origin) / 75, N_COARSE, 0);
  let vf = .0042 * (1 - keep(lg, vec4f(1.44, 1.57, 1.40, 1.40), vec4f(.23, -.02, -.01, -1.85), vec4f(.20, -.05, -.25, -1.96))) * near; p.cut = cov(fine.x, .46, .54, vf.x);
  let turf = i.m.x; let moss = i.m.y; let bare = i.m.z; let mud = i.m.w; let wet = i.k.x; let f = fine.w - .5; let px = in_pixel(fine.w);

  // litter: wet brown leaves and needles over humus
  let L = scan2(p, T_LITTER, 1.26, 1.31); var c = mix(saturate_color(L.color, .92) * .84, vec3f(.046, .031, .017), cov(fine.y, .30, .70, vf.y) * .55); var g = L.slope; var vs = .159;
  // moss: a green carpet with yellow tips, dark between the shoots
  let va = moss + f * 1.25; var a = 0.0;
  if (va > .30) { let M = scan2(p, T_MOSS, 2.6, 1.31); a = cov(va + (M.h - .65) * .7, .37, .63, 1.5625 * (vf.w + px)); c = mix(c, M.color * (.87 + (big.x - .5) * vec3f(1.4, 1.17, 1.09)), a); g = mix(g, M.slope, a); vs = mix(vs, .087, a); }
  // turf: short green and dead blades under the grass
  let vg = turf + f; if (vg > .30) { let t = cov(vg, .32, .68, vf.w + px); let M = scan2(p, T_TURF, 2.0, 1.31); c = mix(c, M.color, t); g = mix(g, M.slope, t); vs = mix(vs, .066, t); a *= 1 - t; }
  // bare gravel like the shoulder of the road, and mud with stones in it
  let edge = i.k.y; let vb = max(bare, edge) + f * .7; let vu = mud + f * .8; var b = 0.0; var u = 0.0;
  if (vb > .34 || vu > .28) {
    u = cov(vu, .30, .70, .64 * (vf.w + px)); b = cov(vb, .40, .60, .49 * (vf.w + px)); let M = scan2(p, T_MUD, 1.3, 1.23); var gc = mix(saturate_color(M.color, .75) * 1.25, vec3f(.094, .076, .054), .40); let mc = mix(saturate_color(M.color, .85) * .85, vec3f(.056, .040, .026), .45);
    // next to the road it is the gravel of its shoulder, which runs out raggedly here
    if (edge > 0) { gc = mix(gc, pow(saturate_color(mix(saturate_color(M.color, .70) * 1.35, vec3f(.128, .092, .056), .30), 1.12) * .74, vec3f(1.05)) * .78, smoothstep(.0, .25, edge)); }
    c = mix(c, mix(gc, mc, u), b); g = mix(g, M.slope * mix(.75, 1, u), b); c = mix(c, mc, u * .5); vs = mix(vs, .056, b); a *= 1 - b;
  }
  // wet ground at the water, damp patches everywhere
  c = mix(c, saturate_color(c, 1.1) * .42, wet * .7); c *= mix(1, .78, cov(big.y, .35, .75, 0)) * 1.44; let damp = cov(fine.z, .42, .68, vf.z); let bu = b * u; let gloss = max(wet, bu);
  let kept = .5 * (keep(lg, vec4f(1.35), vec4f(-7.6), vec4f(-6.3)).x + keep(lg, vec4f(1.35), vec4f(-6.3), vec4f(-7.6)).x); let lost = vs * (1 - kept) * near;
  var o: Ground; var s = surface_default(); let east = world_image_dir(vec3f(1, 0, 0), i.end); let T = normalize(east - geo * dot(geo, east)); let B = cross(geo, T) * hand(i.end); s.geo = geo; s.albedo = c * mix(shot_tone(.9), 1, smoothstep(.1, .7, edge) * b); s.normal = seen(normalize(tilt(geo, g, T, B) - screen_slope(i0.rel, geo, a) * (.020 * near)), geo, normalize(-i.rel), 1); s.rough = mix(.85, .62, damp); s.f0 = .034 * 2 * mix(.16, .20, gloss);
  s.coatNormal = normalize(mix(s.normal, geo, .4)); s.coat = gloss; s.coatRough = mix(.34, .18, wet); s.ao = 1 - .5 * min(lost, .5); o.s = s; o.sheet = 0; o.sheetNormal = vec3f(0, 0, 1); o.lost = lost; o.coatLost = lost * .36; o.glitter = 1; return o;
}
fn land_surface(i: LandIn) -> Surface { return land_ground(i).s; }

/** Mean colours by the masks, for the mirror, the cube around the car and far away. */
fn land_color(m: vec4f, wet: f32) -> vec3f { var c = vec3f(.128, .078, .034); c = mix(c, vec3f(.070, .079, .020), smoothstep(.3, .7, m.y)); c = mix(c, vec3f(.107, .108, .041), smoothstep(.3, .7, m.x)); c = mix(c, vec3f(.104, .083, .056), smoothstep(.35, .65, m.z)); return c * mix(1, .6, wet) * (1.25 * shot_tone(.9)); }

@vertex fn land_vs(v: LandVertex, @builtin(instance_index) id: u32) -> LandIn { return land_vertex(v, id); }
@fragment fn land_fs(i: LandIn) -> @location(0) vec4f { return vec4f(shade_ground(land_ground(i), i.rel, i.k.zw, i.pix.xy, 0), 1); }
/** Slopes that the mirror sees from below get the alpha -1: they are holes of the world and not sky. */
@fragment fn land_far(i: LandIn, @builtin(front_facing) front: bool) -> @location(0) vec4f { return vec4f(land_color(i.m, i.k.x) * ground_light(i.k.zw, 1), select(-1.0, 1.0, front)); }
