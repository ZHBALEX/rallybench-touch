// The two passes at full size. common.wgsl is put in front.
//   negative   lateral colour, exposure, local contrast, scattered light, halation, vignette -> what the three layers of the film receive, in stops
//   print      edge effect of the emulsion, soft corners, grain, density curve and hues (colour table) -> finished picture
//   quick      both in one pass without the expensive parts (quality 0)
@group(0) @binding(0) var<uniform> F: Film;
@group(0) @binding(1) var<storage, read> iris_now: Iris;
@group(0) @binding(2) var picture: texture_2d<f32>;
@group(0) @binding(3) var guide: texture_2d<f32>;
@group(0) @binding(4) var window: texture_2d<f32>;
@group(0) @binding(5) var glare: texture_2d<f32>;
@group(0) @binding(6) var lin: sampler;
@group(0) @binding(7) var table: texture_3d<f32>;
@group(0) @binding(8) var pattern: texture_2d<f32>;

override SAME_SIZE = true;       // picture in and out have the same size: green needs no interpolation
override ENCODED = true;         // false: the target converts to sRGB itself

struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn full(@builtin(vertex_index) i: u32) -> V { let p = vec2f(f32((i << 1) & 2), f32(i & 2)); return V(vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1), p); }

/** Catmull-Rom interpolation with five bilinear samples (the four corners of the 4 x 4 field weigh almost nothing). */
fn cubic(uv: vec2f) -> vec3f {
  let n = F.size.xy; let p = uv * n; let m = floor(p - .5) + .5; let f = p - m;
  let w0 = f * (-.5 + f * (1 - .5 * f)); let w1 = 1 + f * f * (-2.5 + 1.5 * f); let w2 = f * (.5 + f * (2 - 1.5 * f)); let w3 = f * f * (-.5 + .5 * f);
  let w = w1 + w2; let q = (m + w2 / w) / n; let l = (m - 1) / n; let r = (m + 2) / n;
  let s = textureSampleLevel(picture, lin, q, 0).rgb * (w.x * w.y) + textureSampleLevel(picture, lin, vec2f(l.x, q.y), 0).rgb * (w0.x * w.y) + textureSampleLevel(picture, lin, vec2f(r.x, q.y), 0).rgb * (w3.x * w.y)
    + textureSampleLevel(picture, lin, vec2f(q.x, l.y), 0).rgb * (w.x * w0.y) + textureSampleLevel(picture, lin, vec2f(q.x, r.y), 0).rgb * (w.x * w3.y);
  let c = s / (w.x * w.y + (w0.x + w3.x) * w.y + w.x * (w0.y + w3.y)); if (broken(c)) { return textureLoad(picture, vec2i(clamp(p, vec2f(0), n - 1)), 0).rgb; } return c;
}

fn exposed(c: vec3f, row: vec3f, k: vec2f, closed: f32) -> f32 {
  let q = safe(c); let e = iris_now.ev + GREY; let l = max(log2(max(dot(q, F.light.xyz), 1e-9)) + e, -13.137); return max(dot(q, row), 0.0) * iris_now.gain * exp2(dodge(F.dodge, l, k, e, closed));
}

/** Sharp picture and scattered light together, halation, then the exposure of the layers in stops from middle grey. */
fn receive(p: vec3f, g: vec4f, stops: f32) -> vec3f {
  var t = p * F.glare.x + g.rgb + g.a * F.glare.y * vec3f(1, .28, 0); let k = max(dot(p, LUM) - .55, 0.0) * F.glare.y; t.r = max(t.r - k, t.r * .5); t.g = max(t.g - k * .28, t.g * .5);
  return log2(max(vec3f(dot(F.layers[0].xyz, t), dot(F.layers[1].xyz, t), dot(F.layers[2].xyz, t)), vec3f(1e-6))) + GREY + stops;
}
/** 0 in the middle, 1 in the corners. */
fn corner(uv: vec2f) -> f32 { let p = (uv * 2 - 1) * vec2f(F.size.z, F.size.w); return dot(p, p) / dot(F.size.zw, F.size.zw); }
fn mean(e: vec3f) -> f32 { return dot(e, vec3f(F.fade.zw, 1 - F.fade.z - F.fade.w)); }

