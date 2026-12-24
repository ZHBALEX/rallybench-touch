// The wet road of the film: patched and cracked tarmac, sand, moss, needles, gravel, a film of water that fills the hollows, puddles, and the shoulder beyond the broken edge.
// Everything is decided by heights in millimetres over the plane of the stone tops: bitumen, sand, moss and water are levels that drown the stones one by one. Port of road_material() of the film; comes after road_common.wgsl.

/** One row of road.pack (36 bytes), see docs/ASSETS.md. */
struct RoadVertex {
  @location(0) pos: vec4f,       // snorm16x4, relative to the origin of the chunk, times 32767 / 4096 m
  @location(1) nrm: vec2f,       // snorm16x2, octahedral
  @location(2) ds: vec2f,        // float32x2: metres to the right of the centre line, metres along the stage
  @location(3) a: vec4f,         // snorm16x4: level of the water over the ground (x .08 m), distance beyond the edge of the tarmac, distance to the outline of a repair (< 0 inside), driven line (x 4 m)
  @location(4) b: vec4f,         // unorm8x4: dirt, cracks, needles, moss
  @location(5) c: u32,           // fat bitumen (8 bits), free (8 bits), heading / PI (snorm16)
}
struct RoadIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,                            // place relative to the camera
  @location(1) normal: vec3f,
  @location(2) p: vec2f,                              // d, s - s0
  @location(3) a: vec4f,                              // water, over, patch, line in metres
  @location(4) b: vec4f,
  @location(5) c: vec3f,                              // fat, direction to the right (x, y)
  @location(6) @interpolate(flat) s0: f32,
  @location(7) @interpolate(flat) hand: f32,          // -1 in the images behind the ends of the stage
}

const ROAD_SCALE = 32767.0 / 4096.0;
fn road_vertex(v: RoadVertex, id: u32) -> RoadIn {
  let end = id >> END_SHIFT; let k = roadChunks[id & ((1u << END_SHIFT) - 1u)]; var o: RoadIn; o.rel = world_image((k.origin - V.cam) + v.pos.xyz * ROAD_SCALE, end); o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = world_image_dir(oct_decode(v.nrm), end); o.hand = hand(end); o.p = vec2f(v.ds.x, v.ds.y - k.s0);
  o.a = v.a * vec4f(.08, 4, 4, 4); o.b = v.b; let u = unpack4x8unorm(v.c); let h = unpack2x16snorm(v.c).y * PI; o.c = vec3f(u.x, world_image_dir(vec3f(cos(h), -sin(h), 0), end).xy); o.s0 = k.s0; return o;
}

/** Colour, rank test and slopes of loose things that lie on the ground: share of the pixel that they cover, their colour, slope and height (0 .. 1). */
struct Loose { cover: f32, color: vec3f, slope: vec2f, height: f32, lost: f32 }
/** density: a thing is there where its random rank is smaller. k = steepness of cover(density) for the layer, seen from far away: 1 - exp(-k * density). Above 1 the ground between the things is covered as well, with the plain colour `rest`. */
fn loose(layer: i32, uv: vec2f, dx: vec2f, dy: vec2f, density: f32, k: f32, rest: f32, mean: vec3f, lod: f32) -> Loose {
  var o: Loose; if (density < .0005) { return o; } let far = 1 - exp(-k * min(density, 1)); let w = smoothstep(1.4, 3.4, lod) * (1 - REF);
  // far away and nearly nothing there: no need to look at the pictures (this is most of the road)
  if (w > .999 && far < .05) { o.cover = far; o.color = mean; o.height = .2; o.lost = 1; return o; }
  let c = textureSampleGrad(tileColor, softRepeat, uv, layer, dx * .5, dy * .5); let all = smoothstep(.985, 1.0, density); let there = mix(1 - smoothstep(.980, .996, c.a), far, w); o.cover = mix(mix(cov(density - c.a, -.004, .004, 0), far, w), 1, all); if (o.cover < .004) { o.cover = 0; return o; }
  let n = textureSampleGrad(tileShape, softRepeat, uv, layer, dx * .5, dy * .5); o.color = mix(c.rgb, vec3f(rest), all * (1 - there)); o.slope = slope_of(n.xy); o.height = mix(n.b, .2, w); o.lost = w; return o;
}

