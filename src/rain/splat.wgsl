// Draws the drops into the water texture. Needs the functions of surface.ts in front.
// Every drop adds its height h (mm) and what follows from it: (dh/dX, dh/dY, -0.5 * laplace h, h). All four are linear in h, so drops that touch grow a bridge, and blurred levels stay correct.
// Small drops are drawn a little wider and flatter with the same volume: that is what the smooth height map of the film does, its beads bend the picture softly instead of sparkling.
// The second part keeps the "field": exposure to rain at the last cleaning (R) and the time at which the blade came past (G).

struct Drop { v: vec2f, tail: vec2f, run: f32, next: f32, kick: f32, seed: u32 }
struct View { exposure: f32, time: f32, omega: f32, angle: f32, w0: f32, w1: f32, drops: u32, side: f32, micro: vec2u, microCell: f32, microShare: f32 }
@group(0) @binding(0) var<uniform> P: View;
@group(0) @binding(1) var<storage, read> H: array<vec4f>;
@group(0) @binding(2) var<storage, read> D: array<Drop>;
@group(0) @binding(3) var<storage, read> G: array<i32>;
@group(0) @binding(4) var field: texture_2d<f32>;

const RIDGE = 64u;
const BLUR = 0.21;                                                          // extra width of the shapes, mm (standard deviation)

struct Lump { @builtin(position) pos: vec4f, @location(0) p: vec2f /* in outline radii, x along the axis */, @location(1) @interpolate(flat) ax: vec2f, @location(2) @interpolate(flat) s: vec4f /* length of the tail in radii, 1 / radius, height, exponent */, @location(3) @interpolate(flat) wob: vec4f, @location(4) @interpolate(flat) t: vec3f /* radius at the end, steeper front, flat top */ }

fn h_u(p: u32) -> u32 { var x = p * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }
fn h_f(p: u32) -> f32 { return f32(h_u(p)) / 4294967296.0; }
fn clip_of(m: vec2f) -> vec4f { let q = (m - WS_X0) / WS_SIZE; return vec4f(q * 2.0 - 1.0, 0.0, 1.0); }
fn gone() -> Lump { var o: Lump; o.pos = vec4f(0.0, 0.0, -1.0, 1.0); return o; }
fn quad(k: u32) -> vec2f { return vec2f(f32(k & 1u), f32(k >> 1u)); }

/** Corner of a rectangle around a drop with centre c, outline radius R, axis ax and a tail of L radii. */
fn around(k: u32, c: vec2f, R: f32, ax: vec2f, L: f32) -> Lump { var o: Lump; let q = quad(k); let e = 1.16; let p = vec2f(mix(-(L + e), e, q.x), mix(-e, e, q.y)); o.p = p; o.ax = ax; o.pos = clip_of(c + (ax * p.x + vec2f(-ax.y, ax.x) * p.y) * R); return o; }

/** Outline radius and exponent of the profile for a wetted radius a: h = H (1 - r^2)^e. */
fn outline(a: f32) -> vec2f { let e = 1.0 + 1.2 / (1.0 + 5.0 * a * a); return vec2f(sqrt(2.0 * (e + 2.0) * (a * a / 6.0 + BLUR * BLUR)), e); }

