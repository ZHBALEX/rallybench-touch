// Part 2: births. A job is one wheel, one kind of water and 1/240 s. Drops do not leave the tyre evenly but in sheets and strings: speeds and angles follow a smooth noise of time and angle.
@group(1) @binding(1) var<storage, read> jobs: array<Job>;
@group(1) @binding(2) var<storage, read_write> drops: array<Drop>;
@group(1) @binding(3) var<storage, read_write> puffs: array<Puff>;

fn job_of(i: u32, base: u32, n: u32) -> u32 { var lo = 0u; var hi = n; while (hi - lo > 1u) { let m = (lo + hi) / 2u; if (jobs[base + m].first <= i) { lo = m; } else { hi = m; } } return base + lo; }

fn slot_at(J: Job, t: f32, c: vec3f) -> Slot { return Slot(c, t, J.f, J.v, J.water, J.slope, J.spin, 0, J.side, J.rear, 0, 0); }

@compute @workgroup_size(64) fn birth_drops(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= X.births.x) { return; }
  let J = jobs[job_of(id.x, 0u, X.jobs.x)]; let n = id.x - J.first; dice = hash_u(J.seed + n * 2654435761u);
  let u = (f32(n) + roll()) / f32(J.count); let t = mix(J.t0, J.t1, u); let c = mix(J.p0, J.p1, u); let f = vec3f(J.f, dot(J.f, J.slope)); let rt = vec3f(J.f.y, -J.f.x, dot(vec2f(J.f.y, -J.f.x), J.slope));
  let v = J.v; let hd = vec3f(J.head, dot(J.head, J.slope)); let ht = vec3f(J.head.y, -J.head.x, 0); let way = 37.7 * (J.side + 2.3 * J.rear); var d: Drop; d.t0 = t; d.p = c; var vel = vec3f(0); var r = .0005; d.glint = roll();
  if (J.kind == 1u) {
    // the film that sticks to the tread and is thrown off tangentially
    var la = roll() * 1.04 - .52; if (roll() < .75) { la = (floor(roll() * 5.99) - 2.5) / 5.4 + .025 * gauss(); }
    let ph = min(.035 - log(1 - roll() * .9999) * .166 * (1 + .5 * noise2(t * 45, la * 3 + way)), 1.2); let et = .86 + .14 * roll(); let U = J.spin;
    d.p += ht * (la * TREAD) - hd * (ROUND * sin(ph)); d.p.z += max(RADIUS - ROUND * cos(ph), 0) + .006;
    vel = (f * v - hd * (U * cos(ph) * et)) * .9 + ht * (max(v, abs(U)) * (la * .30 + J.side * .030 * (1 + noise2(t * 30, la * 2 + way)) + .016 * gauss() + .05 * noise2(t * 110, la * 5 + way))); vel.z += U * et * sin(ph) + .5 * roll(); r = .00050 * exp(.45 * gauss());
  } else if (J.kind == 2u) {
    // squeezed out sideways
    let sd = select(-1.0, 1.0, roll() < .68) * J.side; let be = pow(roll(), 1.5); let g3 = roll(); let g4 = roll(); let burst = noise2(t * 24, sd * 3 + way);
    let sp = v * (.10 + .20 * (1 - be) + .10 * noise2(t * 70, be * 2 + sd * 9 + way)) * (.30 + .85 * pow(g3, .55)) * (.72 + .36 * burst); let el = radians(5 + 44 * be + 9 * noise2(t * 120, be * 3 + sd * 9 + way) + 8 * g4 * g4 * g4 + 2 * gauss());
    d.p += rt * (sd * TREAD * .52) + f * (.10 * roll() - .05); d.p.z += .008; vel = rt * (sd * sp * cos(el)) + f * (v * (.03 + .20 * roll() + .12 * noise2(t * 50, be * 2 + sd * 9 + way))); vel.z += sp * sin(el); r = .00042 * exp(.45 * gauss());
  } else if (J.kind == 5u) {
    // a wheel that slides ploughs the film of water before it: a low, dense fan in the direction of the slide
    let sl = J.water; let be = pow(roll(), 1.6); let az = gauss() * .45; let el = radians(5 + 42 * be + 8 * noise2(t * 60, be * 3 + way)); let sp = sl * (.45 + .75 * roll()) * (.8 + .4 * noise2(t * 40, az * 2 + way)); let e = f * cos(az) + rt * sin(az);
    d.p += hd * ((roll() - .5) * .24) + e * .10; d.p.z += .010; vel = f * (v * .30) + e * (sp * cos(el)); vel.z += sp * sin(el); r = .00050 * exp(.5 * gauss());
  } else if (J.kind == 6u) {
    // mud and small stones off the tread
    let ph = min(.05 - log(1 - roll() * .9999) * .30, 1.3); let U = J.spin * (.80 + .2 * roll()); let la = roll() - .5;
    d.p += ht * (la * TREAD) - hd * (ROUND * sin(ph)); d.p.z += max(RADIUS - ROUND * cos(ph), 0) + .01; vel = (f * v - hd * (U * cos(ph))) * .92 + ht * (gauss() * (.6 + .05 * abs(U)) + J.side * .5) ; vel.z += abs(U) * sin(ph) * (.6 + .5 * roll()) + .4 * roll(); r = clamp(.0026 * exp(.62 * gauss()), .0011, .013);
  } else if (J.kind == 8u) {
    // leaves that the car whirls up from the road
    d.p += rt * (gauss() * .55) - f * (roll() * 1.2); d.p.z += .04 + .25 * roll(); vel = f * (v * (.12 + .38 * roll())) + rt * (gauss() * 1.7) + vec3f(0, 0, 1.2 + .085 * v * roll()); r = mix(.010, .021, roll());
  } else if (J.kind == 3u) {
    // drops around the sheets out of standing water
    let sd = select(-1.0, 1.0, roll() < .66) * J.side; let w = throw_side(slot_at(J, t, c), pow(roll(), 1.1) * 1.06, sd, floor(roll() * 2), gauss() * .9); d.p = w.p; vel = w.v * (1 + .05 * gauss()) + vec3f(gauss(), gauss(), gauss()) * (.012 * v); r = .00052 * exp(.45 * gauss());
  } else {
    let w = throw_bow(slot_at(J, t, c), roll(), floor(roll() * 2), gauss() * .9); d.p = w.p; vel = w.v * (1 + .04 * gauss()) + vec3f(gauss(), gauss(), gauss()) * (.012 * v); r = .0014 * exp(.55 * gauss()); d.air = J.f * (v * (.30 + .25 * roll())); vel -= vec3f(d.air, 0);
  }
  d.s0 = max(length(vel), .05); d.d = vel / d.s0; d.k = clamp(2.5e-4 / r, .06, 2.2); if (J.kind != 4u) { d.air = J.f * (v * (.10 + .14 * roll())); } if (J.kind == 4u) { d.k = .085 * exp(.6 * gauss()); } if (J.kind == 8u) { d.k = 3.2; } d.w = select(J.area * exp(.35 * gauss()), 3.1416 * r * r, J.kind >= 6u); d.r = r; d.kind = J.kind; d.life = 1.5 * (.55 + .45 * roll());
  // where does it come down: on the ground, on the car, on the flap behind the wheel
  let wheelY = select(1.23, -1.23, J.rear > .5); var last = 0.0; var a = .010; var before = vec3f(0); let car0 = F.carPos + X.carVel * (t - X.now);
  for (var i = 0; i < 20; i++) {
    let q = fly(d.p, d.d, d.s0, d.air, d.k, a).p; let h = q.z - (c.z + dot(q.xy - c.xy, J.slope)); let l = q - car0 - X.carVel * a; let o = vec3f(dot(l, F.carX), dot(l, F.carY), dot(l, F.carZ));
    if (h < 0) { var lo = last; var hi = a; for (var k = 0; k < 7; k++) { let m = (lo + hi) * .5; let p = fly(d.p, d.d, d.s0, d.air, d.k, m).p; if (p.z < c.z + dot(p.xy - c.xy, J.slope)) { hi = m; } else { lo = m; } } d.life = min(d.life, lo); break; }
    if (in_body(o)) { d.life = min(d.life, last); break; }
    let flap = wheelY - .43; if (i > 0 && (before.y - flap) * (o.y - flap) < 0) { let m = mix(before, o, (flap - before.y) / (o.y - before.y)); if (abs(abs(m.x) - .775) < .125 && m.z > select(.16, .115, J.rear > .5) && m.z < .5) { d.life = min(d.life, mix(last, a, .5)); break; } }
    before = o; last = a; if (a >= d.life) { break; } a = min(a * 1.35 + .004, d.life);
  }
  drops[(X.births.y + id.x) & (DROPS - 1u)] = d;
}

