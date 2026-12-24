// Part 8: steam out of the engine after a blow to the nose. One plume, narrow where it leaks out and wide above: puffs leave one after the other, follow the same air and overlap. Each one is drawn at the full size of the picture, with folds, a lit upper side and an edge that dissolves.
// Nothing is remembered: where a puff is follows from the moment at which it came out, so a replay can run in any direction.
@group(1) @binding(12) var foldMap: texture_2d<f32>;                       // height of the folds, their slope, whole wisps

/** Puffs per second. Every eighth one is always there, the others only where gaps would open between them. */
const STEAM_RATE = 80.0;

/** Upper side of the car at y, along the middle (car space). Behind it the air goes down slowly. */
fn body_top(y: f32) -> f32 { return min(.94 + max(.75 - y, 0) * .62 - max(y - .75, 0) * .10, max(1.42 + min(y + 1.1, 0) * .62, .96 + (y + 1.84) * .25)); }
/** Level vector, turned to the left. */
fn turned(v: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }
/** Way of a puff, seen from the place of the car now. Where the car was when it came out follows from its speed and turning now. The car tears it along for a moment, then it stays behind over bonnet and roof and rises. born = when it came out, gap = how far it keeps away from the body. */
fn steam_way(start: vec3f, jet: vec3f, gap: f32, born: f32, a: f32) -> vec3f {
  let v = X.carVel; let back = X.steam.w * a; let o = F.carX * start.x + F.carY * start.y + F.carZ * start.z; let slow = 1 / (1 + length(v.xy) / 14);
  var p = turned(o, back) - turned(v, back * .5) * a + turned(v, back) * (.16 * (1 - exp(-a / .16))) + (F.carX * jet.x + F.carY * jet.y) * (.5 * (1 - exp(-a / .5))) + vec3f(F.wind.xy * (a * .3), (jet.z * .5 * (1 - exp(-a / .5)) + .55 * a) * slow);
  let q = vec3f(dot(p, F.carX), dot(p, F.carY), dot(p, F.carZ)); p.z += max(body_top(q.y) + gap - q.z, 0) * (1 - smoothstep(.75, 1.05, abs(q.x))) * smoothstep(.4, .8, F.carZ.z) * mix(1, smoothstep(0, .3, a), X.steam2.y);
  // eddies that change slowly: neighbours go nearly the same way
  let w = F.carPos + p - vec3f(0, 0, born * .35); return p + noise3(w / 1.05 + 7.3) * (.30 * (1 - exp(-a / .8))) + noise3(w / .42 + 3.1) * (.10 * (1 - exp(-a / .35)));
}

