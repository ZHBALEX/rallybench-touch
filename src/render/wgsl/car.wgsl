// The car: vertices, light, materials. Needs car_common in front of it.
struct SetU { prt: array<vec4f, 6>, ind: array<vec4f, 6>, fill: f32, emit: f32, inside: f32, plain: f32, morphFirst: u32, morphCount: u32, morphScale: f32, morphAngles: u32, gripFirst: u32, gripCount: u32 }
@group(2) @binding(0) var tBase: texture_2d<f32>;
@group(2) @binding(1) var tNrm: texture_2d<f32>;
@group(2) @binding(2) var tOrm: texture_2d<f32>;
@group(2) @binding(3) var tPrt: texture_2d_array<f32>;
@group(2) @binding(4) var tInd: texture_2d_array<f32>;
@group(2) @binding(5) var tEmit: texture_2d<f32>;
@group(2) @binding(6) var tFill: texture_2d<f32>;
@group(2) @binding(7) var<uniform> U: SetU;
@group(2) @binding(8) var<storage, read> morphPos: array<vec2u>;
@group(2) @binding(9) var<storage, read> morphNrm: array<u32>;

struct CarIn { @builtin(vertex_index) vi: u32, @builtin(instance_index) id: u32, @location(0) pos: vec4f, @location(1) nrm: vec2f, @location(2) tan: vec4f, @location(3) uv: vec2f }
struct CarOut { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) normal: vec3f, @location(2) tangent: vec4f, @location(3) uv: vec2f, @location(4) @interpolate(flat) id: u32, @location(5) rel: vec3f, @location(6) was: vec3f }   // was: where this point has been one frame ago, car space of then

