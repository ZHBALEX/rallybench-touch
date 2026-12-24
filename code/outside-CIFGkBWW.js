import{E as e,a as t,c as n,d as r,f as i,h as a,r as o}from"./main-CZcwuZKb.js";import{GROUND_CODE as s,n as c}from"./ground-D47zour9.js";var l=`// Passes of src/render/outside.ts: the shade of the car on ground and plants around it.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fs_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
@group(1) @binding(0) var depth: texture_depth_2d;
struct OutsideU {
  heave: vec4f,                         // how far the wheels stand above their place at rest: front left, front right, rear left, rear right
  air: vec4f,                           // light per steradian x mist: front lamps of one side, one tail lamp, exhaust flame
  thin: vec4f,                          // how fast the mist behind the car gets thinner, 1 / m
  flame: vec4f                          // place of the exhaust flame in car space, its strength
}
@group(1) @binding(1) var<uniform> O: OutsideU;

/** Is p (car space) a place on the car itself? Its own shade is baked. */
fn on_car(p: vec3f) -> bool {
  let a = abs(p.xy - vec2f(0, .085)); if (a.x > .98 || a.y > 1.97) { return false; } if (p.z > .165) { return true; }
  let heave = O.heave[select(0u, 1u, p.x > 0) + select(2u, 0u, p.y > 0)]; return p.z > heave + .035 && abs(abs(p.x) - .78) < .115 && abs(abs(p.y) - 1.23) < .34;
}

/** Multiplies the picture. The car itself is left out by its place. */
@fragment fn outside_shade(i: FsOut) -> @location(0) vec4f {
  let z = textureLoad(depth, vec2i(i.pos.xy), 0); if (z <= 0) { discard; }
  let rel = rel_from_depth(i.uv, z); let p = beside(rel); if (p.z > .8 || p.z < -2.5 || abs(p.x) > 4.4 || abs(p.y) > 6) { discard; }
  if (on_car(p)) { discard; }
  // what a wet road mirrors is not dimmed by the shade: at flat angles most of its light comes from there. Below the car the mirror shows the floor of the car, which is dark as well
  let o = beside_shade(p); let flat = 1 - sat(abs(rel.z) / length(rel)); let k = 1 - .55 * flat * flat * flat * flat * (1 - o); return vec4f(vec3f(1 - .97 * k * o), 1);
}

// ---- glow of the lamps in the mist: light that a ray collects on its way past a lamp. Closed form of the film (lamps.py: beams): single scattering, along the ray only the angle seen from the lamp counts.
fn hg(c: f32) -> f32 { let g = .35; let q = 1 + g * g - 2 * g * c; return .0795775 * (1 - g * g) / (q * sqrt(q)); }
fn erf(x: f32) -> f32 { return tanh(clamp(x * 1.2025, -9, 9)); }
/** Main beam and its wide part. at = lamp, axis = its direction (both relative to the camera, world axes), ray, length of the ray. thin = how fast the mist gets thinner around the lamp (1 / m). */
fn mist(at: vec3f, axis: vec3f, ray: vec3f, len: f32, size: f32, thin: f32) -> f32 {
  let b = -dot(at, ray); let n = -at - ray * b; let h = sqrt(dot(n, n) + size * size); let na = dot(n, axis) / h; let da = dot(ray, axis); let A = sqrt(na * na + da * da); let s = atan2(da, na); let t0 = atan(b / h); let t1 = atan((len + b) / h); let m = clamp(s, t0, t1);
  let fade = exp(-h / max(cos(m), .05) * thin); var beam = 0.0; let LOBE = array<vec2f, 2>(vec2f(1, .0453), vec2f(.07, .124)); for (var k = 0; k < 2; k++) { let w = sqrt(A * .5) / LOBE[k].y; let x = (A - 1) / (LOBE[k].y * LOBE[k].y); if (x > -30) { beam += exp(x) * (erf(w * (t1 - s)) - erf(w * (t0 - s))) * LOBE[k].x * LOBE[k].y * 1.2533; } }
  return beam * hg(-sin(m)) * fade / h;
}
/** Halo of a lamp that shines everywhere to its front: four places along the ray, evenly spread over the angle seen from the lamp. */
fn halo(at: vec3f, axis: vec3f, ray: vec3f, len: f32, size: f32, thin: f32) -> f32 {
  let b = -dot(at, ray); let n = -at - ray * b; let h = sqrt(dot(n, n) + size * size); let na = dot(n, axis) / h; let da = dot(ray, axis); let t0 = atan(b / h); let t1 = atan((len + b) / h); if (h > 6) { return 0; }
  var sum = 0.0; for (var k = 0; k < 4; k++) { let f = mix(t0, t1, .125 + .25 * f32(k)); let c = max(cos(f), .02); let q = sin(f); sum += hg(-q) * max(c * na + q * da, 0) * exp(-h / c * thin); } return sum * .625 * (t1 - t0) / h;
}
/** What the mist adds to the picture. It is drawn before the fog of the world, which would dim it once more: therefore divided by what the fog lets through. */
@fragment fn outside_air(i: FsOut) -> @location(0) vec4f {
  let z = textureLoad(depth, vec2i(i.pos.xy), 0); let ray = ray_dir(i.uv - V.jitter.xy); var len = 70.0; var through = 1.0; if (z > 0) { let rel = rel_from_depth(i.uv, z); len = length(rel); through = 1 - fog_between(V.cam, V.cam + rel).amount; }
  let car = F.carPos - V.cam; var c = vec3f(0); let k = O.air;
  for (var s = -1.0; s < 2; s += 2) {
    if (k.x > 0) { let a = normalize(F.carY + F.carX * (.022 * s) - F.carZ * .02); let at = car + F.carX * (.36 * s) + F.carY * 2.03 + F.carZ * .63; c += vec3f(1, .895, .745) * ((mist(at, a, ray, min(len, 70), .075, .003) + halo(at, a, ray, min(len, 70), .10, .003) * .0019) * k.x); }
    if (k.y > 0) { c += vec3f(1, .035, .012) * (halo(car + F.carX * (.62 * s) - F.carY * 1.97 + F.carZ * .67, normalize(-F.carY - F.carZ * .05), ray, min(len, 30), .20, O.thin.x) * .35 * k.y); }
  }
  if (k.z > 0) { c += vec3f(1, .40, .10) * (halo(car + F.carX * O.flame.x + F.carY * O.flame.y + F.carZ * O.flame.z, -F.carY, ray, min(len, 30), .12, O.thin.x) * .5 * k.z); }
  return vec4f(c / max(through, .02), 0);
}
`,u=`// Wheels in motion: every point of a wheel is spread along its way around the axle while the shutter is open. Drawn over the finished picture of the world, one rectangle for each wheel. Needs SHARED in front of it.
struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) k: u32 }
@vertex fn wheel_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; o.k = k; return o; }
struct Wheel { hub: vec3f, turn: f32, axle: vec3f, pad: f32 }                 // middle in car space, angle it turns during the exposure, axle to the right
@group(1) @binding(0) var depth: texture_depth_2d;
@group(1) @binding(1) var picture: texture_2d<f32>;
@group(1) @binding(2) var<uniform> W: array<Wheel, 4>;
const TYRE = .336; const RIM = .205; const HALF = .118; const STEPS = 28;

fn wheel_in(rel: vec3f) -> vec3f { let q = rel + V.cam - F.carPos; return vec3f(dot(q, F.carX), dot(q, F.carY), dot(q, F.carZ)); }
fn wheel_out(p: vec3f) -> vec3f { return F.carPos - V.cam + F.carX * p.x + F.carY * p.y + F.carZ * p.z; }
/** Place in car space that is seen at uv; far away where there is only sky. */
fn seen(uv: vec2f) -> vec3f { let size = vec2f(textureDimensions(depth)); let t = floor(clamp((uv + V.jitter.xy) * size, vec2f(0), size - 1)); let z = textureLoad(depth, vec2i(t), 0); if (z <= 0) { return vec3f(1e4); } return wheel_in(rel_from_depth((t + .5) / size, z)); }

@fragment fn wheel_blur(i: FsOut) -> @location(0) vec4f {
  let w = W[i.k]; let eye = wheel_in(vec3f(0)) - w.hub; let there = seen(i.uv) - w.hub; let ray = normalize(wheel_in(ray_dir(i.uv)) - wheel_in(vec3f(0))); let way = length(there - eye); let out = sign(dot(eye, w.axle));
  // the spokes: all of them on one plane, so that the gaps between them turn on the same circle, whatever is seen through them
  let flat = dot(ray, w.axle); let t = (out * .055 - dot(eye, w.axle)) / flat; let q0 = eye + ray * t; let e0 = q0 - w.axle * (out * .055); let spokes = abs(flat) > .12 && t > 0 && way > t - .09 && dot(e0, e0) < RIM * RIM;
  var at = q0; if (!spokes) { let a = dot(there, w.axle); at = there; if (abs(a) > HALF || length(there - w.axle * a) > TYRE) { discard; } }
  let h = dot(at, w.axle); let e1 = at - w.axle * h; let e2 = cross(w.axle, e1); let span = min(abs(w.turn), 1.6); let j = noise4(i.pos.xy, F.frame).x - .5; var sum = vec4f(0);
  for (var k = 0; k < STEPS; k++) {
    let f = ((f32(k) + .5 + j) / f32(STEPS) - .5) * span; let l = w.axle * h + e1 * cos(f) + e2 * sin(f); let c = V.viewProjStill * vec4f(wheel_out(w.hub + l), 1); if (c.w <= .02) { continue; }
    let uv = vec2f(c.x, -c.y) / c.w * .5 + .5; if (any(uv <= vec2f(0)) || any(uv >= vec2f(1))) { continue; }
    // a place counts when the wheel is not hidden there
    let s = seen(uv) - w.hub; if (spokes) { if (length(s - eye) < length(l - eye) - .09) { continue; } } else { let b = dot(s, w.axle); if (dot(s - l, s - l) > .055 * .055 || abs(b) > HALF || length(s - w.axle * b) > TYRE + .004) { continue; } }
    sum += vec4f(textureSampleLevel(picture, linearClamp, uv, 0).rgb, 1);
  }
  if (sum.w < .5) { discard; } return vec4f(sum.rgb / sum.w, 1);
}
`,d=.1,f=[.4125,-1.99,.33],p=class{R;name=`outside`;layout;shade;air;group;bound=null;box=[0,0,0,0];uniform;data=new Float32Array(16);pops=[];wheelLayout;wheelPipe;wheelGroups=[];wheelBound=null;wheelData=new Float32Array(32);wheelBuf;options={shade:!s.includes(`beside_sky(`),glow:!0,wheels:!0,tracks:s.includes(`tyre_tracks(`)};flame=0;constructor(e){this.R=e,this.layout=i(e.gpu,`outside`,[r.tex(0,`depth`,`2d`,2),r.uni(1,!1,2)]),this.wheelLayout=i(e.gpu,`wheels`,[r.tex(0,`depth`,`2d`,2),r.tex(1,`float`,`2d`,2),r.uni(2,!1,2)]),this.wheelBuf=e.gpu.device.createBuffer({size:this.wheelData.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:`wheels`}),this.uniform=e.gpu.device.createBuffer({size:this.data.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST,label:`outside`})}async load(r){let i=this.R,a=i.gpu.device,s=e(a,[o,o.includes(`fn beside_sky(`)?``:t,l].join(`
`),`outside`),d=a.createPipelineLayout({bindGroupLayouts:[i.frameLayout,this.layout]}),f=(e,t,r)=>a.createRenderPipelineAsync({label:e,layout:d,vertex:{module:s,entryPoint:`fs_vertex`},fragment:{module:s,entryPoint:t,targets:[{format:n,blend:{color:r,alpha:{srcFactor:`zero`,dstFactor:`one`}}}]}});[this.shade,this.air]=await Promise.all([f(`shade of the car`,`outside_shade`,{srcFactor:`zero`,dstFactor:`src`}),f(`glow of the lamps`,`outside_air`,{srcFactor:`one`,dstFactor:`one`})]),i.air.push((e,t)=>this.encode(e,t));let p=new c(i);i.before.push((e,t)=>{this.options.tracks&&p.encode(e,t)});let m=e(a,o+`
`+u,`wheels`);this.wheelPipe=await a.createRenderPipelineAsync({label:`wheels in motion`,layout:a.createPipelineLayout({bindGroupLayouts:[i.frameLayout,this.wheelLayout]}),vertex:{module:m,entryPoint:`wheel_vertex`},fragment:{module:m,entryPoint:`wheel_blur`,targets:[{format:n,writeMask:7}]}}),i.over.unshift((e,t,n)=>this.spin(e,t,n))}draw(){}prepare(e){let t=this.data,n=e.state,r=e.lamps,i=a(e.damage),o=+((n?.brake??0)>.04);for(let e=0;e<4;e++)t[e]=n?Math.min(n.wheels[e].heave,d):0;e.cut&&(this.pops.length=0);for(let t of e.events??[])t.type===`backfire`&&this.pops.push({t:e.time,size:.2+.34*t.strength});this.pops=this.pops.filter(t=>e.time-t.t<.13&&e.time>=t.t),this.flame=0;for(let t of this.pops){let n=(e.time-t.t)/.13;this.flame=Math.max(this.flame,t.size*(1-n*n))}let s=Math.abs(e.speed),c=.0022+.055*Math.min(1,Math.max(0,(s-5)/22));t[4]=207*((r?.head??0)*i[0]+2*(r?.aux??0)*i[1])*.0022*.42*e.fog,t[5]=2.5*(.0724*(r?.tail??0)+.393*o)*i[2]*c,t[6]=1.6*this.flame*c,t[8]=1.5,t[12]=f[0],t[13]=f[1],t[14]=f[2],t[15]=this.flame,this.R.gpu.queue.writeBuffer(this.uniform,0,t)}covers(e,t,n,r=this.R.rw,i=this.R.rh){let a=this.R.main.data.f,o=e.car,s=this.R.main.data.pos,c=1e9,l=1e9,u=-1e9,d=-1e9,f=0;for(let e=0;e<8;e++){let r=e&1?n[0]:t[0],i=e&2?n[1]:t[1],p=e&4?n[2]:t[2],m=o[0]*r+o[4]*i+o[8]*p+o[12]-s[0],h=o[1]*r+o[5]*i+o[9]*p+o[13]-s[1],g=o[2]*r+o[6]*i+o[10]*p+o[14]-s[2],_=a[3]*m+a[7]*h+a[11]*g+a[15];if(_<.05){f++;continue}let v=(a[0]*m+a[4]*h+a[8]*g+a[12])/_,y=(a[1]*m+a[5]*h+a[9]*g+a[13])/_;c=Math.min(c,v),u=Math.max(u,v),l=Math.min(l,y),d=Math.max(d,y)}if(f===8)return!1;f&&(c=l=-1,u=d=1);let p=Math.max(0,Math.floor((c*.5+.5)*r)-1),m=Math.max(0,Math.floor((.5-d*.5)*i)-1),h=Math.min(r,Math.ceil((u*.5+.5)*r)+1),g=Math.min(i,Math.ceil((.5-l*.5)*i)+1);return this.box=[p,m,h-p,g-m],h>p&&g>m}encode(e,t){let n=this.R,r=n.gpu.device,i=n.t,a=this.options;this.bound!==i.depth&&(this.group=r.createBindGroup({layout:this.layout,entries:[{binding:0,resource:i.depth.createView()},{binding:1,resource:{buffer:this.uniform}}]}),this.bound=i.depth);let o=e.beginRenderPass({label:`around the car`,colorAttachments:[{view:i.color.createView(),loadOp:`load`,storeOp:`store`}],timestampWrites:n.timer.pass(`car around`)});if(o.setBindGroup(0,n.group,[n.main.slot*512]),o.setBindGroup(1,this.group),a.shade&&this.covers(t,[-4.4,-6,-1.5],[4.4,6,.8])){let[e,t,n,r]=this.box;o.setPipeline(this.shade),o.setScissorRect(e,t,n,r),o.draw(3)}if(a.glow&&!t.cockpit&&this.data[4]+this.data[5]+this.data[6]>0&&this.covers(t,[-9,-9,-2],[9,45,5])){let[e,t,n,r]=this.box;o.setPipeline(this.air),o.setScissorRect(e,t,n,r),o.draw(3)}o.end()}spin(e,t,n){let r=this.R,i=r.t,a=t.state,o=this.wheelData;if(t.cockpit||!a||!this.options.wheels||t.shutter<=0)return;let s=!1;for(let e=0;e<4;e++){let n=a.wheels[e],r=e<2?n.steer:0,i=n.spinVel*t.shutter;o.set([e&1?.78:-.78,e<2?1.23:-1.23,.325+Math.min(n.heave,d),i,Math.cos(r),-Math.sin(r),0,0],e*8),Math.abs(i)>.015&&(s=!0)}if(!s)return;this.wheelBound!==i.depth&&(this.wheelGroups.length=0,this.wheelBound=i.depth);let c=i.blurA?0:r.frame&1,l=this.wheelGroups[c]??=r.gpu.device.createBindGroup({layout:this.wheelLayout,entries:[{binding:0,resource:i.depth.createView()},{binding:1,resource:(i.blurA??i.hist[c]).createView()},{binding:2,resource:{buffer:this.wheelBuf}}]});r.gpu.queue.writeBuffer(this.wheelBuf,0,o);let u=e.beginRenderPass({label:`wheels in motion`,colorAttachments:[{view:n.createView({baseMipLevel:0,mipLevelCount:1}),loadOp:`load`,storeOp:`store`}],timestampWrites:r.timer.pass(`wheels in motion`)});u.setPipeline(this.wheelPipe),u.setBindGroup(0,r.group,[r.main.slot*512]),u.setBindGroup(1,l);for(let e=0;e<4;e++){let r=o[e*8],i=o[e*8+1],a=o[e*8+2],s=.34,c=.13+.34*Math.abs(o[e*8+5]);if(Math.abs(o[e*8+3])<.015||!this.covers(t,[r-c,i-s,a-s],[r+c,i+s,a+s],n.width,n.height))continue;let[l,d,f,p]=this.box;u.setScissorRect(l,d,f,p),u.draw(3,1,0,e)}u.end()}};export{d as ARCH,p as Outside};