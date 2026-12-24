// Part 3b: clouds after a blow. Nothing is remembered: where a parcel is follows from its number and its age, so a replay can run in any direction.
struct Cloud {
  at: vec3f, age: f32,                        // where it starts, seconds since then
  push: vec3f, spread: f32,                   // speed of the whole cloud, speed at which it opens
  tint: vec3f, area: f32,                     // colour in white light; area that one parcel covers, m2
  high: f32, wet: f32, every: f32, seed: u32, // height of the start over the ground, rain, half width of the start
  first: u32, count: u32, number: u32, spare: u32,   // parcels before this cloud, its own ones, how many of a hundred are spray
  n: vec3f, wall: f32,                        // away from the obstacle; 1 = that stands upright, 0 = the ground
}
@group(1) @binding(1) var<storage, read> clouds: array<Cloud>;

/** Way of something that starts with the speed v and is slowed down by the air, k per metre. */
fn braked(v: vec3f, k: f32, a: f32) -> vec3f { let s = max(length(v), .01); return v * (log(1 + k * s * a) / (k * s)); }

/** The blow presses the air out between car and obstacle, and with it whatever lies there. It comes to rest after a metre or two, hangs there, spreads and sinks. */
fn dust_at(start: vec3f, v: vec3f, k: f32, sink: f32, ground: f32, r: f32, a: f32) -> vec3f { var p = start + braked(v, k, a) + vec3f(F.wind.xy * (a * .5 * a / (a + .6)), -sink * a * a / (a + .5)); p.z = max(p.z, ground + .3 * r); return stir(p, a, ground, 0); }

@compute @workgroup_size(64) fn move_clouds(@builtin(global_invocation_id) id: vec3u) {
  var k = 0u; loop { if (k >= X.jobs.w) { return; } if (id.x < clouds[k].first + clouds[k].count) { break; } k++; } let c = clouds[k]; let j = id.x - c.first;
  dice = hash_u(c.seed + j * 2654435761u); let a = c.age - .06 * roll() * roll(); let water = roll() * 100 < f32(c.number); let life = select(1.9, 1.2, water) * (.55 + .45 * roll()); if (a <= 0 || a >= life) { return; }
  let ground = c.at.z - c.high; let up = vec3f(0, 0, 1); var out: vec3f; var start: vec3f; var fast = c.spread; var k1 = 1.5;
  if (c.wall > .5) {
    // a crown around the place of contact: up over the edge of the bonnet and out to both sides, some of it back over the bonnet
    let turn = 3.1415927 * (1.12 * roll() - .06); let flat = vec3f(-c.n.y, c.n.x, 0); let crown = flat * cos(turn) + up * sin(turn); out = crown + c.n * (.8 * roll() - .25); start = c.at + crown * (c.every * vec3f(1, 1, 1.2) * sqrt(roll())) + up * .08; let quick = roll(); fast *= .22 + 1.05 * quick * quick; if (water) { k1 = .9; }
  } else {
    let turn = 6.2831853 * roll(); let flat = vec3f(cos(turn), sin(turn), 0); fast *= .2 + roll(); out = flat * select(1.0, 1.4, water) + up * ((.08 + .5 * roll()) * select(1.0, .55, water)); start = c.at + flat * (c.every * sqrt(roll())) - up * (c.high * mix(.9 * roll(), .95, f32(water)));      // spray leaves the road low and flat
  }
  let v = c.push * (.5 + roll()) + out * fast; let sink = select(.05 + .22 * c.wet, .9, water); let r = select(.07 + .36 * sqrt(a), .05 + .26 * sqrt(a), water); let p = dust_at(start, v, k1, sink, ground, r, a); let vel = (p - dust_at(start, v, k1, sink, ground, r, max(a - .012, 0))) / .012;
  // at first it shoots out in rays, then it hangs in the air
  let w = c.area * exp(.5 * gauss()) * smoothstep(0, .03, a) * exp(-a / .6) * (1 - smoothstep(life * .5, life, a)); put_long(p, vel, vel * .022, r, w, vec2f(.4, 1.3), p.z - ground, select(c.tint * (.8 + .35 * roll()), mix(vec3f(.92), c.tint * .8, roll()), water), roll() + f32(water));
}
