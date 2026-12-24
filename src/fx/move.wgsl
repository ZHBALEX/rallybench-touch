// Part 3, once per picture: where is everything now and one exposure earlier, which light does it get, is it in the picture. Result: two short lists for the drawing.
struct Streak { a: vec4f, b: vec4f, c: vec4f }                             // a: end now (clip x, y / w), distance, half width in pixels; b: the other end, distance, opacity; c: colour, softness of the edge in pixels
struct Blob { a: vec4f, b: vec4f, c: vec4f }                               // a: middle (clip), logarithm of the distance, its spread; b: long half axis (clip), short one in pixels, chance (+ 1: hardly torn); c: colour, optical depth in the middle
@group(1) @binding(2) var<storage, read_write> drops: array<Drop>;
@group(1) @binding(3) var<storage, read_write> puffs: array<Puff>;
@group(1) @binding(4) var<storage, read_write> streaks: array<Streak>;
@group(1) @binding(5) var<storage, read_write> blobs: array<Blob>;
@group(1) @binding(6) var<storage, read_write> args: array<atomic<u32>>;    // two indirect draws: 4 corners, number, 0, 0

/** A drop of the simulation stands for a string of real ones that fly close together and move apart: up to 14 of them are drawn. */
@compute @workgroup_size(64) fn move_drops(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= X.births.w) { return; } let slot = (X.births.z + id.x) & (DROPS - 1u); let d = drops[slot]; let a = X.now - d.t0; if (a < 0 || a >= d.life) { return; }
  let s = fly(d.p, d.d, d.s0, d.air, d.k, a); let rel = s.p - V.cam; let q = seen(rel, s.v); if (!q.ok) { return; }
  let far = log(1 + d.k * d.s0 * a) / d.k; let loose = .008 + far * .07; let hs = X.size.xy * .5; let per = vec2f(1 / V.tanX, 1 / V.tanY) / q.now.z; let reach = per * loose * 2.5;
  let lo = min(q.now.xy, q.old.xy) - reach; let hi = max(q.now.xy, q.old.xy) + reach; if (any(lo > vec2f(1.02)) || any(hi < vec2f(-1.02))) { return; }
  let px = hs.x * per.x; let way = length((q.now.xy - q.old.xy) * hs); let all = d.w * px * px; let near = smoothstep(.2, .8, q.now.z); if (all * near < .02) { return; }
  if (d.kind >= 6u) {
    // mud, stones, leaves: opaque, tumbling
    dice = hash_u(slot * 7u + 3u); let off = s.p - F.carPos; let sd = F.carSD + vec2f(dot(off.xy, X.along), dot(off.xy, vec2f(X.along.y, -X.along.x))); let amb = ambient_fetch(sd, max(s.p.z - d.p.z, .1)); var tint = vec3f(.055, .042, .030); var long = d.r * (.2 + 1.2 * roll()); var half = d.r; let turn = a * (12 + 30 * roll()) + 6.28 * roll(); let which = roll();
    if (d.kind == 8u) { tint = mix(vec3f(.40, .25, .05), vec3f(.24, .095, .03), roll()); if (which > .8) { tint = vec3f(.15, .15, .04); } long = d.r * 1.1; half *= .12 + .42 * abs(sin(turn * .7)); }
    let axis = normalize(vec3f(gauss(), gauss(), gauss())); let e = vec2f(dot(axis, V.right), dot(axis, V.up)) * cos(turn) + vec2f(dot(axis, V.up), -dot(axis, V.right)) * sin(turn); let o = e * long * per; let hw = max(half * px, .5); let way = length((q.now.xy + o - q.old.xy + o) * hs); let still = length(o * hs) * 2; let need = sat(half * px / hw) * min((still + 2 * hw) / (way + 2 * hw), 1.0);
    if (need < .01) { return; } let n = atomicAdd(&args[1], 1u); if (n >= STREAKS) { return; } let blur = X.lens.x * px * abs(1 - q.now.z * X.lens.y); let light = ambient_mean(amb) * .6 + ambient_eval(amb, vec3f(0, 0, 1)) * .4 + F.sunColor * (F.sun * sun_visible_vertex(rel) * .25);
    streaks[n] = Streak(vec4f(q.now.xy + o, q.now.z, hw + blur * .5), vec4f(q.old.xy - o, q.old.z, need * near * hw / (hw + blur)), vec4f(in_fog(light * tint, s.p), max(min(blur, 12.0), .5))); return;
  }
  // when a blow has stopped the car, the spray behind it goes on and lands on the tail: half of it is gone at once
  let ahead = smoothstep(2.0, 6.0, dot(s.v.xy - X.carVel.xy, X.along)); if (hash1(slot * 17u + 9u) < .6 * ahead) { return; }
  let n = u32(clamp(all * 1.1 * X.flame.w, 1, 10)); let blur = X.lens.x * px * abs(1 - q.now.z * X.lens.y); let first = atomicAdd(&args[1], n); if (first + n > STREAKS) { return; }
  let c = air_light(s.p, rel, s.p.z - d.p.z, .72); let fog = fog_between(V.cam, s.p); let up = normalize(cross(d.d, vec3f(d.d.y, -d.d.x, .3))); let side = cross(d.d, up); dice = hash_u(slot * 13u + 5u);
  for (var k = 0u; k < n; k++) {
    var o = vec2f(0); if (k > 0u) { let r = d.d * (gauss() * far * .10 + .008 * gauss()) + up * (gauss() * far * .042) + side * (gauss() * far * .042); o = vec2f(dot(r, V.right), dot(r, V.up)) * per; }
    let big = exp(.35 * gauss()); var half = max(d.r * big * px, .5); let area = (way + half * 1.6) * half * 2; var need = all / f32(n) * big / area; let grown = clamp(need / .8, 1, 2.2); need = 1 - exp(-need / grown); let shine = roll();
    // a drop that hangs in the picture is a lens and not a streak: one sees through it, and only a few of them flash
    let hangs = max(1 - smoothstep(2.0, 12.0, way / half), ahead); need *= 1 - .6 * hangs;
    // out of focus: wider, softer, thinner
    half *= grown; let soft = min(blur, 24.0); need *= half / (half + soft); streaks[first + k] = Streak(vec4f(q.now.xy + o, q.now.z, half + soft * .5), vec4f(q.old.xy + o, q.old.z, need * near), vec4f(mix(c * mix(.5 + 1.2 * shine * shine, .22 + 1.5 * pow(shine, 6.0), hangs), fog.sky + fog.sun, fog.amount), max(soft, .5)));
  }
}

