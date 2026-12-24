// Things beside the road: marker posts, snow poles, tape, arrow boards, signs, fences, culverts, timber. Data: pipeline/stage/make_props.py (docs/stage.md). Comes after SHARED_GROUND.
struct PropsNode { lo: vec4f, size: vec4f }                                // box of 50 m of the stage, world
struct PropsPiece { foot: vec4f, a: vec4f, b: vec4f, c: vec4f }            // something that the car can knock over: foot at rest (world), w = 1 when it has moved; rows of its turn about the foot, w = how far the foot has moved
@group(2) @binding(0) var propsSampler: sampler;
@group(2) @binding(1) var propsBase: texture_2d<f32>;
@group(2) @binding(2) var propsNormal: texture_2d<f32>;
@group(2) @binding(3) var propsOrm: texture_2d<f32>;
@group(2) @binding(4) var<storage, read> propsNodes: array<PropsNode>;
@group(2) @binding(5) var<storage, read> propsPieces: array<PropsPiece>;

struct PropsVertex {
  @location(0) pos: vec4u,      // uint16x4: place in the box; piece << 6 | q
  @location(1) nrm: vec2f,      // snorm16x2, octahedral
  @location(2) tan: vec4f,      // snorm8x4: tangent (octahedral), sign of the bitangent, radius: > 0 round stick around the vertex, < 0 ribbon, 0 = plain surface
  @location(3) uv: vec2f,       // unorm16x2
  @location(4) at: vec4i,       // sint16x4: s * 20, d * 200, height above the ground * 100, smallest level of the pictures that is still clean * 100
}
struct PropsIn {
  @builtin(position) pos: vec4f,
  @location(0) rel: vec3f,
  @location(1) n: vec3f,
  @location(2) t: vec4f,
  @location(3) uv: vec2f,
  @location(4) place: vec3f,                          // s, d, height
  @location(5) k: vec3f,                              // share of the pixel that the thing covers, how much of the sky it sees, half of a torn tape: 0 or 1
  @location(6) @interpolate(flat) level: f32,         // smallest level of the pictures
}

fn props_turn(k: PropsPiece, v: vec3f) -> vec3f { return vec3f(dot(k.a.xyz, v), dot(k.b.xyz, v), dot(k.c.xyz, v)); }
/** Where a point of a piece is now. */
fn props_moved(k: PropsPiece, rel: vec3f) -> vec3f { if (k.foot.w == 0) { return rel; } let foot = k.foot.xyz - V.cam; return foot + vec3f(k.a.w, k.b.w, k.c.w) + props_turn(k, rel - foot); }
fn props_way(k: PropsPiece) -> vec3f { if (k.foot.w == 0) { return vec3f(0); } return vec3f(k.a.w, k.b.w, k.c.w) + props_turn(k, vec3f(0, 0, 1)) - vec3f(0, 0, 1); }

@vertex fn props_vs(v: PropsVertex, @builtin(instance_index) node: u32) -> PropsIn {
  let box = propsNodes[node]; let id = v.pos.w >> 6u; let q = f32(v.pos.w & 63u) / 63; let height = f32(v.at.z) * .01; var o: PropsIn;
  var rel = (box.lo.xyz - V.cam) + vec3f(v.pos.xyz) / 65535 * box.size.xyz; var n = oct_decode(v.nrm); var t = oct_decode(v.tan.xy); o.k = vec3f(1, 1, 0);
  if (id == 0u) { o.k.y = q; } else {
    let A = propsPieces[id - 1u];
    if (q == 0) { if (A.foot.w > 0) { rel = props_moved(A, rel); n = props_turn(A, n); t = props_turn(A, t); } }
    else {
      // wire or tape between two posts: follows both of them; when they are too far from each other it tears in the middle and its ends drop
      let B = propsPieces[id]; let gap = distance(props_way(A), props_way(B)); let ground = rel.z - height;
      if (gap > 1.3) {
        let far = q > .5; let end = sat(select(q, 1 - q, far) * 2); var K = A; if (far) { K = B; } o.k.z = f32(far);
        if (length(props_way(K)) > 1) { let foot = K.foot.xyz - V.cam; rel = props_moved(K, foot + (rel - foot) * vec3f(.15, .15, 1)); }                      // a short rest stays at the post that flies
        else { rel = props_moved(K, rel); rel.z = mix(rel.z, ground + .03, smoothstep(0, 1, end)); }
      }
      else if (A.foot.w + B.foot.w > 0) { rel = mix(props_moved(A, rel), props_moved(B, rel), q); }
    }
  }
  // thin things never get thinner than a pixel: they are drawn wider and cover only a part of it
  let code = v.tan.w * 127; var r = abs(code) * .0005; let ribbon = code < -.5;
  if (abs(code) > .5) {
    if (V.kind < 3) { let least = max(dot(V.forward, rel), V.near) * V.tanX * V.size.z * 1.05; if (r < least) { o.k.x = r / least; r = least; } }
    rel += select(n, t, ribbon) * r;
  }
  if (V.kind == 1) { let below = dot(V.mirrorClip.xyz, rel + V.cam) + V.mirrorClip.w; if (below < 0) { rel -= V.mirrorClip.xyz * below; } }
  o.pos = V.viewProj * vec4f(rel, 1); if (o.k.x < .05) { o.pos = vec4f(0, 0, -1, 1); }
  o.rel = rel; o.n = n; o.t = vec4f(t, v.tan.z); o.uv = v.uv; o.place = vec3f(f32(v.at.x) * .05, f32(v.at.y) * .005, height); o.level = f32(v.at.w) * .01; return o;
}

