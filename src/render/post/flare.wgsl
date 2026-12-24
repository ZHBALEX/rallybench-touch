// Star, streak, round glow and ghosts of very bright spots (sun, its mirror pictures in wet things, lamps). common.wgsl is put in front.
// The film convolved the hot parts of the picture with these patterns. Here every hot pixel of the small picture throws its patterns as sprites. If there are too many, the pixels are gathered in tiles
// of 2 x 2, 4 x 4 … 32 x 32: a tile throws one set of patterns from its centre of light, blurred by as much as its pixels lie apart. The heart of the star, where the rays are fine and bright, and the streak
// come from the finest tiles of which there are not too many; the faint rest, which covers most of the pixels, from as few tiles as BUDGET wants.
struct Spark { light: vec3f, free: f32, at: vec2f, spread: vec2f }
struct Draw { vertices: u32, sparks: u32, first: u32, zero: u32, near: u32, nears: u32, far: u32, suns: u32, reach: f32, count: array<atomic<u32>, 6> }
struct DrawRead { vertices: u32, sparks: u32, first: u32, zero: u32, near: u32, nears: u32, far: u32, suns: u32, reach: f32, count: array<u32, 6> }
struct Tile { light: vec4f, m: vec4f }     // sum of rgb and of the weights, weighted sums of the position and of its square
const CAP = 256u;                         // sparks per list, one list per size of the tiles. Behind the six lists: seven sparks that fill the disc of the sun, and one for all of it
const BUDGET = 3e6;                       // pixels of a 640 wide picture that the outer parts of all stars may cover together
const SEAM = vec2f(30, 42);               // radius at which the outer part of a star takes over

@group(0) @binding(0) var<uniform> F: Film;
@group(0) @binding(1) var<storage, read> iris_now: Iris;
@group(0) @binding(2) var a: texture_2d<f32>;
@group(0) @binding(3) var<storage, read_write> list: array<Spark>;
@group(0) @binding(4) var<storage, read_write> todo: Draw;
@group(0) @binding(3) var<storage, read> sparks: array<Spark>;
@group(0) @binding(4) var<storage, read> now: DrawRead;
@group(0) @binding(5) var lin: sampler;
@group(0) @binding(6) var star: texture_2d_array<f32>;

/** Share of a colour of this brightness that flares. */
fn heat(l: f32) -> f32 { return 12 * log(1 + max(l - F.hot.x, 0.0) / 12) / (l + 1e-6); }

var<workgroup> T: array<Tile, 64>;
fn plus(p: Tile, q: Tile) -> Tile { return Tile(p.light + q.light, p.m + q.m); }
fn four(i: u32, d: u32) -> Tile { let s = 8 * d; return plus(plus(T[i], T[i + d]), plus(T[i + s], T[i + s + d])); }

@compute @workgroup_size(8, 8)
fn gather(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_id) q: vec3u, @builtin(local_invocation_index) i: u32, @builtin(workgroup_id) g: vec3u) {
  let corner = vec2f(g.xy * 32); var t = Tile(); var two: array<Tile, 4>;                      // positions are counted from the corner of the group, for the precision of the squares
  for (var y = 0u; y < 4; y++) { for (var x = 0u; x < 4; x++) {
    let p = id.xy * 4 + vec2u(x, y); let at = vec2f(p) + .5; if (any(at < F.field.zw) || any(at > F.field.zw + F.field.xy)) { continue; }
    let k = textureLoad(a, p, 0).rgb; let l = dot(k, LUM); if (l <= F.hot.x || (F.sun.z > 0 && distance(at, F.sun.xy) < F.sun.w + 1.5)) { continue; }
    let h = k * heat(l); let w = dot(h, LUM); let r = at - corner; let one = Tile(vec4f(h, w), w * vec4f(r, r * r)); put(one, 0, corner); let j = (y / 2) * 2 + x / 2; two[j] = plus(two[j], one);
  } }
  for (var j = 0; j < 4; j++) { put(two[j], 1, corner); t = plus(t, two[j]); }
  T[i] = t; put(t, 2, corner);
  workgroupBarrier(); if (all(q.xy % 2 == vec2u(0))) { T[i] = four(i, 1); put(T[i], 3, corner); }
  workgroupBarrier(); if (all(q.xy % 4 == vec2u(0))) { T[i] = four(i, 2); put(T[i], 4, corner); }
  workgroupBarrier(); if (i == 0) { T[0] = four(0, 4); put(T[0], 5, corner); }
}
fn put(t: Tile, kind: u32, corner: vec2f) {
  if (t.light.w <= 0 || atomicLoad(&todo.count[kind]) >= CAP) { return; }
  let n = atomicAdd(&todo.count[kind], 1); if (n >= CAP) { return; }
  let p = t.m.xy / t.light.w; list[kind * CAP + n] = Spark(t.light.rgb, 0, p + corner, max(t.m.zw / t.light.w - p * p, vec2f(0)));
}

