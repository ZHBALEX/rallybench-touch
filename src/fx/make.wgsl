// The pattern in which a sheet of water breaks up, made once at the start (tiles in both directions). Four stages side by side: whole sheet with ripples, holes, threads, drops.
@group(0) @binding(0) var made: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(1) var finer: texture_2d<f32>;

fn mix_bits(v: u32) -> u32 { var x = v * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }
fn rnd(i: vec2i, n: i32, s: u32) -> vec3f { let q = vec2u(((i % n) + n) % n); let a = mix_bits(q.x + 7919u * q.y + s * 104729u); let b = mix_bits(a + 1u); return vec3f(f32(a & 0xffffffu), f32(b & 0xffffffu), f32(mix_bits(b + 1u) & 0xffffffu)) / 16777216.0; }
fn wave(p: vec2f, n: i32, s: u32) -> vec2f { let q = p * f32(n); let i = vec2i(floor(q)); let f = fract(q); let u = f * f * (3 - 2 * f); return mix(mix(rnd(i, n, s).xy, rnd(i + vec2i(1, 0), n, s).xy, u.x), mix(rnd(i + vec2i(0, 1), n, s).xy, rnd(i + vec2i(1, 1), n, s).xy, u.x), u.y) * 2 - 1; }
/** Cells: distance to the nearest centre, how much nearer it is than the second one, chance of the cell. */
fn cells(p: vec2f, n: i32, s: u32) -> vec3f {
  let q = p * f32(n); let i = vec2i(floor(q)); var a = 9.0; var b = 9.0; var id = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let c = i + vec2i(x, y); let r = rnd(c, n, s); let d = distance(q, vec2f(c) + .1 + .8 * r.xy); if (d < a) { b = a; a = d; id = r.z; } else if (d < b) { b = d; } } }
  return vec3f(a, b - a, id);
}
/** Drops of many sizes, few of them big. */
fn dots(p: vec2f, n: i32, s: u32, keep: f32, big: f32) -> f32 {
  let q = p * f32(n); let i = vec2i(floor(q)); var o = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let c = i + vec2i(x, y); let r = rnd(c, n, s); if (r.z > keep) { continue; } let k = r.z / keep; let size = big * (.30 + .70 * k * k * k); let d = (q - vec2f(c) - .15 - .7 * r.xy) * vec2f(1, .8 + .4 * r.x); o = max(o, smoothstep(size + .22, max(size - .22, 0), length(d)) * (.45 + .55 * r.y)); } }
  return o;
}

@compute @workgroup_size(8, 8) fn make(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(made)); let p = (vec2f(id.xy) + .5) / size; let w = p + wave(p, 6, 1u) * .035 + wave(p, 17, 2u) * .012 + wave(p, 48, 3u) * .0035;
  let a = cells(w, 11, 5u); let b = cells(w, 31, 6u); let c = cells(w + wave(p, 90, 4u) * .0015, 83, 7u); let lump = wave(p, 5, 8u).x * .5 + wave(p, 13, 9u).y * .5;
  let ripple = .80 + .13 * wave(w, 23, 10u).x + .09 * wave(w, 71, 11u).y + .06 * wave(w, 160, 12u).x;
  // holes grow from the middle of the cells, the water between them gathers in threads, the threads fall into drops
  let holes = smoothstep(.10, .24, a.x - .62 * a.z * a.z) * smoothstep(.10, .30, b.x - .46 * b.z) * (.78 + .22 * smoothstep(.0, .3, c.y));
  let ta = smoothstep(.13, .03, a.y) * smoothstep(-.7, .1, wave(p, 29, 13u).x); let tb = smoothstep(.26, .06, b.y) * smoothstep(-.35, .35, wave(p, 37, 14u).x + lump * .5); let tc = smoothstep(.42, .16, c.y) * smoothstep(.05, .5, wave(p, 41, 15u).y + lump);
  let threads = max(max(ta, tb * .85), tc * .6); let beads = max(dots(w, 190, 16u, .32 + .28 * lump, .55), max(dots(p, 97, 17u, .16 + .12 * lump, .50), dots(p, 330, 18u, .30 + .20 * lump, .60) * .8));
  textureStore(made, vec2i(id.xy), vec4f(ripple, holes * ripple, max(threads * (.75 + .25 * wave(p, 210, 19u).x), beads * .7), beads));
}

@compute @workgroup_size(8, 8) fn half(@builtin(global_invocation_id) id: vec3u) { let p = vec2i(id.xy) * 2; textureStore(made, vec2i(id.xy), (textureLoad(finer, p, 0) + textureLoad(finer, p + vec2i(1, 0), 0) + textureLoad(finer, p + vec2i(0, 1), 0) + textureLoad(finer, p + vec2i(1, 1), 0)) * .25); }

/** The same smeared along the road by a quarter of the tile, as a camera that moves with the car sees it. */
@compute @workgroup_size(8, 8) fn smear(@builtin(global_invocation_id) id: vec3u) {
  let n = vec2i(textureDimensions(finer)); let x = i32(id.x) * n.x / i32(textureDimensions(made).x); var c = vec4f(0); for (var k = 0; k < 128; k++) { c += textureLoad(finer, vec2i((x + k * 2 - 128 + n.x) % n.x, i32(id.y)), 0); } textureStore(made, vec2i(id.xy), c / 128);
}

/** Folds of steam, round like those of a cauliflower. */
fn fold(p: vec2f) -> f32 {
  let w = p + wave(p, 5, 31u) * .030 + wave(p, 13, 32u) * .011; let a = cells(w, 5, 33u).x; let b = cells(w, 11, 34u).x; let c = cells(w, 23, 35u).x; let d = cells(w, 47, 36u).x;
  return (.50 * (1 - a * a) + .27 * (1 - b * b) + .15 * (1 - c * c) + .08 * (1 - d * d) - .48) * 2.1;
}
/** Their height, how steep they are (.5 = level) and the same height once more, coarser, for whole wisps. */
@compute @workgroup_size(8, 8) fn folds(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2f(textureDimensions(made)); let p = (vec2f(id.xy) + .5) / size; let e = .75 / size.x; let h = fold(p); let g = vec2f(fold(p + vec2f(e, 0)) - fold(p - vec2f(e, 0)), fold(p + vec2f(0, e)) - fold(p - vec2f(0, e))) / (2 * e);
  textureStore(made, vec2i(id.xy), vec4f(h, .5 + g * .035, .5 + .5 * (wave(p, 3, 37u).x * .6 + wave(p, 7, 38u).y * .4)));
}
