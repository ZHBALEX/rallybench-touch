// Shading of plants (light per vertex), bark and stone (per pixel) and impostors.
struct Imp { rect: vec4f, lo: vec3f, page: f32, size: vec3f, azimuth0: f32, center: vec3f, radius: f32 }
@group(2) @binding(0) var barkBase: texture_2d_array<f32>;
@group(2) @binding(1) var barkNormal: texture_2d_array<f32>;
@group(2) @binding(2) var impBase: texture_2d_array<f32>;
@group(2) @binding(3) var impNormal: texture_2d_array<f32>;
@group(2) @binding(4) var impLight: texture_2d_array<f32>;
@group(2) @binding(5) var<storage, read> imps: array<Imp>;

const LEAF_TINT = vec3f(1.45, 1.38, .80);                                   // light that comes through a leaf is yellower
/** Second layer of the bark and stone pictures: birch trunks turn black at the foot, stones and logs carry moss. */
const SECOND = array<u32, 8>(6, 2, 2, 4, 4, 6, 6, 6);
const RATIO = array<vec2f, 8>(vec2f(1.1, 1.24), vec2f(1), vec2f(1), vec2f(1), vec2f(1), vec2f(3.64), vec2f(1), vec2f(1.2));

/** The sun on plants, measured in the sunny frames of the film (495 and 528): neighbouring leaves pass it on to each other, more in a carpet of small plants (SUN_LOW) than in a tree (SUN_HIGH). In the carpet it hardly matters where one leaf looks (SUN_WRAP), and its gloss is SUN_GLOSS times stronger. */
const SUN_LOW = 2.6; const SUN_HIGH = 1.3; const SUN_WRAP = 0.3; const SUN_GLOSS = 1.6;
fn sun_gain(low: f32) -> f32 { return mix(mix(SUN_HIGH, SUN_LOW, low), mix(1, 1.5, low), evening()); }

/** A leaf has two sides: the viewer sees the light on the side that looks at him, and what comes through from the other one. The change from one side to the other is soft, because one vertex stands for several leaves.
    Colour, sky visibility and translucency of the plants are fitted to renders of the film with exactly these formulas (pipeline/veg/build.py, shader()): changes here must go there too. */
fn leaf_light(albedo: vec3f, n: vec3f, rel: vec3f, sd: vec2f, height: f32, vis: f32, trans: f32, rough: f32, low: f32) -> vec3f {
  let v = normalize(-rel); let d = dot(n, v); let r = 2 * d * n - v; let s = soft_fetch(sd, height); let zz = vec2f(n.z * n.z, r.z * r.z) - .3333; let tint = vec3f(s.tint.x, 0, s.tint.y);
  let k = dot(s.g.xyz, n); let m = 1 + s.g.w * zz.x; let one = max(m + k, .15) * (1 + tint * n.z); let two = max(m - k, .15) * (1 - tint * n.z); let front = mix(two, one, sat(.5 + 2.5 * d)); let back = one + two - front;
  let NoV = max(abs(d), .05); let eb = env_brdf(rough, NoV); let body = albedo * (1 - trans); let through = albedo * LEAF_TINT * trans;
  let own = vis * beside_sky(rel); let e0 = s.e * own; let lamps = beside_lamps(rel, n, 1) * vis; var c = e0 * (body * front + through * back) + lamps * (body + through); var g = e0 * (1 + tint * r.z) * (max(1 + dot(s.g.xyz, r) + s.g.w * zz.y, .15) * (.034 * eb.x + eb.y) * .85);
  if (F.sun > 0) {
    let sun = sun_visible_vertex(rel) * F.sun * vis;
    if (sun > 0) {
      let l = F.sunDir; let q = select(-1.0, 1.0, d >= 0); let NoL = dot(n, l) * q; let e = F.sunColor * sun;
      let w = SUN_WRAP * low; let a = max(vec2f(NoL, -NoL), vec2f(0)) * (1 - w) + w * .5; c += e * (sun_gain(low) / PI) * (body * a.x + through * a.y);
      if (NoL > 0) { let h = normalize(l + v); g += e * (NoL * mix(1.0, SUN_GLOSS, low) * fresnel1(.034, sat(dot(v, h))) * ggx(sat(dot(n, h) * q), NoL, NoV, max(rough, .3))); }
    }
  }
  return c + g;
}