/** Eddies of the air behind the car, four sizes. */
fn stir(at: vec3f, a: f32, ground: f32, born: f32) -> vec3f { var p = at; p += noise3(p / 2.6 + vec3f(0, 0, born * .2)) * (.75 * (1 - exp(-a / .9))) + noise3(p / 1.15 + 7.3) * (.36 * (1 - exp(-a / .5))) + noise3(p / .5 + 3.1) * (.17 * (1 - exp(-a / .31))) + noise3(p / .22 + 1.7) * (.075 * (1 - exp(-a / .22))); p.z = max(p.z, ground + .04); return p; }
/** Place of a parcel of mist a seconds after its birth: rises behind the car, spreads, is dragged along and torn by eddies. */
fn drift(m: Puff, a: f32) -> vec3f {
  if (m.kind > 10u) { let s0 = max(length(m.u.xyz), .05); let k = m.u.w; let c = pow(1 + a / .34, .3333333) - 1; var p = m.p + m.u.xyz * (log(1 + k * s0 * a) / (k * s0)) + vec3f(m.f * (m.v * .24 * c) + F.wind.xy * (a * .5), select(-.75, .30, m.kind >= 13u) * (a - .25 * (1 - exp(-a * 4)))); return stir(p, a, m.p.z, m.t0); }
  let xi = m.v * a; let rt = vec2f(m.f.y, -m.f.x); let b0 = max(xi - mix(2.6, .35, m.rear), 0); let T = .42;
  let rise = 1.95 * (1 - exp(-pow(b0 / 4.2, 1.15))) * (.05 + .95 * pow(m.u.x, 1.7)) + .16 * max(m.u.z, 0) * (1 - exp(-xi / .5));
  let sd = m.side * (1.35 * (1 - exp(-max(xi - mix(2.9, .5, m.rear), 0) / 2.6)) * (m.u.y - .60) + .55 * (1 - exp(-xi / 9)) * m.u.y + .22 * (1 - exp(-a / .08)) * (m.u.z - .20));
  var p = m.p + vec3f(m.f * (m.v * (.16 + .26 * m.u.w) * 3 * T * (pow(1 + a / T, .3333333) - 1)) + rt * sd + F.wind.xy * (a * .6), rise);
  return stir(p, a, m.p.z, m.t0);
}