fn apply(n: Node, p: vec3f) -> vec3f { let q = vec4f(p, 1); return vec3f(dot(n.m0, q), dot(n.m1, q), dot(n.m2, q)); }
fn turn(n: Node, v: vec3f) -> vec3f { return vec3f(dot(n.m0.xyz, v), dot(n.m1.xyz, v), dot(n.m2.xyz, v)); }
struct Local { p: vec3f, n: vec3f }
fn morphs(v: CarIn) -> bool { return U.morphCount > 0u && v.vi >= U.morphFirst && v.vi < U.morphFirst + U.morphCount; }
/** The driver hangs on bones: x = number of the first of two, y = share of the second one; x = 0: a part of the car. */
fn bone(v: CarIn) -> vec2f { let c = u32(v.pos.w * 65535 + .5); let k = c >> 13u; if (k == 0u) { return vec2f(0); } let s = min(f32(c & 8191u) / 1024, 6.999); return vec2f(56 + f32(k) * 8 + floor(s), fract(s)); }
/** Steering shape of this point: the right sleeve leaves the wheel with the hand, from the shoulder on more and more. */
fn shape(v: CarIn, steer: f32, arm: f32) -> f32 { let c = u32(v.pos.w * 65535 + .5); return clamp(select(steer, mix(steer, arm, smoothstep(1.0, 3.0, f32(c & 8191u) / 1024)), (c >> 13u) == 1u), 0, f32(U.morphAngles) - 1.001); }
fn offset(i: u32) -> vec3f { let a = morphPos[i]; return vec3f(f32(i32(a.x << 16u) >> 16u), f32(i32(a.x) >> 16u), f32(i32(a.y << 16u) >> 16u)); }
fn normal_at(i: u32) -> vec3f { return oct_decode(unpack4x8snorm(morphNrm[i >> 1u] >> ((i & 1u) * 16u)).xy); }
fn grips(v: CarIn) -> bool { return U.gripCount > 0u && v.vi >= U.gripFirst && v.vi < U.gripFirst + U.gripCount; }
fn grip_at(v: CarIn, k: u32) -> u32 { return U.morphAngles * U.morphCount + k * U.gripCount + v.vi - U.gripFirst; }
/** Place before the bones: sleeves, gloves and belts follow the steering wheel, the right glove also what the hand holds. */
fn posed(v: CarIn, N: Node, steer: f32, arm: f32, grip: vec4f) -> vec3f {
  let p = N.lo.xyz + N.size.xyz * v.pos.xyz; if (!morphs(v)) { return p; }
  let k = shape(v, steer, arm); let a = u32(k); let i = a * U.morphCount + v.vi - U.morphFirst; var d = mix(offset(i), offset(i + U.morphCount), k - f32(a));
  if (grips(v)) { let w = grip.x + grip.y + grip.z; if (w > 0) { d = d * (1 - w) + offset(grip_at(v, 0u)) * grip.x + offset(grip_at(v, 1u)) * grip.y + offset(grip_at(v, 2u)) * grip.z; } } return p + d * U.morphScale;
}
fn local(v: CarIn, N: Node) -> Local {
  var o: Local; o.p = posed(v, N, C.steer, C.arm, C.grip); o.n = oct_decode(v.nrm); if (!morphs(v)) { return o; }
  let k = shape(v, C.steer, C.arm); let a = u32(k); let i = a * U.morphCount + v.vi - U.morphFirst; var n = mix(normal_at(i), normal_at(i + U.morphCount), k - f32(a)); let g = C.grip; let w = g.x + g.y + g.z;
  if (w > 0 && grips(v)) { n = n * (1 - w) + normal_at(grip_at(v, 0u)) * g.x + normal_at(grip_at(v, 1u)) * g.y + normal_at(grip_at(v, 2u)) * g.z; } o.n = normalize(n); return o;
}
fn placed(v: CarIn, N: Node, p: vec3f) -> vec3f { let b = bone(v); if (b.x == 0) { return apply(N, p); } let i = u32(b.x); return mix(apply(nodes[i], p), apply(nodes[i + 1u], p), b.y); }
fn turned(v: CarIn, N: Node, n: vec3f) -> vec3f { let b = bone(v); if (b.x == 0) { return turn(N, n); } let i = u32(b.x); return normalize(mix(turn(nodes[i], n), turn(nodes[i + 1u], n), b.y)); }
fn back(n: Node, p: vec3f) -> vec3f { let q = vec4f(p, 1); return vec3f(dot(n.p0, q), dot(n.p1, q), dot(n.p2, q)); }
/** Where the point was one frame ago, car space of then. */
fn was(v: CarIn, N: Node, p: vec3f) -> vec3f {
  var a = p; if (morphs(v) && (C.steerPrev != C.steer || C.armPrev != C.arm || any(C.gripPrev != C.grip))) { a = posed(v, N, C.steerPrev, C.armPrev, C.gripPrev); }
  let b = bone(v); if (b.x == 0) { return back(N, apply(N, a)); } let i = u32(b.x); return mix(back(nodes[i], a), back(nodes[i + 1u], a), b.y);
}
@vertex fn car_vertex(v: CarIn) -> CarOut {
  let N = nodes[v.id & 255u]; let l = local(v, N); var o: CarOut; o.p = placed(v, N, l.p); o.normal = turned(v, N, l.n); o.tangent = vec4f(turned(v, N, oct_decode(v.tan.xy)), sign(v.tan.z)); o.uv = v.uv; o.id = v.id; o.rel = to_world(o.p - C.cam); if (V.kind == 1) { o.rel = to_world(o.p) + (F.carPos - V.cam); } o.pos = V.viewProj * vec4f(o.rel, 1);
  o.was = was(v, N, l.p); return o;
}
/** Second target of the cabin: how far the point has moved in the picture since the last frame, without the jitter. */
struct Two { @location(0) color: vec4f, @location(1) step: vec2f }
fn moved(i: CarOut) -> vec2f { let a = V.viewProjStill * vec4f(i.rel, 1); let b = C.prevClip * vec4f(i.was, 1); if (b.w <= 0) { return vec2f(0); } return vec2f(a.x / a.w - b.x / b.w, b.y / b.w - a.y / a.w) * .5; }
@vertex fn car_depth(v: CarIn) -> @builtin(position) vec4f { let N = nodes[v.id & 255u]; return C.shadow * vec4f(placed(v, N, local(v, N).p), 1); }