struct LeafOut { @builtin(position) pos: vec4f, @location(0) color: vec3f }
@vertex fn leaf_vertex(v: VegIn) -> LeafOut {
  let p = place(v); var o: LeafOut; o.pos = V.viewProj * vec4f(p.rel, 1);
  let T = variants[p.variant]; let low = select(0.0, 1.0, T.height < 1.3); let base = srgb_to_linear(v.color.rgb) * vary(p.id, T) * shot_tone(mix(.5, 1, low)); o.color = leaf_light(base, p.normal, p.rel, p.sd, p.height, v.light.x, v.light.y, v.color.a, low);
  return o;
}
@fragment fn leaf_fragment(i: LeafOut) -> @location(0) vec4f { return vec4f(i.color, 1); }

struct SolidOut { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) normal: vec3f, @location(2) color: vec4f, @location(3) uv: vec2f, @location(4) @interpolate(flat) layer: u32, @location(5) e: vec3f, @location(6) g: vec4f, @location(7) vis: vec2f }
@vertex fn solid_vertex(v: VegIn) -> SolidOut {
  let p = place(v); var o: SolidOut; o.pos = V.viewProj * vec4f(p.rel, 1); o.rel = p.rel; o.normal = p.normal; o.color = vec4f(srgb_to_linear(v.color.rgb) * vary(p.id, variants[p.variant]), v.color.a); o.uv = v.uv; let b = u32(v.light.y * 255 + .5); o.layer = select(b & 7u, 255u, b == 255u); o.vis = vec2f(v.light.x, f32(b >> 3u) / 31);
  let s = soft_fetch(p.sd, p.height); o.e = s.e * (1 + vec3f(s.tint.x, 0, s.tint.y) * p.normal.z); o.g = s.g; return o;
}
@fragment fn solid_fragment(i: SolidOut) -> @location(0) vec4f {
  var n = normalize(i.normal); var c = i.color.rgb; var rough = i.color.a; var ao = 1.0;
  let dx = dpdx(i.rel); let dy = dpdy(i.rel); let du = dpdx(i.uv); let dv = dpdy(i.uv);
  if (i.layer < 200u) {
    var t = textureSampleGrad(barkBase, linearRepeat, i.uv, i.layer, du, dv).rgb; var m = textureSampleGrad(barkNormal, linearRepeat, i.uv, i.layer, du, dv); let w = i.vis.y;
    if (w > .004) { let r = RATIO[i.layer]; let l = SECOND[i.layer]; t = mix(t, textureSampleGrad(barkBase, linearRepeat, i.uv * r, l, du * r, dv * r).rgb, w); m = mix(m, textureSampleGrad(barkNormal, linearRepeat, i.uv * r, l, du * r, dv * r), w); }
    c *= t * 2; ao = mix(.8, 1.12, m.a);
    let a = cross(dy, n); let b = cross(n, dx); let T = a * du.x + b * dv.x; let B = a * du.y + b * dv.y; let q = sign(dot(dx, a)) * inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); let k = m.rg * 2 - 1; n = normalize(n + (T * k.x + B * k.y) * q);   // the sign: y of the screen points down, and mirrored views turn it round again
  }
  let v = normalize(-i.rel); let NoV = max(dot(n, v), .05); let eb = env_brdf(rough, NoV);
  var o = c * soft_eval(i.e, i.g, n) * (i.vis.x * ao); var g = soft_eval(i.e, i.g, normalize(mix(reflect(-v, n), n, rough * rough))) * ((.028 * eb.x + eb.y) * .8 * i.vis.x * ao);
  if (F.sun > 0) { let l = F.sunDir; let NoL = dot(n, l); if (NoL > 0) { let h = normalize(l + v); let e = F.sunColor * (F.sun * sun_visible(i.rel, n, i.pos.xy) * NoL * ao); o += e * c / PI; g += e * (fresnel1(.03, sat(dot(v, h))) * ggx(sat(dot(n, h)), NoL, NoV, max(rough, .25))); } }
  return vec4f(o + g, 1);
}