fn road_ground(i0: RoadIn) -> Ground {
  var i = i0; if (REF > 0) { let j = noise4(i.pix.xy, F.frame).xy + fract(f32(F.frame) * vec2f(.7548777, .5698403)); let q = fract(j) - .5; i.p += dpdx(i0.p) * q.x + dpdy(i0.p) * q.y; i.a += dpdx(i0.a) * q.x + dpdy(i0.a) * q.y; i.b += dpdx(i0.b) * q.x + dpdy(i0.b) * q.y; i.c += dpdx(i0.c) * q.x + dpdy(i0.c) * q.y; }
  let p = i.p; let d = p.x; let s0 = i.s0; let near = 1 - REF; let dx = dpdx(i0.p) * near; let dy = dpdy(i0.p) * near; let foot = max(vec2f(length(vec2f(dx.x, dy.x)), length(vec2f(dx.y, dy.y))), vec2f(1e-6)); let lg = log2(foot); let dist = length(i.rel); let rise = select(1.0, -1.0, d > 0) * vec3f(V.cam.z + i.rel.z, dpdx(i0.rel.z) * near, dpdy(i0.rel.z) * near);
  let geo = normalize(i.normal); let T = normalize(vec3f(i.c.yz, 0) - geo * dot(vec3f(i.c.yz, 0), geo)); let B = cross(geo, T) * i.hand;
  let water = i.a.x; let over = i.a.y; let patchd = i.a.z; let line = i.a.w; let dirt = i.b.x; let sev = i.b.y; let ndl = i.b.z; let moss = i.b.w; let fat = i.c.x;

  // --- four independent noises at two sizes, one along the road only, the film of water
  let size = max(max(foot.x, foot.y), 1e-5) * .7 * f32(textureDimensions(noiseTex).x); let n1 = textureSampleLevel(noiseTex, softRepeat, p / 7.3 + vec2f(.13, fract(s0 / 7.3 + .41)), N_ROAD, log2(size / 7.3) - REF * 9); let n2 = textureSampleGrad(noiseTex, softRepeat, p / 1.13 + vec2f(.57, fract(s0 / 1.13 + .29)), N_ROAD, dx / 1.13, dy / 1.13);
  let n3 = textureSampleLevel(noiseTex, softRepeat, vec2f(.37, fract(s0 / 29 + p.y / 29)), N_ROAD, log2(size / 29) - REF * 9).xyz; let wv = textureSampleLevel(noiseTex, softRepeat, p / 11.3 + vec2f(.31, fract(s0 / 11.3 + .77)), N_WAVE, log2(size / 11.3) - REF * 9);
  let v1 = VU * (1 - keep(lg, vec4f(1.03, 1.07, .96, .86), vec4f(-.45, -.35, -3.95, -1.77), vec4f(-.16, -.28, -3.95, .44))) * near; let v2 = VU * (1 - keep(lg, vec4f(1.03, 1.09, .92, .84), vec4f(-3.16, -3.06, -6.67, -4.49), vec4f(-2.84, -2.99, -6.67, -2.21))) * near;
  let v3 = VU * (1 - 1 / (1 + exp2(vec3f(.94, .96, .96) * (lg.y - vec3f(1.89, 1.83, -1.96))))) * near; let vw = VU * (1 - keep(lg, vec4f(1, 1, 1.27, 1.44), vec4f(9, 9, .17, -3.35), vec4f(9, 9, 1.38, -3.35))).zw * near;
  let r1 = n1.x; let g1 = n1.y; let b1 = n1.z; let a1 = n1.w; let r2 = n2.x; let g2 = n2.y; let b2 = n2.z; let a2 = n2.w; let film = wv.z; let ws = wv.xy * .16 - .08; let lod = mix(1, .42, smoothstep(9.0, 38.0, dist)); let po = in_pixel(over); let on = cov(over, .02, -.02, po);

  // --- where the tyres of the cars before us ran
  let x = d - line; let lat = abs(abs(x) - .78); let e2 = foot.x * foot.x * .0833; let t1 = cov(lat, .128, .086, e2); let t2 = cov(abs(abs(x - (n3.x - .5) * .62) - .77), .17, .05, e2 + .384 * v3.x); let trk = max(t1, t2 * .55) * on; var tyre = vec4f(0); if (i.hand > 0) { tyre = tyre_tracks(vec2f(d, s0 + p.y)); } let ridge = cov(abs(lat - (.155 + (r2 - .5) * .04)), .05, 0, e2 + .0016 * v2.x) * on;

  // --- stones, finer in the repairs
  let pe = patchd + (b2 - .5) * .016; let pm = cov(pe, .0012, -.0012, .000256 * v2.z + in_pixel(patchd)); let k = select(1 / 1.5, 1 / 1.04, pm > .5); const R = vec2f(.93232729, .36161543);       // turned by .37 rad. const and not let: Firefox refuses the shader otherwise, because this function reads an override (REF)
  let au = vec2f(R.x * d - R.y * p.y, R.y * d + R.x * p.y) * k + fract(vec2f(-R.y, R.x) * (s0 * k)); let ax = vec2f(R.x * dx.x - R.y * dx.y, R.y * dx.x + R.x * dx.y) * k; let ay = vec2f(R.x * dy.x - R.y * dy.y, R.y * dy.x + R.x * dy.y) * k;
  var cs = textureSampleGrad(aggColor, sharpRepeat, au, ax, ay).rgb; let an = textureSampleGrad(aggShape, sharpRepeat, au, ax, ay); let hs = an.w * 4 - 3; let idn = an.z; let gs = slope_of(an.xy); var g = vec2f(R.x * gs.x + R.y * gs.y, -R.y * gs.x + R.x * gs.y);
  let ls = lg + log2(k * 1.5); let ka = keep(ls, vec4f(1.52, 1.52, 1.22, 1.37), vec4f(-8.97, -7.68, -7.22, -7.28), vec4f(-7.68, -8.97, -7.22, -7.29)); let vh = .3015 * (1 - ka.w) * near; let vid = .0739 * (1 - ka.z) * near; let slost = .1419 * (1 - .5 * (ka.x + ka.y)) * near;

  // --- cracks, sealing bands, seams
  let ck = textureSampleGrad(crackTex, sharpRepeat, p / vec2f(5.6, 22.4) + vec2f(.5, fract(s0 / 22.4 + .03)), dx / vec2f(5.6, 22.4), dy / vec2f(5.6, 22.4)); let cD = ck.x * 80; let hw = ck.y * 14 * sev * (1 - pm); let blk = ck.z;
  let seal = (ck.w - .5) * 120 + (b2 - .5) * 9 + cov(b1 + (r2 - .5) * .5, .55, .30, v1.z + .25 * v2.x) * 17; let cw = cD - hw * (.72 + b2 * .30 + r2 * .35); let cm = cov(cw, .55, -.55, in_pixel(cw)) * smoothstep(.4, 1.0, hw); let prox = exp(-.115 * max(cD - hw, 0)) * smoothstep(.6, 2.6, hw);
  let sb = cov(seal, .7, -.7, 81 * v2.z + in_pixel(seal)) * smoothstep(.22, .30, sev) * (1 - pm); let seam = cov(abs(pe + .003), .017, .012, in_pixel(patchd) + .000256 * v2.z) * cov(b1 + (r2 - .5) * .3, .30, .36, v1.z + .09 * v2.x);

  // --- bitumen drowns the stones: little on worn tarmac, much in fat spots and repairs
  let bit = mix(-1.5 + fat * .95 + trk * .22 + (r2 - .5) * .55, -.42 + (g1 - .5) * 1.15 + (r2 - .5) * .45, pm) + max(seam * .8, sb) * (1.55 + (g2 - .5) * 1.6); let vb = mix(.30 * v2.x, 1.32 * v1.y + .2 * v2.x, pm);
  let sx = vh + vb; let ex = cov(hs - bit, -.05, .13, sx); { let t = (bit - hs) / sqrt(sx + 1e-4); cs *= 1 + .42 * sqrt(1 - ka.w) * near * .5 * (t + sqrt(t * t + 2.55)) * select(0.0, 1.0, sx > 1e-3); }        // the stones that still look out are the bright ones
  var col = mix(mix(vec3f(.013, .0128, .0128), vec3f(.027, .0262, .0255), g2), cs, ex); var h = soft_max(hs, bit, sx); var vt = vh * ex;
  // stones torn out beside the cracks, along the edge and here and there
  let lx = prox * .72 + smoothstep(-.17, -.01, over) * .75 + .012 + cov(b1, .80, .97, v1.z) * .10; let lost = mix(cov(lx - idn, -.004, .004, 0), sat(lx), 1 - ka.z) * ex; col = mix(col, vec3f(.020, .0185, .017), lost * .88); h = mix(h, -2, lost); var gk = mix(.16, 1, ex) * (1 - lost * 1.7) * (1 - trk * .38);
  col = mix(col, vec3f(.0045), cm); h -= cm * 4; vt += cm * (1 - cm) * 16; let old = mix(mix(1.12, .80, cov(r1 + (g2 - .5) * .3, .35, .75, v1.x + .09 * v2.y)) * mix(1, .72, cov(wv.w, .55, .95, vw.y)), mix(.58, .80, cov(g1, .2, .8, v1.y)), pm); col *= old * mix(1, .84, trk);

  // --- sand and mud fill the hollows first, moss in the gaps near the edge and along the middle
  let lev = -3.4 + dirt * 4.9 + (g2 - .5) * 1.5 + (b2 - .5) * .5 - 1.3 * trk + (g1 - .5) * .9; let vl = vt + 2.25 * v2.y + .25 * v2.z + .81 * v1.y; let sm = cov(lev - h, -.10, .22, vl); let sand = mix(vec3f(.060, .046, .032), vec3f(.132, .104, .073), b2 * .55 + r2 * .45);
  col = mix(col, vec3f(.082, .064, .045), cov(dirt + (r2 - .5) * .5, .10, .9, .25 * v2.x) * .42); col = mix(col, sand, sm * .94); h = mix(h, soft_max(lev, h, vl), sat(sm + vl)); vt *= 1 - sm; gk *= 1 - sm * .88;
  let ml = -3.3 + moss * 4 + (g2 - .5) * 1.7 + (b2 - .5) * 1.1; let mm = cov(ml - h, -.05, .35, vt + 2.89 * v2.y + 1.21 * v2.z) * (1 - trk); let mcol = mix(vec3f(.016, .026, .0055), vec3f(.060, .078, .0170), b2); col = mix(col, mcol, mm); h = mix(h, ml + .5, mm); gk *= 1 - mm * .8;

  // --- loose gravel, spruce needles: single things out of a stock, there where rank < density
  let away = 1 - trk * .93; let gd = (dirt * dirt * .62 + smoothstep(-.34, .06, over) * cov(over, 1, .25, 0) * mix(.12, .62, cov(a1 + (r2 - .5) * .5, .30, .72, v1.w + .25 * v2.x)) + ridge * .07 + .008) * away; let mip = max(log2(sqrt(max(abs(dx.x * dy.y - dx.y * dy.x), 1e-12)) * 1024), 0);
  let gv = loose(T_GRAVEL, p + vec2f(.21, fract(s0 + .37)), dx, dy, gd, .54, .0977, vec3f(.170, .155, .137), mip); let lines = cov(a1 + (a2 - .5) * .35, .56, .86, v1.w + .1225 * v2.w); let nd = ndl * (lines * .85 + .10) * away * (1 + ridge * .5); let lv = loose(T_NEEDLES, p * 1.25 + vec2f(.43, fract(s0 * 1.25 + .11)), dx * 1.25, dy * 1.25, nd, 1.30, .0499, vec3f(.116, .070, .032), mip + .32); let gm = gv.cover; let lm = lv.cover;
  var sl = mix(mix(g * gk, gv.slope, gm), lv.slope * .8, lm); col = mix(mix(col, gv.color, gm), lv.color, lm); let top = h + gm * gv.height * 9 + lm * 1.1; let vs = mix(mix(slost * gk * gk, .22 * gv.lost, gm), .07 * lv.lost, lm);

  // --- level of the water in mm: hollows, runnels along the edge and near the crown, pushed out of the tyre tracks onto their borders
  let wc = max(water * 1000, water * 360); var w = wc + (r2 - .5) * 1.9 + (b2 - .5) * .8 + (film - .5) * 1.7 - 1.5 * trk + .9 * ridge;
  let re = cov(abs(over + .33 + (n3.y - .5) * .34), .030 + n3.z * .055, .012, .1156 * v3.y + e2) * cov(r1 + (n3.x - .5) * .5, .42, .55, v1.x + .25 * v3.x); let rc = cov(abs(d - .04 + (n3.z - .5) * .85), .018 + n3.x * .035, .006, .7225 * v3.z + e2) * cov(g1 + (n3.y - .5) * .4, .50, .62, v1.y + .16 * v3.y); w = max(w, -9 + max(re, rc * .92) * (9.4 + (r2 - .5) * 1.6));
  w += tyre.w * 1.4 - tyre.x * clamp(.5 * (w + 5), 2.0, 14.0);                                      // the tyres push the water aside, it flows back within seconds
  let dep = w - top; let vd = vt + 3.61 * v2.x + .64 * v2.z + 2.89 * vw.x + in_pixel(wc); let wm = cov(dep, -.05, .09, vd) * on; let full = cov(dep, .75, 1, vd) * on;

  // --- wet things are darker; the rim of the pools and the way along the cracks is soaked
  let damp = cov(max(w, wc) + (idn - .5) * 1.3 + (r2 - .5) * 1.2 + (film - .5) * 6.5 + prox * 3, -4.5, -2.9, 1.69 * vid + 6 * v2.x + 55 * vw.x); col = pow(saturate_color(col, 1.10), vec3f(1.05)) * mix(.95, .46, damp); let murk = mix(vec3f(.0085, .0090, .0088), vec3f(.052, .040, .028), smoothstep(.12, .7, dirt));
  let under = mix(col, murk, .42 + smoothstep(.5, 14.0, dep) * .50); col = mix(col, under, wm);
  var st = mix(.30 + (g2 - .5) * .12, mix(.46, .30, trk) + (idn - .5) * .16, ex); st = mix(st, .74, max(sm, mm)); st = mix(st, .42, max(gm, lm)); st = mix(st, .24, max(sb, seam * .8));

  // --- relief: tilted blocks, long waves. The walls of the cracks are far steeper than anything a pixel could show as a tilted surface: they count as a dark area that mirrors nothing
  let wt = cov(cD - hw, 2.6, -1.6, in_pixel(cw)); let wall = 4 * wt * (1 - wt) * smoothstep(.5, 1.6, hw);
  let block = vec2f((blk - .5) * .05, sin((blk - .5) * 19) * .025) * sev; sl = sl * lod + block + ws; let gone = gk * gk * (1 - lod * lod); let shown = vs * lod * lod;       // the film flattens the stones with the distance and makes them rougher instead

  var o: Ground; var u = surface_default(); let dry = 1 - wm; let up = vec3f(0, 0, 1); u.geo = geo; u.normal = normalize(mix(seen(tilt(geo, sl, T, B), geo, i.rel / -dist, max(gm, lm)), up, wm)); u.coatNormal = normalize(mix(tilt(geo, sl * .52, T, B), up, wm)); u.albedo = col * (1 - .35 * wall); u.rough = wider(st * mix(1, .82, damp), gone * .168); u.f0 = .035 * 2 * mix(.24, .50, damp); u.coat = mix(mix(.20, 1, damp), .15, max(sm * .6, mm)) * (1 - wall * .85); u.coatRough = wider(mix(.30, .065, damp), gone * .0455); u.ao = 1 - .5 * min(shown, .5); o.lost = shown; o.coatLost = shown * .27;
  // --- standing water: a level mirror with rings and a breath of wind
  var wn = vec2f(0); var wz = 0.0; if (full > .001 || wm > .001) { let t = F.time * .22; let q = p * .5 + vec2f(0, fract(s0 * .5)); let a = textureSampleGrad(noiseTex, softRepeat, q + vec2f(.35, .9) * t * .5, N_WATER, dx * .5, dy * .5); let b = textureSampleGrad(noiseTex, softRepeat, q + vec2f(-.31, .22) * t * .5 + .37, N_WATER, dx * .5, dy * .5); wn = (a.xy + b.zw - 1) * .7071 * .034; let fade = 1 - smoothstep(5.0, 12.0, dist); if (fade > 0 && F.rain > 0) { let k = rain_rings(vec2f(d, p.y + (s0 - 64 * floor(s0 / 64))), dx, dy, F.time, F.rain); wn += k.xy * fade; wz = k.z * fade * fade; } }
  o.sheet = wm; o.sheetNormal = tilt(up, wn * sat(full), T, B); o.sheetRough = mix(.035, mix(.012, .045, smoothstep(8.0, 60.0, dist)), full); o.sheetRough = sqrt(sqrt(sq(o.sheetRough * o.sheetRough) + wz * full)); o.sheetF0 = mix(.035, .02, full);
  // --- behind the car: foam, rubber on the tarmac, torn water
  let foam = tyre.y * smoothstep(.38, .75, tyre.y * .55 + r2 * .5 + b2 * .25); u.albedo = mix(u.albedo * (1 - .5 * tyre.z * on), vec3f(.42, .43, .43), foam * .55); u.rough = mix(u.rough, .7, foam); u.coat *= 1 - foam * .6; o.sheet *= 1 - foam * .75; o.sheetRough = mix(o.sheetRough, .22, sat(tyre.x * 1.2) * .8); o.sheetNormal = normalize(o.sheetNormal + (T * (r2 - .5) + B * (b2 - .5)) * (.16 * sat(tyre.x + tyre.w)));

  // --- beyond the broken edge: sand, gravel, moss, needles
  let off = cov(over + (b2 - .5) * .030 + (r2 - .5) * .040, -.0025, .0025, .0009 * v2.z + .0016 * v2.x + po);
  if (off > .001) {
    let mk = cov(g1 + (r2 - .5) * .3, .46, .54, v1.y + .09 * v2.x); let ka2 = 1 / 1.3; let kb = 1 / (1.3 * 1.23); const ra = vec2f(-.32328957, .94630009);       // second layer turned by 1.9 rad; const like R
    let q = vec2f(d + rise.x, p.y); let qx = vec2f(dx.x + rise.y, dx.y); let qy = vec2f(dy.x + rise.z, dy.y);       // height counts like distance, so that nothing is stretched where the shoulder falls steeply
    let ua = q * ka2 + vec2f(0, fract(s0 * ka2)); let ub = vec2f(ra.x * q.x - ra.y * q.y, ra.y * q.x + ra.x * q.y) * kb + fract(vec2f(-ra.y, ra.x) * (s0 * kb) + vec2f(.37, .61)); let bx = vec2f(ra.x * qx.x - ra.y * qx.y, ra.y * qx.x + ra.x * qx.y) * kb; let by = vec2f(ra.x * qy.x - ra.y * qy.y, ra.y * qy.x + ra.x * qy.y) * kb;
    var c = vec3f(0); var m = vec2f(0); if (mk < .999) { c = textureSampleGrad(tileColor, sharpRepeat, ua, T_MUD, qx * ka2, qy * ka2).rgb * (1 - mk); m = slope_of(textureSampleGrad(tileShape, sharpRepeat, ua, T_MUD, qx * ka2, qy * ka2).xy) * (1 - mk); }
    if (mk > .001) { c += textureSampleGrad(tileColor, sharpRepeat, ub, T_MUD, bx, by).rgb * mk; let z = slope_of(textureSampleGrad(tileShape, sharpRepeat, ub, T_MUD, bx, by).xy); m += vec2f(ra.x * z.x + ra.y * z.y, -ra.y * z.x + ra.x * z.y) * (mk / 1.23); }
    var sc = mix(saturate_color(c, .70) * 1.35, vec3f(.128, .092, .056), .30); let lip = cov(over + (r2 - .5) * .07, .075, 0, .0049 * v2.x + po); sc = mix(sc, vec3f(.022, .018, .013), lip * .75); let mo = cov(moss + (g2 - .5) * .7 + (b2 - .5) * .35, .52, .66, .49 * v2.y + .1225 * v2.z) * .92;
    sc = mix(mix(mix(sc, mcol, mo), gv.color, gm), lv.color, lm); sc = pow(saturate_color(sc, 1.12) * .74, vec3f(1.05)); sc = mix(sc, vec3f(.020, .0145, .010) * (.7 + .8 * b2), tyre.z * .85); let lk = keep(lg, vec4f(1.37), vec4f(-7.53), vec4f(-6.07)).x; let sls = m * .8 + mix(gv.slope * gm, lv.slope * .8, lm) * lod; let vm = .036 * (1 - lk) * near + mix(.22 * gv.lost * gm, .07 * lv.lost, lm);
    u.albedo = mix(u.albedo, sc, off); u.normal = normalize(mix(u.normal, seen(tilt(geo, sls, T, B), geo, i.rel / -dist, 1), off)); u.rough = mix(u.rough, mix(mix(.72, .50, cov(g1 + (r2 - .5) * .4, .4, .7, v1.y + .16 * v2.x)), .85, mo), off); o.lost = mix(o.lost, vm, off); u.f0 = mix(u.f0, .034 * 2 * mix(.22, .45, gm), off); u.coat *= 1 - off; o.sheet *= 1 - off; u.ao = mix(u.ao, 1 - .5 * min(vm, .5), off);
  }
  o.s = u; o.glitter = sun_glitter(); return o;
}
/** The same for a single film of water: standing water replaces the thin film where it covers most of the pixel. */
fn road_surface(i: RoadIn) -> Surface { let g = road_ground(i); var s = g.s; let k = s.coat * (1 - g.sheet) + g.sheet; let w = g.sheet / max(k, 1e-4); s.coatRough = sqrt(sqrt(mix(pow(s.coatRough, 4), pow(g.sheetRough, 4), w))); s.coatNormal = normalize(mix(s.coatNormal, g.sheetNormal, w)); s.coat = k; s.f0 *= 1 - g.sheet; return s; }

