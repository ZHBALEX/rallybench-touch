// Water drops on a pane as particles. Lengths in mm on the unrolled glass, volumes in mm^3 (= mg), seconds. Needs the functions of surface.ts in front.
// Every drop has a wetted circle of radius a, a volume V and a tail. The contact line sticks until the contact angle leaves the range between receding and advancing;
// the angle follows from V / a^3. Gravity, the acceleration of the car and the wind pull, the difference of the contact angles in front and behind holds back.

struct Drop { v: vec2f, tail: vec2f, run: f32, next: f32, kick: f32, seed: u32 }
struct Birth { pos: vec2f, vol: f32, a: f32, tail: vec2f, kick: f32, seed: u32 }
struct Step {
  dt: f32, time: f32, wind: f32, rate: f32,                 // rate: how fast the exposure to rain grows, 1/s
  acc: vec3f, exposure: f32,                                // what pulls at the water in car space, mm/s^2
  wipe0: f32, wipe1: f32, omega: f32, turn: f32,            // blade before and after the step; turn = direction of the stroke that has just ended, 0 = none
  events: u32, side: f32, seed: u32, flags: u32,            // side: 0 windscreen, -1 / +1 side windows
}
@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read_write> H: array<vec4f>;             // x, y, a, V; a = 0: free place
@group(0) @binding(2) var<storage, read_write> D: array<Drop>;
@group(0) @binding(3) var<storage, read_write> W: array<atomic<i32>>;       // 8 words per drop: next in the cell, owner, dV, d(position), d(momentum), kick
@group(0) @binding(4) var<storage, read_write> head: array<atomic<i32>>;
@group(0) @binding(5) var<storage, read_write> G: array<atomic<i32>>;       // 0: free places, 1: births, 2: living drops of this step, 3: of the last one, 8 ...: ridge in front of the blade
@group(0) @binding(6) var<storage, read_write> idle: array<u32>;            // stack of free places
@group(0) @binding(7) var<storage, read_write> births: array<Birth>;
@group(0) @binding(8) var<storage, read> rainfall: array<Birth>;

const CELL = 6.0;
const GW = u32(WS_SIZE.x / CELL) + 1u;
const GH = u32(WS_SIZE.y / CELL) + 1u;
const FIX = 2048.0;
const RIDGE = 64u;
const GAMMA = 73500.0;                                                      // surface tension, mg/s^2
const MAXA = 6.0;
const NBIRTH = 1024u;

fn h_u(p: u32) -> u32 { var x = p * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }
fn h_f(p: u32) -> f32 { return f32(h_u(p)) / 4294967296.0; }
fn lattice(i: vec2i, s: u32) -> f32 { return h_f((u32(i.x) * 73856093u) ^ (u32(i.y) * 19349663u) ^ s); }
fn vnoise(p: vec2f, s: u32) -> f32 { let i = vec2i(floor(p)); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(lattice(i, s), lattice(i + vec2i(1, 0), s), u.x), mix(lattice(i + vec2i(0, 1), s), lattice(i + vec2i(1, 1), s), u.x), u.y) * 2.0 - 1.0; }
/** Dirt on the glass: the same places always hold the water back. -1 ... 1 */
fn dirt(m: vec2f) -> f32 { return clamp(0.62 * vnoise(m * 0.42, 11u) + 0.45 * vnoise(m * 0.115, 12u) + 0.30 * vnoise(m * 0.014, 13u), -1.0, 1.0); }
fn cell_of(m: vec2f) -> vec2i { return clamp(vec2i((m - WS_X0) / CELL), vec2i(0), vec2i(i32(GW) - 1, i32(GH) - 1)); }

/** Direction and share of the air speed over the glass: slow at the cowl, fast at the roof edge and over the pillars, fanning outwards. */
fn air(m: vec2f) -> vec3f {
  let w = ws_uv(m); let u = clamp(w.x, -1.05, 1.05); let v = clamp(w.y, 0.0, 1.03); let s = (0.36 + 0.74 * pow(v, 0.8)) * (1.0 + 0.22 * pow(abs(u), 3.0)); let f = u * (0.16 + 0.46 * pow(abs(u), 1.5)) * (1.12 - 0.4 * v); return vec3f(sin(f), cos(f), s);
}

