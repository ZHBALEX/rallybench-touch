// Motion blur like that of a film camera: what passes a pixel while the shutter is open. Used for the world behind the windows and, on top of it, for everything that moves in the cabin.
//
// The open time is cut into steps. For every step the shader asks which thing is at this pixel then. Two candidates: the thing that is here now, at another place of itself (follow its own way back), and
// something nearer that comes by (follow the strongest way of the surroundings back and see whether what lies there really arrives here). So fast things in front get soft edges over a slow background, a calm
// thing stays sharp when something moves behind it, and nothing of it is drawn into the blur.
// Two passes: long steps, then the gaps between them. In front of it: `what` for the world or for the cabin, FsOut and fs_vertex.
struct M { size: vec4f, k: vec4f, tile: vec4f, none: vec4f }               // size: of the picture, 1 / size. k: way in uv -> way in pixels while the shutter is open (x, y), longest way in pixels, steps. tile: pixels per tile, reach in tiles, tolerance, 1 / long steps
@group(1) @binding(0) var color: texture_2d<f32>;
@group(1) @binding(1) var motion: texture_2d<f32>;
@group(1) @binding(2) var<uniform> P: M;
@group(1) @binding(3) var tiles: texture_2d<f32>;                          // xy: strongest way that reaches this tile, z: 1 / distance of the thing that has it

fn limit(v: vec2f) -> vec2f { return v * min(1.0, P.k.z * inverseSqrt(dot(v, v) + 1e-6)); }

// ---------------------------------------------------------------- tiles
/** The strongest way in a tile. Every second pixel is enough: things are larger than that. */
@fragment fn tile_max(i: FsOut) -> @location(0) vec4f {
  let n = i32(P.tile.x); let first = vec2i(i.pos.xy) * n; let hi = vec2i(P.size.xy) - 1; var best = vec4f(0); var b2 = -1.0;
  for (var y = 0; y < n; y += 2) { for (var x = (y >> 1u) & 1; x < n; x += 2) { let q = what(min(first + vec2i(x, y), hi)); let l = dot(q.xy, q.xy); if (l > b2) { b2 = l; best = vec4f(q, 1); } } }
  return best;
}
/** Which of the ways around crosses this tile? The strongest one counts. */
@fragment fn tile_reach(i: FsOut) -> @location(0) vec4f {
  let at = vec2i(i.pos.xy); let hi = vec2i(textureDimensions(color)) - 1; let r = i32(P.tile.y); var best = textureLoad(color, at, 0); var b2 = dot(best.xy, best.xy);
  for (var y = -r; y <= r; y++) { for (var x = -r; x <= r; x++) {
    let p = at + vec2i(x, y); if (any(p < vec2i(0)) || any(p > hi)) { continue; } let q = textureLoad(color, p, 0); let l2 = dot(q.xy, q.xy); if (l2 <= b2 || l2 < 1) { continue; }
    let o = vec2f(f32(x), f32(y)) * P.tile.x; let l = sqrt(l2); let d = q.xy / l; if (abs(dot(o, d)) < l * .5 + P.tile.x && abs(o.x * d.y - o.y * d.x) < P.tile.x * 1.2) { best = q; b2 = l2; }
  } }
  return best;
}

// ---------------------------------------------------------------- blur
fn inside(p: vec2f) -> bool { return all(p >= vec2f(0)) && all(p < P.size.xy); }
@fragment fn blur_wide(i: FsOut) -> @location(0) vec4f {
  let pos = i.pos.xy; let at = vec2i(pos); let c0 = textureLoad(color, at, 0); if (c0.a <= 0) { return vec4f(0); }
  let nz = noise4(pos, F.frame); let T = textureLoad(tiles, clamp(vec2i((pos + (nz.zw - .5) * P.tile.x * .5) / P.tile.x), vec2i(0), vec2i(textureDimensions(tiles)) - 1), 0); let V = T.xy; if (dot(V, V) < 1) { return vec4f(c0.rgb, 1); }
  let me = what(at); let v = me.xy; let n = P.k.w; let still = dot(v, v) < .5; let over = T.z > me.z * 1.08 + 1e-6 && dot(V - v, V - v) > 1; if (still && !over) { return vec4f(c0.rgb, 1); }
  let near = max(P.tile.z, length(V) / n * .6); let own = max(P.tile.z, length(v) / n * .6); var sum = vec3f(0); var ws = 0.0; var cover = 0.0; let j = (nz.x - .5) * JITTER;
  for (var k = 0.0; k < n; k += 1) {
    let t = (k + .5 + j) / n - .5; var done = false;
    if (over) { let b = pos - V * t; if (inside(b)) { let q = what(vec2i(b)); if (q.z > me.z * 1.08 && length((q.xy - V) * t) < near) { let c = textureSampleLevel(color, linearClamp, b * P.size.zw, 0); if (c.a > .98) { sum += c.rgb / c.a; ws += 1; cover += 1; done = true; } } } }
    if (done) { continue; } if (still) { sum += c0.rgb; ws += 1; continue; }
    let a = pos - v * t; if (!inside(a)) { continue; } let q = what(vec2i(a)); if (q.z > me.z * 1.12 && length((q.xy - v) * t) > own) { continue; }          // nearer, and does not come along: it hides what would be seen here
    let c = textureSampleLevel(color, linearClamp, a * P.size.zw, 0); if (c.a > .98) { sum += c.rgb / c.a; ws += 1; }
  }
  if (ws < .5) { return vec4f(c0.rgb, 1); } return vec4f(sum / ws, 1 + cover / ws);
}
@fragment fn blur_fine(i: FsOut) -> @location(0) vec4f {
  let pos = i.pos.xy; let at = vec2i(pos); let c0 = textureLoad(color, at, 0); if (c0.a <= 0) { return vec4f(0); } let cover = c0.a - 1;
  let me = what(at); var v = me.xy; if (cover > .02) { let T = textureLoad(tiles, clamp(at / i32(P.tile.x), vec2i(0), vec2i(textureDimensions(tiles)) - 1), 0); v = mix(v, T.xy, cover); }
  v *= P.tile.w; let l = length(v); if (l < .5) { return vec4f(c0.rgb, 1); } let n = P.k.w; var sum = c0.rgb; var ws = 1.0;
  for (var k = 0.0; k < n; k += 1) { let t = (k + .5) / n - .5; let a = pos - v * t; if (!inside(a)) { continue; } let q = what(vec2i(a)); let c = textureSampleLevel(color, linearClamp, a * P.size.zw, 0); if (c.a < .98) { continue; } let w = select(1.0, 0.0, abs(q.z - me.z) > .12 * me.z + 1e-6 && abs(c.a - c0.a) > .15); sum += c.rgb * w; ws += w; }
  return vec4f(sum / ws, 1);
}
