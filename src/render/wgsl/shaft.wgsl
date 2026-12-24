// Beams in the haze: which share of the sun reaches the air between the eye and what a pixel shows. Half size: a few steps through the baked visibility with noise that changes every frame, then two blurs that respect the distance.
// The film has no shadows in its fog. So the beams only move the light around: every step is compared with the blurred visibility at the same place, on average the haze keeps the brightness of the film.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn shaft_vs(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }

struct ShaftU {
  far: f32, steps: f32, strength: f32, most: f32,       // reach in metres, number of steps, depth of the shadows, largest value
  axis: vec2f, sharp: f32, base: f32,                   // direction of the blur in pixels, how much it respects the distance, softens the contrast where hardly any sun arrives
  wide: f32, fine: f32, free: vec2f                     // how much is kept of the large differences (open road, dark wood) and of the beams themselves
}
@group(1) @binding(0) var worldColor: texture_2d<f32>;
@group(1) @binding(1) var worldDepth: texture_depth_2d;
@group(1) @binding(2) var shaftIn: texture_2d<f32>;
@group(1) @binding(3) var<uniform> P: ShaftU;
@group(1) @binding(4) var shaftMean: texture_2d<f32>;

@fragment fn shaft_march(i: FsOut) -> @location(0) vec4f {
  // one of the four pixels below this one, near and far ones in turn, so that the edges of things are kept
  let at = vec2i(i.pos.xy) * 2; let hi = vec2i(textureDimensions(worldDepth)) - 1; let odd = ((at.x + at.y) & 2) != 0; var z = -1.0; var c = at;
  for (var k = 0; k < 4; k++) { let p = min(at + vec2i(k & 1, k >> 1), hi); let d = textureLoad(worldDepth, p, 0); if (z < 0 || (d > z) == odd) { z = d; c = p; } }
  if (z <= 0 || textureLoad(worldColor, c, 0).a <= 0) { return vec4f(1, 1e4, 0, 0); }                     // sky and cabin get no haze
  let rel = rel_from_depth((vec2f(c) + .5) * V.size.zw, z); let dist = length(rel); let l = min(dist, P.far); let dir = rel / dist; let dt = l / P.steps; let j = noise4(i.pos.xy, F.frame).x; let late = evening() * (1 - A.s.w); var sum = 0.0; var ws = 0.0; var through = 1.0;
  for (var k = 0.0; k < P.steps; k += 1) {
    let p = V.cam + dir * (dt * (k + j)); var rho = .0006 + .0009 * exp(-p.z * .2); if (late > 0) { rho += .013 * late * mist_bank(p.xy) * mist_level(p.z); } let w = rho * through; through *= exp(-rho * dt * F.fog);   // density of the film's fog, see fog_between
    let m = sun_baked_mean(p); sum += w * clamp(1 + P.strength * (sun_baked(p) - m) / (m + P.base), 0, P.most); ws += w;
  }
  return vec4f(mix(1, sum / max(ws, 1e-9), l / dist), dist, 0, 0);
}

fn shaft_soft(i: FsOut) -> vec2f {
  let hi = vec2i(textureDimensions(shaftIn)) - 1; let c = textureLoad(shaftIn, vec2i(i.pos.xy), 0); if (c.g > 5e3) { return c.rg; } var s = c.r; var ws = 1.0; let lc = log2(max(c.g, .1));
  for (var k = 1; k <= 4; k++) { for (var e = -1; e <= 1; e += 2) {
    let q = textureLoad(shaftIn, clamp(vec2i(i.pos.xy + P.axis * f32(k * e)), vec2i(0), hi), 0); let w = exp(-f32(k * k) * .09 - abs(log2(max(q.g, .1)) - lc) * P.sharp); s += q.r * w; ws += w;
  } }
  return vec2f(s / ws, c.g);
}
/** Blur along one direction, over things at the same distance only. */
@fragment fn shaft_blur(i: FsOut) -> @location(0) vec4f { return vec4f(shaft_soft(i), 0, 0); }
/** The second direction. Large differences are weakened, so that the haze stays as bright as in the film; dark beams never lose all of their light, the wood behind them would turn blue. */
@fragment fn shaft_done(i: FsOut) -> @location(0) vec4f {
  let s = shaft_soft(i); if (s.y > 5e3) { return vec4f(s, 0, 0); } let m = textureSampleLevel(shaftMean, linearClamp, i.uv, 0).r; let x = (m - 1) * P.wide + (s.x - m) * P.fine; return vec4f(min(1 + x / (1 + max(-x, 0)), P.most), s.y, 0, 0);
}
/** One eighth of the size: mean of 8 x 8 pixels. */
@fragment fn shaft_small(i: FsOut) -> @location(0) vec4f {
  let t = 1 / vec2f(textureDimensions(shaftIn)); var s = 0.0; for (var y = 0; y < 4; y++) { for (var x = 0; x < 4; x++) { s += textureSampleLevel(shaftIn, linearClamp, i.uv + (vec2f(f32(x), f32(y)) * 2 - 3) * t, 0).r; } } return vec4f(s / 16, 0, 0, 0);
}
/** Wide blur of the small picture. */
@fragment fn shaft_mean(i: FsOut) -> @location(0) vec4f {
  let t = P.axis / vec2f(textureDimensions(shaftIn)); var s = 0.0; var ws = 0.0; for (var k = -9.0; k <= 9; k += 1) { let w = exp(-k * k / 40); s += textureSampleLevel(shaftIn, linearClamp, i.uv + t * k, 0).r * w; ws += w; } return vec4f(s / ws, 0, 0, 0);
}
