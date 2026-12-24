// Bends the metal: every vertex of a set is pushed by the dents of the damage model. Runs only when the dents change. `press`, `reach` = damage/field.ts, change both. Needs noise3 in front of it.
struct Job { lo: vec4f, size: vec4f, count: u32, dents: u32, folds: f32, free: f32, /** per dent: bit = part that was already off the car */ after: array<vec4u, 16> }
struct Dent { at: vec4f, n: vec4f, u: vec4f, s: vec4f }                       // place, depth now | way of the push, radius of the obstacle | its axis, its upper end (< 0 = the ground) | way along the body, share of the paint that is gone
@group(0) @binding(0) var<uniform> J: Job;
@group(0) @binding(1) var<storage, read> dents: array<Dent>;
@group(0) @binding(2) var<storage, read> rest: array<u32>;                    // vertices as in the pack, 5 words each
@group(0) @binding(3) var<storage, read> room: array<u32>;                    // how far a vertex may go, steps of 2 mm, 4 in a word
@group(0) @binding(4) var<storage, read_write> bent: array<u32>;              // skin, 6 words: place, normal without the creases, (crumpled, scratched, open to the light, squeezed), way of the push; cabin: a vertex as in the pack

fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn unoct(e: vec2f) -> vec3f { var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0); n.y += select(t, -t, n.y >= 0); return normalize(n); }
fn oct(v: vec3f) -> vec2f { let n = v / (abs(v.x) + abs(v.y) + abs(v.z)); return select((1 - abs(n.yx)) * select(vec2f(-1), vec2f(1), n.xy >= vec2f(0)), n.xy, n.z >= 0); }

fn reach(p: vec3f, n: vec3f) -> f32 { let wheel = smoothstep(.42, .62, abs(p.x)) * (1 - smoothstep(.64, .84, p.z)); return select(.75 - .45 * wheel, 1.15 - .69 * wheel, n.y < 0) * n.y * n.y + .42 * n.x * n.x + .5 * n.z * n.z; }
/** The cabin gives way as if it stood this much nearer to the obstacle, so that it stays behind the bodywork. */
var<private> nearer: f32 = 0;
struct Press { m: f32, /** how much the metal is squeezed */ squeeze: f32, /** the obstacle itself has been here */ hit: f32 }
fn press(D: Dent, q: vec3f) -> Press {
  let n = D.n.xyz; let depth = D.at.w; let r = D.n.w; let l = normalize(cross(D.u.xyz, n)); var w = q - D.at.xyz; let ss = dot(D.s.xyz, D.s.xyz); if (ss > 1e-6) { w -= D.s.xyz * clamp(dot(w, D.s.xyz) / ss, 0, 1); }
  let a = dot(w, n) - nearer; var b = abs(dot(w, l)); let h = dot(w, D.u.xyz); let round = D.u.w < 0; if (round) { b = length(vec2f(b, h)); }
  let W = .30 + .95 * depth + .35 * min(r, .6); let f = 1 - min(b / W, 1); let wrap = depth * f * sqrt(sqrt(f)); let cyl = select(0.0, depth - r + sqrt(max(r * r - b * b, 0)), b < r); var T = max(wrap, cyl); let top = select(1 - smoothstep(0, .10 + .5 * depth, h - D.u.w), 1.0, round); T *= top; if (T <= 0) { return Press(0, 0, 0); }
  let hit = top * smoothstep(-.03, .012, max(cyl, select(0.0, T, round)) - a); if (a <= 0) { return Press(T - .85 * a * min(1, T / .03), T / .3, hit); }
  let S = reach(q, n); let k = 1 - a / S; if (k <= 0) { return Press(0, 0, 0); } return Press(T * pow(k, 1.15), T / S * smoothstep(0, .25, k), hit);
}

var<private> near: array<u32, 2>; var<private> many: u32;                     // the dents that can reach this vertex
struct Field { d: vec3f, squeeze: f32, way: vec3f, hit: f32 }
fn field(q: vec3f) -> Field {
  var o: Field; o.d = vec3f(0); o.squeeze = 0; o.way = vec3f(0); o.hit = 0;
  for (var g = 0u; g < 2u; g++) { var bits = near[g]; loop { if (bits == 0u) { break; } let i = firstTrailingBit(bits); bits &= bits - 1u; let D = dents[g * 32u + i]; let p = press(D, q); let c = max(dot(o.d, D.n.xyz), 0); if (p.m > c) { o.d += D.n.xyz * (p.m - c); } if (p.squeeze > o.squeeze) { o.squeeze = p.squeeze; } o.way += D.n.xyz * p.squeeze; o.hit = max(o.hit, p.hit * D.s.w); } }
  return o;
}
fn part_of(v: u32) -> u32 { return rest[v * 5u + 3u] >> 24u; }
/** The bonnet cannot get shorter: it rises like a tent between its hinge and the pushed nose. */
fn tent(q: vec3f) -> f32 { let d = max(-field(vec3f(q.x * .92, 1.9, .66)).d.y, 0); let y = q.y + .05 * noise(vec3f(q.x * 5, 1.3, 2.1)); return .155 * (1 - exp(-d / .13)) * sat(min((y - .80) / .5, (1.93 - y) / .62)) * (1 - .35 * smoothstep(.45, .66, abs(q.x))); }

/** Where a point goes, without the creases. */
fn moved(q: vec3f, give: f32, bonnet: bool) -> vec3f { var d = field(q).d; let l = length(d); if (l > 1e-5) { let k = l / max(give, 1e-4); let k2 = k * k; d *= pow(1 + k2 * k2, -.25); } if (bonnet) { d.z += tent(q); } return q + d; }
fn squeezed(f: Field, give: f32) -> f32 { return (1 - exp(-3.4 * f.squeeze)) * sat(give / .04); }