/** Mean colour of the road by its masks, for the mirror and the cube around the car. */
fn road_simple(i: RoadIn) -> vec3f {
  let over = i.a.y; let on = smoothstep(.05, -.05, over); let sand = smoothstep(.45, .85, i.b.x); let wet = sat(.6 + i.a.x * 60); var c = mix(vec3f(.040, .040, .039), vec3f(.075, .058, .040), sand); c = mix(vec3f(.070, .054, .035), c, on) * mix(1, .6, wet * on);
  let sd = vec2f(i.p.y + i.s0, i.p.x); let n = normalize(i.normal); let k = max(dot(n, normalize(-i.rel)), .03); let r = mix(.3, .52, smoothstep(5.0, 35.0, length(i.rel))); let w = on * (film_share(k, r, .02) + .04);
  return c * ground_light(sd, 1) * (1 - w) + shine_at(i.rel, n, n, r, .02) * w;     // what the wet road mirrors comes from the cube of the last frame
}

@vertex fn road_vs(v: RoadVertex, @builtin(instance_index) id: u32) -> RoadIn { return road_vertex(v, id); }
@fragment fn road_fs(i: RoadIn) -> @location(0) vec4f { let sd = vec2f(i.p.y + i.s0, i.p.x); return vec4f(shade_ground(road_ground(i), i.rel, sd, i.pix.xy, 0), 1); }
@fragment fn road_far(i: RoadIn) -> @location(0) vec4f { return vec4f(road_simple(i), 1); }
