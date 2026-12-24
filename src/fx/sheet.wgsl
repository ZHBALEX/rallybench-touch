// Part 5: sheets of water out of puddles. The water that a wheel throws away in one moment lies on one line; line after line makes a skin that flies outwards, tears, and falls into threads and drops.
@group(1) @binding(7) var pattern: texture_2d<f32>;                        // four stages of the tearing: make.wgsl
@group(1) @binding(8) var wrap: sampler;
@group(1) @binding(11) var smeared: texture_2d<f32>;                       // the same, smeared along the road
@group(1) @binding(9) var<storage, read> slots: array<Slot>;               // where the wheels were, every 1/120 s; the last four are the wheels right now
@group(1) @binding(10) var<storage, read> strips: array<u32>;              // piece between two moments: older slot, younger slot << 11, layer << 22

const ROWS = 24.0; const TILE = 1.25;
struct SheetOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) way: vec2f, @location(2) c: vec3f, @location(3) water: vec3f, @location(4) dist: f32, @location(5) stage: vec2f, @location(6) @interpolate(flat) shift: f32, @location(7) @interpolate(flat) hurry: f32 }
fn water_at(o: Slot, be: f32, layer: f32) -> Flight { var w = throw_side(o, be, o.side, layer, 0); let air = o.f * (o.v * .12); w.v -= vec3f(air, 0); let s0 = max(length(w.v), .05); return fly(w.p, w.v / s0, s0, air, .27 + .08 * layer, max(X.now - o.t, 0)); }

@vertex fn sheet_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> SheetOut {
  let s = strips[k]; let o = slots[select(s & 2047u, (s >> 11u) & 2047u, (i & 1u) == 1u)]; let layer = f32((s >> 22u) & 3u); let be = f32(i >> 1u) / ROWS * 1.12 - .03;
  var r: SheetOut; let age = max(X.now - o.t, 0); let q = water_at(o, be, layer); let rel = q.p - V.cam; let g = seen(rel, q.v); let hs = X.size.xy * .5;
  // neighbours along the road and along the line: how much is the skin stretched, how thick is the water that is left
  var n = o; let ds = 1 / 160.0; n.t += ds; n.p += vec3f(o.f, dot(o.f, o.slope)) * (o.v * ds); let a = (water_at(n, be, layer).p - q.p) / max(o.v * ds, .002); let b = (water_at(o, be + .02, layer).p - q.p) / .02;
  let fw = V.viewProjStill * vec4f(rel, 1); let w0 = max(fw.w, .05); let nn = cross(a, b); let open = max(length(nn), .004); let turned = dot(nn, normalize(rel));
  // how much water: less at both ends of the line, with a torn upper edge
  let y = o.side * 9 + 37.7 * (o.side + 2.3 * o.rear) + layer * 5.1; let top = .84 + .24 * noise2(o.t * 17, y) + .22 * noise2(o.t * 52, y + 9) + .12 * noise2(o.t * 110, y + 4); let low = .05 + .06 * noise2(o.t * 23, y + 20) + .06 * noise2(o.t * 70, y + 27); let hem = smoothstep(low - .08, low + .15, be) * smoothstep(top + .10, top - .50, be) * (1.25 - .5 * be);
  let c = q.p - F.carPos; let inside = in_body(vec3f(dot(c, F.carX), dot(c, F.carY), dot(c, F.carZ)));
  r.water = vec3f(o.amount * hem * select(1.0, 0.0, inside || !g.ok) * mix(1, .30, smoothstep(.05, .40, age)) * smoothstep(.85, .30, age) * smoothstep(0, .004, age) * smoothstep(.15, .8, w0), turned, open); r.stage = vec2f(age, length(b)); r.uv = vec2f(o.way, be); r.way = (g.now.xy - g.old.xy) * hs * vec2f(1, -1); r.dist = w0; r.shift = y; r.hurry = 1.7 * smoothstep(5, 17, abs(o.v));
  r.pos = vec4f(fw.xy, .5 * fw.w, fw.w); if (fw.w < .05) { r.pos = vec4f(0, 0, -1, 1); }
  let light = air_light(q.p, rel, q.p.z - o.p.z, .72); let fog = fog_between(V.cam, q.p); r.c = mix(light, fog.sky + fog.sun, fog.amount);
  let uv = vec2f(.5 + g.now.x * .5, .5 - g.now.y * .5); let m = textureSampleLevel(mistLight, linearClamp, uv, 0); if (m.a > .001) { let z = textureSampleLevel(mistWhere, linearClamp, uv, 0).xy / m.a; r.water.x *= exp(-m.a * before(log2(w0) - X.lens.z, z)); }
  return r;
}

