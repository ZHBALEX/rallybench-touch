// Motion blur of the world behind the windows, like the shutter of the film camera. Two passes: few wide steps, then the gaps between them.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var motion: texture_2d<f32>;
struct M { shutter: f32, steps: f32, fine: f32, maxLen: f32 }               // shutter: exposure time / frame time
@group(1) @binding(2) var<uniform> P: M;

@fragment fn blur(i: FsOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(color)); let here = vec2i(i.pos.xy); let m = textureLoad(motion, here, 0); let c0 = textureLoad(color, here, 0); if (c0.a <= 0) { return vec4f(0); }
  var way = m.xy * P.shutter; let len = length(way * vec2f(size.x / size.y, 1)); if (len > P.maxLen) { way *= P.maxLen / len; } let px = length(way * size); if (px < .7) { return c0; }
  let n = P.steps; let j = noise4(i.pos.xy, F.frame)[u32(P.fine > .5)] - .5; let span = select(1.0, 1 / 9.0, P.fine > .5); var sum = c0.rgb; var ws = 1.0;
  for (var k = 0.0; k < n; k += 1) {
    let t = ((k + .5 + j * .9) / n - .5) * span; let uv = i.uv + way * t; if (any(uv <= vec2f(0)) || any(uv >= vec2f(1))) { continue; }
    let q = textureSampleLevel(motion, linearClamp, uv, 0); let c = textureSampleLevel(color, linearClamp, uv, 0); if (c.a < .98) { continue; }
    // a sample counts when it lies behind, or when it is itself fast enough to come by here
    let own = length(q.xy * P.shutter * size) * .5; let need = abs(t) * px; let w = max(sat(own - need + 1), sat(1 + (q.z - m.z) / (.05 * m.z + .1))); sum += c.rgb * w; ws += w;
  }
  return vec4f(sum / ws, 1);
}