@compute @workgroup_size(64) fn birth_puffs(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= X.puffs.x) { return; }
  let J = jobs[job_of(id.x, X.jobs.z, X.jobs.y)]; let n = id.x - J.first; dice = hash_u(J.seed + n * 2654435761u);
  let u = (f32(n) + roll()) / f32(J.count); var p: Puff; p.t0 = mix(J.t0, J.t1, u); p.p = mix(J.p0, J.p1, u); let rt = vec3f(J.f.y, -J.f.x, 0); p.p += rt * ((roll() - .5) * TREAD); p.p.z += .03;
  p.f = J.f; p.v = J.v; p.side = J.side; p.rear = J.rear; p.w = J.area * exp(.4 * gauss()); p.kind = J.kind; p.life = 2.6;
  if (J.kind == 10u) { p.u = vec4f(min(-log(max(roll() * roll(), 1e-6)) * .235, 1.2), .52 + .36 * gauss(), .5 + .33 * gauss(), roll()); }
  else if (J.kind >= 13u) { // steam of a sliding or spinning wheel, exhaust: out of one place with a speed
    let e = vec3f(gauss(), gauss(), gauss()); p.p = mix(J.p0, J.p1, u); var vel = vec3f(J.head * J.v, 0); var k = 1.6;
    if (J.kind == 13u) { p.p += e * vec3f(.07, .07, .02); p.p.z = max(p.p.z, J.p0.z + .02); vel += vec3f(J.f * J.spin, .9 + 1.6 * roll()) + e * (.35 + .05 * J.spin); } else { p.p += e * .012; vel += vec3f(J.f * J.spin, 0) + e * (.10 + .06 * abs(J.spin)); k = 1.1; }
    p.u = vec4f(vel, k * exp(.35 * gauss())); p.life = select(2.4, 1.9, J.kind == 15u); }
  else { // torn off the sheets: starts like them and is stopped by the air
    let c = mix(J.p0, J.p1, u); var w: Throw; if (J.kind == 11u) { w = throw_side(slot_at(J, p.t0, c), pow(roll(), .9), select(-1.0, 1.0, roll() < .72) * J.side, floor(roll() * 2), gauss()); } else { w = throw_bow(slot_at(J, p.t0, c), roll(), floor(roll() * 2), gauss()); }
    let vel = w.v * (.92 + .10 * gauss()) + vec3f(gauss(), gauss(), gauss()) * (.02 * J.v); p.p = w.p; p.u = vec4f(vel, select(.9, .3, J.kind == 12u) * exp(.5 * gauss())); p.life = 2.0; }
  puffs[(X.puffs.y + id.x) & (PUFFS - 1u)] = p;
}