@fragment
fn negative(v: V) -> @location(0) vec4f {
  let d = v.uv - .5; let k = textureSampleLevel(guide, lin, v.uv, 0).xy; let closed = F.hot.z * textureSampleLevel(window, lin, .5 + d * F.pane.xy, 0).x; var p: vec3f;
  p.r = exposed(cubic(.5 + d * (1 - F.frame.w)), F.white[0].xyz, k, closed); p.b = exposed(cubic(.5 + d * (1 + F.frame.w)), F.white[2].xyz, k, closed);
  if (SAME_SIZE) { p.g = exposed(textureLoad(picture, vec2i(v.pos.xy), 0).rgb, F.white[1].xyz, k, closed); } else { p.g = exposed(cubic(v.uv), F.white[1].xyz, k, closed); }
  let r = corner(v.uv); let e = receive(p, textureSampleLevel(glare, lin, v.uv * F.place.xy + F.place.zw, 0), -F.frame.x * r * (1.25 - .25 * r)); return vec4f(e, mean(e));
}

/** Density curve, hues and sRGB encoding. e = exposure of the layers in stops. The layers hold each other back, which deepens colour like density does; it fades out towards the highlights, so lamps burn to white. */
fn develop(e: vec3f) -> vec3f {
  let l = mean(e); let z = F.bend.z * (e + F.bend.w * saturate((F.fade.x - l) * F.fade.y) * (e - l)); let up = z > vec3f(0); let q = z * select(vec3f(F.bend.x), vec3f(F.bend.y), up);
  let u = F.table.x + select(vec3f(F.table.y), vec3f(F.table.z), up) * q * inverseSqrt(1 + q * q); return textureSampleLevel(table, lin, (u * (F.table.w - 1) + .5) / F.table.w, 0).rgb;
}
fn noise(at: vec2u, i: u32) -> f32 { let t = F.tile[i / 2]; let o = select(t.xy, t.zw, (i & 1) == 1); return textureLoad(pattern, (at + o) & vec2u(511), 0).x; }
fn grain(at: vec2u, l: f32) -> vec3f { let n = vec3f(noise(at, 0), noise(at, 1), noise(at, 2)); return (n * F.own.xyz + (n.x + n.y + n.z) * F.grain.y) * F.grain.x * (1 + .55 * saturate((-1.5 - l) / 4)); }     // thin parts of the negative are grainier
fn finish(c: vec3f, at: vec2u) -> vec4f { let q = c + noise(at, 3) * F.grain.w; if (ENCODED) { return vec4f(q, 1); } let s = max(q, vec3f(0)); return vec4f(select(pow((s + .055) / 1.055, vec3f(2.4)), s / 12.92, s <= vec3f(.04045)), 1); }

@group(0) @binding(2) var layers: texture_2d<f32>;
@fragment
fn print(v: V) -> @location(0) vec4f {
  let at = vec2i(v.pos.xy); let e = textureLoad(layers, at, 0); let o = F.soft.yz / F.size.zw; let q = F.soft.zy / F.size.zw; let r = corner(v.uv); let edge = smoothstep(.30, 1.0, r);
  // The difference to a bell curve over 5 x 5 pixels sharpens the middle of the picture and softens the corners. Four samples between the pixels, set like a pinwheel, weigh 16 of the 24 neighbours exactly as the bell curve does; the others hardly count
  let near = textureSampleLevel(layers, lin, v.uv + o, 0).a + textureSampleLevel(layers, lin, v.uv - o, 0).a + textureSampleLevel(layers, lin, v.uv + vec2f(-q.x, q.y), 0).a + textureSampleLevel(layers, lin, v.uv + vec2f(q.x, -q.y), 0).a;
  let d = clamp((4 * e.a - near) * F.soft.x, -.5, .5) * (F.frame.z * (1 - edge) - F.frame.y * edge);
  return finish(develop(e.rgb + d + grain(vec2u(at), e.a)), vec2u(at));
}

@fragment
fn quick(v: V) -> @location(0) vec4f {
  let q = safe(textureSampleLevel(picture, lin, v.uv, 0).rgb); let l = max(log2(max(dot(q, F.light.xyz), 1e-9)) + iris_now.ev + GREY, -13.137); let closed = F.hot.z * textureSampleLevel(window, lin, .5 + (v.uv - .5) * F.pane.xy, 0).x;
  let p = max(vec3f(dot(F.white[0].xyz, q), dot(F.white[1].xyz, q), dot(F.white[2].xyz, q)), vec3f(0)) * iris_now.gain * exp2(dodge(F.dodge, l, vec2f(1, 0), 0, closed));          // opens the shadows by the brightness of the pixel itself
  let r = corner(v.uv); let e = receive(p, textureSampleLevel(glare, lin, v.uv * F.place.xy + F.place.zw, 0), -F.frame.x * r * (1.25 - .25 * r)); let at = vec2u(v.pos.xy); return finish(develop(e + grain(at, mean(e))), at);
}
