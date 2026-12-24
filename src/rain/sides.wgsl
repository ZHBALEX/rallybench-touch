// Water on the side windows and on the rear window, laid over the panes that the car draws. Behind glass.wgsl. Colour is premultiplied, alpha = share of water.
struct SideIn { @location(0) p: vec3f, @location(1) n: vec3f, @location(2) q: vec2f, @location(3) pane: f32 }
struct SideOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) q: vec2f, @location(3) @interpolate(flat) pane: f32 }
@vertex fn sides_vertex(v: SideIn) -> SideOut { let w = v.p - GU.pos.xyz; let z = dot(w, GU.forward); var o: SideOut; o.pos = vec4f(dot(w, GU.right) / GU.tanX, dot(w, GU.up) / GU.tanY, GU.side.w, z); o.p = v.p; o.n = v.n; o.q = v.q; o.pane = v.pane; return o; }
/** Straight edges of the free openings, 4 to 10 mm inside of rubber and frames, on the pane in mm; five each for door (the last one: corner of the mirror), quarter window, rear window. */
const SIDE_EDGES = array<vec3f, 15>(
  vec3f(-0.00769, 0.99997, -928.24), vec3f(-0.99852, 0.05440, 298.22), vec3f(0.01799, -0.99984, 1378.86), vec3f(0.74692, -0.66492, 1017.30), vec3f(1.00000, -0.00000, 449.50),
  vec3f(-0.01757, 0.99985, -925.62), vec3f(-0.91923, -0.39373, 1573.24), vec3f(-0.03258, -0.99947, 1401.28), vec3f(0.99838, -0.05699, -442.86), vec3f(0.00000, 0.00000, 1000.00),
  vec3f(1.00000, -0.00033, 491.12), vec3f(-1.00000, -0.00036, -29.89), vec3f(0.16413, -0.98644, 562.89), vec3f(0.16399, 0.98646, 562.86), vec3f(0.00000, 0.00000, 1000.00));
/** Distance to the edge of the free opening, mm. */
fn side_free(q: vec2f, pane: f32) -> f32 { var free = 1e3; let e0 = 5u * u32(pane * 0.5 + 0.1); for (var k = e0; k < e0 + 5u; k++) { free = min(free, dot(SIDE_EDGES[k], vec3f(q, 1.0))); } return free; }
/** Skin of the body, seen from inside: dark. */
fn side_skin() -> vec4f { return vec4f(gw_env(vec3f(0.0, 0.5, 0.866), 9.0) * 0.015, 1.0); }
/** d = direction of the view, N = normal of the pane, c = cosine between them, qx and qy = steps on the pane from one pixel to the next. */
fn side_drops(i: SideOut, d: vec3f, N: vec3f, c: f32, qx: vec2f, qy: vec2f, free: f32) -> vec4f {
  let rear = i.pane > 3.5; let a = select(vec3f(0.0, -1.0, 0.0), vec3f(0.0, 0.0, -1.0), rear); let b = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), rear); let ex = normalize(a - N * dot(a, N)); let ey = normalize(b - N * dot(b, N));
  let dt = (d - N * c) / GLASS_N; let d1 = dt + N * sqrt(1.0 - dot(dt, dt)); let cell = sqrt(abs(qx.x * qy.y - qx.y * qy.x)); let seed = select(3.0 + 8.0 * (i.pane % 2.0), 23.0, rear); var sum = vec4f(0.0);
  // a drop smaller than a pixel spreads the light over the range its own shape allows, not over the whole sky; and next to dark wood it is never much brighter than the wood, as in the film
  let near = gw_look(i.p, d, 0.35); let top = 3.4 * max(near.r, max(near.g, near.b)) + 0.004;
  for (var k = 0u; k < 7u; k++) {
    let r = 1.05 * sqrt((f32(k) + 0.5) / 7.0); let f = f32(k) * 2.39996; let w = side_water(i.q + qx * (r * cos(f)) + qy * (r * sin(f)), seed); let s = smoothstep(0.004, 0.02, abs(w.x) + abs(w.y));
    if (w.w > 0.002 && s > 0.0) { let l = gw_ray(i.p, d1, N, ex, ey, w.xy * 0.85, min(w.z * cell, 0.45)).rgb; sum += vec4f(l * (top / (top + max(max(l.r, max(l.g, l.b)) - 0.5 * top, 0.0))), 1.0) * s; }
  }
  let refl = min((0.045 + 0.96 * pow(1.0 - c, 5.0)) * 1.25, 1.0); return sum / 7.0 * smoothstep(0.0, 5.0, free) * vec4f(GLASS_TINT * (1.0 - refl), 1.0);
}
@fragment fn sides_fragment(i: SideOut) -> @location(0) vec4f {
  let qx = dpdx(i.q); let qy = dpdy(i.q); let d = normalize(i.p - GU.pos.xyz); let N = normalize(i.n + vec3f(0.0, 0.0, 1e-6)); let c = dot(d, N); if (c < 0.03 && i.pane < 8.5) { discard; }
  if (i.pane > 8.5) { return side_skin(); } let free = side_free(i.q, i.pane); if (free < 0.0) { discard; } return side_drops(i, d, N, c, qx, qy, free);
}

@group(3) @binding(0) var<uniform> panes: array<PaneNow, 5>;
/** Share of the light that comes through a loose piece bent; the rest comes straight through. */
const BENT = 0.3;
/** The same as long as one of the panes is broken: every cube shows the wood another time, the sides between them are bright with the light from outside. Water stays on whole glass only. */
@fragment fn sides_broken(i: SideOut) -> @location(0) vec4f {
  let qx = dpdx(i.q); let qy = dpdy(i.q); let px = dpdx(i.p); let py = dpdy(i.p); let d = normalize(i.p - GU.pos.xyz); let N = normalize(i.n + vec3f(0.0, 0.0, 1e-6)); let c = dot(d, N); if (c < 0.03 && i.pane < 8.5) { discard; }
  if (i.pane > 8.5) { return side_skin(); } let free = side_free(i.q, i.pane); let which = u32(i.pane + 0.5); let s = panes[which]; if (s.broken < 0.0 && free < 0.0) { discard; }
  var sum = vec4f(0.0); var whole = 1.0; if (s.broken >= 0.0) {
    let e = gw_env(N, 6.0) * 0.75 * select(1.0, 0.4, i.pane < 1.5 && i.q.x < -456.0);      // the foot of the mirror keeps the light away
    let pixel = 500.0 * (length(px) + length(py)); whole = 0.0;
    for (var k = 0u; k < 8u; k++) {
      let r = 0.8 * sqrt((f32(k) + 0.5) / 8.0); let f = f32(k) * 2.39996; let g = pane(i.p + px * (r * cos(f)) + py * (r * sin(f)), which, s, d, pixel * 0.6); if (!g.there) { continue; } if (!g.cracked) { whole += 0.125; continue; }
      sum += vec4f(e * g.light * g.cover + gw_look(i.p, normalize(d + g.lean), 0.05) * GLASS_TINT * (BENT * (1.0 - g.cover)), 1.0 - (1.0 - BENT) * (1.0 - g.cover)) * 0.125;
    }
  }
  if (whole > 0.0 && free > 0.0) { sum += side_drops(i, d, N, c, qx, qy, free) * whole; } return sum;
}