// ---------------------------------------------------------------- bookkeeping
@compute @workgroup_size(256) fn clear_grid(@builtin(global_invocation_id) g: vec3u) { if (g.x < GW * GH) { atomicStore(&head[g.x], -1); } }

fn place(b: Birth) {
  let n = atomicSub(&G[0], 1); if (n <= 0) { atomicAdd(&G[0], 1); return; } let i = idle[n - 1];
  H[i] = vec4f(b.pos, b.a, b.vol); D[i] = Drop(vec2f(0), b.tail, 0.0, b.a * (3.0 + 9.0 * h_f(b.seed)), b.kick, b.seed);
}
@compute @workgroup_size(64) fn spawn_rain(@builtin(global_invocation_id) g: vec3u) { if (g.x < S.events) { place(rainfall[g.x]); } }
@compute @workgroup_size(64) fn spawn_births(@builtin(global_invocation_id) g: vec3u) { if (i32(g.x) < min(atomicLoad(&G[1]), i32(NBIRTH))) { place(births[g.x]); } }

@compute @workgroup_size(64) fn insert(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i == 0u) { atomicStore(&G[1], 0); atomicStore(&G[3], atomicExchange(&G[2], 0)); }
  if (i >= arrayLength(&H)) { return; } let h = H[i]; if (h.z <= 0.0) { return; }
  let c = cell_of(h.xy); let k = i * 8u; atomicStore(&W[k], atomicExchange(&head[u32(c.y) * GW + u32(c.x)], i32(i))); for (var j = 1u; j < 8u; j++) { atomicStore(&W[k + j], 0); }
}

/** Drops that move, grow or are new look for others that they touch. The bigger one owns the smaller one. */
@compute @workgroup_size(64) fn touch(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= arrayLength(&H)) { return; } let h = H[i]; if (h.z <= 0.0) { return; } let d = D[i]; if (d.kick < 0.02 && dot(d.v, d.v) < 1.0) { return; }
  let e = d.tail * 0.75; let r = h.z + MAXA; let lo = cell_of(min(h.xy, h.xy + e) - r); let hi = min(cell_of(max(h.xy, h.xy + e) + r), lo + vec2i(7)); let ee = max(dot(e, e), 1e-6); let ki = i32((u32(min(h.z * 64.0, 32000.0)) << 16u) | i);
  for (var y = lo.y; y <= hi.y; y++) { for (var x = lo.x; x <= hi.x; x++) {
    var j = atomicLoad(&head[u32(y) * GW + u32(x)]); var guard = 0;
    while (j >= 0 && guard < 48) {
      guard++; let q = H[j]; if (u32(j) != i && q.z > 0.0) {
        let s = clamp(dot(q.xy - h.xy, e) / ee, 0.0, 1.0); let reach = h.z * mix(1.0, 0.45, s) + q.z; let p = q.xy - h.xy - e * s;
        if (dot(p, p) < reach * reach * 0.94) { if (q.z > h.z || (q.z == h.z && u32(j) > i)) { atomicMax(&W[i * 8u + 1u], i32((u32(min(q.z * 64.0, 32000.0)) << 16u) | u32(j))); } else { atomicMax(&W[u32(j) * 8u + 1u], ki); } }
      }
      j = atomicLoad(&W[u32(j) * 8u]);
    }
  } }
}