struct SteamOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) c: vec4f, @location(2) @interpolate(flat) seed: vec4f, @location(3) @interpolate(flat) up: vec4f, @location(4) @interpolate(flat) k: vec4f }
@vertex fn steam_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) j: u32) -> SteamOut {
  var o: SteamOut; o.pos = vec4f(0, 0, -1, 1); let life = X.steam.z; let all = i32(X.steam2.w);
  // the far ones first: seen from the front that is what came out long ago, seen from behind what comes out now
  let number = i32(floor(X.steam.x * STEAM_RATE)) - select(i32(j), all - 1 - i32(j), dot(V.cam - F.carPos, F.carY) > 0); let born = f32(number) / STEAM_RATE; let a = max(X.steam.x - born, 0); if (number < 0 || a >= life) { return o; }
  dice = hash_u(u32(number) * 2654435761u + 7u); let main = roll() > .25; let side = select(-1.0, 1.0, X.steam2.x > 0); let open = X.steam2.y;
  // out from under the front edge of the bonnet, less out of the gap at its other end; without bonnet from the radiator and the engine
  var start = mix(vec3f(X.steam2.x, 1.93, .80), vec3f(X.steam2.x * .8, 1.66, .66), open); if (!main) { start = mix(vec3f(-side * .60, 1.12, .90), vec3f(-side * .25, 1.30, .66), open); } start += vec3f(.13 * noise2(born * 1.3, 3) + .04 * gauss(), .04 * gauss(), 0);
  let jet = vec3f(.08 * gauss() + .30 * noise2(born * .9, 11), .08 * gauss() + .25 * noise2(born * 1.1, 23), .85 + .25 * roll()); let r = (.065 + .27 * pow(a, .75)) * exp(.20 * gauss()); let gap = .02 + .6 * r + .10 * roll();
  // how fast the plume runs here tells how many puffs it needs; at speed each one is a streak from its neighbour behind to the one in front
  let u = max(distance(steam_way(start, jet, gap, born, a + .01), steam_way(start, jet, gap, born, max(a - .01, 0))) / (.01 + min(a, .01)), .3); let wide = u / (r * STEAM_RATE * select(.25, .75, main)); let need = smoothstep(vec3f(.30), vec3f(.65), wide * vec3f(8, 4, 2)); let tier = countTrailingZeros(u32(number) | 8u); let there = select(need[2u - min(tier, 2u)], 1.0, tier == 3u); if (there <= 0) { return o; }
  let rate = STEAM_RATE * .125 * (1 + need.x + 2 * need.y + 4 * need.z); let reach = .55 / (rate * select(.25, .75, main)); let p = F.carPos + steam_way(start, jet, gap, born, a); let rel = p - V.cam; let s = seen(rel, vec3f(0)); let h0 = V.viewProjStill * vec4f(F.carPos + steam_way(start, jet, gap, born, max(a - reach, 0)) - V.cam, 1); let h1 = V.viewProjStill * vec4f(F.carPos + steam_way(start, jet, gap, born, a + reach) - V.cam, 1); if (!s.ok || h0.w < .08 || h1.w < .08) { return o; }
  // it comes in puffs, for ten seconds with force, afterwards it is a thin plume. The faster it runs and the wider it is, the thinner
  let force = smoothstep(0, .35, born + .1) * (.22 + .78 * exp(-born * born / 60)) * (.80 + .45 * noise2(born * 1.8, 5)); let above = dot(p - F.carPos, F.carZ); let seat = X.steam2.z;
  let tau = .80 * mix(.4, 1.0, X.steam.y) * force * pow(u * r, -.6) * mix(1, .60 * mix(1, .50, smoothstep(.95, 1.3, above)), seat); let strong = (1 - exp(-1.5 * tau / (1.1 + 2 * r * rate * select(.25, .75, main) / u))) * there * smoothstep(0, .07, a) * smoothstep(.35 + .5 * r, 1.3 + r, s.now.z); if (strong < .004) { return o; }
  let hs = X.size.xy * .5; let px = hs.x / (V.tanX * s.now.z); let half = max(r * px, 1.0); let q0 = h0.xy / h0.w; let q1 = h1.xy / h1.w; let mid = (q0 + q1) * .5; let way = (q1 - q0) * hs; let l = length(way) * .5; let e = select(vec2f(1, 0), way / max(2 * l, 1e-4), l > .01); let long = sqrt(half * half + l * l); let q = vec2f(f32(i & 1u), f32(i >> 1u)) * 2 - 1;
  if (any(abs(mid) > 1 + vec2f(long) / hs)) { return o; } o.pos = vec4f(mid + (e * (q.x * long) + vec2f(-e.y, e.x) * (q.y * half)) / hs, .5, 1);
  // the pattern stays upright whichever way the puff is smeared
  o.at = e * q.x + vec2f(-e.y, e.x) * q.y; let turn = 6.2831853 * roll() + (roll() - .5) * 1.2 * a; let light = in_fog(air_light(p, rel, max(above, .1), .55) * 1.18, p); o.c = vec4f(light, strong); o.seed = vec4f(roll(), roll(), cos(turn), sin(turn)); o.up = vec4f(V.right.z, V.up.z, -V.forward.z, s.now.z); o.k = vec4f(mix(.02, 1.05, pow(a / life, 1.3)), r, a * .05, max(log2(256 * .17 / half), 0)); return o;
}
@fragment fn steam_fragment(i: SteamOut) -> @location(0) vec4f {
  let far = dot(i.at, i.at); if (far >= 1) { discard; } let turn = i.seed.zw; let u = vec2f(dot(i.at, turn), dot(i.at, vec2f(-turn.y, turn.x)));
  // two layers of folds that move against each other: it boils
  let A = textureSampleLevel(foldMap, wrap, u * .17 + i.seed.xy + vec2f(i.k.z, 0), i.k.w); let B = textureSampleLevel(foldMap, wrap, u * .31 + i.seed.yx - vec2f(0, i.k.z * 1.7), i.k.w + 1); let h = A.x * .62 + B.x * .38; let g0 = (A.yz - .5) * .62 + (B.yz - .5) * .38; let g = vec2f(g0.x * turn.x - g0.y * turn.y, g0.x * turn.y + g0.y * turn.x);
  let ball = 1 - far; let deep = ball * 1.35 + (h - .5) * 1.3 + (A.w - .5) * .8 - .62 - i.k.x; if (deep <= 0) { discard; } let c = i.c.a * smoothstep(0, .85, deep) * smoothstep(0, .5 * i.k.y + .04, solid_at(i.pos.xy * X.size.zw) - i.up.w + ball * i.k.y * .4); if (c < .003) { discard; }
  let n = normalize(vec3f(i.at * .42 - g * 2.4, .55 + ball * .4)); let top = dot(n, normalize(i.up.xyz + vec3f(0, 1e-4, 0))); return vec4f(i.c.rgb * (mix(.74, 1.34, sat(.5 + .62 * top)) * (.90 + .16 * h)) * c, c);
}
