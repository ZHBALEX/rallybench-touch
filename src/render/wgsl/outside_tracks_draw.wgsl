// Writes the tracks of the tyres: old ones fade, the stretch in front of the car is emptied, every wheel adds the piece it has rolled since the last frame. See src/render/outside_tracks.ts.
struct Step { from_: vec2f, to: vec2f, half: f32, press: f32, foam: f32, scrape: f32 }          // places in the strip: metres to the right, metres along (not wrapped)
@group(0) @binding(0) var<uniform> S: array<Step, 4>;
const WIDE = 12.0; const LONG = 102.4;
struct Out { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) k: u32 }
@vertex fn whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32((i << 1u) & 2u) * 2 - 1, 1 - f32(i & 2u) * 2, 0, 1); }
@fragment fn nothing() -> @location(0) vec4f { return vec4f(0); }
/** Two copies of every piece, so that it can cross the end of the strip. */
@vertex fn piece(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Out {
  let k = n >> 1u; let s = S[k]; let way = s.to - s.from_; let len = length(way); let t = select(vec2f(0, 1), way / max(len, 1e-5), len > 1e-4); let q = vec2f(-t.y, t.x); let e = s.half + .16; let c = vec2f(f32(i & 1u), f32((i >> 1u) & 1u)); let p = s.from_ + t * mix(-.06, len + .06, c.y) + q * mix(-e, e, c.x);
  let turn = floor(s.to.y / LONG) - f32(n & 1u) * select(-1.0, 1.0, fract(s.to.y / LONG) < .5); var o: Out; o.p = p; o.k = k; o.pos = vec4f(p.x / WIDE * 2, 1 - (p.y / LONG - turn) * 2, 0, 1); return o;
}
@fragment fn press(i: Out) -> @location(0) vec4f {
  let s = S[i.k]; let way = s.to - s.from_; let len = length(way); let t = select(vec2f(0, 1), way / max(len, 1e-5), len > 1e-4); let x = abs(dot(i.p - s.from_, vec2f(-t.y, t.x))); let under = 1 - smoothstep(s.half - .035, s.half + .035, x); let rim = exp(-pow((x - s.half - .055) / .04, 2));
  return vec4f(under * s.press, max(under, rim * .7) * s.foam, under * s.scrape, rim * s.press);
}
