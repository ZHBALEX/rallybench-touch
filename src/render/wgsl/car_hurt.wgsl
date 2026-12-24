// The damaged bodywork: vertices bent by dent.wgsl, parts that hang loose or lie on the road, scratches down to the metal, broken lamps and panes. Needs noise3, car_common and car in front of it.
/** What became of a part. Seconds since then, < 0 = not yet. */
struct Part { at: vec3f, loose: f32, gone: f32, seed: f32, force: f32, side: f32 }
struct HurtU { parts: array<Part, 33>, /** lamps as they burn when they are whole */ lamps: vec4f, /** node of the bodywork */ body: u32 }
@group(3) @binding(0) var<uniform> H: HurtU;
@group(3) @binding(1) var tScratch: texture_2d<f32>;
@group(3) @binding(2) var sScratch: sampler;

// id: node 0-7, group of the lamp or kind of the glass 8-15, part 16-21, lies or flies in the world 22, broken 23
struct HurtIn { @builtin(instance_index) id: u32, @location(0) pos: vec4f, @location(1) nrm: vec2f, @location(2) tan: vec4f, @location(3) uv: vec2f, @location(4) at: vec3f, @location(5) n: vec2f, @location(6) how: vec4f, @location(7) way: vec4f }
struct HurtOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) tangent: vec4f, @location(3) uv: vec2f, @location(4) @interpolate(flat) id: u32, @location(5) rel: vec3f, @location(6) was: vec3f, /** place before the crash, how crumpled */ @location(7) rest: vec4f, /** normal before the crash (as rest, not turned with the part), how scratched */ @location(8) still: vec4f, /** light that reaches the bottom of the dent */ @location(9) open: f32, /** way of the push, how squeezed the sheet is */ @location(10) way: vec4f }
@vertex fn hurt_vertex(v: HurtIn) -> HurtOut {
  let N = nodes[v.id & 255u]; var o: HurtOut; o.p = apply(N, v.at); o.normal = turn(N, oct_decode(v.n)); o.tangent = vec4f(turn(N, oct_decode(v.tan.xy)), sign(v.tan.z)); o.uv = v.uv; o.id = v.id; o.rel = to_world(o.p - C.cam); if (V.kind == 1) { o.rel = to_world(o.p) + (F.carPos - V.cam); } o.pos = V.viewProj * vec4f(o.rel, 1);
  o.was = back(N, o.p); o.rest = vec4f(N.lo.xyz + N.size.xyz * v.pos.xyz, v.how.x); o.still = vec4f(oct_decode(v.nrm), v.how.y); o.open = v.how.z; o.way = vec4f(v.way.xyz, v.how.w); return o;
}
@vertex fn hurt_depth(v: HurtIn) -> @builtin(position) vec4f { return C.shadow * vec4f(apply(nodes[v.id & 255u], v.at), 1); }

fn as_car(i: HurtOut) -> CarOut { var o: CarOut; o.pos = i.pos; o.p = i.p; o.normal = i.normal; o.tangent = i.tangent; o.uv = i.uv; o.id = i.id; o.rel = i.rel; o.was = i.was; return o; }
fn part_id(i: HurtOut) -> u32 { return (i.id >> 16u) & 63u; }
/** Alpha: the parts on the road belong to the world, everything else to the bodywork. */
fn hurt_tag(i: HurtOut) -> f32 { return select(f32(H.body + 1u) / 64.0, 1.0, ((i.id >> 22u) & 1u) == 1u); }

