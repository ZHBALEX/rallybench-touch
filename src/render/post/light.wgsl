// Everything that is calculated on small pictures: brightness map, exposure, guide for the local contrast, glare. common.wgsl is put in front.
@group(0) @binding(0) var<uniform> F: Film;
@group(0) @binding(1) var<storage, read_write> I: Iris;
@group(0) @binding(1) var<storage, read> iris_now: Iris;
@group(0) @binding(2) var a: texture_2d<f32>;
@group(0) @binding(3) var b: texture_2d<f32>;
@group(0) @binding(4) var c: texture_2d<f32>;
@group(0) @binding(5) var lin: sampler;
@group(0) @binding(6) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var<storage, read_write> sums: array<vec2f>;
@group(0) @binding(8) var<uniform> weight: vec4f;
@group(0) @binding(9) var<storage, read> far_kernel: array<vec2f>;

// ---------------------------------------------------------------- the picture 360 rows high: mean colour, mean log2 brightness
@compute @workgroup_size(8, 8)
fn reduce(@builtin(global_invocation_id) id: vec3u) {
  let n = F.size.xy / F.field.xy; let p0 = clamp(vec2f(id.xy) - F.field.zw, vec2f(0), F.field.xy - 1) * n; let p1 = p0 + n;
  if (n.y > 3.5) {                                                    // large cells: samples between the pixels, each is the mean of up to 2 x 2
    let k = ceil(n / 2 - .01); let d = n / k; var s = vec4f(0);
    for (var y = 0.0; y < k.y; y += 1) { for (var x = 0.0; x < k.x; x += 1) { let q = safe(textureSampleLevel(a, lin, (p0 + (vec2f(x, y) + .5) * d) / F.size.xy, 0).rgb); s += vec4f(q, log2(max(dot(q, F.light.xyz), F.light.w))); } }
    textureStore(dst, id.xy, s / (k.x * k.y)); return;
  }
  let i0 = vec2i(floor(p0 + 1e-3)); let i1 = min(vec2i(ceil(p1 - 1e-3)), vec2i(F.size.xy)); var s = vec4f(0); var w = 0.0;
  for (var y = i0.y; y < i1.y; y++) {
    let wy = min(p1.y, f32(y + 1)) - max(p0.y, f32(y));
    for (var x = i0.x; x < i1.x; x++) {
      let k = wy * (min(p1.x, f32(x + 1)) - max(p0.x, f32(x))); let q = safe(textureLoad(a, vec2i(x, y), 0).rgb);
      s += k * vec4f(q, log2(max(dot(q, F.light.xyz), F.light.w))); w += k;
    }
  }
  textureStore(dst, id.xy, s / w);
}

// ---------------------------------------------------------------- exposure: what the camera man sees and does
const CELLS = 64u;
var<workgroup> part: array<vec2f, 64>;

@compute @workgroup_size(8, 8)
fn see(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) i: u32, @builtin(workgroup_id) g: vec3u, @builtin(num_workgroups) n: vec3u) {
  // log average over every fourth pixel; the middle and the road count most, very bright and very dark spots are capped
  let p = vec2f(id.xy) * 4 + 2; let q = p / F.field.xy; let l = clamp(textureSampleLevel(a, lin, (p + F.field.zw) / F.grid.xy, 0).a, log2(.002), log2(1.5));
  let k = (q - vec2f(.56, .38)) / vec2f(.30, .22); let w = select(0.0, exp(-dot(k, k)), all(q < vec2f(1))); part[i] = vec2f(l * w, w);
  workgroupBarrier();
  if (i == 0) { var s = vec2f(0); for (var j = 0; j < 64; j++) { s += part[j]; } sums[g.y * n.x + g.x] = s; }
}

@compute @workgroup_size(1)
fn turn() {
  var s = vec2f(0); let n = arrayLength(&sums); for (var i = 0u; i < n; i++) { s += sums[i]; }
  let level = s.x / max(s.y, 1e-6); let dt = F.hand.y; I.level = level;
  if (I.ready != 1 || F.hand.z > 0 || !(abs(I.at) < 99) || !(abs(I.speed) < 999)) { I.seen = level; I.at = level; I.speed = 0; I.ready = 1; }
  // first the eye calms down (a tree trunk is not a dark wood), then the hand follows: critically damped, starts and stops softly, never overshoots
  let w = 2 / F.hand.x; for (var i = 0; i < 4; i++) { let h = dt / 4; I.seen += (level - I.seen) * (1 - exp(-h / (.35 * F.hand.x))); I.speed += (w * w * (I.seen - I.at) - 2 * w * I.speed) * h; I.at += I.speed * h; }
  var d = I.at - F.iris.y; d += (F.iris.w - 1) * .5 * (d + sqrt(d * d + .09) - .3);          // the iris closes for bright light more readily than it opens in the dark
  I.ev = F.iris.x + clamp(-F.iris.z * d, -F.hand.w, F.hand.w); I.gain = exp2(I.ev);
}