@compute @workgroup_size(64) fn move_puffs(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= X.puffs.w) { return; } let slot = (X.puffs.z + id.x) & (PUFFS - 1u); let m = puffs[slot]; let a = X.now - m.t0; if (a < 0 || a >= m.life) { return; }
  let p = drift(m, a); var r = .050 + .19 * sqrt(a); if (m.kind == 11u || m.kind == 12u) { r = .055 + .22 * sqrt(a); } else if (m.kind >= 15u) { r = .022 + .16 * sqrt(a); }
  put_blob(p, (p - drift(m, max(a - .012, 0))) / .012, r, m.w * exp(-a / 1.1) * smoothstep(0, .05, a) * (1 - smoothstep(m.life * .75, m.life, a)), vec2f(.5 + r, 2.8 + 2 * r), p.z - m.p.z, select(vec3f(1), vec3f(.10, .095, .09), m.kind == 16u), hash1(slot * 31u + 7u));
}
/** A parcel of mist for the drawing. r = its size, area = what its drops cover together, near = distances between which it fades in before the lens, chance = its own pattern, + 1: hardly torn. */
fn put_blob(p: vec3f, vel: vec3f, r: f32, area: f32, near: vec2f, height: f32, tint: vec3f, chance: f32) { put_long(p, vel, vec3f(0), r, area, near, height, tint, chance); }
/** The same, drawn out in the world: from p - reach to p + reach. */
fn put_long(p: vec3f, vel: vec3f, reach: vec3f, r: f32, area: f32, near: vec2f, height: f32, tint: vec3f, chance: f32) {
  let rel = p - V.cam; let q = seen(rel, vel); if (!q.ok) { return; } let px = X.mist.x * .5 / (V.tanX * q.now.z); let small = max(r * px, .8); let hs = X.mist.xy * .5; let way = (q.now.xy - q.old.xy) * hs; let mid = (q.now.xy + q.old.xy) * .5; var long = sqrt(small * small + dot(way, way) / 12); var thin = small; var e = select(vec2f(1, 0), normalize(way + 1e-9), dot(way, way) > 1e-4);
  let head = V.viewProjStill * vec4f(rel + reach, 1); let tail = V.viewProjStill * vec4f(rel - reach, 1); if (dot(reach, reach) > 1e-6 && min(head.w, tail.w) > .1) {
    // both ways together make an ellipse
    let run = (head.xy / head.w - tail.xy / tail.w) * hs; let xx = small * small + (way.x * way.x + run.x * run.x) / 12; let yy = small * small + (way.y * way.y + run.y * run.y) / 12; let xy = (way.x * way.y + run.x * run.y) / 12; let half = (xx + yy) * .5; let far = length(vec2f((xx - yy) * .5, xy)); let turn = .5 * atan2(2 * xy, xx - yy + 1e-6); long = sqrt(half + far); thin = sqrt(max(half - far, .64)); e = vec2f(cos(turn), sin(turn));
  }
  let rim = vec2f(long * 2.6 + 1) / hs; if (any(abs(mid) > 1 + rim)) { return; } let tau = area * smoothstep(near.x, near.y, q.now.z) * px * px / (6.2831853 * thin * long); if (tau < .0006) { return; }
  let n = atomicAdd(&args[5], 1u); if (n >= PUFFS) { return; } let c = in_fog(air_light(p, rel, height, .55) * tint, p); blobs[n] = Blob(vec4f(mid, log2(q.now.z) - X.lens.z, r / q.now.z * 1.4427), vec4f(e * long / hs, thin, chance), vec4f(c, tau));
}

/** Not more than there is room for. */
@compute @workgroup_size(1) fn settle() { atomicStore(&args[1], min(atomicLoad(&args[1]), STREAKS)); atomicStore(&args[5], min(atomicLoad(&args[5]), PUFFS)); }