// ---------------------------------------------------------------- light
struct Lit { diffuse: vec3f, spec: vec3f, open: f32 }
/** The same for a set without light maps (meta.plain): every lobe that the surface faces lights it, less the occlusion ao (blue of the normal map). */
fn plain_light(n: vec3f, g: vec3f, v: vec3f, rough: f32, NoV: f32, ao: f32) -> Lit {
  var o: Lit; let a2 = min(rough * rough * rough * rough + .035, 1.0); var W = 0.0;
  for (var i = 0u; i < 24u; i++) {
    let l = lobes[24u + i].xyz; let T = max(.7 * dot(n, l) + .3 * dot(g, l) + .12, 0) * array<f32, 3>(1.0, 1.25, 1.0)[i >> 3u]; if (T <= 0) { continue; } W += T; let e = lobes[72u + i].rgb * T; o.diffuse += e;
    let NoL = max(dot(n, l), .08); let h = normalize(l + v); let NoH = sat(dot(n, h)); let d = (NoH * a2 - NoH) * NoH + 1; let G = .5 / (NoL * sqrt(NoV * NoV * (1 - a2) + a2) + NoV * sqrt(NoL * NoL * (1 - a2) + a2)); let m = 1 - sat(dot(v, h)); let m2 = m * m; o.spec += e * (a2 / (d * d) * G) * (1 + (24.0 * m2 * m2 * m));
  }
  let k = ao / max(W, 1e-4); o.diffuse *= k; o.spec *= k; o.open = ao; return o;
}
/** Light from the 24 lobes: soft part and wide highlights. n with bump, g without. */
fn lobe_light(uv: vec2f, n: vec3f, g: vec3f, v: vec3f, rough: f32, NoV: f32) -> Lit {
  var o: Lit; let a2 = min(rough * rough * rough * rough + .035, 1.0); var D = vec3f(0); var W = 0.0; var open = 0.0; let first = select(72u, 0u, U.inside > .5);
  for (var k = 0u; k < 8u; k++) {
    let q = textureSample(tPrt, linearClamp, uv, k).rgb;
    for (var c = 0u; c < 3u; c++) {
      let i = k * 3u + c; let T = q[c] * q[c] * U.prt[i >> 2u][i & 3u]; let L = lobes[first + i]; let l = lobes[24u + i].xyz; let e = L.rgb * T; o.diffuse += e; let w = L.w * T; D += l * w; W += w; open += T;
      let NoL = max(dot(n, l), .08); let h = normalize(l + v); let NoH = sat(dot(n, h)); let d = (NoH * a2 - NoH) * NoH + 1; let G = .5 / (NoL * sqrt(NoV * NoV * (1 - a2) + a2) + NoV * sqrt(NoL * NoL * (1 - a2) + a2)); let m = 1 - sat(dot(v, h)); let m2 = m * m;
      o.spec += e * (a2 / (d * d) * G) * (1 + (24.0 * m2 * m2 * m));                                     // PI of the irradiance and 1 / PI of D cancel; the bracket is Fresnel relative to f0 = .04
    }
  }
  // the bump turns the surface towards or away from where the light comes from
  let len = length(D); let f = len / max(W, 1e-6); if (len > 1e-7) { let d = D / len; o.diffuse *= max((1 - f) + f * max(dot(n, d), 0), .05) / max((1 - f) + f * max(dot(g, d), 0), .15); }
  o.open = open; return o;
}
fn indirect_sun(uv: vec2f) -> vec3f { var s = vec3f(0); for (var k = 0u; k < 8u; k++) { let q = textureSample(tInd, linearClamp, uv, k).rgb; let t = q * q; s += lobes[48u + k * 3u].rgb * (t.r * U.ind[(k * 3u) >> 2u][(k * 3u) & 3u]) + lobes[49u + k * 3u].rgb * (t.g * U.ind[(k * 3u + 1u) >> 2u][(k * 3u + 1u) & 3u]) + lobes[50u + k * 3u].rgb * (t.b * U.ind[(k * 3u + 2u) >> 2u][(k * 3u + 2u) & 3u]); } return s; }