/** Half size of the patterns in pixels of a 640 wide picture: where all of them together (sum of their light) get lost in the darkest parts of the cockpit. */
fn star_reach(light: f32) -> f32 { return clamp(10 + 13.7 * log(max(light, 1.0)), 14, 127); }
fn streak_reach(light: f32) -> f32 { return clamp(64 * log(2.6 * light + 1), 24, 448); }

@compute @workgroup_size(1)
fn choose() {
  var sun = vec3f(0); var disc = 0.0; if (F.sun.z > 0) {                               // the sun itself: does not flicker when leaves pass in front of it, the renderer says how much of it is free
    let s = clamp(F.sunLight.rgb, vec3f(0), vec3f(120)); let p = max(vec3f(dot(F.white[0].xyz, s), dot(F.white[1].xyz, s), dot(F.white[2].xyz, s)), vec3f(0)) * iris_now.gain; let l = dot(p, LUM); let h = l - F.hot.x;
    if (h > 0) { let g = log(1 + h / 12); disc = max(F.sun.w + F.hot.y * (((12 + h) * g - h) / (l * g) - .5), 0.0); sun = p * heat(l) * 3.14159265 * disc * disc * F.sun.z; }          // a half covered pixel at the edge flares almost like a full one, so the disc counts as a little larger than it is
  }
  var e = dot(sun, vec3f(1)); for (var i = 0u; i < min(atomicLoad(&todo.count[5]), CAP); i++) { e += dot(list[5 * CAP + i].light, vec3f(1)); }
  e *= F.glare.z / (F.hot.y * F.hot.y); let r = 2 * star_reach(e); let most = u32(clamp(BUDGET / (r * r), 16, f32(CAP - 1)));
  var a = 0u; while (a < 5 && atomicLoad(&todo.count[a]) >= CAP) { a++; } var b = a; while (b < 5 && atomicLoad(&todo.count[b]) > most) { b++; }
  let n = min(atomicLoad(&todo.count[a]), CAP); let m = min(atomicLoad(&todo.count[b]), CAP); let suns = select(0u, 1u, any(sun > vec3f(0))); for (var i = 0; i < 6; i++) { atomicStore(&todo.count[i], 0); }
  for (var i = 0u; i < 7; i++) { let t = f32(i) * 1.0471976; let q = select(.7 * disc * vec2f(cos(t), sin(t)), vec2f(0), i == 6); list[6 * CAP + i] = Spark(sun / 7, 0, F.sun.xy + q, vec2f(.04 * disc * disc)); }
  list[6 * CAP + 7] = Spark(sun, 0, F.sun.xy, vec2f(.25 * disc * disc));
  todo.vertices = 24; todo.sparks = n + m + 8 * suns; todo.first = 0; todo.zero = 0; todo.near = a * CAP; todo.nears = n; todo.far = b * CAP; todo.suns = suns; todo.reach = e;
}

// ---------------------------------------------------------------- sprites. First the near ones: heart of the star and glow, streak. Then the far ones: outer part of the star, three ghosts
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) light: vec3f, @location(2) @interpolate(flat) k: vec4f, @location(3) @interpolate(flat) kind: u32 }

