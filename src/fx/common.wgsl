// Water in the air around the car, part 1: data and flight. Everything flies on a path in closed form: where a drop is at any time follows from its birth alone.
struct FxFrame {
  prevVP: mat4x4f,                      // the picture before this one: position relative to its camera -> clip space
  camStep: vec3f, now: f32,             // way of the camera since then; clock of the car
  along: vec2f, back: f32, gain: f32,   // direction of the road at the car; seconds between the two pictures; exposure time / that
  size: vec4f,                          // picture: width, height, 1 / width, 1 / height
  inner: vec4f,                         // depth of the world: width, height; near plane of the world, of the bonnet
  carVel: vec3f, tail: f32,             // velocity of the car, tail lamps
  births: vec4u,                        // drops: births in this picture, place of the first one in the ring, first living one, number of those
  puffs: vec4u,                         // mist: the same
  jobs: vec4u,                          // jobs for drops, for mist, first job for mist, clouds after a blow
  mist: vec4f,                          // size of the mist picture, 1 / size
  lens: vec4f,                          // radius of the opening of the lens, 1 / distance where it is sharp, log2 of the distance of the car, light of the flame at the exhaust
  flame: vec4f,                         // its length, which shape, strength; how much detail there may be, 0 .. 1
  veil: vec4f,                          // mist behind the car that shows no parcels: area per metre of its way, bend of the way, speed, how far it reaches
  steam: vec4f,                         // out of the engine: seconds since the leak began, its size, how long a parcel can be seen, turning of the car, rad/s
  steam2: vec4f,                        // where it leaks across the car, m; 1 = the bonnet is gone; 1 = seen from the seat; parcels now
}
@group(1) @binding(0) var<uniform> X: FxFrame;

const G9 = 9.81; const DROPS = 65536u; const PUFFS = 16384u; const STREAKS = 163840u; const TREAD = .205; const RADIUS = .325; const ROUND = .350;   // of a tyre: how high its middle is above the road; where water leaves it (outside of the blocks)
struct Job { p0: vec3f, t0: f32, p1: vec3f, t1: f32, f: vec2f, v: f32, side: f32, slope: vec2f, water: f32, area: f32, head: vec2f, spin: f32, rear: f32, seed: u32, first: u32, count: u32, kind: u32 }
/** p, t0 = birth; d, s0 = direction and speed; air = the air that the car drags along; k = drag per metre; life = until it meets road or car; w = area that it covers, m2; r = radius to be seen, m */
struct Drop { p: vec3f, t0: f32, d: vec3f, s0: f32, air: vec2f, k: f32, life: f32, w: f32, r: f32, glint: f32, kind: u32 }
/** A parcel of mist. */
struct Puff { p: vec3f, t0: f32, f: vec2f, v: f32, side: f32, u: vec4f, w: f32, rear: f32, life: f32, kind: u32 }
struct Flight { p: vec3f, v: vec3f }

/** Where a drop is a seconds after its birth, and how fast: drag, weight, air that is dragged along by the car (dies off with (1 + a / .34)^(-2/3)). */
fn fly(p: vec3f, dir: vec3f, s0: f32, air: vec2f, k: f32, a: f32) -> Flight {
  let q = 1 + k * s0 * a; let e = 1 + a / .34; let vt = sqrt(G9 / k); let g = min(G9 * a / vt, 12.0); let c = pow(e, .3333333); var o: Flight;
  o.p = p + dir * (log(q) / k) + vec3f(air * (1.02 * (c - 1)), -vt * vt / G9 * (g + log(1 + exp(-2 * g)) - .6931472)); o.v = dir * (s0 / q) + vec3f(air / (c * c), -vt * tanh(g)); return o;
}

