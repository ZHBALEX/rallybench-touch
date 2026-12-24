import{a as e}from"./pack-DgUb-rmQ.js";import{E as t,T as n,d as r,f as i,i as a,u as o}from"./main-Dcmetayv.js";import{L as s,S as c}from"./ui-FE-JguiT.js";import{t as l}from"./road_common-DcaTSwS8.js";var u=`// Writes the tracks of the tyres: old ones fade, the stretch in front of the car is emptied, every wheel adds the piece it has rolled since the last frame. See src/render/outside_tracks.ts.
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
`,d=384,f=1024,p=102.4,m=8,h=`rgba16float`,g=new WeakMap;function _(e){let t=g.get(e.device);return t||(t=e.device.createTexture({label:`tyre tracks`,size:[d,f],format:h,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}),g.set(e.device,t)),t}var v=(e,t,n)=>{let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)},y=class{R;data=new Float32Array(32);uniform;group;fade;clear;add;old=[0,1,2,3].map(()=>({s:0,d:0,on:!1}));head=NaN;p={s:0,d:0};view;constructor(e){this.R=e;let n=e.gpu.device,r=t(n,u,`tyre tracks`),i=(e,t,n=`add`)=>({color:{srcFactor:e,dstFactor:t,operation:n},alpha:{srcFactor:e,dstFactor:t,operation:n}}),a=n.createBindGroupLayout({label:`tyre tracks`,entries:[{binding:0,visibility:3,buffer:{}}]}),o=n.createPipelineLayout({bindGroupLayouts:[a]}),s=(e,t,i,a,s=`triangle-list`)=>n.createRenderPipeline({label:e,layout:o,vertex:{module:r,entryPoint:t},fragment:{module:r,entryPoint:i,targets:[{format:h,...a?{blend:a}:{}}]},primitive:{topology:s}});this.fade=s(`tracks fade`,`whole`,`nothing`,i(`zero`,`constant`)),this.clear=s(`tracks end`,`whole`,`nothing`),this.add=s(`tracks`,`piece`,`press`,i(`one`,`one`,`max`),`triangle-strip`),this.uniform=n.createBuffer({size:this.data.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:`tyre tracks`}),this.group=n.createBindGroup({layout:a,entries:[{binding:0,resource:{buffer:this.uniform}}]}),this.view=_(e.gpu).createView()}encode(e,t){let n=c.last,r=t.state,i=this.data,a=t.sd[0];if(!n||!r||t.dt<=0)return;let o=!(Math.abs(a-this.head)<30),s=Math.abs(t.speed);if(o)for(let e of this.old)e.on=!1;let l=!1;for(let e=0;e<4;e++){let t=r.wheels[e],o=this.old[e],c=n.project(t.x,t.y,a,this.p),u=Math.hypot(c.s-o.s,c.d-o.d),d=o.on&&t.contact&&u<6,f=d&&u>.01?Math.abs(Math.atan2(c.d-o.d,c.s-o.s)):0,p=Math.hypot(t.slipLat,t.slipLong),m=Math.min(1.4,t.load/3e3),h=.5*(Math.abs(Math.cos(f))*.19+Math.abs(Math.sin(f))*.15)+.012,g=Math.min(1,t.soft+.5*t.dirt),_=(v(1.2,6,p)*(.55+.45*g)+.38*v(.3,.8,g))*m;i.set([o.d,o.s,c.d,c.s,h,d?v(.4,4,s)*Math.min(1,.5+m):0,d?v(5,20,s)*(.35+.65*v(5e-4,.006,t.water)):0,d?Math.min(1,_)*v(.3,2,s):0],e*8),l||=d,o.s=c.s,o.d=c.d,o.on=t.contact}this.R.gpu.queue.writeBuffer(this.uniform,0,i);let u=e.beginRenderPass({label:`tyre tracks`,colorAttachments:[{view:this.view,loadOp:o?`clear`:`load`,storeOp:`store`,clearValue:[0,0,0,0]}],timestampWrites:this.R.timer.pass(`tyre tracks`)});u.setBindGroup(0,this.group);let p=Math.min(t.dt,.1),h=.6+.5*t.rain;u.setPipeline(this.fade),u.setBlendConstant({r:Math.exp(-p*h/1.6),g:Math.exp(-p/.55),b:Math.exp(-p/40),a:Math.exp(-p*h/.9)}),u.draw(3),!o&&a>this.head&&this.empty(u,this.head+m,a+m),l&&(u.setScissorRect(0,0,d,f),u.setPipeline(this.add),u.draw(4,8)),u.end(),this.head=o?a:Math.max(this.head,a),a<this.head-20&&(this.head=a)}empty(e,t,n){let r=e=>Math.floor(e/p*f),i=r(t),a=Math.min(f,r(n)-i);if(a<=0)return;let o=(i%f+f)%f;e.setPipeline(this.clear),e.setScissorRect(0,o,d,Math.min(a,f-o)),e.draw(3),o+a>f&&(e.setScissorRect(0,0,d,o+a-f),e.draw(3))}},b=e({GROUND_CODE:()=>x,Ground:()=>A}),x=[`// Rings of the rain in standing water, for the shaders of road and ditches. Self-contained: no bindings, all names start with rr_ or rain_.

fn rr_hash(p: u32) -> u32 { var x = p * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }

/** Every cell of four turned grids gets a drop at its own time and at a new place each time; its ring dies before it reaches the border of the cell.
    p: place on the water in metres (may be wrapped, not larger than a few hundred metres); dx, dy: change of p from pixel to pixel; time in s; rain 0 ... 1.
    Result: xy = slope of the water, z = mean square slope of the waves that are too fine for this pixel (for a GGX mirror: alpha^2 += z). Nothing has to be faded out by distance. */
fn rain_rings(p: vec2f, dx: vec2f, dy: vec2f, time: f32, rain: f32) -> vec3f {
  const CELL = array<vec4f, 4>(vec4f(0.31, 0.52, 0.955336, 0.295520), vec4f(0.27, 0.46, 0.453596, 0.891207), vec4f(0.35, 0.60, -0.323290, 0.946300), vec4f(0.23, 0.40, -0.856889, 0.515501));   // size in m, period in s, cosine and sine of the turn
  const K = 502.65;                                                         // waves of 12.5 mm
  let foot = max(dot(dx, dx), dot(dy, dy)); let mean = 0.00029 * rain; if (rain <= 0.0) { return vec3f(0.0); } let near = 1.0 - smoothstep(0.005, 0.04, foot); if (near <= 0.0) { return vec3f(0.0, 0.0, mean); }
  var g = vec2f(0.0); var lost = 0.0;
  for (var i = 0u; i < 4u; i++) {
    let k = CELL[i]; let q = vec2f(k.z * p.x - k.w * p.y, k.w * p.x + k.z * p.y) / k.x + 64.0; let c = floor(q); let id = rr_hash(bitcast<u32>(i32(c.x)) * 73u + rr_hash(bitcast<u32>(i32(c.y)) + i * 977u)); let t = time / k.y + f32(id & 65535u) / 65536.0; let age = fract(t); let n = rr_hash(id ^ (u32(floor(t)) * 2654435761u)); let m = rr_hash(n);
    if (f32(m >> 16u) / 65536.0 > rain) { continue; } let size = smoothstep(0.30, 0.95, f32(m & 65535u) / 65536.0); let v = (q - c - 0.5 - (vec2f(f32(n & 65535u), f32(n >> 16u)) / 65536.0 - 0.5) * (1.0 - 0.23 / k.x)) * k.x; let l = length(v); let x = 0.006 + age * k.y * 0.20 - l; if (x < -0.004) { continue; }   // x = distance behind the front
    let e = vec2f(k.z * v.x + k.w * v.y, k.z * v.y - k.w * v.x) / max(l, 0.006); let w = K * (abs(dot(dx, e)) + abs(dot(dy, e))); let keep = exp(w * w * -0.0417);      // e: away from the middle of the ring; w: angle of the wave within the pixel
    let a = 0.42 * pow(1.0 - age, 1.6) * size * smoothstep(-0.004, 0.002, x) * exp(max(x, 0.0) * -58.0); g += e * (a * keep * sin(x * K)); lost += 0.5 * a * a * (1.0 - keep * keep);
  }
  return vec3f(g * near, mix(mean, lost, near));
}
`,`// What the tyres have done to the ground: a strip along the road, 12 m wide and 102.4 m long, that repeats along the stage and is written by src/render/outside_tracks.ts. For the ground shaders, which bind it as \`trackTex\` in their group 2.
/** p = metres to the right of the centre line, metres along the stage. x = share of the water that is pushed away (flows back within seconds), y = foam, z = scraped: rubber on tarmac, torn earth beside it, w = water that was pushed onto both borders. */
fn tyre_tracks(p: vec2f) -> vec4f {
  let far = p.y - F.carSD.x; let k = smoothstep(6.0, 4.5, far) * smoothstep(-90.0, -70.0, far) * step(abs(p.x), 5.9); if (k <= 0) { return vec4f(0); }
  return textureSampleLevel(trackTex, softRepeat, vec2f(p.x / 12 + .5, p.y / 102.4), 0) * k;
}
`,l,`// The wet road of the film: patched and cracked tarmac, sand, moss, needles, gravel, a film of water that fills the hollows, puddles, and the shoulder beyond the broken edge.
// Everything is decided by heights in millimetres over the plane of the stone tops: bitumen, sand, moss and water are levels that drown the stones one by one. Port of road_material() of the film; comes after road_common.wgsl.

/** One row of road.pack (36 bytes), see docs/ASSETS.md. */
struct RoadVertex {
  @location(0) pos: vec4f,       // snorm16x4, relative to the origin of the chunk, times 32767 / 4096 m
  @location(1) nrm: vec2f,       // snorm16x2, octahedral
  @location(2) ds: vec2f,        // float32x2: metres to the right of the centre line, metres along the stage
  @location(3) a: vec4f,         // snorm16x4: level of the water over the ground (x .08 m), distance beyond the edge of the tarmac, distance to the outline of a repair (< 0 inside), driven line (x 4 m)
  @location(4) b: vec4f,         // unorm8x4: dirt, cracks, needles, moss
  @location(5) c: u32,           // fat bitumen (8 bits), free (8 bits), heading / PI (snorm16)
}
struct RoadIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,                            // place relative to the camera
  @location(1) normal: vec3f,
  @location(2) p: vec2f,                              // d, s - s0
  @location(3) a: vec4f,                              // water, over, patch, line in metres
  @location(4) b: vec4f,
  @location(5) c: vec3f,                              // fat, direction to the right (x, y)
  @location(6) @interpolate(flat) s0: f32,
  @location(7) @interpolate(flat) hand: f32,          // -1 in the images behind the ends of the stage
}

const ROAD_SCALE = 32767.0 / 4096.0;
fn road_vertex(v: RoadVertex, id: u32) -> RoadIn {
  let end = id >> END_SHIFT; let k = roadChunks[id & ((1u << END_SHIFT) - 1u)]; var o: RoadIn; o.rel = world_image((k.origin - V.cam) + v.pos.xyz * ROAD_SCALE, end); o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = world_image_dir(oct_decode(v.nrm), end); o.hand = hand(end); o.p = vec2f(v.ds.x, v.ds.y - k.s0);
  o.a = v.a * vec4f(.08, 4, 4, 4); o.b = v.b; let u = unpack4x8unorm(v.c); let h = unpack2x16snorm(v.c).y * PI; o.c = vec3f(u.x, world_image_dir(vec3f(cos(h), -sin(h), 0), end).xy); o.s0 = k.s0; return o;
}

/** Colour, rank test and slopes of loose things that lie on the ground: share of the pixel that they cover, their colour, slope and height (0 .. 1). */
struct Loose { cover: f32, color: vec3f, slope: vec2f, height: f32, lost: f32 }
/** density: a thing is there where its random rank is smaller. k = steepness of cover(density) for the layer, seen from far away: 1 - exp(-k * density). Above 1 the ground between the things is covered as well, with the plain colour \`rest\`. */
fn loose(layer: i32, uv: vec2f, dx: vec2f, dy: vec2f, density: f32, k: f32, rest: f32, mean: vec3f, lod: f32) -> Loose {
  var o: Loose; if (density < .0005) { return o; } let far = 1 - exp(-k * min(density, 1)); let w = smoothstep(1.4, 3.4, lod) * (1 - REF);
  // far away and nearly nothing there: no need to look at the pictures (this is most of the road)
  if (w > .999 && far < .05) { o.cover = far; o.color = mean; o.height = .2; o.lost = 1; return o; }
  let c = textureSampleGrad(tileColor, softRepeat, uv, layer, dx * .5, dy * .5); let all = smoothstep(.985, 1.0, density); let there = mix(1 - smoothstep(.980, .996, c.a), far, w); o.cover = mix(mix(cov(density - c.a, -.004, .004, 0), far, w), 1, all); if (o.cover < .004) { o.cover = 0; return o; }
  let n = textureSampleGrad(tileShape, softRepeat, uv, layer, dx * .5, dy * .5); o.color = mix(c.rgb, vec3f(rest), all * (1 - there)); o.slope = slope_of(n.xy); o.height = mix(n.b, .2, w); o.lost = w; return o;
}

fn road_ground(i0: RoadIn) -> Ground {
  var i = i0; if (REF > 0) { let j = noise4(i.pix.xy, F.frame).xy + fract(f32(F.frame) * vec2f(.7548777, .5698403)); let q = fract(j) - .5; i.p += dpdx(i0.p) * q.x + dpdy(i0.p) * q.y; i.a += dpdx(i0.a) * q.x + dpdy(i0.a) * q.y; i.b += dpdx(i0.b) * q.x + dpdy(i0.b) * q.y; i.c += dpdx(i0.c) * q.x + dpdy(i0.c) * q.y; }
  let p = i.p; let d = p.x; let s0 = i.s0; let near = 1 - REF; let dx = dpdx(i0.p) * near; let dy = dpdy(i0.p) * near; let foot = max(vec2f(length(vec2f(dx.x, dy.x)), length(vec2f(dx.y, dy.y))), vec2f(1e-6)); let lg = log2(foot); let dist = length(i.rel); let rise = select(1.0, -1.0, d > 0) * vec3f(V.cam.z + i.rel.z, dpdx(i0.rel.z) * near, dpdy(i0.rel.z) * near);
  let geo = normalize(i.normal); let T = normalize(vec3f(i.c.yz, 0) - geo * dot(vec3f(i.c.yz, 0), geo)); let B = cross(geo, T) * i.hand;
  let water = i.a.x; let over = i.a.y; let patchd = i.a.z; let line = i.a.w; let dirt = i.b.x; let sev = i.b.y; let ndl = i.b.z; let moss = i.b.w; let fat = i.c.x;

  // --- four independent noises at two sizes, one along the road only, the film of water
  let size = max(max(foot.x, foot.y), 1e-5) * .7 * f32(textureDimensions(noiseTex).x); let n1 = textureSampleLevel(noiseTex, softRepeat, p / 7.3 + vec2f(.13, fract(s0 / 7.3 + .41)), N_ROAD, log2(size / 7.3) - REF * 9); let n2 = textureSampleGrad(noiseTex, softRepeat, p / 1.13 + vec2f(.57, fract(s0 / 1.13 + .29)), N_ROAD, dx / 1.13, dy / 1.13);
  let n3 = textureSampleLevel(noiseTex, softRepeat, vec2f(.37, fract(s0 / 29 + p.y / 29)), N_ROAD, log2(size / 29) - REF * 9).xyz; let wv = textureSampleLevel(noiseTex, softRepeat, p / 11.3 + vec2f(.31, fract(s0 / 11.3 + .77)), N_WAVE, log2(size / 11.3) - REF * 9);
  let v1 = VU * (1 - keep(lg, vec4f(1.03, 1.07, .96, .86), vec4f(-.45, -.35, -3.95, -1.77), vec4f(-.16, -.28, -3.95, .44))) * near; let v2 = VU * (1 - keep(lg, vec4f(1.03, 1.09, .92, .84), vec4f(-3.16, -3.06, -6.67, -4.49), vec4f(-2.84, -2.99, -6.67, -2.21))) * near;
  let v3 = VU * (1 - 1 / (1 + exp2(vec3f(.94, .96, .96) * (lg.y - vec3f(1.89, 1.83, -1.96))))) * near; let vw = VU * (1 - keep(lg, vec4f(1, 1, 1.27, 1.44), vec4f(9, 9, .17, -3.35), vec4f(9, 9, 1.38, -3.35))).zw * near;
  let r1 = n1.x; let g1 = n1.y; let b1 = n1.z; let a1 = n1.w; let r2 = n2.x; let g2 = n2.y; let b2 = n2.z; let a2 = n2.w; let film = wv.z; let ws = wv.xy * .16 - .08; let lod = mix(1, .42, smoothstep(9.0, 38.0, dist)); let po = in_pixel(over); let on = cov(over, .02, -.02, po);

  // --- where the tyres of the cars before us ran
  let x = d - line; let lat = abs(abs(x) - .78); let e2 = foot.x * foot.x * .0833; let t1 = cov(lat, .128, .086, e2); let t2 = cov(abs(abs(x - (n3.x - .5) * .62) - .77), .17, .05, e2 + .384 * v3.x); let trk = max(t1, t2 * .55) * on; var tyre = vec4f(0); if (i.hand > 0) { tyre = tyre_tracks(vec2f(d, s0 + p.y)); } let ridge = cov(abs(lat - (.155 + (r2 - .5) * .04)), .05, 0, e2 + .0016 * v2.x) * on;

  // --- stones, finer in the repairs
  let pe = patchd + (b2 - .5) * .016; let pm = cov(pe, .0012, -.0012, .000256 * v2.z + in_pixel(patchd)); let k = select(1 / 1.5, 1 / 1.04, pm > .5); const R = vec2f(.93232729, .36161543);       // turned by .37 rad. const and not let: Firefox refuses the shader otherwise, because this function reads an override (REF)
  let au = vec2f(R.x * d - R.y * p.y, R.y * d + R.x * p.y) * k + fract(vec2f(-R.y, R.x) * (s0 * k)); let ax = vec2f(R.x * dx.x - R.y * dx.y, R.y * dx.x + R.x * dx.y) * k; let ay = vec2f(R.x * dy.x - R.y * dy.y, R.y * dy.x + R.x * dy.y) * k;
  var cs = textureSampleGrad(aggColor, sharpRepeat, au, ax, ay).rgb; let an = textureSampleGrad(aggShape, sharpRepeat, au, ax, ay); let hs = an.w * 4 - 3; let idn = an.z; let gs = slope_of(an.xy); var g = vec2f(R.x * gs.x + R.y * gs.y, -R.y * gs.x + R.x * gs.y);
  let ls = lg + log2(k * 1.5); let ka = keep(ls, vec4f(1.52, 1.52, 1.22, 1.37), vec4f(-8.97, -7.68, -7.22, -7.28), vec4f(-7.68, -8.97, -7.22, -7.29)); let vh = .3015 * (1 - ka.w) * near; let vid = .0739 * (1 - ka.z) * near; let slost = .1419 * (1 - .5 * (ka.x + ka.y)) * near;

  // --- cracks, sealing bands, seams
  let ck = textureSampleGrad(crackTex, sharpRepeat, p / vec2f(5.6, 22.4) + vec2f(.5, fract(s0 / 22.4 + .03)), dx / vec2f(5.6, 22.4), dy / vec2f(5.6, 22.4)); let cD = ck.x * 80; let hw = ck.y * 14 * sev * (1 - pm); let blk = ck.z;
  let seal = (ck.w - .5) * 120 + (b2 - .5) * 9 + cov(b1 + (r2 - .5) * .5, .55, .30, v1.z + .25 * v2.x) * 17; let cw = cD - hw * (.72 + b2 * .30 + r2 * .35); let cm = cov(cw, .55, -.55, in_pixel(cw)) * smoothstep(.4, 1.0, hw); let prox = exp(-.115 * max(cD - hw, 0)) * smoothstep(.6, 2.6, hw);
  let sb = cov(seal, .7, -.7, 81 * v2.z + in_pixel(seal)) * smoothstep(.22, .30, sev) * (1 - pm); let seam = cov(abs(pe + .003), .017, .012, in_pixel(patchd) + .000256 * v2.z) * cov(b1 + (r2 - .5) * .3, .30, .36, v1.z + .09 * v2.x);

  // --- bitumen drowns the stones: little on worn tarmac, much in fat spots and repairs
  let bit = mix(-1.5 + fat * .95 + trk * .22 + (r2 - .5) * .55, -.42 + (g1 - .5) * 1.15 + (r2 - .5) * .45, pm) + max(seam * .8, sb) * (1.55 + (g2 - .5) * 1.6); let vb = mix(.30 * v2.x, 1.32 * v1.y + .2 * v2.x, pm);
  let sx = vh + vb; let ex = cov(hs - bit, -.05, .13, sx); { let t = (bit - hs) / sqrt(sx + 1e-4); cs *= 1 + .42 * sqrt(1 - ka.w) * near * .5 * (t + sqrt(t * t + 2.55)) * select(0.0, 1.0, sx > 1e-3); }        // the stones that still look out are the bright ones
  var col = mix(mix(vec3f(.013, .0128, .0128), vec3f(.027, .0262, .0255), g2), cs, ex); var h = soft_max(hs, bit, sx); var vt = vh * ex;
  // stones torn out beside the cracks, along the edge and here and there
  let lx = prox * .72 + smoothstep(-.17, -.01, over) * .75 + .012 + cov(b1, .80, .97, v1.z) * .10; let lost = mix(cov(lx - idn, -.004, .004, 0), sat(lx), 1 - ka.z) * ex; col = mix(col, vec3f(.020, .0185, .017), lost * .88); h = mix(h, -2, lost); var gk = mix(.16, 1, ex) * (1 - lost * 1.7) * (1 - trk * .38);
  col = mix(col, vec3f(.0045), cm); h -= cm * 4; vt += cm * (1 - cm) * 16; let old = mix(mix(1.12, .80, cov(r1 + (g2 - .5) * .3, .35, .75, v1.x + .09 * v2.y)) * mix(1, .72, cov(wv.w, .55, .95, vw.y)), mix(.58, .80, cov(g1, .2, .8, v1.y)), pm); col *= old * mix(1, .84, trk);

  // --- sand and mud fill the hollows first, moss in the gaps near the edge and along the middle
  let lev = -3.4 + dirt * 4.9 + (g2 - .5) * 1.5 + (b2 - .5) * .5 - 1.3 * trk + (g1 - .5) * .9; let vl = vt + 2.25 * v2.y + .25 * v2.z + .81 * v1.y; let sm = cov(lev - h, -.10, .22, vl); let sand = mix(vec3f(.060, .046, .032), vec3f(.132, .104, .073), b2 * .55 + r2 * .45);
  col = mix(col, vec3f(.082, .064, .045), cov(dirt + (r2 - .5) * .5, .10, .9, .25 * v2.x) * .42); col = mix(col, sand, sm * .94); h = mix(h, soft_max(lev, h, vl), sat(sm + vl)); vt *= 1 - sm; gk *= 1 - sm * .88;
  let ml = -3.3 + moss * 4 + (g2 - .5) * 1.7 + (b2 - .5) * 1.1; let mm = cov(ml - h, -.05, .35, vt + 2.89 * v2.y + 1.21 * v2.z) * (1 - trk); let mcol = mix(vec3f(.016, .026, .0055), vec3f(.060, .078, .0170), b2); col = mix(col, mcol, mm); h = mix(h, ml + .5, mm); gk *= 1 - mm * .8;

  // --- loose gravel, spruce needles: single things out of a stock, there where rank < density
  let away = 1 - trk * .93; let gd = (dirt * dirt * .62 + smoothstep(-.34, .06, over) * cov(over, 1, .25, 0) * mix(.12, .62, cov(a1 + (r2 - .5) * .5, .30, .72, v1.w + .25 * v2.x)) + ridge * .07 + .008) * away; let mip = max(log2(sqrt(max(abs(dx.x * dy.y - dx.y * dy.x), 1e-12)) * 1024), 0);
  let gv = loose(T_GRAVEL, p + vec2f(.21, fract(s0 + .37)), dx, dy, gd, .54, .0977, vec3f(.170, .155, .137), mip); let lines = cov(a1 + (a2 - .5) * .35, .56, .86, v1.w + .1225 * v2.w); let nd = ndl * (lines * .85 + .10) * away * (1 + ridge * .5); let lv = loose(T_NEEDLES, p * 1.25 + vec2f(.43, fract(s0 * 1.25 + .11)), dx * 1.25, dy * 1.25, nd, 1.30, .0499, vec3f(.116, .070, .032), mip + .32); let gm = gv.cover; let lm = lv.cover;
  var sl = mix(mix(g * gk, gv.slope, gm), lv.slope * .8, lm); col = mix(mix(col, gv.color, gm), lv.color, lm); let top = h + gm * gv.height * 9 + lm * 1.1; let vs = mix(mix(slost * gk * gk, .22 * gv.lost, gm), .07 * lv.lost, lm);

  // --- level of the water in mm: hollows, runnels along the edge and near the crown, pushed out of the tyre tracks onto their borders
  let wc = max(water * 1000, water * 360); var w = wc + (r2 - .5) * 1.9 + (b2 - .5) * .8 + (film - .5) * 1.7 - 1.5 * trk + .9 * ridge;
  let re = cov(abs(over + .33 + (n3.y - .5) * .34), .030 + n3.z * .055, .012, .1156 * v3.y + e2) * cov(r1 + (n3.x - .5) * .5, .42, .55, v1.x + .25 * v3.x); let rc = cov(abs(d - .04 + (n3.z - .5) * .85), .018 + n3.x * .035, .006, .7225 * v3.z + e2) * cov(g1 + (n3.y - .5) * .4, .50, .62, v1.y + .16 * v3.y); w = max(w, -9 + max(re, rc * .92) * (9.4 + (r2 - .5) * 1.6));
  w += tyre.w * 1.4 - tyre.x * clamp(.5 * (w + 5), 2.0, 14.0);                                      // the tyres push the water aside, it flows back within seconds
  let dep = w - top; let vd = vt + 3.61 * v2.x + .64 * v2.z + 2.89 * vw.x + in_pixel(wc); let wm = cov(dep, -.05, .09, vd) * on; let full = cov(dep, .75, 1, vd) * on;

  // --- wet things are darker; the rim of the pools and the way along the cracks is soaked
  let damp = cov(max(w, wc) + (idn - .5) * 1.3 + (r2 - .5) * 1.2 + (film - .5) * 6.5 + prox * 3, -4.5, -2.9, 1.69 * vid + 6 * v2.x + 55 * vw.x); col = pow(saturate_color(col, 1.10), vec3f(1.05)) * mix(.95, .46, damp); let murk = mix(vec3f(.0085, .0090, .0088), vec3f(.052, .040, .028), smoothstep(.12, .7, dirt));
  let under = mix(col, murk, .42 + smoothstep(.5, 14.0, dep) * .50); col = mix(col, under, wm);
  var st = mix(.30 + (g2 - .5) * .12, mix(.46, .30, trk) + (idn - .5) * .16, ex); st = mix(st, .74, max(sm, mm)); st = mix(st, .42, max(gm, lm)); st = mix(st, .24, max(sb, seam * .8));

  // --- relief: tilted blocks, long waves. The walls of the cracks are far steeper than anything a pixel could show as a tilted surface: they count as a dark area that mirrors nothing
  let wt = cov(cD - hw, 2.6, -1.6, in_pixel(cw)); let wall = 4 * wt * (1 - wt) * smoothstep(.5, 1.6, hw);
  let block = vec2f((blk - .5) * .05, sin((blk - .5) * 19) * .025) * sev; sl = sl * lod + block + ws; let gone = gk * gk * (1 - lod * lod); let shown = vs * lod * lod;       // the film flattens the stones with the distance and makes them rougher instead

  var o: Ground; var u = surface_default(); let dry = 1 - wm; let up = vec3f(0, 0, 1); u.geo = geo; u.normal = normalize(mix(seen(tilt(geo, sl, T, B), geo, i.rel / -dist, max(gm, lm)), up, wm)); u.coatNormal = normalize(mix(tilt(geo, sl * .52, T, B), up, wm)); u.albedo = col * (1 - .35 * wall); u.rough = wider(st * mix(1, .82, damp), gone * .168); u.f0 = .035 * 2 * mix(.24, .50, damp); u.coat = mix(mix(.20, 1, damp), .15, max(sm * .6, mm)) * (1 - wall * .85); u.coatRough = wider(mix(.30, .065, damp), gone * .0455); u.ao = 1 - .5 * min(shown, .5); o.lost = shown; o.coatLost = shown * .27;
  // --- standing water: a level mirror with rings and a breath of wind
  var wn = vec2f(0); var wz = 0.0; if (full > .001 || wm > .001) { let t = F.time * .22; let q = p * .5 + vec2f(0, fract(s0 * .5)); let a = textureSampleGrad(noiseTex, softRepeat, q + vec2f(.35, .9) * t * .5, N_WATER, dx * .5, dy * .5); let b = textureSampleGrad(noiseTex, softRepeat, q + vec2f(-.31, .22) * t * .5 + .37, N_WATER, dx * .5, dy * .5); wn = (a.xy + b.zw - 1) * .7071 * .034; let fade = 1 - smoothstep(5.0, 12.0, dist); if (fade > 0 && F.rain > 0) { let k = rain_rings(vec2f(d, p.y + (s0 - 64 * floor(s0 / 64))), dx, dy, F.time, F.rain); wn += k.xy * fade; wz = k.z * fade * fade; } }
  o.sheet = wm; o.sheetNormal = tilt(up, wn * sat(full), T, B); o.sheetRough = mix(.035, mix(.012, .045, smoothstep(8.0, 60.0, dist)), full); o.sheetRough = sqrt(sqrt(sq(o.sheetRough * o.sheetRough) + wz * full)); o.sheetF0 = mix(.035, .02, full);
  // --- behind the car: foam, rubber on the tarmac, torn water
  let foam = tyre.y * smoothstep(.38, .75, tyre.y * .55 + r2 * .5 + b2 * .25); u.albedo = mix(u.albedo * (1 - .5 * tyre.z * on), vec3f(.42, .43, .43), foam * .55); u.rough = mix(u.rough, .7, foam); u.coat *= 1 - foam * .6; o.sheet *= 1 - foam * .75; o.sheetRough = mix(o.sheetRough, .22, sat(tyre.x * 1.2) * .8); o.sheetNormal = normalize(o.sheetNormal + (T * (r2 - .5) + B * (b2 - .5)) * (.16 * sat(tyre.x + tyre.w)));

  // --- beyond the broken edge: sand, gravel, moss, needles
  let off = cov(over + (b2 - .5) * .030 + (r2 - .5) * .040, -.0025, .0025, .0009 * v2.z + .0016 * v2.x + po);
  if (off > .001) {
    let mk = cov(g1 + (r2 - .5) * .3, .46, .54, v1.y + .09 * v2.x); let ka2 = 1 / 1.3; let kb = 1 / (1.3 * 1.23); const ra = vec2f(-.32328957, .94630009);       // second layer turned by 1.9 rad; const like R
    let q = vec2f(d + rise.x, p.y); let qx = vec2f(dx.x + rise.y, dx.y); let qy = vec2f(dy.x + rise.z, dy.y);       // height counts like distance, so that nothing is stretched where the shoulder falls steeply
    let ua = q * ka2 + vec2f(0, fract(s0 * ka2)); let ub = vec2f(ra.x * q.x - ra.y * q.y, ra.y * q.x + ra.x * q.y) * kb + fract(vec2f(-ra.y, ra.x) * (s0 * kb) + vec2f(.37, .61)); let bx = vec2f(ra.x * qx.x - ra.y * qx.y, ra.y * qx.x + ra.x * qx.y) * kb; let by = vec2f(ra.x * qy.x - ra.y * qy.y, ra.y * qy.x + ra.x * qy.y) * kb;
    var c = vec3f(0); var m = vec2f(0); if (mk < .999) { c = textureSampleGrad(tileColor, sharpRepeat, ua, T_MUD, qx * ka2, qy * ka2).rgb * (1 - mk); m = slope_of(textureSampleGrad(tileShape, sharpRepeat, ua, T_MUD, qx * ka2, qy * ka2).xy) * (1 - mk); }
    if (mk > .001) { c += textureSampleGrad(tileColor, sharpRepeat, ub, T_MUD, bx, by).rgb * mk; let z = slope_of(textureSampleGrad(tileShape, sharpRepeat, ub, T_MUD, bx, by).xy); m += vec2f(ra.x * z.x + ra.y * z.y, -ra.y * z.x + ra.x * z.y) * (mk / 1.23); }
    var sc = mix(saturate_color(c, .70) * 1.35, vec3f(.128, .092, .056), .30); let lip = cov(over + (r2 - .5) * .07, .075, 0, .0049 * v2.x + po); sc = mix(sc, vec3f(.022, .018, .013), lip * .75); let mo = cov(moss + (g2 - .5) * .7 + (b2 - .5) * .35, .52, .66, .49 * v2.y + .1225 * v2.z) * .92;
    sc = mix(mix(mix(sc, mcol, mo), gv.color, gm), lv.color, lm); sc = pow(saturate_color(sc, 1.12) * .74, vec3f(1.05)); sc = mix(sc, vec3f(.020, .0145, .010) * (.7 + .8 * b2), tyre.z * .85); let lk = keep(lg, vec4f(1.37), vec4f(-7.53), vec4f(-6.07)).x; let sls = m * .8 + mix(gv.slope * gm, lv.slope * .8, lm) * lod; let vm = .036 * (1 - lk) * near + mix(.22 * gv.lost * gm, .07 * lv.lost, lm);
    u.albedo = mix(u.albedo, sc, off); u.normal = normalize(mix(u.normal, seen(tilt(geo, sls, T, B), geo, i.rel / -dist, 1), off)); u.rough = mix(u.rough, mix(mix(.72, .50, cov(g1 + (r2 - .5) * .4, .4, .7, v1.y + .16 * v2.x)), .85, mo), off); o.lost = mix(o.lost, vm, off); u.f0 = mix(u.f0, .034 * 2 * mix(.22, .45, gm), off); u.coat *= 1 - off; o.sheet *= 1 - off; u.ao = mix(u.ao, 1 - .5 * min(vm, .5), off);
  }
  o.s = u; o.glitter = sun_glitter(); return o;
}
/** The same for a single film of water: standing water replaces the thin film where it covers most of the pixel. */
fn road_surface(i: RoadIn) -> Surface { let g = road_ground(i); var s = g.s; let k = s.coat * (1 - g.sheet) + g.sheet; let w = g.sheet / max(k, 1e-4); s.coatRough = sqrt(sqrt(mix(pow(s.coatRough, 4), pow(g.sheetRough, 4), w))); s.coatNormal = normalize(mix(s.coatNormal, g.sheetNormal, w)); s.coat = k; s.f0 *= 1 - g.sheet; return s; }

/** Mean colour of the road by its masks, for the mirror and the cube around the car. */
fn road_simple(i: RoadIn) -> vec3f {
  let over = i.a.y; let on = smoothstep(.05, -.05, over); let sand = smoothstep(.45, .85, i.b.x); let wet = sat(.6 + i.a.x * 60); var c = mix(vec3f(.040, .040, .039), vec3f(.075, .058, .040), sand); c = mix(vec3f(.070, .054, .035), c, on) * mix(1, .6, wet * on);
  let sd = vec2f(i.p.y + i.s0, i.p.x); let n = normalize(i.normal); let k = max(dot(n, normalize(-i.rel)), .03); let r = mix(.3, .52, smoothstep(5.0, 35.0, length(i.rel))); let w = on * (film_share(k, r, .02) + .04);
  return c * ground_light(sd, 1) * (1 - w) + shine_at(i.rel, n, n, r, .02) * w;     // what the wet road mirrors comes from the cube of the last frame
}

@vertex fn road_vs(v: RoadVertex, @builtin(instance_index) id: u32) -> RoadIn { return road_vertex(v, id); }
@fragment fn road_fs(i: RoadIn) -> @location(0) vec4f { let sd = vec2f(i.p.y + i.s0, i.p.x); return vec4f(shade_ground(road_ground(i), i.rel, sd, i.pix.xy, 0), 1); }
@fragment fn road_far(i: RoadIn) -> @location(0) vec4f { return vec4f(road_simple(i), 1); }
`,`// Forest floor, verge and banks: leaf litter, moss, turf, bare gravel and mud, mixed by the masks of the mesh and a few noises. Port of ground_material() of the film; comes after road_common.wgsl.

/** One row of land.pack (20 bytes), see docs/ASSETS.md. */
struct LandVertex {
  @location(0) pos: vec4f,       // snorm16x4, relative to the origin of the chunk, times its scale
  @location(1) nrm: vec2f,       // snorm8x2, octahedral
  @location(2) a: vec2f,         // unorm8x2: turf, moss
  @location(3) b: vec4f,         // unorm8x4: bare, mud, wet, shoulder
  @location(4) sd: u32,          // unorm16 (s - s0) / (s1 - s0), snorm16 d / 160
}
struct LandIn {
  @builtin(position) pix: vec4f,
  @location(0) rel: vec3f,
  @location(1) normal: vec3f,
  @location(2) xy: vec2f,                             // metres east and north of the origin of the chunk
  @location(3) m: vec4f,                              // turf, moss, bare, mud
  @location(4) k: vec4f,                              // wet, shoulder, s, d
  @location(5) @interpolate(flat) origin: vec2f,
  @location(6) @interpolate(flat) end: u32,           // 1, 2 = image behind an end of the stage
}
fn land_vertex(v: LandVertex, id: u32) -> LandIn {
  let end = id >> END_SHIFT; let chunk = id & ((1u << END_SHIFT) - 1u); let c = landChunks[chunk * 5u]; let e = landChunks[chunk * 5u + 4u]; let q = v.pos.xyz * c.w; var o: LandIn; o.rel = world_image((c.xyz - V.cam) + q, end); o.pix = V.viewProj * vec4f(o.rel, 1); o.normal = world_image_dir(oct_decode(v.nrm), end); o.end = end; o.xy = q.xy; o.origin = c.xy;
  o.m = vec4f(v.a, v.b.xy); o.k = vec4f(v.b.zw, mix(e.x, e.y, unpack2x16unorm(v.sd).x), unpack2x16snorm(v.sd).y * 160); return o;
}

struct Spot { xy: vec2f, origin: vec2f, dx: vec2f, dy: vec2f, cut: f32 }
struct Scan { color: vec3f, h: f32, slope: vec2f }
/** One look at a scanned tile. M: metres to tile, unit = its rotation. */
fn scan1(p: Spot, layer: i32, scale: f32, cs: vec2f, off: vec2f) -> Scan {
  let M = mat2x2f(cs.x, cs.y, -cs.y, cs.x) * scale; let uv = M * p.xy + fract(M * p.origin + off); let a = M * p.dx; let b = M * p.dy; let c = textureSampleGrad(tileColor, sharpRepeat, uv, min(layer, 5), a, b); let n = textureSampleGrad(tileShape, sharpRepeat, uv, layer, a, b); let g = slope_of(n.xy);
  return Scan(c.rgb, n.b, vec2f(cs.x * g.x + cs.y * g.y, -cs.y * g.x + cs.x * g.y));
}
/** The same tile twice, turned and scaled differently, cut together along a noisy mask: hides the repetition. */
fn scan2(p: Spot, layer: i32, size: f32, k: f32) -> Scan {
  if (p.cut < .002) { return scan1(p, layer, 1 / size, vec2f(1, 0), vec2f(0)); } var b = scan1(p, layer, 1 / (size * k), vec2f(-.32328957, .94630009), vec2f(.37, .61)); b.slope /= k; if (p.cut > .998) { return b; }
  let a = scan1(p, layer, 1 / size, vec2f(1, 0), vec2f(0)); return Scan(mix(a.color, b.color, p.cut), mix(a.h, b.h, p.cut), mix(a.slope, b.slope, p.cut));
}
/** Slope of a height that is only known per pixel, from its neighbours on the screen; as a vector in the plane of the surface. */
fn screen_slope(rel: vec3f, n: vec3f, h: f32) -> vec3f { let a = dpdx(rel); let b = dpdy(rel); let r1 = cross(b, n); let r2 = cross(n, a); let det = dot(a, r1); return (r1 * dpdx(h) + r2 * dpdy(h)) * (sign(det) / max(abs(det), 1e-9)); }

fn land_ground(i0: LandIn) -> Ground {
  var i = i0; if (REF > 0) { let q = fract(noise4(i.pix.xy, F.frame).xy + fract(f32(F.frame) * vec2f(.7548777, .5698403))) - .5; i.xy += dpdx(i0.xy) * q.x + dpdy(i0.xy) * q.y; i.m += dpdx(i0.m) * q.x + dpdy(i0.m) * q.y; i.k += dpdx(i0.k) * q.x + dpdy(i0.k) * q.y; }
  let near = 1 - REF; var p: Spot; p.xy = i.xy; p.origin = i.origin; p.dx = dpdx(i0.xy) * near; p.dy = dpdy(i0.xy) * near; let foot = max(vec2f(length(vec2f(p.dx.x, p.dy.x)), length(vec2f(p.dx.y, p.dy.y))), vec2f(1e-6)); let lg = log2(foot); let geo = normalize(i.normal);
  let fine = textureSampleGrad(noiseTex, softRepeat, p.xy * .1 + fract(p.origin * .1), N_FINE, p.dx * .1, p.dy * .1); let big = textureSampleLevel(noiseTex, softRepeat, (p.xy + p.origin) / 75, N_COARSE, 0);
  let vf = .0042 * (1 - keep(lg, vec4f(1.44, 1.57, 1.40, 1.40), vec4f(.23, -.02, -.01, -1.85), vec4f(.20, -.05, -.25, -1.96))) * near; p.cut = cov(fine.x, .46, .54, vf.x);
  let turf = i.m.x; let moss = i.m.y; let bare = i.m.z; let mud = i.m.w; let wet = i.k.x; let f = fine.w - .5; let px = in_pixel(fine.w);

  // litter: wet brown leaves and needles over humus
  let L = scan2(p, T_LITTER, 1.26, 1.31); var c = mix(saturate_color(L.color, .92) * .84, vec3f(.046, .031, .017), cov(fine.y, .30, .70, vf.y) * .55); var g = L.slope; var vs = .159;
  // moss: a green carpet with yellow tips, dark between the shoots
  let va = moss + f * 1.25; var a = 0.0;
  if (va > .30) { let M = scan2(p, T_MOSS, 2.6, 1.31); a = cov(va + (M.h - .65) * .7, .37, .63, 1.5625 * (vf.w + px)); c = mix(c, M.color * (.87 + (big.x - .5) * vec3f(1.4, 1.17, 1.09)), a); g = mix(g, M.slope, a); vs = mix(vs, .087, a); }
  // turf: short green and dead blades under the grass
  let vg = turf + f; if (vg > .30) { let t = cov(vg, .32, .68, vf.w + px); let M = scan2(p, T_TURF, 2.0, 1.31); c = mix(c, M.color, t); g = mix(g, M.slope, t); vs = mix(vs, .066, t); a *= 1 - t; }
  // bare gravel like the shoulder of the road, and mud with stones in it
  let edge = i.k.y; let vb = max(bare, edge) + f * .7; let vu = mud + f * .8; var b = 0.0; var u = 0.0;
  if (vb > .34 || vu > .28) {
    u = cov(vu, .30, .70, .64 * (vf.w + px)); b = cov(vb, .40, .60, .49 * (vf.w + px)); let M = scan2(p, T_MUD, 1.3, 1.23); var gc = mix(saturate_color(M.color, .75) * 1.25, vec3f(.094, .076, .054), .40); let mc = mix(saturate_color(M.color, .85) * .85, vec3f(.056, .040, .026), .45);
    // next to the road it is the gravel of its shoulder, which runs out raggedly here
    if (edge > 0) { gc = mix(gc, pow(saturate_color(mix(saturate_color(M.color, .70) * 1.35, vec3f(.128, .092, .056), .30), 1.12) * .74, vec3f(1.05)) * .78, smoothstep(.0, .25, edge)); }
    c = mix(c, mix(gc, mc, u), b); g = mix(g, M.slope * mix(.75, 1, u), b); c = mix(c, mc, u * .5); vs = mix(vs, .056, b); a *= 1 - b;
  }
  // wet ground at the water, damp patches everywhere
  c = mix(c, saturate_color(c, 1.1) * .42, wet * .7); c *= mix(1, .78, cov(big.y, .35, .75, 0)) * 1.44; let damp = cov(fine.z, .42, .68, vf.z); let bu = b * u; let gloss = max(wet, bu);
  let kept = .5 * (keep(lg, vec4f(1.35), vec4f(-7.6), vec4f(-6.3)).x + keep(lg, vec4f(1.35), vec4f(-6.3), vec4f(-7.6)).x); let lost = vs * (1 - kept) * near;
  var o: Ground; var s = surface_default(); let east = world_image_dir(vec3f(1, 0, 0), i.end); let T = normalize(east - geo * dot(geo, east)); let B = cross(geo, T) * hand(i.end); s.geo = geo; s.albedo = c * mix(shot_tone(.9), 1, smoothstep(.1, .7, edge) * b); s.normal = seen(normalize(tilt(geo, g, T, B) - screen_slope(i0.rel, geo, a) * (.020 * near)), geo, normalize(-i.rel), 1); s.rough = mix(.85, .62, damp); s.f0 = .034 * 2 * mix(.16, .20, gloss);
  s.coatNormal = normalize(mix(s.normal, geo, .4)); s.coat = gloss; s.coatRough = mix(.34, .18, wet); s.ao = 1 - .5 * min(lost, .5); o.s = s; o.sheet = 0; o.sheetNormal = vec3f(0, 0, 1); o.lost = lost; o.coatLost = lost * .36; o.glitter = 1; return o;
}
fn land_surface(i: LandIn) -> Surface { return land_ground(i).s; }

/** Mean colours by the masks, for the mirror, the cube around the car and far away. */
fn land_color(m: vec4f, wet: f32) -> vec3f { var c = vec3f(.128, .078, .034); c = mix(c, vec3f(.070, .079, .020), smoothstep(.3, .7, m.y)); c = mix(c, vec3f(.107, .108, .041), smoothstep(.3, .7, m.x)); c = mix(c, vec3f(.104, .083, .056), smoothstep(.35, .65, m.z)); return c * mix(1, .6, wet) * (1.25 * shot_tone(.9)); }

@vertex fn land_vs(v: LandVertex, @builtin(instance_index) id: u32) -> LandIn { return land_vertex(v, id); }
@fragment fn land_fs(i: LandIn) -> @location(0) vec4f { return vec4f(shade_ground(land_ground(i), i.rel, i.k.zw, i.pix.xy, 0), 1); }
/** Slopes that the mirror sees from below get the alpha -1: they are holes of the world and not sky. */
@fragment fn land_far(i: LandIn, @builtin(front_facing) front: bool) -> @location(0) vec4f { return vec4f(land_color(i.m, i.k.x) * ground_light(i.k.zw, 1), select(-1.0, 1.0, front)); }
`,`// Dark peaty water in the ditches: mirrors sky and trees, rings from the rain. Port of water_material() of the film; comes after road_common.wgsl.
struct WaterVertex { @location(0) pos: vec3f, @location(1) depth: f32, @location(2) sd: vec2f }                    // rows of water_vb in land.pack: world place, depth in metres, stage coordinates
struct WaterIn { @builtin(position) pix: vec4f, @location(0) rel: vec3f, @location(1) xy: vec2f, @location(2) k: vec3f }
fn water_vertex(v: WaterVertex, id: u32) -> WaterIn { var o: WaterIn; o.rel = world_image(v.pos - V.cam, id >> END_SHIFT); o.pix = V.viewProj * vec4f(o.rel, 1); o.xy = v.pos.xy; o.k = vec3f(v.depth, v.sd); return o; }

fn water_ground(i: WaterIn) -> Ground {
  let p = i.xy; let dx = dpdx(p); let dy = dpdy(p); let t = F.time * .11; let a = textureSampleGrad(noiseTex, softRepeat, p * .5 + vec2f(.35, .9) * t, N_WATER, dx * .5, dy * .5); let b = textureSampleGrad(noiseTex, softRepeat, p * .5 + vec2f(-.31, .22) * t + .37, N_WATER, dx * .5, dy * .5);
  let shallow = 1 - smoothstep(-.004, .018, i.k.x + (a.w - .5) * .036); var g = (a.xy + b.zw - 1) * .012; let near = 1 - smoothstep(6.0, 16.0, length(i.rel)); var fine = 0.0; if (near > 0 && F.rain > 0) { let k = rain_rings(p - 64 * floor(p / 64), dx, dy, F.time, F.rain); g += k.xy * near * .8; fine = k.z * near * near * .64; }
  var o: Ground; o.glitter = 1; var s = surface_default(); let up = vec3f(0, 0, 1); s.geo = up; s.normal = up; s.albedo = mix(vec3f(.0085, .0068, .0042), vec3f(.030, .023, .014), shallow); s.rough = .9; s.f0 = 0; s.coat = 0; o.s = s; o.sheet = 1; o.sheetF0 = .0201; o.sheetNormal = normalize(vec3f(-g, 1)); o.sheetRough = sqrt(sqrt(sq(sq(mix(.03, .22, shallow))) + fine)); return o;
}
fn water_surface(i: WaterIn) -> Surface { let g = water_ground(i); var s = g.s; s.coat = 1; s.coatNormal = g.sheetNormal; s.coatRough = g.sheetRough; return s; }

@vertex fn water_vs(v: WaterVertex, @builtin(instance_index) id: u32) -> WaterIn { return water_vertex(v, id); }
@fragment fn water_fs(i: WaterIn) -> @location(0) vec4f { return vec4f(shade_ground(water_ground(i), i.rel, i.k.yz, i.pix.xy, 0), 1); }
@fragment fn water_far(i: WaterIn) -> @location(0) vec4f { let v = normalize(i.rel); let f = fresnel1(.02, max(-v.z, .02)); return vec4f(vec3f(.0085, .0068, .0042) * ground_light(i.k.yz, 1) + sky_color(normalize(vec3f(v.xy, max(-v.z, .05)))) * openness(i.xy) * f, 1); }
`].join(`
`),S=class{all=[];n=0;add(e,t,n,r,i,a=-1){let o=this.all[this.n++]??={first:e,count:t,base:n,id:r,dist:i,sector:a};o.first=e,o.count=t,o.base=n,o.id=r,o.dist=i,o.sector=a}sort(){let e=this.all;for(let t=1;t<this.n;t++){let n=e[t],r=t-1;for(;r>=0&&e[r].dist>n.dist;)e[r+1]=e[r],r--;e[r+1]=n}}},C=92,w=(e,t,n,r,i)=>{for(let a=C;a<112;a+=4)if(e[a]*t+e[a+1]*n+e[a+2]*r+e[a+3]<-i)return!1;return!0},T=14,E=e=>e.i+(e.end<<T),D=(e,t)=>[0,...e<300?[1]:[],...t>1304?[2]:[]],O=(e,t,n)=>({format:e,offset:t,shaderLocation:n}),k={road:{arrayStride:36,attributes:[O(`snorm16x4`,0,0),O(`snorm16x2`,8,1),O(`float32x2`,12,2),O(`snorm16x4`,20,3),O(`unorm8x4`,28,4),O(`uint32`,32,5)]},land:{arrayStride:20,attributes:[O(`snorm16x4`,0,0),O(`snorm8x2`,8,1),O(`unorm8x2`,10,2),O(`unorm8x4`,12,3),O(`uint32`,16,4)]},water:{arrayStride:24,attributes:[O(`float32x3`,0,0),O(`float32`,12,1),O(`float32x2`,16,2)]}},A=class{R;test;name=`ground`;layout;module;group;ready=!1;vb;ib;roadMeta;landMeta;landChunks;roads=[];lands=[];waters=[];base;sectors=[];lists=new Map;pipes=new Map;show={road:!0,land:!0,water:!0};triangles=0;constructor(e,n={}){this.R=e,this.test=n;let{tex:o,smp:s,sto:c}=r;this.layout=i(e.gpu,`ground`,[{...s(0),visibility:2},{...s(1),visibility:2},o(2,`float`,`2d`,2),o(3,`float`,`2d`,2),o(4,`float`,`2d`,2),o(5,`float`,`2d-array`,2),o(6,`float`,`2d-array`,2),o(7,`float`,`2d-array`,2),c(8),c(9),o(10,`float`,`2d`,2)]),this.module=t(e.gpu.device,a+`
`+(n.text??x)+(n.code??``),`ground`)}async install(e,t,n){let{rv:r,lv:i,li:a}=t.arrays,o=this.R.gpu.device,s=GPUBufferUsage;if(t.meta.index!==e||!r?.length||!i?.length||!a?.length)throw Error(`Invalid ground sector `+e);let c=[],l=async(t,r,i)=>{let a=o.createBuffer({size:t.byteLength,usage:r|s.COPY_DST,label:i+` sector `+e});return c.push(a),await n(a,t),a},u=()=>{for(let e of c)e.destroy()};try{let n={road:await l(r,s.VERTEX,`road`),land:await l(i,s.VERTEX,`land`),index:await l(a,s.INDEX,`land indices`),format:t.meta.indexBytes===2?`uint16`:`uint32`};return this.sectors[e]=n,()=>{this.sectors[e]===n&&(this.sectors[e]=void 0),u()}}catch(e){throw u(),e}}async meshes(e){if(e.route)try{let t=await e.pack(`stage/stream/ground-base.pack`),[n,r,i,a,o,s,c,l]=await Promise.all([t.bytes(`rv`),t.bytes(`ri`),t.get(`rc`),t.bytes(`lv`),t.bytes(`li`),t.get(`lc`),t.get(`wv`),t.get(`wi`)]);return this.roadMeta=t.meta.road,this.landMeta=t.meta.land,this.base=t.meta,e.route.register(`ground`,(e,t,n)=>this.install(e,t,n)),{rv:n,ri:r,rc:i,lv:a,li:o,lc:s,wv:c,wi:l}}catch(e){this.base=void 0,console.warn(`Ground base unavailable, loading complete stage`,String(e))}let[t,n]=await Promise.all([e.pack(`stage/road.pack`),e.pack(`stage/land.pack`)]),[r,i,a,o,s,c,l,u]=await Promise.all([t.bytes(`vb`),t.bytes(`ib`),t.get(`chunks`),n.bytes(`vb`),n.bytes(`ib`),n.get(`chunks`),n.get(`water_vb`),n.get(`water_ib`)]);return this.roadMeta=t.meta,this.landMeta=n.meta,{rv:r,ri:i,rc:a,lv:o,li:s,lc:c,wv:l,wi:u}}async load(e){let t=this.R.gpu.device,r=GPUBufferUsage,[{rv:i,ri:a,rc:o,lv:c,li:l,lc:u,wv:d,wi:f},p]=await Promise.all([this.meshes(e),e.json(`stage/tex.json`)]);this.landChunks=u;let m=(e,i)=>n(t,e,r.VERTEX,i),h=(e,i)=>n(t,e,r.INDEX,i);this.vb={road:m(i,`road vertices`),land:m(c,`land vertices`),water:m(d,`ditch vertices`)},this.ib={road:h(a,`road indices`),land:h(l,`land indices`),water:h(f,`ditch indices`)};for(let e=0;e<o.length/8;e++)for(let t of D(o[e*8+3],o[e*8+4]))this.roads.push({i:e,end:t,...s(t,{x:o[e*8],y:o[e*8+1]}),z:o[e*8+2],r:o[e*8+5]});for(let e=0;e<u.length/20;e++){let[t,n,r,i,a,o]=u.subarray(e*20+4,e*20+10);for(let c of D(u[e*20+16],u[e*20+17])){let l=[[t,n],[i,n],[t,a],[i,a]].map(([e,t])=>s(c,{x:e,y:t})),u=l.map(e=>e.x),d=l.map(e=>e.y);this.lands.push({i:e,end:c,lo:[Math.min(...u),Math.min(...d),r],hi:[Math.max(...u),Math.max(...d),o]})}}let g=this.landMeta.water.first,v=this.landMeta.water.cell;for(let e=0;e<g.length-1;e++){if(g[e+1]<=g[e])continue;let t=1e9,n=1e9,r=-1e9,i=-1e9,a=0;for(let o=g[e];o<g[e+1];o++){let e=f[o]*6;t=Math.min(t,d[e]),r=Math.max(r,d[e]),n=Math.min(n,d[e+1]),i=Math.max(i,d[e+1]),a=d[e+2]}for(let o of D(e*v,(e+1)*v))this.waters.push({i:e,end:o,...s(o,{x:(t+r)/2,y:(n+i)/2}),z:a,r:Math.hypot(r-t,i-n)/2+1})}let[y,b,x,S,C,w]=await Promise.all([`road_agg_c`,`road_agg_n`,`road_crack`,`tile_c`,`tile_n`,`noise`].map(async t=>{let n=p[t];return this.R.textures.image(await e.bytes(`stage/`+n.file),{kind:n.srgb?`color`:`data`,layers:n.layers,compress:n.compress??n.srgb,label:t})})),T=e=>e.createView({dimension:`2d-array`}),E=e=>t.createSampler({magFilter:`linear`,minFilter:`linear`,mipmapFilter:`linear`,addressModeU:`repeat`,addressModeV:`repeat`,maxAnisotropy:e}),O=[E(16),E(4),y.createView(),b.createView(),x.createView(),T(S),T(C),T(w),{buffer:n(t,o,r.STORAGE,`road chunks`)},{buffer:n(t,u,r.STORAGE,`land chunks`)}];this.group=t.createBindGroup({layout:this.layout,label:`ground`,entries:[...O,_(this.R.gpu).createView()].map((e,t)=>({binding:t,resource:e}))});let k=this.R.main;try{await Promise.all([`road`,`land`,`water`].map(async e=>this.pipes.set(`${e} ${k.format} ${k.frontFace} ${k.target}`,await t.createRenderPipelineAsync(this.descriptor(e,k))))),this.ready=!0}catch(e){console.error(`ground:`,String(e))}}descriptor(e,t,n=!1){let r=this.R.gpu.device,i=this.module,a=t.target===`main`,s=n?t.frontFace===`cw`?`ccw`:`cw`:t.frontFace;return{label:`${e} ${t.name}`,layout:r.createPipelineLayout({bindGroupLayouts:[this.R.frameLayout,this.R.aroundLayout,this.layout]}),vertex:{module:i,entryPoint:e+`_vs`,buffers:[k[e]]},primitive:{topology:`triangle-list`,cullMode:a||e===`water`||e===`land`&&t.target===`mirror`?`none`:`back`,frontFace:s},depthStencil:o(),...t.format?{fragment:{module:i,entryPoint:e+(a?this.test.entry??`_fs`:`_far`),targets:[{format:t.format}],constants:a?this.test.constants??{}:{}}}:{}}}pipe(e,t,n){n&&=t.target!==`main`;let r=`${e} ${t.format} ${t.frontFace} ${t.target}${n?` flip`:``}`,i=this.pipes.get(r);return i||this.pipes.set(r,i=this.R.gpu.device.createRenderPipeline(this.descriptor(e,t,n))),i}cull(e,t){if(!this.ready)return;let n=this.lists.get(t);n||this.lists.set(t,n={road:new S,land:new S,water:new S});let{road:r,land:i,water:a}=n,o=t.target===`main`,s=t.data.f,c=t.data.pos,l=c[0],u=c[1],d=c[2],f=+!o,p=0;r.n=i.n=a.n=0;let m=(s[83]||1)*(o?Math.min(1,Math.max(s[75]/.65,.15)):1);if(this.show.road){let e=this.roadMeta,n=e.lods,i=n.length-1,a=e.rows*e.cols;for(let e=0;e<this.roads.length;e++){let o=this.roads[e],c=o.x-l,h=o.y-u,g=o.z-d,_=Math.max(0,Math.sqrt(c*c+h*h+g*g)-o.r);if(_>t.far||!w(s,c,h,g,o.r))continue;let v=0;for(;v<i&&_*m>n[v].until;)v++;let y=Math.min(i,v+f),b=o.i*a,x=-1;if(this.base){let e=this.base.roadSector[o.i];y<2&&this.sectors[e]?(x=e,b=this.base.localRoad[o.i]*a):(y=Math.max(y,2),b=o.i*this.base.baseStep)}let S=n[y];r.add(S.first,S.count,b,E(o),_,x),p+=S.count/3}}if(this.show.land){let e=this.landChunks,n=this.landMeta;for(let r=0;r<this.lands.length;r++){let a=this.lands[r],o=a.lo,c=a.hi,h=o[0]-l,g=o[1]-u,_=o[2]-d,v=c[0]-l,y=c[1]-u,b=c[2]-d,x=!1;for(let e=C;e<112&&!x;e+=4)x=(s[e]>0?v:h)*s[e]+(s[e+1]>0?y:g)*s[e+1]+(s[e+2]>0?b:_)*s[e+2]+s[e+3]<0;if(x)continue;let S=Math.max(h,-v,0),w=Math.max(g,-y,0),T=Math.max(_,-b,0),D=Math.sqrt(S*S+w*w+T*T);if(D>t.far)continue;let O=a.i*20,k=n.lodUntil[n.bands[e[O+n.bandColumn]]],A=Math.min(2,(D*m>k[1]?2:+(D*m>k[0]))+f),j=-1;if(this.base&&A<2){let e=this.base.landSector[a.i];e>=0&&(this.sectors[e]?j=e:A=2)}let M=e[O+11+A*2];M>0&&(i.add(e[O+10+A*2],M,0,E(a),D,j),p+=M/3)}i.sort()}if(this.show.water&&o){let e=this.landMeta.water.first;for(let t=0;t<this.waters.length;t++){let n=this.waters[t];if(w(s,n.x-l,n.y-u,n.z-d,n.r)){let t=e[n.i+1]-e[n.i];a.add(e[n.i],t,0,E(n),0),p+=t/3}}}o&&(this.triangles=p)}draw(e,t){let n=this.lists.get(t);this.ready&&n&&(e.setBindGroup(1,t.around),e.setBindGroup(2,this.group),this.run(e,t,`road`,`uint16`,n.road),this.run(e,t,`land`,this.base?.indexBytes===2?`uint16`:`uint32`,n.land),this.run(e,t,`water`,`uint32`,n.water))}run(e,t,n,r,i){if(!i.n)return;let a=t.target===`main`;n!==`land`&&e.setIndexBuffer(this.ib[n],r);let o=-2;for(let s=0;s<(a?1:2);s++){let c=!1;for(let l=0;l<i.n;l++){let u=i.all[l];if(a||(u.id>>T?1:0)===s){if(c||=(e.setPipeline(this.pipe(n,t,s>0)),!0),o!==u.sector){o=u.sector;let t=o<0?null:this.sectors[o];e.setVertexBuffer(0,t?n===`road`?t.road:t.land:this.vb[n]),n===`land`&&e.setIndexBuffer(t?.index??this.ib.land,t?.format??r)}e.drawIndexed(u.count,1,u.first,u.base,u.id)}}}}};export{x as GROUND_CODE,A as Ground,y as n,b as t};