/** Noise whose values are spread evenly in every 3 x 3 pixels, the size of the window that the anti-aliasing looks at. */
fn props_noise(pix: vec2f) -> f32 { let p = floor(pix) + 5.588238 * f32(F.frame & 63u); return fract(52.9829189 * fract(dot(p, vec2f(.06711056, .00583715)))); }
/** Part of the footprint w around x where fract(x) > .5. */
fn props_wave(x: f32, w: f32) -> f32 { let a = x - w * .5; let b = x + w * .5; return ((floor(b) * .5 + max(fract(b) - .5, 0)) - (floor(a) * .5 + max(fract(a) - .5, 0))) / w; }

fn props_surface(i: PropsIn) -> Surface {
  // level of detail limited per picture, so that neighbours in the atlas do not bleed into each other
  let size = vec2f(textureDimensions(propsBase)); var dx = dpdx(i.uv); var dy = dpdy(i.uv); let a = length(dx * size); let b = length(dy * size); let level = log2(max(max(a, b) / min(max(a, b) / max(min(a, b), 1e-4), 8.0), 1e-4)); let k = exp2(min(i.level - level, 0)); dx *= k; dy *= k;
  let c = textureSampleGrad(propsBase, propsSampler, i.uv, dx, dy).rgb; let m = textureSampleGrad(propsNormal, propsSampler, i.uv, dx, dy).rg * 2 - 1; let r = textureSampleGrad(propsOrm, propsSampler, i.uv, dx, dy).rgb;
  var s = surface_default(); let N = normalize(i.n); let T = normalize(i.t.xyz - N * dot(i.t.xyz, N)); let B = cross(N, T) * sign(i.t.w); s.geo = N; s.albedo = c; s.normal = normalize(T * m.x + B * m.y + N * sqrt(max(1 - dot(m, m), .04))); s.ao = r.r * i.k.y; s.rough = max(r.g, .12); s.metal = r.b; return s;
}
/** Red and white tape: the stripes of the film, five per metre, slanted. Two-sided. */
fn props_ribbon(i: PropsIn) -> Surface { var s = surface_default(); let x = i.uv.x * 7 + i.uv.y * .63; s.albedo = mix(vec3f(.62, .62, .60), vec3f(.55, .025, .02), props_wave(x, max(fwidth(x), 1e-4))); s.rough = .35; let n = normalize(i.n); s.geo = select(-n, n, dot(n, i.rel) <= 0); s.normal = s.geo; return s; }

fn props_gone(i: PropsIn) -> bool { return (i.k.z > .001 && i.k.z < .999) || i.k.x < props_noise(i.pos.xy); }
fn props_lit(i: PropsIn, s: Surface) -> vec4f { return vec4f(shade(s, i.rel, ambient_fetch(i.place.xy, i.place.z), sun_visible(i.rel, s.geo, i.pos.xy), vec3f(0)), 1); }
@fragment fn props_fs(i: PropsIn) -> @location(0) vec4f { let s = props_surface(i); if (props_gone(i)) { discard; } return props_lit(i, s); }
@fragment fn props_tape_fs(i: PropsIn) -> @location(0) vec4f { let s = props_ribbon(i); if (props_gone(i)) { discard; } return props_lit(i, s); }

/** Mirror and cube: no bumps, no gloss. */
fn props_plain(i: PropsIn, c: vec3f, n: vec3f, ao: f32) -> vec4f {
  var o = c * ambient_eval(ambient_fetch(i.place.xy, i.place.z), n) * ao; if (F.sun > 0) { let NoL = dot(n, F.sunDir); if (NoL > 0) { o += F.sunColor * F.sun * sun_visible_vertex(i.rel) * NoL * c / PI; } } return vec4f(o, 1);
}
@fragment fn props_far(i: PropsIn) -> @location(0) vec4f { let c = textureSampleBias(propsBase, propsSampler, i.uv, 1).rgb; let ao = textureSampleBias(propsOrm, propsSampler, i.uv, 1).r * i.k.y; return props_plain(i, c, normalize(i.n), ao); }
@fragment fn props_tape_far(i: PropsIn) -> @location(0) vec4f { let s = props_ribbon(i); if (i.k.z > .001 && i.k.z < .999) { discard; } return props_plain(i, s.albedo, s.normal, 1); }