/** A drop that touches a bigger one flows into it within some milliseconds. */
@compute @workgroup_size(64) fn drain(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= arrayLength(&H)) { return; } let h = H[i]; if (h.z <= 0.0) { return; } let k = i * 8u; let o = u32(atomicLoad(&W[k + 1u])); if (o == 0u) { return; } let j = o & 0xffffu; let q = H[j];
  let f = 1.0 - exp(-S.dt / (0.004 + 0.005 * h.z)); var dv = h.w * f; let rest = h.w - dv; let whole = rest < 0.03 || rest < 0.04 * q.w; if (whole) { dv = h.w; }
  let r = h.xy - q.xy; let v = D[i].v - D[j].v; let m = j * 8u;
  atomicAdd(&W[m + 2u], i32(dv * FIX)); atomicAdd(&W[m + 3u], i32(dv * r.x * FIX)); atomicAdd(&W[m + 4u], i32(dv * r.y * FIX)); atomicAdd(&W[m + 5u], i32(clamp(dv * v.x, -2e4, 2e4) * 16.0)); atomicAdd(&W[m + 6u], i32(clamp(dv * v.y, -2e4, 2e4) * 16.0)); atomicAdd(&W[m + 7u], i32(dv * FIX));
  if (whole) { atomicStore(&W[k + 2u], -2000000000); } else { atomicSub(&W[k + 2u], i32(dv * FIX)); atomicSub(&W[k + 3u], i32(rest * r.x * f * 0.6 * FIX)); atomicSub(&W[k + 4u], i32(rest * r.y * f * 0.6 * FIX)); }
}

fn bury(i: u32) { H[i] = vec4f(0); let n = atomicAdd(&G[0], 1); idle[n] = i; }
fn bear(b: Birth) -> bool { let n = atomicAdd(&G[1], 1); if (n >= i32(NBIRTH)) { return false; } births[n] = b; return true; }
fn cap_radius(V: f32, tau: f32) -> f32 { return pow(1.2732395 * V / tau, 0.3333333); }