/** Scratches at a place of the car as it was before the crash (pipeline/car/scratches.py): R loose bundles, G rubbed patches, B how deep, A hairlines. They run along the car. dx, dy: change of the place per pixel, so that nothing shows where the direction changes. */
fn scratches(q: vec3f, n: vec3f, dx: vec3f, dy: vec3f) -> vec4f {
  let a = abs(n); var X = vec3f(0, 1, 0); var Y = vec3f(0, 0, 1); var o = vec2f(.31, .47) * sign(q.x); if (a.z > .72) { Y = vec3f(1, 0, 0); o = vec2f(.17, .62); } else if (a.y > a.x) { X = vec3f(.5, 0, .866); Y = vec3f(.866, 0, -.5); o = vec2f(.71, .08) * sign(q.y); }
  return textureSampleGrad(tScratch, sScratch, vec2f(dot(q, X), dot(q, Y)) / 1.2 + o, vec2f(dot(dx, X), dot(dx, Y)) / 1.2, vec2f(dot(dy, X), dot(dy, Y)) / 1.2);
}
/** Material of the bodywork after the crash: the paint stays and shines, only where something has slid along or the sheet has a sharp fold it is off, in bundles of splinters. */
fn worn(i: HurtOut, c: CarOut) -> Mat {
  var m = material(c); let N = nodes[i.id & 255u]; let n0 = normalize(i.still.xyz); m.r = turn(N, n0); let crumpled = i.rest.w; let rubbed = i.still.w; var ridge = 0.0; let q = i.rest.xyz; let dx = dpdx(q); let dy = dpdy(q); m.cavity *= i.open;
  if (crumpled < .02 && rubbed < .02) { return m; }
  let id = part_id(i); let plastic = id == 1u || (id >= 3u && id <= 10u); let paint = max(smoothstep(.02, .22, m.coat), smoothstep(.07, .16, lum(m.base)));
  // the sheet has buckled: the vertices follow its creases only roughly, the light takes them exactly
  if (i.way.w > .01) {
    let f = creases(q, normalize(i.way.xyz), i.way.w); let up = sat(dot(outward(q), n0)); let slope = turn(N, f.slope - n0 * dot(n0, f.slope)) * up; m.n = normalize(m.n + (m.g - m.r) * .5 - slope * 1.5); m.g = normalize(m.g - slope); ridge = f.edge * up;
    let low = sat(.5 - f.h / (2 * creased(i.way.w))) * up; m.cavity *= 1 - .45 * low * low; m.base *= 1 - .22 * low * i.way.w * (.6 + .4 * noise(q * 13.0));
  }
  let T = scratches(q, n0, dx, dy); let spot = noise(q * 6.0 + 4.0); let w = sat(max(rubbed, .30 * smoothstep(.2, .7, crumpled)) + .55 * ridge); let few = smoothstep(0, .10, w * 1.25 - .26 + .24 * spot); let much = smoothstep(0, .16, w - .60 + .22 * spot);
  let gone = mix(T.r, T.g, much) * few; let bare = min(T.b, gone) * smoothstep(.2, .5, w);
  // below the stripes lies the white paint, below the white paint grey primer, below that steel
  let hi = max(m.base.r, max(m.base.g, m.base.b)); let lo = min(m.base.r, min(m.base.g, m.base.b)); let white = smoothstep(.22, .42, lo) * (1 - smoothstep(.18, .40, (hi - lo) / max(hi, .01)));
  let below = mix(mix(vec3f(.115, .112, .105), vec3f(.60, .592, .565), paint), vec3f(.185, .182, .174), white * paint); let hair = T.a * smoothstep(.08, .45, w) * paint; m.base = mix(m.base, below, max(gone, hair * .30)); m.coat *= 1 - gone; m.rough = mix(m.rough, .58, gone);
  if (!plastic) { m.base = mix(m.base, vec3f(.56, .555, .545), bare * paint); m.metal = mix(m.metal, .85, bare * paint); m.rough = mix(m.rough, .40, bare * paint); }
  // the clear coat is dull where it was rubbed, a grey film of dirt stays in soft patches
  let film = smoothstep(.10, .60, w) * smoothstep(-.35, .55, noise(q * vec3f(5.2, 3.6, 5.8) + 7.7) + .45 * noise(q * vec3f(17, 11, 19))); m.coat *= 1 - .45 * film; m.rough = min(m.rough + .14 * film, 1); m.base = mix(m.base, vec3f(.135, .128, .115), .34 * film * (1 - .6 * gone)); return m;
}
fn hurt_opaque_(i: HurtOut, front: bool) -> vec4f {
  let c = as_car(i); var m = worn(i, c); if (!front) { m.n = -m.g; m.g = -m.g; m.r = -m.r; m.coat = 0; m.metal *= .3; m.rough = .7; m.cavity *= .45; m.base = mix(m.base, vec3f(.10, .095, .085), .6 + .3 * noise(i.rest.xyz * 9.0)); }      // the back of a sheet: primer and road dirt
  return vec4f(car_shade(c, m), hurt_tag(i));
}
/** Lamps: a broken one has a hole in its glass through which one sees the bulb (lamp_inside.wgsl). Everything that reads pictures stands outside of the branches. */
fn hurt_lamp_(i: HurtOut) -> vec4f {
  let c = as_car(i); let N = nodes[i.id & 255u]; let n0 = normalize(i.still.xyz); var m = material(c); m.r = turn(N, n0); m.cavity *= i.open; let group = (i.id >> 8u) & 255u; let broken = ((i.id >> 23u) & 1u) == 1u; let glow = textureSample(tEmit, linearClamp, i.uv).rgb * max(U.emit, 1); let v = normalize(C.cam - i.p); let lens = beside_lens(i.p, v); let L = lobe_light(i.uv, m.r, m.r, v, .6, max(dot(m.r, v), .02));
  let p = i.rest.xyz; let d = N.m0.xyz * -v.x + N.m1.xyz * -v.y + N.m2.xyz * -v.z; let r = lamp_room(group, p); let clear = r.bowl > 0; let pixel = 2000.0 * V.tanX * length(i.rel) / V.size.x; let h = H.parts[part_id(i)]; var front: LampPiece; var back: LampPiece;
  if (broken) {
    // seen at an angle the glass shows its thickness: where its front is gone, but not yet its back
    let seed = floor(h.seed * 90.0); let q = lamp_plane(group, p, r); let b = lamp_plane(group, p + (d / max(-dot(d, n0), .16) + n0) * select(.0026, .0036, clear), r); let round = r.bowl > 1.5; front = lamp_piece(q.xy, q.zw, round, !clear, seed, h.force); back = lamp_piece(b.xy, b.zw, round, !clear, seed, h.force);
    m.n = normalize(m.n + turn(N, (lamp_hash(front.id, seed + 7).xyz - .5) * select(.05, .13, clear)));
  }
  let whole = car_shade(c, m); if (!broken) { return vec4f(whole + select(glow, lens, group == 1u || group == 2u) * select(0.0, H.lamps[(group - 1u) & 3u], group > 0u && group < 5u && ((i.id >> 22u) & 1u) == 0u), hurt_tag(i)); }
  // light that falls on the opening: without the ribs of the lens, which is no longer there
  let n = turn(N, normalize(vec3f(select(0.0, n0.x, group == 5u && p.y > 0), r.out, 0))); let tint = lamp_tint(group); let light = plain_light(n, n, v, .6, max(dot(n, v), .02), 1).diffuse * mix(.80, sat(L.open * 1.35), .5) * i.open; if (select(abs(n0.z) > .8 || (p.y < 0 && n0.y > -.3), n0.y < .3, clear)) { return vec4f(light * mix(tint, vec3f(1), .5) * select(.30, .10, clear), hurt_tag(i)); }                    // the narrow side of a lens
  let inside = lamp_inside(group, p, d, N, light, sat(L.open * 1.15 + .05), tint); let rough = .5 + .5 * noise(p * 520.0); let pale = select(tint * .62 + .17, vec3f(.66, .77, .72), clear);
  // the broken face of the glass, then what is left of it with its cracks; plastic turns pale before it breaks
  var o = mix(inside, pale * light * (.45 + .85 * rough), sat(back.solid / pixel + .4)); let thin = min(1.0, .55 / pixel); let line = clamp((.27 + .5 * pixel - front.crack) / pixel, 0, 1) * thin; let near = exp(-max(front.solid, 0) / select(2.4, .7, clear)) * select(.55, .45, clear);
  let glass = select(whole + inside * tint * .30, whole * .80 + inside * .42, clear); let shard = mix(mix(glass, pale * light * 1.1, near), light * select(tint * .45 + .30, vec3f(.92, 1.0, .96), clear), line * (.55 + .45 * lamp_hash(front.id, 5.5).x)); o = mix(o, shard, sat(front.solid / pixel + .4)); return vec4f(o, hurt_tag(i));
}
/** A mirror cracks from one point to the rim, with a few arcs between the rays, and every piece leans another way. q = place on it from its middle, mm. xy = lean, -1 .. 1; z = distance to the next crack, mm. */
fn mirror_crack(q: vec2f, seed: f32) -> vec3f {
  let d = q - vec2f(60 * (fract(seed * 7.3) - .5), 34 * (fract(seed * 3.1) - .5)); let l = length(d); let a = (atan2(d.y, d.x) / 6.28318 + .5) * 11.0; let i = floor(a); let ray = vec3f(i - 1 + .7 * mirror_any(i - 1, seed), i + .7 * mirror_any(i, seed), i + 1 + .7 * mirror_any(i + 1, seed));
  let late = a < ray.y; let from_ray = select(ray.y, ray.x, late); let to_ray = select(ray.z, ray.y, late); let id = select(i, i - 1, late); let r1 = 9 + 16 * mirror_any(id + 40, seed); let r2 = r1 + 14 + 40 * mirror_any(id + 80, seed); let ring = select(0.0, 1.0, l > r1) + select(0.0, 1.0, l > r2);
  return vec3f(vec2f(mirror_any(id + 120 + 20 * ring, seed), mirror_any(id + 200 + 20 * ring, seed)) * 2 - 1, min(min(a - from_ray, to_ray - a) * .571 * l, min(abs(l - r1), abs(l - r2))));
}
/** A number of its own for the ray i, the same for the first and the last one. */
fn mirror_any(i: f32, seed: f32) -> f32 { let k = i - 11 * floor(i / 11) + 11 * floor(i / 20); return fract(sin(k * 12.9898 + seed * 78.233) * 43758.547); }
fn hurt_mirror_(i: HurtOut) -> vec4f { let v = normalize(C.cam - i.p); let h = H.parts[part_id(i)]; var n = normalize(i.normal); let step = 700.0 * (length(dpdx(i.rest.xyz)) + length(dpdy(i.rest.xyz))); var line = 1.0; if (h.loose >= 0) { let s = mirror_crack(vec2f(abs(i.rest.x) - .86, i.rest.z - .975) * 1000.0, h.seed); n = normalize(n + vec3f(s.x, 0, s.y) * .11); line = mix(.45, 1.0, sat((s.z - .25) / max(step, .4))); } return vec4f(outside_mirror(reflect(-v, n), .03) * .75 * line, hurt_tag(i)); }
/** Panes: cracks.wgsl and panes.wgsl. A blow that knocks a pane out breaks it at the same moment. */
fn pane_now(i: HurtOut) -> PaneNow { let k = part_id(i); let h = H.parts[k]; return PaneNow(h.at, select(-1.0, max(h.loose, h.gone), k >= FIRST_PANE), select(-1.0, h.gone, k >= FIRST_PANE), h.seed, vec2f(0)); }
fn hurt_glass_(i: HurtOut) -> vec4f { return pane_light(as_car(i), i.rest.xyz, turn(nodes[i.id & 255u], normalize(i.still.xyz)), pane_now(i)); }
@fragment fn hurt_opaque(i: HurtOut, @builtin(front_facing) f: bool) -> @location(0) vec4f { return hurt_opaque_(i, f); }
@fragment fn hurt_opaque_two(i: HurtOut, @builtin(front_facing) f: bool) -> Two { return Two(hurt_opaque_(i, f), moved(as_car(i))); }
@fragment fn hurt_lamp(i: HurtOut) -> @location(0) vec4f { return hurt_lamp_(i); }
@fragment fn hurt_lamp_two(i: HurtOut) -> Two { return Two(hurt_lamp_(i), moved(as_car(i))); }
@fragment fn hurt_mirror(i: HurtOut) -> @location(0) vec4f { return hurt_mirror_(i); }
@fragment fn hurt_mirror_two(i: HurtOut) -> Two { return Two(hurt_mirror_(i), moved(as_car(i))); }
@fragment fn hurt_glass(i: HurtOut) -> @location(0) vec4f { return hurt_glass_(i); }
@fragment fn hurt_print(i: HurtOut) -> @location(0) vec4f { if (!pane_moves(as_car(i), i.rest.xyz, pane_now(i), textureSample(tOrm, linearClamp, i.uv).r)) { discard; } return vec4f(0, 0, 0, .5); }
