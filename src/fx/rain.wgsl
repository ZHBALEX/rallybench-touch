// Part 6: rain in the air around the camera. No memory: every drop has its place in a box that repeats itself, and falls through it.
struct RainOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) size: vec2f, @location(2) @interpolate(flat) c: vec4f, @location(3) dist: f32 }
const RAIN_BOX = vec3f(17, 17, 9);
@vertex fn rain_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> RainOut {
  var o: RainOut; o.pos = vec4f(0, 0, -1, 1); dice = hash_u(k * 2654435761u + 17u); let h = vec3f(roll(), roll(), roll()); let r = .00058 * exp(.38 * gauss()); let fall = 9.65 - 10.3 * exp(-1200 * r); let v = vec3f(F.wind.xy * .8 + vec2f(.25, .1) + vec2f(gauss(), gauss()) * .25, -fall);
  // near drops are many and seen one by one, so most of them live in a smaller box
  let box = RAIN_BOX * select(1.0, .42, (k & 3u) != 0u); let middle = V.cam + V.forward * box.x * .32; let rel = (fract(h + (v * F.time - middle) / box) - .5) * box + middle - V.cam; let p = rel + V.cam;
  let c = p - F.carPos; let q = vec3f(dot(c, F.carX), dot(c, F.carY), dot(c, F.carZ)); if (abs(q.x) < .92 && q.y > -2.0 && q.y < 2.05 && q.z < 1.50 && q.z > -.1 && (q.y < .8 || q.z < .95)) { return o; }
  let g = seen(rel, v); if (!g.ok) { return o; } let hs = X.size.xy * .5; let a = g.now.xy * hs; let b = g.old.xy * hs; let way = a - b; let l = length(way); let e = select(vec2f(0, 1), way / max(l, 1e-4), l > .01); let px = hs.x / (V.tanX * g.now.z); if (max(abs(g.now.x), abs(g.now.y)) > 1.6) { return o; }
  // out of focus and thin: what a drop hides is spread over its streak; shown stronger than it is, or nobody would see the rain
  let soft = .6 + X.lens.x * px * abs(1 - g.now.z * X.lens.y); let hw = max(r * px, .35) + soft * .5; let hide = (2 * r * px) * (2 * r * px + 1) / ((l + 2 * hw) * 2 * hw); let side = f32(i & 1u) * 2 - 1; let end = f32(i >> 1u) * 2 - 1; let hl = l * .5;
  let edge = smoothstep(.5, .36, max(abs(rel.x - (middle - V.cam).x) / box.x, abs(rel.y - (middle - V.cam).y) / box.y)); let dir = normalize(rel); let amb = ambient_fetch(F.carSD, 1.5); var light = ambient_eval(amb, dir) * .75 + ambient_mean(amb) * .35;
  if (F.sun > 0) { let cs = dot(dir, F.sunDir); light += F.sunColor * (F.sun * sun_visible_vertex(rel) * (phase(cs, .80) * .55 + phase(cs, .2) * .15)); } if (q.y > 2 && F.lamps.x > 0) { let to = q - vec3f(clamp(q.x, -.5, .5), 1.95, .62); let d2 = dot(to, to) + .3; light += vec3f(1, .86, .66) * ((F.lamps.x + 1.5 * F.lamps.y) * 5 * exp(-(1 - to.y / sqrt(d2)) * 60) / d2); }
  let at = vec2f(end * (hl + hw + .5), side * (hw + .5)); let m = (a + b) * .5 + e * at.x + vec2f(-e.y, e.x) * at.y; o.pos = vec4f(m / hs, .5, 1); o.at = at; o.size = vec2f(hl, hw); o.dist = g.now.z; o.c = vec4f(light, min(hide * 6, .20) * sat(F.rain * 1.6) * edge * smoothstep(.35, 1.0, g.now.z)); return o;
}
@fragment fn rain_fragment(i: RainOut) -> @location(0) vec4f { let along = sat(1 - abs(i.at.x) / (i.size.x + i.size.y)); let across = sat(1 - abs(i.at.y) / i.size.y); let a = i.c.a * across * smoothstep(0, .35, along); if (a < .002 || solid_at(i.pos.xy * X.size.zw) < i.dist) { discard; } return vec4f(i.c.rgb * a, a); }