struct ImpOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) rect: vec4f, @location(2) @interpolate(flat) views: vec3f, @location(3) @interpolate(flat) misc: vec4f, @location(4) e: vec3f, @location(5) g: vec4f, @location(6) rel: vec3f, @location(7) @interpolate(flat) tone: vec3f }
@vertex fn imp_vertex(@builtin(vertex_index) vi: u32, @builtin(instance_index) at: u32) -> ImpOut {
  let index = list[at]; let I = inst[index]; let id = plantId(I, index); let T = variants[I.w >> 24u]; let m = imps[u32(T.misc.z)]; let scale = f32((I.w >> 8u) & 255u) * .01; let yaw = f32(I.w & 255u) * (2 * PI / 256); let foot = vec3f(I.x, I.y, I.z) - V.cam;
  let q = vec2f(f32((0x1Au >> vi) & 1u), f32((0x34u >> vi) & 1u));         // 0 0, 1 0, 0 1, 1 0, 1 1, 0 1 -> two triangles
  let c = vec2f(q.x * 2 - 1, q.y); let to = normalize(vec2f(-foot.x, -foot.y)); let right = vec2f(-to.y, to.x);   // towards the camera, and to the right as seen from there
  let half = max(m.size.x, m.size.y) * .5 * scale; let h = m.lo.z + m.size.z * c.y;
  let p = vec3f(foot.xy + right * half * c.x + to * 0, foot.z + h * scale);
  var o: ImpOut; o.pos = V.viewProj * vec4f(p + vec3f(to * half * .25, 0), 1); o.uv = vec2f(c.x * .5 + .5, 1 - c.y); o.rel = p; o.tone = vary(id, T) * shot_tone(select(.5, 1, T.height < 1.3)); o.rect = m.rect;
  // direction from the tree to the camera in the space of the tree, as an index of the eight pictures
  let az = atan2(to.y, to.x) - yaw; let k = fract((az - m.azimuth0) / (2 * PI) + 2) * 8; o.views = vec3f(floor(k), fract(k), m.page); o.misc = vec4f(half, right, 0);
  let sd = instSD[index]; let s = soft_fetch(vec2f(f32(i32(sd << 16u) >> 16u) / 20, f32(i32(sd) >> 16u) / 200), max(h * scale, .3)); o.e = s.e * select(1.0, 1.25, T.height < 5.5) * (1 + vec3f(s.tint.x, 0, s.tint.y) * .3); o.g = s.g; return o;
}
struct ImpHit { uv: vec2f, page: u32 }
fn imp_pick(i: ImpOut) -> ImpHit {                                          // one of the two nearest pictures, mixed by noise over the pixels
  let n = noise4(i.pos.xy, F.frame).y; var k = u32(i.views.x) + select(0u, 1u, n < i.views.y); k = k & 7u; let cell = vec2f(f32(k & 3u), f32(k >> 2u)); var r: ImpHit; r.uv = (i.rect.xy + (cell + clamp(i.uv, vec2f(.004), vec2f(.996))) * i.rect.zw * vec2f(.25, .5)); r.page = u32(i.views.z); return r;
}
@fragment fn imp_fragment(i: ImpOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(impBase)); let ddx = dpdx(i.uv) * i.rect.zw * vec2f(.25, .5) / size; let ddy = dpdy(i.uv) * i.rect.zw * vec2f(.25, .5) / size; let h = imp_pick(i); let uv = h.uv / size;
  let b = textureSampleGrad(impBase, linearClamp, uv, h.page, ddx, ddy); if (sat((b.a - 0.06) * 1.25) < select(.5, clamp(noise4(i.pos.xy, F.frame + 3).x, .04, .96), V.kind == 0)) { discard; }
  let m = textureSampleGrad(impNormal, linearClamp, uv, h.page, ddx, ddy); let q = textureSampleGrad(impLight, linearClamp, uv, h.page, ddx, ddy); let nv = normalize(m.rgb * 2 - 1); let right = vec3f(i.misc.yz, 0); let to = vec3f(right.y, -right.x, 0); let n = normalize(right * nv.x + vec3f(0, 0, 1) * nv.y + to * nv.z);
  let c = b.rgb * i.tone;
  var o = (c * (1 - q.g) * soft_eval(i.e, i.g, n) + c * LEAF_TINT * q.g * soft_eval(i.e, i.g, -n)) * q.r; let v = normalize(-i.rel); let NoV = max(dot(n, v), .08); let eb = env_brdf(q.b, NoV); let g = soft_eval(i.e, i.g, reflect(-v, n)) * ((.034 * eb.x + eb.y) * .8 * q.r);
  if (F.sun > 0) { let NoL = dot(n, F.sunDir); let e = F.sunColor * (F.sun * sun_visible(i.rel, n, i.pos.xy) * q.r * sun_gain(0) / PI); if (NoL > 0) { o += e * NoL * c * (1 - q.g); } else { o += e * -NoL * c * LEAF_TINT * q.g; } }
  return vec4f(o + g, 1);
}
@fragment fn imp_depth(i: ImpOut) { let h = imp_pick(i); let size = vec2f(textureDimensions(impBase)); if (textureSampleLevel(impBase, linearClamp, h.uv / size, h.page, 2).a < .5) { discard; } }