const GHOST = array<vec4f, 3>(vec4f(.30, .55, .42, -.42), vec4f(.42, .30, .55, -.85), vec4f(.50, .42, .30, .38));       // colour, place on the line through the middle
const GHOST_BOX = array<vec2f, 3>(vec2f(6, 2), vec2f(11, 3), vec2f(3, 1));                                              // two boxes, half widths in pixels of a 320 wide picture

@vertex
fn throw_sprite(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
  let nears = now.nears + 7 * now.suns; let near = i < nears; var o: V; if (near && v >= 12) { return o; }           // order: near tiles, seven parts of the sun, far tiles, all of the sun
  let s = sparks[select(select(now.far + i - nears, 6 * CAP + 7, i == now.sparks - now.suns), select(now.near + i, 6 * CAP + i - now.nears, i >= now.nears), near)]; let n = v / 6; let kind = select(select(1 + n, 0, n == 0), n, near);      // 0 star, 1 streak, 2 … 4 ghosts
  let c = vec2f(f32((0x32u >> (v % 6)) & 1), f32((0x2Cu >> (v % 6)) & 1)) * 2 - 1; var at = s.at; var half: vec2f; let u = F.hot.y;             // u = pixels of the small picture per pixel of a 640 wide one
  let flare = s.light * F.glare.z / (u * u); let spread = (s.spread + (1 - u * u) / 6) / (u * u); o.kind = kind;                 // larger pixels: the fine lines have to be as wide as these, or they get lost or count twice
  if (kind == 0) {
    let r = star_reach(now.reach); if (!near && r <= SEAM.x) { return o; } half = vec2f(select(r, min(r, SEAM.y), near)) * u; o.light = flare;
    let b = .5 * (spread.x + spread.y); let k = select(select(select(3 + (b - 5.6) / 16.8, 2 + (b - 1.4) / 4.2, b < 5.6), 1 + (b - .35) / 1.05, b < 1.4), b / .35, b < .35); let f = min(floor(k), 3);                      // which two of the blurred versions, and how much of the second
    o.k = vec4f(f, saturate(k - f), select(vec2f(0, 1), vec2f(1, -1), near));
  }
  else if (kind == 1) { let w = .1922 + spread.y; half = vec2f(streak_reach(now.reach), 3.4 * sqrt(w) + 1) * u; o.k = vec4f(-.5 / w, inverseSqrt(w / .1922), 0, 0); o.light = flare * vec3f(.16, .20, .26); }
  else {
    let g = GHOST[kind - 2]; let b = GHOST_BOX[kind - 2]; let mid = F.field.zw + .5 * F.field.xy; at = mid + (s.at - mid) * g.w; let out_ = 2 * (b.x + b.y + 1) * u; let in_ = 2 * (b.x - b.y) * u;                      // two boxes over each other = a plateau with slopes
    half = vec2f(out_); o.k = vec4f(out_, 1 / (out_ - in_), 0, 0); let w = out_ + in_; o.light = s.light * g.rgb * F.glare.w * g.w * g.w / (w * w);
  }
  o.p = c * half; let q = (at + o.p) / F.grid.xy; o.pos = vec4f(q.x * 2 - 1, 1 - q.y * 2, 0, 1); return o;
}

@fragment
fn spark_light(v: V) -> @location(0) vec4f {
  let p = v.p / F.hot.y;
  if (v.kind == 0) {
    let uv = (p + 128.5) / 256; let n = i32(v.k.x); let s = mix(textureSampleLevel(star, lin, uv, n, 0).xy, textureSampleLevel(star, lin, uv, n + 1, 0).xy, v.k.y) * (v.k.z + v.k.w * smoothstep(SEAM.x, SEAM.y, length(p)));
    return vec4f(v.light * (s.x * vec3f(.38, .36, .33) + s.y * vec3f(.50, .44, .38)), 0);
  }
  if (v.kind == 1) { let x = abs(p.x); return vec4f(v.light * (.022769857 * 12.8) * exp(-x / 64) / (x + 12.8) * exp(p.y * p.y * v.k.x) * v.k.y * saturate((448 - x) / 40), 0); }
  let t = saturate((v.k.x - abs(v.p)) * v.k.y); return vec4f(v.light * t.x * t.y, 0);
}
