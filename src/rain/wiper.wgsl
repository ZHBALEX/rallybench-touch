// The wiper as seen from the car: its parts with baked material, drawn into a layer of its own, and that layer smeared along the way of the blade during the exposure of the picture. Car space.
struct Part { m0: vec4f, m1: vec4f, m2: vec4f, lo: vec4f, size: vec4f }
struct WiperU {
  layer: mat4x4f,                          // car space to clip space of the layer
  full: mat4x4f,                           // car space to clip space of the picture
  eye: vec3f, bend: f32,
  envX: vec3f, lip: f32,                   // axes of the car in the space of the surroundings cube
  envY: vec3f, first: u32,
  envZ: vec3f, count: u32,
  sunDir: vec3f, sway: f32,                // way of the arm during the exposure, rad
  sunColor: vec3f, dense: f32,           // texels of the layer per pixel of the picture
  pivot: vec4f, up: vec4f, right: vec4f, axis: vec4f,        // frame of the spindle
  turn: vec4f,                             // cosine and sine of the angle of the arm; scales of the two shapes
  parts: array<Part, 4>,
}
@group(0) @binding(0) var<uniform> W: WiperU;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var env: texture_cube<f32>;
@group(0) @binding(3) var tBase: texture_2d<f32>;
@group(0) @binding(4) var tNrm: texture_2d<f32>;
@group(0) @binding(5) var tOrm: texture_2d<f32>;
@group(0) @binding(6) var<storage, read> shapes: array<vec2u>;
@group(0) @binding(7) var layer: texture_2d<f32>;

struct In { @builtin(vertex_index) vi: u32, @builtin(instance_index) id: u32, @location(0) pos: vec4f, @location(1) nrm: vec2f, @location(2) tan: vec4f, @location(3) uv: vec2f }
struct Out { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) t: vec4f, @location(3) uv: vec2f }
fn octa(e: vec2f) -> vec3f { var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0); return normalize(n); }
fn offset(k: u32) -> vec3f { let a = shapes[k]; return vec3f(f32(i32(a.x << 16u) >> 16u), f32(i32(a.x) >> 16u), f32(i32(a.y << 16u) >> 16u)); }
fn place(v: In) -> Out {
  let P = W.parts[v.id]; var p = P.lo.xyz + P.size.xyz * v.pos.xyz; if (v.id == 3u) { let k = v.vi - W.first; p += offset(k) * (W.turn.z * W.bend) + offset(k + W.count) * (W.turn.w * W.lip); }
  let q = vec4f(p, 1.0); var o: Out; o.p = vec3f(dot(P.m0, q), dot(P.m1, q), dot(P.m2, q)); let n = octa(v.nrm); let t = octa(v.tan.xy); o.n = vec3f(dot(P.m0.xyz, n), dot(P.m1.xyz, n), dot(P.m2.xyz, n)); o.t = vec4f(dot(P.m0.xyz, t), dot(P.m1.xyz, t), dot(P.m2.xyz, t), sign(v.tan.z)); o.uv = v.uv; return o;
}
@vertex fn part_layer(v: In) -> Out { var o = place(v); o.pos = W.layer * vec4f(o.p, 1.0); return o; }
@vertex fn part_full(v: In) -> Out { var o = place(v); o.pos = W.full * vec4f(o.p, 1.0); return o; }