@compute @workgroup_size(64) fn skin(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= J.count) { return; } let a = rest[v * 5u]; let b = rest[v * 5u + 1u]; let q = J.lo.xyz + J.size.xyz * vec3f(f32(a & 0xffffu), f32(a >> 16u), f32(b & 0xffffu)) / 65535.0; let word = rest[v * 5u + 2u]; let give = f32((room[v >> 2u] >> ((v & 3u) * 8u)) & 255u) * .002; let bonnet = part_of(v) == 2u; let o = v * 6u;
  reachable(q, bonnet, part_of(v)); var at = q; var normal = word; var how = 0xff0000u; var push = 0u;
  if (many > 0u && give > 0) {
    let n = unoct(unpack2x16snorm(word)); let t = normalize(select(cross(n, vec3f(1, 0, 0)), cross(n, vec3f(0, 0, 1)), abs(n.z) < .8)); let s = cross(n, t); let e = .016;
    at = moved(q, give, bonnet); let x1 = moved(q + t * e, give, bonnet); let x0 = moved(q - t * e, give, bonnet); let y1 = moved(q + s * e, give, bonnet); let y0 = moved(q - s * e, give, bonnet); let N = cross(x1 - x0, y1 - y0); let l = length(N); let m = select(n, N / l, l > 1e-9);
    let f = field(q); let hollow = dot((x1 + x0 + y1 + y0) * .25 - at, m) / e; let facing = sat(.25 + dot(f.way, -n) / max(length(f.way), 1e-4)); normal = pack2x16snorm(oct(m)); let way = f.way / max(length(f.way), 1e-5); let s6 = squeezed(f, give); push = pack4x8snorm(vec4f(way, 0));
    how = pack4x8unorm(vec4f(sat(f.squeeze * 1.9 + length(at - q) * 1.2), sat(f.hit * facing * 1.15), sat(1 - 2.6 * max(hollow, 0) - .25 * sat(length(at - q) / .25)), s6)); if (s6 > .01) { at += outward(q) * creases(q, way, s6).h * J.folds; }
  }
  bent[o] = bitcast<u32>(at.x); bent[o + 1u] = bitcast<u32>(at.y); bent[o + 2u] = bitcast<u32>(at.z); bent[o + 3u] = normal; bent[o + 4u] = how; bent[o + 5u] = push;
}
/** What stands behind the bodywork: keeps 5 cm behind it. The set `under` has a byte of its own in the tangent: 6 bits of room in steps of 8 mm and its way to bend, 1 = like the skin beside it, 2 = the same without creases, 3 = like the bonnet. */
@compute @workgroup_size(64) fn cabin(@builtin(global_invocation_id) id: vec3u) {
  let v = id.x; if (v >= J.count) { return; } let o = v * 5u; for (var k = 0u; k < 5u; k++) { bent[o + k] = rest[o + k]; } let own = part_of(v); let way = own >> 6u; let bonnet = way == 3u; let give = select(f32((room[v >> 2u] >> ((v & 3u) * 8u)) & 255u) * .002, f32(own & 63u) * .008, own > 0u); if (give <= 0) { return; }
  let a = rest[o]; let b = rest[o + 1u]; let q = J.lo.xyz + J.size.xyz * vec3f(f32(a & 0xffffu), f32(a >> 16u), f32(b & 0xffffu)) / 65535.0; reachable(q, bonnet, select(0u, 2u, bonnet)); if (many == 0u) { return; } nearer = select(0.0, .05, way == 0u);
  let n = unoct(unpack2x16snorm(rest[o + 2u])); let t = normalize(select(cross(n, vec3f(1, 0, 0)), cross(n, vec3f(0, 0, 1)), abs(n.z) < .8)); let s = cross(n, t); let e = .016; var at = moved(q, give, bonnet); if (dot(at - q, at - q) < 1e-8) { return; }
  let N = cross(moved(q + t * e, give, bonnet) - at, moved(q + s * e, give, bonnet) - at); let l = length(N); let f = field(q); let s6 = squeezed(f, give); var lift = 0.0; if (way == 0u) { lift = -min(creased(s6) * J.folds, give * .5); } else if (way != 2u) { lift = creases(q, f.way / max(length(f.way), 1e-5), s6).h * J.folds - select(0.0, .012, bonnet) * s6; } at += outward(q) * lift; let p = vec3u(round(clamp((at - J.lo.xyz) / J.size.xyz, vec3f(0), vec3f(1)) * 65535)); bent[o] = p.x | (p.y << 16u); bent[o + 1u] = p.z | (b & 0xffff0000u); if (l > 1e-9) { bent[o + 2u] = pack2x16snorm(oct(N / l)); }
}
fn reachable(q: vec3f, bonnet: bool, part: u32) {
  many = 0; near[0] = 0; near[1] = 0; for (var i = 0u; i < J.dents; i++) {
    if (part > 0u && part < 32u && ((J.after[i >> 2u][i & 3u] >> part) & 1u) == 1u) { continue; } let D = dents[i]; let ss = dot(D.s.xyz, D.s.xyz); var w = q - D.at.xyz; if (ss > 1e-6) { w -= D.s.xyz * clamp(dot(w, D.s.xyz) / ss, 0, 1); } let a = dot(w, D.n.xyz); let c = w - D.n.xyz * a; let b = select(abs(dot(w, normalize(cross(D.u.xyz, D.n.xyz)))), length(c), D.u.w < 0);
    if ((b < .34 + .95 * D.at.w + .35 * min(D.n.w, .6) && a < 1.2) || (bonnet && D.n.y < -.3)) { near[i >> 5u] |= 1u << (i & 31u); many++; }
  }
}