const SMEAR = TILE * .25;
/** The torn water at a place of the skin: mean over the pixel and over the way that it moves during the exposure. */
fn torn(uv: vec2f, tall: f32, shift: f32, along: vec2f, across: vec2f) -> vec4f {
  // the pattern keeps its size in the world: while the skin grows, one piece of it becomes two
  let l = log2(max(tall, .02) / TILE); let k = floor(l); let f = smoothstep(.25, .75, l - k); let s0 = vec2f(1 / TILE, exp2(k)); let s1 = vec2f(1 / TILE, exp2(k + 1)); var c = vec4f(0);
  // most cameras move with the car: then the way goes along the road, and the smeared pattern has most of it already
  let bu = abs(along.x); let m = smoothstep(.6 * SMEAR, SMEAR, bu) * (1 - smoothstep(.25, .6, abs(along.y) * tall / max(bu, 1e-4)));
  if (m > 0) { let rest = along * sqrt(max(1 - SMEAR * SMEAR / (bu * bu + 1e-6), .02)); if (f < 1) { c += textureSampleGrad(smeared, wrap, uv * s0 + shift, rest * s0, across * s0) * (m * (1 - f)); } if (f > 0) { c += textureSampleGrad(smeared, wrap, uv * s1 + shift + .37, rest * s1, across * s1) * (m * f); } }
  if (m < 1) { if (f < 1) { c += textureSampleGrad(pattern, wrap, uv * s0 + shift, along * s0, across * s0) * ((1 - m) * (1 - f)); } if (f > 0) { c += textureSampleGrad(pattern, wrap, uv * s1 + shift + .37, along * s1, across * s1) * ((1 - m) * f); } }
  return c;
}

@fragment fn sheet_fragment(i: SheetOut) -> @location(0) vec4f {
  let dx = dpdx(i.uv); let dy = dpdy(i.uv); let f = abs(i.water.y) / i.water.z; let tau = i.water.x / (i.water.z * max(f, .3)); let fold = smoothstep(.10, .85, f); let clear = sat((solid_at(i.pos.xy * X.size.zw) - i.dist) / .06); if (tau * fold * clear < .003) { discard; } let l = length(i.way); let e = select(vec2f(1, 0), i.way / max(l, 1e-4), l > .01); let soft = 1 + X.lens.x * abs(1 / i.dist - X.lens.y) * X.size.x / 2 / V.tanX;
  let along = (dx * e.x + dy * e.y) * max(l, soft); let across = (dy * e.x - dx * e.y) * soft; let c = torn(i.uv, i.stage.y, i.shift * .173, along, across);
  // sheet -> holes -> threads -> drops
  let x = clamp(max(log2(max(i.stage.x, .004) / .018) / 1.15, i.hurry), 0, 3); let k = max(vec4f(0), 1 - abs(vec4f(0, 1, 2, 3) - x)); let mean = dot(k, vec4f(.80, .52, .24, .10));
  let q = dot(c, k) / mean; let t = tau * q * sqrt(q); var a = 1 - exp(-min(t, 6.0)); a *= mix(.72, 1, sat(x)) * fold * clear;
  return vec4f(i.c * (a * (.66 + .42 * min(q, 1.6))), a);
}