@vertex fn drop_vertex(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> Lump {
  let h = H[i]; if (h.z <= 0.0) { return gone(); } let d = D[i]; let f = outline(h.z); let R = f.x; let lt = length(d.tail); let L = lt / R; let sp = length(d.v); var ax = vec2f(0.0, 1.0); if (lt > 0.02) { ax = -d.tail / lt; } else { let f = h_f(d.seed + 40u) * 6.2832; ax = vec2f(cos(f), sin(f)); }
  let ends = mix(0.62, 0.30, min(L * 0.5, 1.0)); let area = 1.0 + L * (1.0 + ends) / 3.14159; let flatness = 0.75 * smoothstep(1.2, 4.5, h.z); let H0 = min((f.y + 1.0) * h.w / (3.14159 * R * R * area * (1.0 + flatness / 3.0)), 0.62 * R);
  var o = around(k, h.xy, R, ax, L); let run = min(sp / 90.0, 1.0); let q = 0.085 / (1.0 + 0.35 * L) * min(h.z / 0.7, 1.4);
  o.s = vec4f(L, 1.0 / R, H0, f.y); o.wob = (vec4f(h_f(d.seed + 41u), h_f(d.seed + 42u), h_f(d.seed + 43u), h_f(d.seed + 44u)) * 2.0 - 1.0) * vec4f(q, q, q * 0.75, q * 0.75); o.t = vec3f(ends, 0.30 * run + 0.08, flatness); return o;
}

/** Mist: tiny beads that never move. One per cell; the longer the last cleaning is ago, the more of them are there. */
@vertex fn micro_vertex(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> Lump {
  let c = vec2u(i % P.micro.x, i / P.micro.x); let m0 = WS_X0 + (vec2f(c) + 0.5) * P.microCell; let q = (m0 - WS_X0) / WS_SIZE; let size = vec2f(textureDimensions(field)); let e = textureLoad(field, vec2i(vec2f(q.x, 1.0 - q.y) * size), 0).r; let age = P.exposure - e;
  let s = h_u(i * 31u + bitcast<u32>(e) * 7u); let share = P.microShare * (1.0 - exp(-max(age, 0.0) / 9.0)); if (h_f(s) > share) { return gone(); }
  let m = m0 + (vec2f(h_f(s + 1u), h_f(s + 2u)) - 0.5) * P.microCell; if (ws_inset(m) < WS_SEAL + 0.5) { return gone(); } let g = h_f(s + 3u); let a = 0.17 + 0.25 * g * g; let f = outline(a); var o = around(k, m, f.x, vec2f(1.0, 0.0), 0.0); o.s = vec4f(0.0, 1.0 / f.x, (f.y + 1.0) * 1.2 * 0.7854 * a * a * a / (3.14159 * f.x * f.x), f.y); o.wob = vec4f(0); o.t = vec3f(1.0, 0.0, 0.0); return o;
}

/** The ridge in front of the blade; smeared out while the blade is fast. */
@vertex fn ridge_vertex(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> Lump {
  let bw = (WIPER_R1 - WIPER_R0) / f32(RIDGE); let v = f32(G[8u + i]) / 256.0; if (v < 0.02 || P.omega == 0.0) { return gone(); } let r = WIPER_R0 + (f32(i) + 0.5) * bw; let a = clamp(sqrt(v / bw) * 0.72, 0.25, 3.0); let s = sign(P.omega);
  let w = min(1.0, 2.0 * a / (abs(P.omega) * r * 0.014 + 1e-3)); if (w < 0.12) { return gone(); } let f = P.angle + s * (a + 0.9) / r; let p = ws_unsweep(vec2f(sin(f), cos(f)) * (r + bw * 0.5)); let p1 = ws_unsweep(vec2f(sin(f), cos(f)) * (r - bw * 0.5)); let ax = normalize(p - p1);
  var o = around(k, p, a, ax, bw / a); o.s = vec4f(bw / a, 1.0 / a, 0.40 * a * w, 1.0); o.wob = vec4f(0); o.t = vec3f(1.0, 0.0, 0.0); return o;
}

@fragment fn lump(i: Lump) -> @location(0) vec4f {
  let L = i.s.x; let k = select(0.0, clamp(-i.p.x / max(L, 1e-3), 0.0, 1.0), L > 0.01); let R = mix(1.0, i.t.x, k * (2.0 - k)); let c = i.p + vec2f(L * k, 0.0); let l = max(length(c), 1e-4); let n = c / l;
  let c2 = n.x * n.x - n.y * n.y; let s2 = 2.0 * n.x * n.y; let wob = 1.0 + (i.wob.x * c2 + i.wob.y * s2 + i.wob.z * (n.x * (2.0 * c2 - 1.0)) + i.wob.w * (n.y * (2.0 * c2 + 1.0))) * (1.0 - k);
  let r = l / (R * wob); let t = 1.0 - r * r; if (t <= 0.0) { discard; } let e = i.s.w; let c0 = i.t.z; let H0 = i.s.z * R * (1.0 + i.t.y * n.x * (1.0 - k)); let u = pow(t, e - 1.0);
  let g = H0 * 2.0 * r * u * (c0 * t - e * (1.0 + c0 * r * r)) * i.s.y / (R * wob); let d = i.ax * n.x + vec2f(-i.ax.y, i.ax.x) * n.y; return vec4f(d * g, 2.0 * e * H0 * u * i.s.y * i.s.y / (R * R), H0 * u * t * (1.0 + c0 * r * r));
}

// ---------------------------------------------------------------- field
struct Mark { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) l: f32 }
/** Way of a running drop: it takes the mist with it. */
@vertex fn track_vertex(@builtin(vertex_index) k: u32, @builtin(instance_index) i: u32) -> Mark {
  var o: Mark; o.pos = vec4f(0.0, 0.0, -1.0, 1.0); let h = H[i]; if (h.z <= 0.0) { return o; } let d = D[i]; if (dot(d.v, d.v) < 9.0) { return o; } let lt = length(d.tail); let ax = select(vec2f(0.0, 1.0), -d.tail / max(lt, 1e-3), lt > 0.02); let L = lt / h.z; let b = around(k, h.xy, h.z, ax, L); o.pos = b.pos; o.p = b.p; o.l = L; return o;
}
@fragment fn track(i: Mark) -> @location(0) vec4f { let k = clamp(-i.p.x / max(i.l, 1e-3), 0.0, 1.0); if (length(i.p + vec2f(i.l * k, 0.0)) > 0.95) { discard; } return vec4f(P.exposure, 0.0, 0.0, 0.0); }

/** The sector that the blade has passed since the last picture. */
@vertex fn sector_vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let n = 10u; let c = i / 6u; let k = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[i % 6u]; let a = vec2f(f32(c % n + k.x) / f32(n), f32(c / n + k.y) / 4.0); let f = mix(P.w0, P.w1, a.x); let r = mix(WIPER_R0, WIPER_R1, a.y); return clip_of(ws_unsweep(vec2f(sin(f), cos(f)) * r));
}
@fragment fn sector() -> @location(0) vec4f { return vec4f(P.exposure, P.time, 0.0, 0.0); }