/** Light from outside; towards the pane it is only what the glass mirrors and the dark cabin. */
fn around(d: vec3f, lod: f32) -> vec3f { let open = smoothstep(-0.35, 0.25, dot(d, W.axis.xyz)); return textureSampleLevel(env, smp, W.envX * d.x + W.envY * d.y + W.envZ * d.z, lod).rgb * mix(0.22, 1.0, open); }
@fragment fn paint(i: Out) -> @location(0) vec4f {
  let base = textureSample(tBase, smp, i.uv).rgb; let q = textureSample(tNrm, smp, i.uv).rgb; let m = textureSample(tOrm, smp, i.uv).rgb; let v = normalize(W.eye - i.p); let g = normalize(i.n); let t = normalize(i.t.xyz - g * dot(g, i.t.xyz)); let b = cross(g, t) * i.t.w;
  let k = q.xy * 2.0 - 1.0; var n = normalize(t * k.x + b * k.y + g * sqrt(max(1.0 - dot(k, k), 0.02))); if (dot(n, v) < 0.02) { n = normalize(n + v * (0.03 - dot(n, v))); } let ao = q.z; let c = max(dot(n, v), 0.02); let f0 = mix(vec3f(0.04), base, m.b); let rough = clamp(m.g, 0.05, 1.0);
  let f5 = pow(1.0 - c, 5.0); let r = reflect(-v, n); var o = base * (1.0 - m.b) * around(n, 5.0) * ao + around(r, rough * 6.0) * (f0 + (max(vec3f(1.0 - rough), f0) - f0) * f5) * mix(ao, 1.0, 0.25);
  let gc = max(dot(g, v), 0.02); let fc = (0.02 + 0.98 * pow(1.0 - gc, 5.0)) * m.r; o = mix(o, around(reflect(-v, g), 0.6) * mix(ao, 1.0, 0.2), fc);
  let l = W.sunDir; let nl = dot(n, l); if (nl > 0.0) { let h = normalize(l + v); let nh = max(dot(n, h), 0.0); let a2 = max(rough * rough * rough * rough, 0.0004); let d = nh * nh * (a2 - 1.0) + 1.0; o += W.sunColor * nl * ao * (base * (1.0 - m.b) * 0.3183 + f0 * min(a2 / (3.1416 * d * d) * 0.25 / max(c * nl, 0.05), 40.0)); let gh = max(dot(g, h), 0.0); let e = gh * gh * (0.0016 - 1.0) + 1.0; o += W.sunColor * nl * m.r * 0.02 * min(0.0016 / (3.1416 * e * e) * 0.25 / max(gc * nl, 0.05), 80.0); }
  // glints: no brighter than about twice the sky, else the blur of the shutter draws every single one out to a bright line
  let sky = textureSampleLevel(env, smp, W.envZ, 6.0).rgb; let top = 2.0 * max(sky.r, max(sky.g, sky.b)) + 0.02; o *= top / (top + max(max(o.r, max(o.g, o.b)) - top, 0.0));
  return vec4f(o, 1.0);
}

// ---------------------------------------------------------------- over the picture
struct Fan { @builtin(position) pos: vec4f, @location(0) q: vec2f }
fn plane(q: vec2f) -> vec4f { return vec4f(W.pivot.xyz + W.up.xyz * q.x + W.right.xyz * q.y + W.axis.xyz * 0.014, 1.0); }
/** Rectangle around everything that the wiper has touched during the exposure. q.x along the arm, q.y across, metres. */
@vertex fn fan(@builtin(vertex_index) k: u32) -> Fan {
  let h = 0.07 + 0.76 * sin(min(abs(W.sway) * 0.5, 1.4)); let a = vec2f(mix(-0.05, 0.76, f32(k & 1u)), mix(-h, h, f32(k >> 1u))); var o: Fan; o.q = vec2f(a.x * W.turn.x - a.y * W.turn.y, a.x * W.turn.y + a.y * W.turn.x); o.pos = W.full * plane(o.q); o.pos.z = o.pos.w * 0.5; return o;
}
@fragment fn smear(i: Fan) -> @location(0) vec4f {
  // One sample per pixel of the way, always at the same places: nothing averages this picture afterwards, so no pattern of samples may show. Longer ways read blurred levels of the layer.
  let px = 1.0 / max(length(dpdx(i.q)) + length(dpdy(i.q)), 1e-6) * 2.0; let way = abs(W.sway) * length(i.q) * px; let n = clamp(ceil(way), 1.0, 24.0); let lod = max(log2(way / n * W.dense), 0.0); var s = vec4f(0.0);
  for (var k = 0.0; k < n; k += 1.0) {
    let a = ((k + 0.5) / n - 0.5) * W.sway; let c = cos(a); let d = sin(a); let p = W.layer * plane(vec2f(i.q.x * c - i.q.y * d, i.q.x * d + i.q.y * c)); let uv = vec2f(p.x, -p.y) / p.w * 0.5 + 0.5; if (all(uv > vec2f(0.0)) && all(uv < vec2f(1.0))) { s += textureSampleLevel(layer, smp, uv, lod); }
  }
  s /= n; if (s.a < 0.002) { discard; } return s;
}
