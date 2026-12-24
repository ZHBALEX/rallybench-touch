// Light on the broken panes of the car, seen from outside. Behind car.wgsl and cracks.wgsl.
fn pane_seen(i: CarOut, rest: vec3f, s: PaneNow) -> Crumbs { return pane(rest, pane_of(rest), s, normalize(i.p - C.cam), 2000.0 * V.tanX * length(i.rel) / V.size.x); }
/** The picture of a pane, or of the lettering on it. rest, still = place and normal before the crash, for the pattern and for the light map. */
fn pane_light(i: CarOut, rest: vec3f, still: vec3f, s: PaneNow) -> vec4f {
  let whole = shade_glass(i); let v = normalize(C.cam - i.p); var n = normalize(i.normal); if (dot(n, v) < 0) { n = -n; } let L = lobe_light(i.uv, n, still, v, .6, max(dot(n, v), .02)); if (s.broken < 0) { return whole; }
  let q = pane_seen(i, rest, s); if (!q.there) { discard; } if (!q.cracked) { return whole; } let m = normalize(n + q.lean); let NoV = max(dot(m, v), .02); let NoL = dot(n, C.sunDir); var sun = vec3f(0); if (C.sun > 0 && NoL > 0) { sun = C.sunColor * C.sun * NoL * sun_visible(i.rel, vec3f(0), i.pos.xy); }
  if (((i.id >> 8u) & 255u) == 1u) { let grain = q.light.g / PANE_PALE.g; return vec4f(whole.rgb * (.45 + .45 * grain), whole.a); }
  let f = fresnel1(.04, NoV) * 1.8; var c = q.light * (L.diffuse + sun / PI) * q.cover + outside_mirror(reflect(-v, m), .12) * f * sat(L.open * 1.3 + .1) * .8; c += sun * f * q.spark * ggx(sat(dot(m, normalize(C.sunDir + v))), max(NoL, .02), NoV, .35); return vec4f(c, 1 - (1 - q.cover) * (1 - sat(f)));
}
/** Does this place of a pane move with the car? Lettering, thick dirt and broken glass do, what one sees through the glass does not. */
fn pane_moves(i: CarOut, rest: vec3f, s: PaneNow, cover: f32) -> bool { if (s.broken < 0) { return cover >= .5; } let q = pane_seen(i, rest, s); return q.there && (q.cracked || cover >= .5); }