/** n = normal with bump, g = without, r = the one for which the light maps were baked (differs from g only where the metal is bent) */
struct Mat { base: vec3f, coat: f32, n: vec3f, rough: f32, g: vec3f, metal: f32, cavity: f32, r: vec3f }
fn material(i: CarOut) -> Mat {
  var m: Mat; let b = textureSampleBias(tBase, linearClamp, i.uv, -.5); let q = textureSampleBias(tNrm, linearClamp, i.uv, -.5); let o = textureSampleBias(tOrm, linearClamp, i.uv, -.5); m.base = b.rgb; m.coat = o.r; m.rough = clamp(o.g, .03, 1); m.metal = o.b; m.cavity = q.b;
  m.g = normalize(i.normal); m.r = m.g; let t = normalize(i.tangent.xyz - m.g * dot(m.g, i.tangent.xyz)); let bt = cross(m.g, t) * i.tangent.w; let k = q.rg * 2 - 1; let z = sqrt(max(1 - dot(k, k), .02)); m.n = normalize(t * k.x + bt * k.y + m.g * z); return m;
}
/** Everything that reaches the eye from a point of the car. */
fn car_shade(i: CarOut, m: Mat) -> vec3f {
  let v = normalize(to_car(-i.rel)); var n = m.n; if (dot(n, v) < .02) { n = normalize(n + v * (.02 - dot(n, v)) * 1.02); } let NoV = max(dot(n, v), .02); let F0 = mix(vec3f(.04), m.base, m.metal); let body = m.base * (1 - m.metal);
  var L: Lit; if (U.plain > .5) { L = plain_light(n, m.g, v, m.rough, NoV, m.cavity); } else { L = lobe_light(i.uv, n, m.r, v, m.rough, NoV); } var soft = L.diffuse; let inside = U.inside > .5; let fq = textureSample(tFill, linearClamp, i.uv).rgb; soft += fq * fq * U.fill * C.fill;
  if (C.sun > 0) { soft += indirect_sun(i.uv) * C.sun; }
  let r = reflect(-v, n); let hor = sat(1 + 1.2 * dot(r, m.g)); let eb = env_brdf(m.rough, NoV); var mirror: vec3f; let occ = m.cavity * hor * hor;
  if (inside) { mirror = inside_mirror(i.p, r, m.rough) * occ; } else { mirror = outside_mirror(r, m.rough) * occ * sat(L.open * 1.15 + .05); }
  let film = select(.04 + .65 * (1 - m.coat), .06, inside);                                                      // outside the clear coat gets dull where mud lies on it
  // sharp reflections from the picture of the surroundings, wide ones from the lobes, which know what is hidden from this very point
  let wide = smoothstep(.28, .5, m.rough) * select(.0, 1.0, inside); let F1 = F0 * eb.x + eb.y; var c = body * soft * mix(1, m.cavity, .6) + mix(mirror * F1, L.spec * F0 * mix(1, m.cavity, .8) + mirror * F1 * .35, wide);
  if (m.coat > .01) { let gn = normalize(mix(m.n, m.g, .7)); let rc = reflect(-v, gn); let NgV = max(dot(gn, v), .02); let f = fresnel1(.04, NgV) * m.coat; var w: vec3f; if (inside) { w = inside_mirror(i.p, rc, film); } else { w = outside_mirror(rc, film) * sat(L.open * 1.3 + .1); } c = c * (1 - f) + w * f * sat(1 + dot(rc, m.g)); }
  if (C.sun > 0) {
    let l = C.sunDir; let NoL = dot(n, l); if (NoL > 0 && dot(m.g, l) > -.05) {
      let sh = own_shadow(i.p, m.g, i.pos.xy); if (sh > .002) { let h = normalize(l + v); let e = C.sunColor * C.sun * sh * NoL * sun_visible(i.rel, vec3f(0), i.pos.xy); c += e * (body / PI + fresnel(F0, sat(dot(v, h))) * ggx(sat(dot(n, h)), NoL, NoV, max(m.rough, .09))); if (m.coat > .01) { let hc = sat(dot(m.g, h)); c += e * m.coat * fresnel1(.04, sat(dot(v, h))) * ggx(hc, max(dot(m.g, l), .01), NoV, max(film, .1)); } }
    }
  }
  return c;
}
/** Alpha of the picture = which part of the car this is, for the anti-aliasing: (node + 1) / 64. Parts that hang loose (nodes from 64 on) go with the bodywork, those on the road (bit 22) belong to the world. */
fn tag(i: CarOut) -> f32 { let k = i.id & 255u; return select(select(f32(k + 1u) / 64.0, .5, k >= 64u), 1.0, ((i.id >> 22u) & 1u) == 1u); }