// ---------------------------------------------------------------- chance
var<private> dice: u32;
fn roll() -> f32 { dice = dice * 747796405u + 2891336453u; let x = ((dice >> ((dice >> 28u) + 4u)) ^ dice) * 277803737u; return f32((x >> 22u) ^ x) * 2.3283064e-10; }
fn gauss() -> f32 { return sqrt(-2 * log(max(roll(), 1e-7))) * cos(6.2831853 * roll()); }
fn lattice(i: vec2i) -> f32 { return hash1((u32(i.x) * 1597334677u) ^ (u32(i.y) * 3812015801u)) * 2 - 1; }
/** Smooth noise, -1 .. 1. */
fn noise2(x: f32, y: f32) -> f32 { let p = vec2f(x, y); let i = vec2i(floor(p)); let f = fract(p); let u = f * f * (3 - 2 * f); return mix(mix(lattice(i), lattice(i + vec2i(1, 0)), u.x), mix(lattice(i + vec2i(0, 1)), lattice(i + vec2i(1, 1)), u.x), u.y); }
fn corner(i: vec3i) -> vec3f { let h = hash_u((u32(i.x) * 1597334677u) ^ (u32(i.y) * 3812015801u) ^ (u32(i.z) * 2798796415u)); return vec3f(f32(h & 1023u), f32((h >> 10u) & 1023u), f32((h >> 20u) & 1023u)) / 511.5 - 1; }
/** Three smooth noises at once. */
fn noise3(p: vec3f) -> vec3f {
  let i = vec3i(floor(p)); let f = fract(p); let u = f * f * (3 - 2 * f);
  let a = mix(corner(i), corner(i + vec3i(1, 0, 0)), u.x); let b = mix(corner(i + vec3i(0, 1, 0)), corner(i + vec3i(1, 1, 0)), u.x); let c = mix(corner(i + vec3i(0, 0, 1)), corner(i + vec3i(1, 0, 1)), u.x); let d = mix(corner(i + vec3i(0, 1, 1)), corner(i + vec3i(1, 1, 1)), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}

// ---------------------------------------------------------------- water that is thrown out of a puddle
/** Where the wheels were and how much water they met, every 1/120 s: the water of one moment is one line of a sheet. */
struct Slot { p: vec3f, t: f32, f: vec2f, v: f32, water: f32, slope: vec2f, spin: f32, amount: f32, side: f32, rear: f32, spare: f32, way: f32 }   // amount: m2 of drops per metre of road; way: along the road, m
struct Throw { p: vec3f, v: vec3f }
/** Sheet beside the wheel. be = 0 flat .. 1 steep, sd = -1 left, 1 right. Speeds and angles follow a smooth noise of time and angle, so the sheets have folds and fingers. */
fn throw_side(o: Slot, be: f32, sd: f32, layer: f32, fine: f32) -> Throw {
  let rt = vec3f(o.f.y, -o.f.x, dot(vec2f(o.f.y, -o.f.x), o.slope)); let f = vec3f(o.f, dot(o.f, o.slope)); let y = sd * 9 + 37.7 * (o.side + 2.3 * o.rear) + layer * 5.1; let t = o.t; let e = sqrt(clamp(o.water / .028, .30, 1.6));
  let lump = .40 + .55 * noise2(t * 7, be * 1.3 + y); let finger = noise2(t * 31, be * 2.3 + y) * .7 + noise2(t * 75, be * 5 + y) * .5; let sp = o.v * e * (.46 - .08 * be) * (1 + .26 * lump + .09 * finger + .06 * fine) * (1 - .16 * layer); let el = radians(9 + 57 * be * (1 + .20 * lump) + 3.0 * finger + 2 * fine);
  var r: Throw; r.p = o.p + rt * (sd * (TREAD * .5 + .012)) + f * (.08 * be - .02) + vec3f(0, 0, .012); r.v = rt * (sd * sp * cos(el)) + f * (o.v * (.04 + .24 * be + .08 * finger + .05 * lump)) + vec3f(0, 0, sp * sin(el)); return r;
}
/** Water that the shoulder of a front wheel pushes ahead: it goes up beside the bonnet, almost as fast as the car, until the air stops it. be = 0 low and forwards .. 1 steep and outwards. */
fn throw_bow(o: Slot, be: f32, layer: f32, fine: f32) -> Throw {
  let rt = vec3f(o.f.y, -o.f.x, dot(vec2f(o.f.y, -o.f.x), o.slope)) * o.side; let f = vec3f(o.f, dot(o.f, o.slope)); let y = 91.7 + 37.7 * o.side + layer * 5.1; let t = o.t; let e = sqrt(clamp(o.water / .028, .30, 1.6));
  let lump = noise2(t * 9, be * 1.6 + y); let finger = noise2(t * 30, be * 2.6 + y) * .7 + noise2(t * 90, be * 7 + y) * .5;
  var r: Throw; r.p = o.p + rt * (TREAD * .5 + .02 + .05 * be) + f * (.14 - .10 * be) + vec3f(0, 0, .015); r.v = f * (o.v * (1.02 - .22 * be + .08 * finger + .03 * fine)) + rt * (o.v * e * (.07 + .13 * be + .05 * lump + .02 * fine)) + vec3f(0, 0, o.v * e * max(.14 + .27 * be + .10 * lump + .07 * finger + .03 * fine, .03)); return r;
}
/** Is this place (car space) inside of the body? Box with bonnet, windscreen and open wheel arches. */
fn in_body(q: vec3f) -> bool {
  let ax = abs(q.x); if (ax > .86 || q.y < -1.84 || q.y > 2.02 || q.z < .235) { return false; }
  var top = 1.42; if (q.y > .75) { top = .93 - (q.y - .75) * .10; } else if (q.y > .0) { top = .95 + (.75 - q.y) * .62; } else if (q.y < -1.1) { top = 1.42 + (q.y + 1.1) * .62; }
  if (q.z > top) { return false; }
  let w = vec2f(min(abs(q.y - 1.23), abs(q.y + 1.23)), q.z - RADIUS); return !(ax > .60 && dot(w, w) < .385 * .385);
}
