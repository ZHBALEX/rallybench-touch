// Shared by all shaders of the lens and the film. The numbers come from film.ts, which fills this struct once a frame.
struct Film {
  white: array<vec4f, 3>,   // rows of the white balance
  layers: array<vec4f, 3>,  // rows: what each layer of the film sees of the light
  light: vec4f,             // brightness of a raw colour after the white balance (xyz), darkest level that counts
  size: vec4f,              // picture in: width, height, picture out: width, height
  field: vec4f,             // small picture: width, height, then the border around it, in its pixels
  grid: vec4f,              // small picture with its border: width, height, guide map: width, height
  place: vec4f,             // position 0..1 in the picture -> position 0..1 in the small picture with its border: scale, offset
  dodge: vec4f,             // open, from, max, clarity
  glare: vec4f,             // share of the light that stays sharp, halation, flare, ghosts
  hot: vec4f,               // brightness above which the lens flares, pixels of the small picture per pixel of a 640 wide one, windows count, free
  sun: vec4f,               // place in the small picture, visible share, radius
  sunLight: vec4f,          // radiance of its disc
  frame: vec4f,             // vignette, soft corners, sharpening, lateral colour
  soft: vec4f,              // blur of the sharpening: weight of a sample, its distance along and across; width of the picture with 16:9
  table: vec4f,             // position in the colour table: middle grey, stretch below, stretch above, size
  bend: vec4f,              // 1 / a, 1 / b, contrast, coupling
  fade: vec4f,              // coupling: (x - l) / y; weights of the layers in their mean: red, green (blue = rest)
  grain: vec4f,             // strength, share of the own pattern of a layer is in own.xyz, common share, dither
  own: vec4f,
  tile: array<vec4u, 2>,    // where the patterns of this frame start
  iris: vec4f,              // exposure at the metered level "key", key, how much of a difference is followed, how much more when it gets brighter
  hand: vec4f,              // time to follow, time since the last picture, 1 = jump there at once, largest change
  pane: vec4f,              // position from the middle of the picture -> from the middle of the window mask: scale
}

/** The camera man: state of the exposure, lives on the graphics card. */
struct Iris { gain: f32, ev: f32, level: f32, seen: f32, at: f32, speed: f32, ready: f32, free: f32 }

const LUM = vec3f(.2126, .7152, .0722);
/** Broken pixels of the renderer must not spread over the picture: not a number -> 0, infinite -> as bright as it gets. */
fn broken(c: vec3f) -> bool { return any((bitcast<vec3u>(c) & vec3u(0x7f800000)) == vec3u(0x7f800000)); }
fn safe(c: vec3f) -> vec3f { return clamp(select(c, vec3f(0), (bitcast<vec3u>(c) & vec3u(0x7fffffff)) > vec3u(0x7f800000)), vec3f(0), vec3f(120)); }
const GREY = 2.473931188;          // log2(1 / .18): stops are counted from middle grey

/** The grader's hand: opens large dark areas and gives the haze a little more shape. Returns stops.
    d = Film.dodge, l = brightness in stops, k = guide map (a line over the brightness of the raw picture), e = stops between raw picture and l, closed = 1 where nothing is opened. */
fn dodge(d: vec4f, l: f32, k: vec2f, e: f32, closed: f32) -> f32 {
  let base = k.x * (l - e) + k.y + e; let q = d.y - base; let t = d.x * (sqrt(q * q + 1) + q) * .5;
  return t * d.z / (t + d.z) * 1.3 * (1 - closed) + clamp(l - base, -2.0, 2.0) * d.w;
}