fn shade_opaque(i: CarOut) -> vec4f { let m = material(i); var c = car_shade(i, m); if (U.emit > 0) { c += textureSample(tEmit, linearClamp, i.uv).rgb * U.emit; } return vec4f(c, tag(i)); }
fn shade_cutout(i: CarOut) -> vec4f { let m = material(i); let a = textureSample(tBase, linearClamp, i.uv).a; let c = car_shade(i, m); if (a < .5) { discard; } return vec4f(c, tag(i)); }
fn shade_emissive(i: CarOut) -> vec4f { let m = material(i); return vec4f(car_shade(i, m) + textureSample(tEmit, linearClamp, i.uv).rgb * max(U.emit, 1), tag(i)); }
fn shade_screen(i: CarOut) -> vec4f { let c = textureSample(screenTex, linearClamp, i.uv).rgb; let v = normalize(C.cam - i.p); let n = normalize(i.normal); let f = fresnel1(.04, max(dot(n, v), .02)); return vec4f(c * C.screenGain + inside_mirror(i.p, reflect(-v, n), .12) * f, tag(i)); }
fn shade_led(i: CarOut) -> vec4f {
  let k = (i.id >> 8u) & 255u; let on = f32((C.leds >> k) & 1u); let col = select(select(vec3f(2.2, .033, .011), vec3f(1.8, .576, .018), k < 8u), vec3f(.032, 1.6, .096), k < 5u); let v = normalize(C.cam - i.p); let n = normalize(i.normal); let f = max(dot(n, v), 0.0);
  return vec4f(col * (on * (.35 + .65 * f) + .004) + inside_mirror(i.p, reflect(-v, n), .2) * .05, tag(i));
}
fn shade_mirror(i: CarOut) -> vec4f { let v = normalize(C.cam - i.p); let n = normalize(i.normal); return vec4f(outside_mirror(reflect(-v, n), .03) * .75, tag(i)); }
fn shade_lamp(i: CarOut) -> vec4f { let m = material(i); var c = car_shade(i, m); let q = (i.id >> 8u) & 255u; let on = select(0.0, F.lamps[(q - 1u) & 3u], q > 0u && q < 5u); c += select(textureSample(tEmit, linearClamp, i.uv).rgb * max(U.emit, 1), beside_lens(i.p, normalize(C.cam - i.p)), q == 1u || q == 2u) * on; return vec4f(c, tag(i)); }
/** Iridium visor of the helmet: an opaque mirror whose colour changes with the angle. The atlas holds the colour seen straight on, with dust and scratches. */
fn iridium(facing: f32) -> vec3f { return mix(mix(vec3f(.27, .285, .31), vec3f(.30, .33, .40), sat(facing / .45)), mix(vec3f(.40, .40, .54), vec3f(.62, .60, .66), sat((facing - .78) / .22)), smoothstep(.45, .78, facing)); }
fn shade_visor(i: CarOut) -> vec4f {
  var m = material(i); let v = normalize(C.cam - i.p); let k = iridium(1 - pow(max(dot(m.n, v), 0), .84)) / vec3f(.27, .285, .31); m.base = min(m.base * k, vec3f(1)); m.metal = 1; m.coat = 0; return vec4f(car_shade(i, m), tag(i));
}
/** Panes. Seen from outside they carry dirt and stickers: orm.r = how much of the glass is covered, base = the colour of that. */
fn shade_glass(i: CarOut) -> vec4f {
  let v = normalize(C.cam - i.p); var n = normalize(i.normal); if (dot(n, v) < 0) { n = -n; } let NoV = max(dot(n, v), .02); let t = textureSample(tBase, linearClamp, i.uv); let r = reflect(-v, n);
  if (U.inside > .5) { let f = fresnel1(.04, NoV) * 1.8; var c: vec3f; if (dot(C.cam - C.panoPos, C.cam - C.panoPos) < 1.4) { c = inside_mirror(i.p, r, .04); } else { c = outside_mirror(r, .02); } return vec4f(c * f, sat(f + .08)); }
  let print = ((i.id >> 8u) & 255u) == 1u; let cover = textureSample(tOrm, linearClamp, i.uv).r; let f = fresnel1(.04, NoV) * select(1.8, 1.0, print); let L = lobe_light(i.uv, n, n, v, .6, NoV);
  var c = t.rgb * L.diffuse * cover + outside_mirror(r, .02 + .5 * cover) * f * sat(L.open * 1.3 + .1);
  if (C.sun > 0) { let l = C.sunDir; let NoL = dot(n, l); if (NoL > 0) { let e = C.sunColor * C.sun * NoL * sun_visible(i.rel, vec3f(0), i.pos.xy); let h = normalize(l + v); c += e * (t.rgb * cover / PI + f * ggx(sat(dot(n, h)), NoL, NoV, .06 + .4 * cover)); } }
  return vec4f(c, 1 - (1 - cover) * (1 - sat(f)) * select(.91, 1.0, print));
}