@compute @workgroup_size(64) fn move_drops(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= arrayLength(&H)) { return; } var h = H[i]; if (h.z <= 0.0) { return; } var d = D[i]; let k = i * 8u; let dt = S.dt; let given = atomicLoad(&W[k + 2u]);
  if (given < -1000000000) { bury(i); return; } atomicAdd(&G[2], 1);
  // what flowed in
  var V = h.w + f32(given) / FIX; let got = f32(atomicLoad(&W[k + 7u])) / FIX;
  if (given != 0) { h.x += clamp(f32(atomicLoad(&W[k + 3u])) / FIX / max(V, 0.02), -4.0, 4.0); h.y += clamp(f32(atomicLoad(&W[k + 4u])) / FIX / max(V, 0.02), -4.0, 4.0); d.v += vec2f(f32(atomicLoad(&W[k + 5u])), f32(atomicLoad(&W[k + 6u]))) / 16.0 / max(V, 0.02); d.kick = max(d.kick, min(1.0, 6.0 * got / V)); }
  if (V < 0.012) { bury(i); return; }
  let r = h_f(d.seed ^ bitcast<u32>(S.time)); let a = h.z; let n = dirt(h.xy); let sp = length(d.v); let L = length(d.tail); let area = 3.14159 * a * a + 1.2 * a * L;

  // forces, mg mm/s^2
  let ex = ws_ex(h.xy); let ey = ws_ey(h.xy); let w = air(h.xy); let t = S.time; let X = h.x * 1e-3; let Y = h.y * 1e-3;
  let gust = sin(9.0 * X + 6.0 * Y - 31.0 * t) + 0.8 * sin(-15.0 * X + 11.0 * Y - 53.0 * t + 1.0) + 0.6 * sin(31.0 * X + 23.0 * Y - 97.0 * t + 2.0); let veer = 0.10 * sin(13.0 * X - 8.0 * Y - 23.0 * t + 0.5) + 0.07 * sin(37.0 * X + 17.0 * Y - 61.0 * t);
  let U = S.wind * w.z; let q = 0.625 * U * U * (1.0 + 0.14 * gust) * pow(min(1.0, 1.5 * V / area / 8.0), 0.2857) * 1e3; let dir = vec2f(w.x - veer * w.y, w.y + veer * w.x);
  var F = V * vec2f(dot(S.acc, ex), dot(S.acc, ey)) + dir * q * (0.012 * area + 0.99 * V / sqrt(area));
  // The contact line: thresholds and speeds as measured in the film's solver, where small drops stick far longer than the plain balance of forces says and big ones creep with 5 to 20 cm/s.
  // Wide drops average over the dirt, moving ones feel it on the left and on the right and wind their way through it.
  let ac = cap_radius(V, 0.8); let hold = GAMMA * 2.0 * ac * 0.92; let grip = 1.0 + 0.42 * n / (1.0 + 0.25 * ac); let start = (0.48 + 0.45 * pow(ac, -2.5)) * grip * (1.0 - 0.6 * d.kick); let fl = length(F); let pull = fl / hold;
  if (sp < 1.0 && pull < start) { d.v = vec2f(0); }
  else {
    let e = select(F / max(fl, 1e-3), d.v / max(sp, 1e-3), sp > 1.0); let side = vec2f(-e.y, e.x); let b = h.xy + e * ac * 0.9; let turnit = dirt(b - side * ac * 0.8) - dirt(b + side * ac * 0.8); let to = F + side * hold * 0.30 * turnit;
    let goal = 190.0 * (1.0 - exp(-0.25 * ac * ac)) * sqrt(min(pull / 0.75, 4.0)) * smoothstep(0.62, 1.05, pull / start) * (1.0 - 0.35 * n); d.v = mix(to / max(length(to), 1e-3) * goal, d.v, exp(-dt / 0.016)); if (goal < 1.0 && length(d.v) < 3.0) { d.v = vec2f(0); }
  }
  let go = d.v * dt; h.x += go.x; h.y += go.y; let way = length(go);
  // the wetted circle follows the volume when the angle is too steep or too flat
  let tau = 1.2732395 * V / (a * a * a); let hiA = 1.077 * (1.0 + 0.20 * n) * (1.0 - 0.18 * d.kick); let loA = 0.452 * (1.0 + 0.40 * n); var na = a;
  if (tau > hiA) { na = mix(cap_radius(V, hiA), a, exp(-dt / 0.007)); } else if (tau < loA) { na = mix(cap_radius(V, loA), a, exp(-dt / 0.012)); }
  if (way > 0.0) { na = mix(cap_radius(V, 0.80), na, exp(-way / (1.5 * a))); }
  // the tail stays behind and is drawn in again
  d.tail = (d.tail - go) * exp(-dt / mix(0.10, 0.045, min(sp / 120.0, 1.0))); let lt = length(d.tail); let lm = na * 6.0; if (lt > lm) { d.tail *= lm / lt; }
  // a running drop loses water: thin film that breaks into beads
  if (way > 0.0 && V > 0.12) {
    d.run += way; let lost = min(0.016 * na * way * min(sp / 60.0, 1.0), 0.10 * V); V -= lost * 0.4;
    if (d.run > d.next) { let v = clamp((0.010 + 0.035 * r * r) * V + 0.012, 0.018, 0.35); d.run = 0.0; d.next = na * (1.8 + 7.0 * h_f(d.seed + 77u) * r + 2.0 * r); d.seed = h_u(d.seed); if (V > 5.0 * v) { let side = vec2f(-d.tail.y, d.tail.x) / max(lt, 0.1) * na * 0.35 * (h_f(d.seed + 5u) - 0.5); if (bear(Birth(h.xy + d.tail * 1.02 + side, v, cap_radius(v, 0.95), vec2f(0), 0.0, h_u(d.seed + 9u)))) { V -= v; } } }
  }
  d.kick = d.kick * exp(-dt / 0.014); if (d.kick < 0.004) { d.kick = 0.0; }
  h.z = na; h.w = V;

  // edge of the pane: the rubber drinks the water
  let edge = ws_inset(h.xy) - WS_SEAL; if (edge < 0.35 * na) { h.w *= exp(-dt / 0.05); h.z *= exp(-dt / 0.16); d.kick = max(d.kick, 0.03); if (edge < -1.0 || h.w < 0.03) { bury(i); return; } }
  // the blade takes away what it reaches
  if (S.side == 0.0 && S.wipe0 != S.wipe1) {
    let p = ws_sweep(h.xy); let R = length(p); if (R > WIPER_R0 - 0.2 * na && R < WIPER_R1 + 0.25 * na) {
      let f = atan2(p.x, p.y); let s = sign(S.wipe1 - S.wipe0); let m = na / R; if (s * (S.wipe1 - f) > -0.75 * m && s * (f - S.wipe0) > -0.9 * m) {
        let bin = u32(clamp((R - WIPER_R0) / (WIPER_R1 - WIPER_R0) * f32(RIDGE), 0.0, f32(RIDGE) - 1.0)); atomicAdd(&G[8u + bin], i32(h.w * 256.0)); bury(i); return;
      }
    }
  }
  // too many drops: the smallest ones dry up
  if (atomicLoad(&G[0]) < i32(arrayLength(&H) / 24u) && V < 0.10 && r < 0.02) { bury(i); return; }
  H[i] = h; D[i] = d;
}