// ---------------------------------------------------------------- guide map: a guided filter on log brightness, so that edges get no halo. Its result is a line, base = x l + y
const R = 12; const LIFT = 5.0;                                        // half width of the boxes; keeps the squares small (16 bit)
fn guide_size() -> vec2i { return vec2i(F.grid.zw); }

@compute @workgroup_size(16, 4)
fn guide_1(@builtin(global_invocation_id) id: vec3u) {
  let n = guide_size(); var s = vec2f(0); if (any(vec2i(id.xy) >= n)) { return; }
  for (var i = -R; i <= R; i++) { let p = vec2f(vec2i(clamp(i32(id.x) + i, 0, n.x - 1), i32(id.y)) * 2 + 1); let v = textureSampleLevel(a, lin, (p + F.field.zw) / F.grid.xy, 0).a + LIFT; s += vec2f(v, v * v); }
  textureStore(dst, id.xy, vec4f(s / f32(2 * R + 1), 0, 0));
}

fn box(id: vec2i, d: vec2i) -> vec2f { let n = guide_size() - 1; var s = vec2f(0); for (var i = -R; i <= R; i++) { s += textureLoad(a, clamp(id + i * d, vec2i(0), n), 0).xy; } return s / f32(2 * R + 1); }

@compute @workgroup_size(4, 16)
fn guide_2(@builtin(global_invocation_id) id: vec3u) { let s = box(vec2i(id.xy), vec2i(0, 1)); let v = max(s.y - s.x * s.x, 0.0); let k = v / (v + .55); textureStore(dst, id.xy, vec4f(k, (1 - k) * (s.x - LIFT), 0, 0)); }
@compute @workgroup_size(16, 4)
fn guide_3(@builtin(global_invocation_id) id: vec3u) { textureStore(dst, id.xy, vec4f(box(vec2i(id.xy), vec2i(1, 0)), 0, 0)); }
@compute @workgroup_size(4, 16)
fn guide_4(@builtin(global_invocation_id) id: vec3u) { textureStore(dst, id.xy, vec4f(box(vec2i(id.xy), vec2i(0, 1)), 0, 0)); }

// ---------------------------------------------------------------- the light that is scattered: exposed picture (rgb), light that comes back from the film base (a)
@compute @workgroup_size(8, 8)
fn expose(@builtin(global_invocation_id) id: vec3u) {
  let r = textureLoad(a, id.xy, 0).rgb; let p = max(vec3f(dot(F.white[0].xyz, r), dot(F.white[1].xyz, r), dot(F.white[2].xyz, r)), vec3f(0)) * iris_now.gain;
  let uv = clamp((vec2f(id.xy) + .5 - F.field.zw) / F.field.xy, vec2f(0), vec2f(1)); let pane = .5 + (uv - .5) * F.pane.xy; let l = log2(max(dot(p, LUM), 2e-5)) + GREY;
  let t = dodge(F.dodge, l, textureSampleLevel(b, lin, uv, 0).xy, iris_now.ev + GREY, F.hot.z * textureSampleLevel(c, lin, pane, 0).x); let q = p * exp2(t);
  textureStore(dst, id.xy, vec4f(q, max(dot(q, LUM) - .55, 0.0)));
}

@compute @workgroup_size(8, 8)
fn down(@builtin(global_invocation_id) id: vec3u) {
  let s = 1 / vec2f(textureDimensions(a)); let p = vec2f(id.xy * 2 + 1) * s; let d = .75 * s;
  textureStore(dst, id.xy, .25 * (textureSampleLevel(a, lin, p - d, 0) + textureSampleLevel(a, lin, p + d, 0) + textureSampleLevel(a, lin, p + vec2f(d.x, -d.y), 0) + textureSampleLevel(a, lin, p + vec2f(-d.x, d.y), 0)));
}

const MOST = 640u;                                                     // pixels of the smallest level, enough for a picture four times as wide as high
var<workgroup> small: array<vec3f, MOST>;
@compute @workgroup_size(4, 4)
fn far(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) i: u32) {
  let n = textureDimensions(a); let all_ = min(n.x * n.y, MOST); for (var k = i; k < all_; k += 16) { small[k] = textureLoad(a, vec2u(k % n.x, k / n.x), 0).rgb; }
  workgroupBarrier(); if (any(id.xy >= n)) { return; } let row = (id.y * n.x + id.x) * n.x * n.y; var s = vec3f(0);
  for (var k = 0u; k < all_; k++) { s += small[k] * dot(far_kernel[row + k], weight.xy); }
  textureStore(dst, id.xy, vec4f(s, 0));
}

@compute @workgroup_size(8, 8)
fn up(@builtin(global_invocation_id) id: vec3u) {
  let uv = (vec2f(id.xy) + .5) / vec2f(textureDimensions(a)); textureStore(dst, id.xy, textureLoad(a, id.xy, 0) * weight + textureSampleLevel(b, lin, uv, 0));
}