// every kind for one target (world, bonnet) and for two (cabin: colour and movement)
@fragment fn car_opaque(i: CarOut) -> @location(0) vec4f { return shade_opaque(i); }
@fragment fn car_opaque_two(i: CarOut) -> Two { return Two(shade_opaque(i), moved(i)); }
@fragment fn car_cutout(i: CarOut) -> @location(0) vec4f { return shade_cutout(i); }
@fragment fn car_cutout_two(i: CarOut) -> Two { return Two(shade_cutout(i), moved(i)); }
@fragment fn car_emissive(i: CarOut) -> @location(0) vec4f { return shade_emissive(i); }
@fragment fn car_emissive_two(i: CarOut) -> Two { return Two(shade_emissive(i), moved(i)); }
@fragment fn car_screen(i: CarOut) -> @location(0) vec4f { return shade_screen(i); }
@fragment fn car_screen_two(i: CarOut) -> Two { return Two(shade_screen(i), moved(i)); }
@fragment fn car_led(i: CarOut) -> @location(0) vec4f { return shade_led(i); }
@fragment fn car_led_two(i: CarOut) -> Two { return Two(shade_led(i), moved(i)); }
@fragment fn car_mirror(i: CarOut) -> @location(0) vec4f { return shade_mirror(i); }
@fragment fn car_mirror_two(i: CarOut) -> Two { return Two(shade_mirror(i), moved(i)); }
@fragment fn car_lamp(i: CarOut) -> @location(0) vec4f { return shade_lamp(i); }
@fragment fn car_lamp_two(i: CarOut) -> Two { return Two(shade_lamp(i), moved(i)); }
@fragment fn car_visor(i: CarOut) -> @location(0) vec4f { return shade_visor(i); }
@fragment fn car_visor_two(i: CarOut) -> Two { return Two(shade_visor(i), moved(i)); }
@fragment fn car_glass(i: CarOut) -> @location(0) vec4f { return shade_glass(i); }
/** Only the alpha of the picture: lettering and thick dirt on the panes move with the car, what one sees through the glass does not. */
@fragment fn car_print(i: CarOut) -> @location(0) vec4f { if (textureSample(tOrm, linearClamp, i.uv).r < .5) { discard; } return vec4f(0, 0, 0, .5); }