/** The ridge of water that the blade pushes: flows outwards, leaks, is thrown over the end of the blade and stays behind as drops when the blade turns round. */
@compute @workgroup_size(1) fn ridge() {
  let bw = (WIPER_R1 - WIPER_R0) / f32(RIDGE); var out = 0.0; let sl = clamp(0.02 * S.omega * S.omega * S.dt * 400.0 / bw * 10.0, 0.0, 0.5);
  if (S.turn != 0.0) {
    var b = 0u; var s = h_u(S.seed); while (b < RIDGE) {
      s = h_u(s); let n = min(1u + (s >> 8u) % 2u, RIDGE - b); var v = 0.0; for (var k = 0u; k < n; k++) { let q = f32(atomicLoad(&G[8u + b + k])) / 256.0; v += q; atomicStore(&G[8u + b + k], i32(q * 0.1 * 256.0)); } v *= 0.9;
      if (v > 0.05) { v = min(v, 60.0); let a = min(cap_radius(v, 0.9), 4.5); let r = WIPER_R0 + (f32(b) + f32(n) * h_f(s + 1u)) * bw; let f = S.wipe1 + S.turn * (a * 0.95 + 0.8 + 1.4 * h_f(s + 2u)) / r; let len = (h_f(s + 3u) - 0.5) * a * 1.6; let p = ws_unsweep(vec2f(sin(f), cos(f)) * r); let p2 = ws_unsweep(vec2f(sin(f), cos(f)) * (r + 5.0)); _ = bear(Birth(p, v, a, normalize(p2 - p) * len, 0.6, h_u(s + 4u))); }
      b += n;
    }
    return;
  }
  for (var k = RIDGE; k > 0u; k--) { let i = 7u + k; let q = f32(atomicLoad(&G[i])); let o = q * sl * (0.4 + 0.6 * f32(k) / f32(RIDGE)); let keep = q - o - max(q - 1.5e4, 0.0) * 0.3; atomicStore(&G[i], i32(keep)); if (k < RIDGE) { atomicAdd(&G[i + 1u], i32(o)); } else { out = o / 256.0; } }
  // thrown over the end
  let tip = f32(atomicLoad(&G[4])) / 256.0 + out * 0.7; let r1 = h_f(S.seed + 1u); let r2 = h_f(S.seed + 2u); if (tip > 0.05 + 3.0 * r1 * r1 * r1 * r1) { let s = sign(S.wipe1 - S.wipe0); let R = WIPER_R1 + 0.6 + 9.0 * r2 * r2 * r2; let f = S.wipe1 - s * 0.012 * h_f(S.seed + 3u); let v = min(tip, 6.0); _ = bear(Birth(ws_unsweep(vec2f(sin(f), cos(f)) * R), v, cap_radius(v, 0.8), vec2f(0), 0.5, h_u(S.seed + 4u))); atomicStore(&G[4], 0); } else { atomicStore(&G[4], i32(tip * 256.0)); }
}
