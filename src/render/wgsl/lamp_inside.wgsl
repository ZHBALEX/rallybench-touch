// A broken lamp: the blow has knocked one hole into the glass, cracks run from it to the frame, and through the hole one sees the bowl or the box with its bulb. None of this is made of triangles: the lens shows what the eye would see through it.
// Lamp space: metres from the middle of the lens, x and z as in the car, y outwards.

struct LampRoom { mid: vec3f, half: vec2f /* of the room behind this piece of the lens */, deep: f32, out: f32 /* 1 = looks forward */, bowl: f32 /* 1 = flat at top and bottom, 2 = round, 0 = a box */ }
fn lamp_room(group: u32, p: vec3f) -> LampRoom {
  let s = sign(p.x); if (group == 1u) { return LampRoom(vec3f(s * .556, 1.922, .6065), vec2f(.099, .0545), .080, 1, 1); } if (group == 2u) { return LampRoom(vec3f(s * select(.098, .292, abs(p.x) > .195), 2.010, .6395), vec2f(.076), .072, 1, 2); }
  if (p.z < .4) { return LampRoom(vec3f(-.420, -1.826, .276), vec2f(.057, .020), .035, -1, 0); } if (p.y > 0) { return LampRoom(vec3f(s * .7125, 1.895, .6055), vec2f(.0455, .0565), .092, 1, 0); }
  if (group == 5u) { return LampRoom(vec3f(s * .724, -1.700, .707), vec2f(.045, .077), .055, -1, 0); } if (group == 3u) { return LampRoom(vec3f(s * .531, -1.744, .738), vec2f(.040, .046), .055, -1, 0); }
  if (group == 6u) { return LampRoom(vec3f(s * .5345, -1.744, .660), vec2f(.0395, .030), .055, -1, 0); } return LampRoom(vec3f(s * .6265, -1.726, .707), vec2f(.0595, .077), .055, -1, 0);
}
/** Place on the lens and half its size, mm; lenses that go round a corner are rolled out, the four pieces of a tail lamp share one frame. */
fn lamp_plane(group: u32, p: vec3f, r: LampRoom) -> vec4f {
  let x = abs(p.x); if (r.bowl > 0 || p.z < .4) { return vec4f(p.x - r.mid.x, p.z - r.mid.z, r.half) * 1000; } if (p.y > 0) { return vec4f(x - .667 + 1.897 - p.y - .0935, p.z - .6055, .0935, .0565) * 1000; } return vec4f(x - .630, p.z - .707, .139, .077) * 1000;
}
fn lamp_hash(a: f32, b: f32) -> vec4f { var q = fract(vec4f(a, b, a + 7.3, b + 3.1) * vec4f(.1031, .1030, .0973, .1099) + .137); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw) * q.zywx); }
fn lamp_tint(group: u32) -> vec3f { return select(select(vec3f(.80, .84, .82), vec3f(.60, .02, .02), group == 3u || group == 4u), vec3f(.86, .17, .015), group == 5u); }
/** What is left of the glass. Rays run from the place of the blow to the frame; between two of them the glass has broken off along a line, the next piece further in or further out. */
struct LampPiece { /** mm inside of the glass, < 0 = hole */ solid: f32, /** mm to the next crack */ crack: f32, /** which piece */ id: f32 }
fn lamp_ray(k: f32, count: f32, seed: f32) -> f32 { return k + .22 + .56 * lamp_hash(k - count * floor(k / count), seed).x; }
fn lamp_reach(c: vec2f, e: vec2f, h: vec2f, round: bool) -> f32 { if (round) { let b = dot(c, e); return -b + sqrt(max(b * b + h.x * h.x - dot(c, c), 0)); } let t = (h - c * sign(e)) / max(abs(e), vec2f(1e-3)); return min(t.x, t.y); }
/** Share of the way to the frame up to which the glass is gone at a ray, side = the piece behind or in front of it. */
fn lamp_share(k: f32, count: f32, seed: f32, side: f32, force: f32) -> f32 { let o = lamp_hash(k - count * floor(k / count) + 57, seed); let s = mix(.30 + .22 * force, .66 + .52 * force, o.x) + (o.y - .5) * .34 * side; return select(clamp(s, .18, .92), 1.1, s > .92); }
/** q0 = place on the lens, h = half its size, mm. tough = plastic: breaks in curves and with fewer cracks. */
fn lamp_piece(q0: vec2f, h: vec2f, round: bool, tough: bool, seed: f32, force: f32) -> LampPiece {
  let a = lamp_hash(seed, 3.1); let z = vec3f(q0, seed * 3.7); let w = select(vec2f(1.7, .45), vec2f(6.5, 1.7), tough); let q = q0 + vec2f(noise(z * .045), noise(z * .045 + 71.3)) * w.x + vec2f(noise(z * .21), noise(z * .21 + 33.7)) * w.y;
  let c = (a.xy - .5) * vec2f(.80, .56) * h; let x = q - c; let far = length(x); let count = select(9.0, 7.0, tough) + floor(a.z * 4); let u = (atan2(x.y, x.x) * .15915494 + .5) * count; var k = floor(u); if (u < lamp_ray(k, count, seed)) { k -= 1; }
  let u0 = (lamp_ray(k, count, seed) / count - .5) * 6.2831853; let u1 = (lamp_ray(k + 1, count, seed) / count - .5) * 6.2831853; let e0 = vec2f(cos(u0), sin(u0)); let e1 = vec2f(cos(u1), sin(u1)); let f0 = lamp_reach(c, e0, h, round); let f1 = lamp_reach(c, e1, h, round);
  let r0 = f0 * lamp_share(k, count, seed, 1, force); let r1 = f1 * lamp_share(k + 1, count, seed, -1, force); let b0 = f0 * lamp_share(k, count, seed, -1, force); let b1 = f1 * lamp_share(k + 1, count, seed, 1, force);
  let t = normalize(e1 * r1 - e0 * r0); let n = vec2f(t.y, -t.x); let s0 = abs(x.x * e0.y - x.y * e0.x); let s1 = abs(x.x * e1.y - x.y * e1.x); var o: LampPiece; o.solid = dot(x - e0 * r0, n); if (far < b0) { o.solid = min(o.solid, s0); } if (far < b1) { o.solid = min(o.solid, s1); }
  // cracks: on along the rays, and here and there across from ray to ray
  let g = lamp_hash(k - count * floor(k / count) + 91, seed); let g1 = lamp_hash(k + 1 - count * floor((k + 1) / count) + 91, seed); let some = select(.22, .55, tough); o.crack = min(select(99.0, s0, far >= b0 && g.x > some), select(99.0, s1, far >= b1 && g1.x > some));
  let y0 = e0 * mix(r0, f0, .25 + .55 * g.y); let y1 = e1 * mix(r1, f1, .25 + .55 * g.z); let l = normalize(y1 - y0); let across = dot(x - y0, vec2f(l.y, -l.x)); if (g.w > some + .15) { o.crack = min(o.crack, abs(across)); } o.id = k * 2 + select(0.0, 1.0, across > 0);
  // a narrow broken strip stays in the frame
  let rim = select(min(h.x - abs(q0.x), h.y - abs(q0.y)), h.x - length(q0), round); let strip = 1.2 + 4.2 * noise(z * .085 + 11.0) + 1.6 * noise(z * .31 + 5.0) - rim; if (strip > o.solid) { o.solid = strip; o.id = 77; } return o;
}
/** What the eye sees through the hole at p (car at rest) in the direction d0. light = what falls on the lens, seen = how much of the world the lens sees, tint = its colour. N turns back into the car as it is. */
fn lamp_inside(group: u32, p: vec3f, d0: vec3f, N: Node, light: vec3f, seen: f32, tint: vec3f) -> vec3f {
  let r = lamp_room(group, p); let D = r.deep; let H = vec3f(r.half.x, 0, r.half.y); let flip = vec3f(1, r.out, 1); let lo = vec3f(-H.x, -D, -H.z); let hi = vec3f(H.x, .004, H.z); let o = clamp((p - r.mid) * flip, lo + .0005, hi - .0005); var d = d0 * flip; if (abs(d.x) < 1e-4) { d.x = 1e-4; } if (abs(d.z) < 1e-4) { d.z = 1e-4; } if (abs(d.y) < 1e-4) { d.y = -1e-4; }
  let walls = (select(lo, hi, d > vec3f(0)) - o) / d; var t = min(min(walls.x, walls.y), walls.z); var n = select(select(vec3f(0, 0, -sign(d.z)), vec3f(0, 1, 0), walls.y <= t), vec3f(-sign(d.x), 0, 0), walls.x <= t); var dish = false; let silver = r.bowl > 0;
  if (silver) {
    let f = select(vec2f(1.10, 1.45), vec2f(1.03), r.bowl > 1.5); let e = 1 / (r.half * r.half * f * f); let A = D * (d.x * d.x * e.x + d.z * d.z * e.y); let B = 2 * D * (o.x * d.x * e.x + o.z * d.z * e.y) - d.y; let K = D * (o.x * o.x * e.x + o.z * o.z * e.y) - D - o.y; let root = B * B - 4 * A * K; let b = -2 * K / (B + sqrt(max(root, 0)));
    if (K < 0 && root > 0 && b > 0 && (b < t || r.bowl > 1.5)) { t = b; let h = o + d * t; n = normalize(vec3f(-2 * D * h.x * e.x, 1, -2 * D * h.z * e.y)); dish = true; }
  }
  let h = o + d * t; let deep = sat(-h.y / D); let s = length(h.xz); let grime = .5 + .5 * noise((h + r.mid) * 70.0); let g = vec3f(H.x - abs(h.x), h.y + D, H.z - abs(h.z)); let near = max(min(min(select(g.x, 1.0, abs(n.x) > .9), select(g.y, 1.0, abs(n.y) > .9)), select(g.z, 1.0, abs(n.z) > .9)), 0);
  // light comes in through the opening, more from above than from the road
  let falls = light * (.98 - .34 * deep) * (.84 + .30 * n.z + .16 * n.y) * (1 - .40 * exp(-near / .008) * select(1.0, 0.0, dish)); let dirt = mix(vec3f(1), vec3f(.62, .56, .47), sat(.18 + .5 * (grime - .5) + .35 * sat(-h.z / H.z) * sat(n.z + .6 * n.y)));
  var see: vec3f; let k = reflect(d, n);
  if (silver) {
    // silvered: the ray finds its way out at once, or after more turns and darker
    let u = h.xz + k.xz * (-h.y / max(k.y, .08)); let miss = max(abs(u.x) / H.x, abs(u.y) / H.z); let free = (1 - smoothstep(.8, 2.0, miss)) * smoothstep(-.1, .25, k.y);
    let glint = outside_mirror(turn(N, normalize(vec3f(k.x, max(k.y, .05), k.z)) * flip), .16 + .12 * grime) * free + outside_mirror(turn(N, normalize(vec3f(-k.x, 1.0, -.6 * k.z)) * flip), .5) * .55 * (1 - free); see = (glint * seen * .60 + falls * .27) * dirt;
    if (dish && s < .0195) { see = falls * select(vec3f(.05), vec3f(.36, .355, .34) * (.75 + .25 * cos(atan2(h.z, h.x) * 3)), s > .0128); }         // socket
  } else {
    let own = mix(vec3f(1), tint / max(tint.r, tint.g), .07); see = falls * vec3f(.74, .735, .71) * dirt * own + outside_mirror(turn(N, k * flip), .45) * seen * .05; if (n.y > .5 && s < .0125) { see = falls * select(vec3f(.07), vec3f(.44, .43, .40), s > .0092); }
    if (min(H.x - abs(o.x), H.z - abs(o.z)) < .0011) { return light * .56 * own; }                      // front edge of the wall between two rooms
  }
  // the bulb stands on the axis
  let R = select(.0092, .0083, silver); let end = select(-.40, -.36, silver) * D; let m = vec3f(o.x, o.y - end, o.z); let q = dot(m, d); let w = q * q - dot(m, m) + R * R; var hit = select(1e9, -q - sqrt(max(w, 0)), w > 0); let foot = select(end - .010, -D, silver); let tube = select(.0072, R, silver);
  let A = dot(d.xz, d.xz); let B = dot(o.xz, d.xz); let Q = B * B - A * (dot(o.xz, o.xz) - tube * tube); var neck = false; if (Q > 0 && A > 1e-5) { let x = (-B - sqrt(Q)) / A; let y = o.y + d.y * x; if (x > 0 && x < hit && y < select(foot, end, silver)) { hit = x; neck = true; } }
  if (hit > 0 && hit < t) {
    let b = o + d * hit; let e = normalize(select(vec3f(b.x, b.y - end, b.z), vec3f(b.x, 0, b.z), neck)); let edge = 1 - sat(dot(-d, e)); let world = outside_mirror(turn(N, reflect(d, e) * flip), .08) * seen; let lit = light * (.62 + .38 * e.z);
    if (neck && !silver) { return lit * vec3f(.42, .41, .38) + world * .15; } if (silver && b.y > end - .009) { return lit * vec3f(.16, .155, .15) + world * (.10 + .3 * edge * edge); }                   // brass foot; blackened tip
    let glass = select(vec3f(.90, .92, .90), vec3f(1.0, .50, .10), group == 5u); return see * glass * (1 - .62 * edge * edge) + lit * glass * .10 + world * (.05 + .75 * edge * edge * edge);
  }
  return see;
}
