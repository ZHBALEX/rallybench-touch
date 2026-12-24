import{D as e,E as t,T as n,c as r,d as i,f as a,g as o,i as s,s as c,u as l,y as u}from"./main-BOG5L0ba.js";import{C as d,S as f,T as p}from"./ui-fzAYlMxk.js";var m={spark:0,crumb:1,shard:2,paint:3,plastic:4,splinter:5,bark:6,clod:7,chip:8,leaf:9,drop:10},h=3528,g=6e3,_=600,v=8,y=3.2,b=[.76,.13,.04],x=[.15,.72,.12],S=[.56,.28,.04],C=[.07,.82,.08],w=[.02,.02,.1],T=[0,0,1],E=e=>[e[0],e[1],.55],D=new Map([b,x,S,C,w,T].map(e=>[e,e===T?T:E(e)])),O=[.57,.62,.585],k=[.95,.3,.03],A=[.72,.03,.02],j=(e,t,n)=>e<t?t:e>n?n:e,M=class{f=new Float32Array(g*32);u=new Uint32Array(this.f.buffer);time=new Float64Array(g);bits=new Uint16Array(g);site=new Int16Array(g);kind=new Uint8Array(g);length=0;life=0;sites=new Float64Array(_*v);count=0;track;done=0;last=null;rest=new Float64Array(11);hint=NaN;at={s:0,d:0};c=d();surface=p();near=[];slope={x:0,y:0,z:1};ax=1;ay=0;constructor(e){this.track=e}clear(){this.life++,this.length=this.done=this.count=0,this.last=null,this.rest.fill(0)}follow(e){let t=e.bursts;for((t.length<this.done||this.done&&t[this.done-1]!==this.last)&&this.clear();this.done<t.length;)this.last=t[this.done++],this.burst(this.last,e)}burst(e,t){this.track.project(e.x,e.y,this.hint,this.at),this.hint=this.at.s;let n=Math.hypot(e.nx,e.ny),r=Math.hypot(e.vx,e.vy),i=n>.3,a=i?-e.ny/n:r>1?e.vx/r:1,o=i?e.nx/n:r>1?e.vy/r:0;(r>1?a*e.vx+o*e.vy:-e.side)<0&&(a=-a,o=-o),this.ax=a,this.ay=o,e.kind===`touch`?this.touch(e,t):e.kind===`drag`?this.some(m.spark,3+75*e.force*e.seed*e.seed,e,.12,0,0,.07):e.kind===`glass`?this.glass(e):e.kind===`lens`?this.lamp(e):this.part(e)}touch(e,t){let n=Math.max(0,e.force-.8),r=j(e.slide-1.5,0,14)*(.2+.8*Math.min(1,e.force/.15)),i=e.z-e.floor,a=0;for(let n=t.dents.length-1;n>=0;n--){let r=t.dents[n];if(e.t>r.t0-.05&&e.t<r.t1+.05){a=r.y;break}}let o=a>1.3?i<.34?x:b:a<-.9?C:S,s=.1+.02*n;this.some(m.paint,6*n+.12*r,e,s*1.6,.16,.03,.03,o),this.some(m.plastic,(i<.62||a>1.3?16:5)*n+.03*r,e,s*1.6,.12,.04,.03,D.get(o)),n>1.2&&(this.some(m.clod,15*n,e,.75,.1,.5,.12,T,1),e.made!==`earth`&&this.some(m.clod,12*n,e,s*1.6,.16,.05,.05)),this.some(m.drop,16*n,e,s*1.8,.22,.05,.05),e.made===`wood`?(this.some(m.spark,Math.min(4*n-8,40),e,.24,.12,0,.05),this.some(m.splinter,20*n+.2*r,e,s,.3,.02,.03),this.some(m.bark,14*n+.3*r,e,s,.34,.02,.05),n>1.5&&this.shake(e,n)):e.made===`stone`?(this.some(m.spark,Math.min(14*n,170)+.6*r,e,.22,.1,0,.05),this.some(m.chip,7*n+.22*r,e,s,.1,.02,.03)):e.made===`metal`?this.some(m.spark,Math.min(14*n,170)+.5*r,e,.22,.1,0,.05):e.made===`earth`&&this.some(m.clod,16*n+.45*r,e,.3,.08,.1,.05)}shake(e,t){let n=null;for(let t of this.track.solidsNear(e.x,e.y,.7,this.near))t.type===`tree`&&(n=t);if(!n)return;let r=Math.min(n.top-e.floor,7);r<3||this.some(m.leaf,7*t,e,1.9,r*.22,0,1.1,T,0,n.x,n.y,e.floor+r*.7)}glass(e){let t=o(e.part),n=(e.part>=u.rear?t.hi[0]-t.lo[0]:t.hi[1]-t.lo[1])*.46,r=(t.hi[2]-t.lo[2])*.46;e.part===u.windscreen&&e.force<1?this.add(m.shard,e.force>.4?40:12,e,.06,.06,.02,.02,O):e.force<.5?this.add(m.crumb,16,e,n,r,0,.5):this.add(m.crumb,Math.round(850*n*r*4),e,n,r,0,.2)}lamp(e){let t=e.part,n=t===u.tailL||t===u.tailR,r=t===u.cornerL||t===u.cornerR,i=o(t),a=(i.hi[0]-i.lo[0])*.5,s=(i.hi[2]-i.lo[2])*.5;n?(this.add(m.shard,38,e,a,s,.02,.02,A),this.add(m.shard,9,e,a,s,.02,.02,k)):this.add(m.shard,r?26:t===u.fog?16:52,e,a,s,.02,.02,r?k:O),this.add(m.plastic,4,e,a,s,.03,.02,T)}part(e){let t=e.part,n=o(t),r=Math.max(n.hi[0]-n.lo[0],n.hi[1]-n.lo[1])*.45,i=t>=u.flapFL&&t<=u.flapRR,a=e.force<.5?.3:1,s=t===u.mirrorL||t===u.mirrorR,c=s||t===u.spoiler?w:t===u.bumperF||t===u.scoop||t===u.bonnet?b:t===u.bumperR?C:t===u.pod||i?T:S;i||(this.add(m.plastic,Math.round((6+5*Math.sqrt(n.mass))*a),e,r,.05,.04,.04,D.get(c)),this.add(m.paint,Math.round((5+4*Math.sqrt(n.mass))*a),e,r,.05,.04,.04,c),s&&a===1&&this.add(m.shard,14,e,.07,.05,.02,.02,O))}some(e,t,n,r,i,a,o,s=T,c=0,l=n.x,u=n.y,d=n.z){if(t<=0)return;let f=this.rest[e]+t,p=Math.floor(f);p<3?this.rest[e]=f:(this.rest[e]=f-p,this.add(e,p,n,r,i,a,o,s,c,l,u,d))}add(e,t,n,r,i,a,o,s=T,c=0,l=n.x,u=n.y,d=n.z){let f=this.length;if(f>=6e3||t<1)return;let p=this.f,h=this.u,g=f*32,_=this.track,v=this.at,y=_.sample(v.s,this.c).heading,b=_.normal(v.s,v.d,this.slope,.3);p[g]=l,p[g+1]=u,p[g+2]=d,p[g+3]=n.force,p[g+4]=n.vx,p[g+5]=n.vy,p[g+6]=n.vz,p[g+7]=n.slide,p[g+8]=n.nx,p[g+9]=n.ny,p[g+10]=n.nz,h[g+11]=e,p[g+12]=this.ax,p[g+13]=this.ay,p[g+14]=0,h[g+15]=Math.imul(Math.floor(n.seed*0xffffffff)^f,0x9e3779b1)>>>0,p[g+16]=r,p[g+17]=i,p[g+18]=a,p[g+19]=o,p[g+20]=s[0],p[g+21]=s[1],p[g+22]=s[2],p[g+23]=c,p[g+24]=n.floor-d,p[g+25]=-b.x/b.z,p[g+26]=-b.y/b.z,p[g+27]=+(n.made===`wood`||n.made===`metal`),p[g+28]=v.s,p[g+29]=v.d,p[g+30]=Math.sin(y),p[g+31]=Math.cos(y),this.time[f]=n.t,this.bits[f]=Math.min(t,1200),this.kind[f]=e,this.site[f]=e===m.spark?-1:this.place(n),this.length++}place(e){let t=this.sites,n=Math.hypot(e.vx,e.vy),r=j(n*.8,3,13),i=this.count,a=(i-1)*v;if(i){let o=e.x-t[a],s=e.y-t[a+1],c=o*t[a+2]+s*t[a+3],l=o*t[a+3]-s*t[a+2],u=t[a+5]*21;if(c>2.5&&c+r*.85<t[a+4]*39&&Math.abs(l-u/2)<1.5&&(n<2||e.vx*t[a+2]+e.vy*t[a+3]>.85*n))return i-1}if(i>=_)return i-1;let o=i*v,s=n>2?e.vx/n:this.ax,c=n>2?e.vy/n:this.ay,l=7+.12*n;return t[o]=e.x-s*y-c*l/2,t[o+1]=e.y-c*y+s*l/2,t[o+2]=s,t[o+3]=c,t[o+4]=(y+r+1.5)/39,t[o+5]=l/21,t[o+6]=e.floor,t[o+7]=this.at.s,this.count++,i}survey(e,t,n){let r=this.sites,i=this.track,a=e*v,o=r[a+2],s=r[a+3],c=r[a+4],l=r[a+5],u=r[a+6],d=this.at;t[n]=r[a],t[n+1]=r[a+1],t[n+2]=o,t[n+3]=s,t[n+4]=u,t[n+5]=1/c,t[n+6]=1/l,t[n+7]=0;let f=n+8,p=r[a+7];for(let e=0;e<22;e++){let n=p;for(let m=0;m<40;m++){let h=r[a]+o*m*c+s*e*l,g=r[a+1]+s*m*c-o*e*l;i.project(h,g,n,d),n=d.s,m||(p=d.s),t[f++]=i.height(d.s,d.d)-u,t[f++]=d.s,t[f++]=d.d,t[f++]=i.surface(d.s,d.d,this.surface).soft}}}},N=`// Solid bits that a blow throws into the air: sparks, glass, flakes of paint and plastic, splinters, dirt, leaves. Comes after SHARED_GROUND and two numbers of bits.ts (docs/fx.md).
// Nothing is remembered from picture to picture: where a bit is, how it is turned and when it comes to rest follow from its number, its throw and the age of the throw. It flies up to three times, slowed down by the air,
// each flight ends on the ground, then it slides until it lies. So a replay can run in any direction and stand still.
// Flying bits are drawn over the finished picture (the anti-aliasing would wash them out) with edges and motion blur of their own; what lies on the ground belongs to the world like the road.
struct BitsFrame {
  prevVP: mat4x4f,
  camStep: vec3f, back: f32,        // way of the camera since the last picture, seconds since then
  cam: vec3f, gain: f32,            // place of the main camera, exposure / time since the last picture
  size: vec4f,                      // picture that the flying ones are drawn into: width, height, 1 / both
  inner: vec4f,                     // size of the depth of the world, near planes of world and bonnet
  total: u32, shown: u32, room: u32, far: f32,     // bits and throws of this picture, places per list; log2 of the distance of the car, from which the mist counts
  last: vec3f, seat: u32,           // where the main camera was in the last picture, seen from its place now; 1 = it is in the cabin
}
struct Throw {
  at: vec3f, force: f32,            // place in the world
  vel: vec3f, slide: f32,           // speed of the car just before
  n: vec3f, kind: u32,              // away from the obstacle, or out of the car
  along: vec3f, seed: u32,          // level and along the body, forwards when it slides
  span: vec3f, late: f32,           // half of the place where they come from: along, upwards, along n; seconds over which they leave it
  tint: vec3f, own: f32,            // flakes: shares of white, blue and black, the rest is red; lamps: colour of the glass; 1 = dirt that the car has carried along
  ground: vec3f, past: f32,         // for things without a survey: height of the ground below \`at\`, its slope along x and y; 1 = a trunk or a post, bits fly past it on both sides
  sd: vec4f,                        // place on the stage, sine and cosine of the heading of the road
}
/** A throw in this picture: its number, the number of its first bit, where its survey of the ground begins. */
struct Shown { which: u32, first: u32, land: u32, age: f32 }
struct Bit {
  at: vec3f, kind: u32,             // seen from the main camera
  vel: vec3f, seed: u32,            // speed in the world; sparks: from the head to the tail of the streak
  x: vec3f, curl: f32,              // its long axis; how far it is bent, rad (< 0: like a bridge, > 0: like a cradle)
  z: vec3f, alpha: f32,             // its upper side
  half: vec3f, rough: f32,
  light: vec3f, sun: f32,           // soft light at this place, how much of the sun gets there
  g: vec4f,                         // where the soft light comes from (Soft in light.wgsl)
  color: vec3f, ground: u32,        // way up from the ground where it lies, packed
}

const SPARK = 0u; const CRUMB = 1u; const SHARD = 2u; const PAINT = 3u; const PLASTIC = 4u; const SPLINTER = 5u; const BARK = 6u; const CLOD = 7u; const CHIP = 8u; const LEAF = 9u; const DROP = 10u;
const NOWHERE = 0xffffffffu; const FALL = 9.81;
/** Bent sheets without a thickness that one could see. */
fn is_plate(kind: u32) -> bool { return kind == PAINT || kind == LEAF || is_glass(kind); }
/** Pieces of glass: clear in the middle, pale and bright where they are broken. */
fn is_glass(kind: u32) -> bool { return kind == CRUMB || kind == SHARD; }
/** Broken pieces of plastic and bark: a bent sheet with a broken edge all round. */
fn is_piece(kind: u32) -> bool { return kind == PLASTIC || kind == BARK; }
/** Stones and lumps of dirt with sides at all angles. Everything else is a small block. */
fn is_lump(kind: u32) -> bool { return kind == CHIP || kind == CLOD; }
fn rnd(h: u32, k: u32) -> f32 { return hash1(h + k * 7919u); }
/** -1 .. 1, mostly near 0. */
fn sway(h: u32, k: u32) -> f32 { return rnd(h, k) + rnd(h, k + 101u) - 1; }

// ---------------------------------------------------------------- where everything is
@group(1) @binding(0) var<uniform> X: BitsFrame;
@group(1) @binding(1) var<storage, read> throws: array<Throw>;
@group(1) @binding(2) var<storage, read> shown: array<Shown>;
@group(1) @binding(3) var<storage, read> land: array<vec4f>;               // surveys: corner and axis; height, 1 / steps; then height, s, d, softness of LAND_U x LAND_V places
@group(1) @binding(4) var<storage, read_write> made: array<Bit>;
@group(1) @binding(5) var<storage, read_write> lists: array<u32>;          // what lies, what flies, sparks, what lies and throws a shadow
struct Args { vertices: u32, count: atomic<u32>, first: u32, base: u32 }
@group(1) @binding(6) var<storage, read_write> args: array<Args, 4>;
@compute @workgroup_size(1) fn clear_lists() { for (var k = 0; k < 4; k++) { atomicStore(&args[k].count, 0u); } }
fn put(list: u32, i: u32) { lists[list * X.room + atomicAdd(&args[list].count, 1u)] = i; }

struct Ground { z: f32, soft: f32, slope: vec2f, sd: vec2f, inside: bool }
/** The ground at q (level, from the place of the throw). */
fn ground_at(t: Throw, survey: u32, q: vec2f) -> Ground {
  if (survey == NOWHERE) { return Ground(t.ground.x + dot(t.ground.yz, q), 0, t.ground.yz, t.sd.xy + vec2f(dot(q, t.sd.zw), dot(q, vec2f(t.sd.w, -t.sd.z))), true); }
  let H = land[survey]; let K = land[survey + 1]; let e = (t.at.xy - H.xy) + q; let across = vec2f(H.w, -H.z); let g = vec2f(dot(e, H.zw) * K.y, dot(e, across) * K.z); let c = clamp(g, vec2f(0), vec2f(f32(LAND_U) - 1.001, f32(LAND_V) - 1.001));
  let i = vec2u(c); let f = c - vec2f(i); let o = survey + 2 + i.y * LAND_U + i.x; let A = land[o]; let B = land[o + 1]; let C = land[o + LAND_U]; let D = land[o + LAND_U + 1]; let m = mix(mix(A, B, f.x), mix(C, D, f.x), f.y);
  return Ground(m.x + (K.x - t.at.z), m.w, H.zw * (mix(B.x - A.x, D.x - C.x, f.y) * K.y) + across * (mix(C.x - A.x, D.x - B.x, f.x) * K.z), m.yz, all(abs(g - c) < vec2f(.8)));
}

struct Flight { p: vec3f, v: vec3f }
/** Place and speed a seconds later. The air brakes with k per metre of the way, and a fall ends at the speed sqrt(g / k). */
fn fly(p: vec3f, v: vec3f, k: f32, a: f32) -> Flight {
  let s = max(length(v), 1e-4); let q = 1 + k * s * a; let last = sqrt(FALL / k); let g = min(FALL * a / last, 12.0);
  return Flight(p + v * (log(q) / (k * s)) - vec3f(0, 0, (g + log(1 + exp(-2 * g)) - .69314718) / k), v / q - vec3f(0, 0, last * tanh(g)));
}
/** Seconds until it touches the ground: first as if there was no air over level ground, then corrected. */
fn falls(t: Throw, survey: u32, p: vec3f, v: vec3f, k: f32, low: f32) -> f32 {
  let h = max(p.z - ground_at(t, survey, p.xy).z - low, 0); var a = (v.z + sqrt(v.z * v.z + 2 * FALL * h)) / FALL;
  for (var i = 0; i < 5; i++) { let m = fly(p, v, k, a); let g = ground_at(t, survey, m.p.xy); a = clamp(a - (m.p.z - g.z - low) / min(m.v.z - dot(g.slope, m.v.xy), -.4), 0, 8); }
  return a;
}

/** How a bit begins and what it is like. air = drag per metre, low = height of its middle when it lies, spin = rad/s in the first flight. */
struct Start { p: vec3f, v: vec3f, half: vec3f, late: f32, air: f32, bounce: f32, rub: f32, spin: f32, low: f32, curl: f32 }
/** left = angle by which it will still turn; since = seconds since it lies, < 0 while it moves; up = normal of the ground where it will lie. */
struct Pose { p: vec3f, v: vec3f, up: vec3f, left: f32, since: f32, sd: vec2f, height: f32, inside: bool }
fn pose(t: Throw, survey: u32, s: Start, age: f32, h: u32) -> Pose {
  var o: Pose; var p = s.p; var v = s.v; var began = 0.0; var whole = 0.0; var gone = 0.0; var rate = s.spin; var soft = 0.0;
  for (var b = 0u; b < 3u; b++) {
    let a = falls(t, survey, p, v, s.air, s.low); let at = clamp(age - began, 0, a); if (age >= began) { let m = fly(p, v, s.air, at); o.p = m.p; o.v = m.v; }
    whole += rate * a; gone += rate * at; began += a;
    let m = fly(p, v, s.air, a); let g = ground_at(t, survey, m.p.xy); let up = normalize(vec3f(-g.slope, 1)); soft = g.soft; let into = dot(m.v, up); let off = -into * s.bounce * (1 - soft);
    p = vec3f(m.p.xy, g.z + s.low); v = (m.v - up * into) * (1 - mix(s.rub, .9, soft)); if (off < .45 || b == 2u) { break; }
    // the road is rough and throws everything a little to the side
    let side = rnd(h, 30u + b) * 6.2832; v += up * off + vec3f(cos(side), sin(side), 0) * (off * .7 * rnd(h, 34u + b)); rate *= .6;
  }
  let speed = length(v.xy); let way = v.xy / max(speed, 1e-4); let brake = (.55 + 2 * soft) * FALL; let T = speed / brake; let at = clamp(age - began, 0, T); rate *= .5;
  if (age >= began) { let q = p.xy + way * (at * (speed - .5 * brake * at)); o.p = vec3f(q, ground_at(t, survey, q).z + s.low); o.v = vec3f(way * (speed - brake * at), 0); }
  whole += rate * T * .5; gone += rate * at * (1 - .5 * at / max(T, 1e-4)); o.left = whole - gone; o.since = age - began - T;
  let end = ground_at(t, survey, p.xy + way * (.5 * speed * T)); o.up = normalize(vec3f(-end.slope, 1)); o.inside = end.inside; let here = ground_at(t, survey, o.p.xy); o.sd = here.sd; o.height = max(o.p.z - here.z, 0); return o;
}

/** A piece never lies quite flat: by how much it is tilted, rad, and how high its middle is then, so that no end of it is in the ground. */
fn tilt(h: u32) -> f32 { return .18 * rnd(h, 51u); }
fn rests(half: vec3f, h: u32) -> f32 { return half.z + .75 * half.x * tilt(h); }
/** Sizes: many small ones, few large ones (their number falls with s^-p). */
fn grade(r: f32, small: f32, large: f32, p: f32) -> f32 { let e = 1 - p; let a = pow(small, e); return pow(a + r * (pow(large, e) - a), 1 / e); }
/** What a blow squeezes out between car and obstacle: a crown around the place of contact. Most of it goes up over the edge of the bonnet, the rest to both sides; a part comes back over the bonnet, and past a trunk a part flies on. From the ground it goes up to all sides. Neighbours fly together: jet is the same number for a handful of them. */
fn fan(t: Throw, h: u32, jet: u32) -> vec3f {
  let a = mix(rnd(jet, 20u), rnd(h, 20u), .3) * 2 - 1; let back = rnd(h, 22u); let c = cross(t.along, t.n);
  if (t.n.z > .7) { let turn = 6.2832 * rnd(jet, 21u) + 1.6 * sway(h, 21u); return normalize(t.along * cos(turn) + c * sin(turn) + t.n * (.35 + .9 * back)); }
  let turn = 1.5708 + 1.75 * a * sqrt(abs(a)); let lift = mix(.75, 1.15, rnd(jet, 21u)); return normalize(t.along * cos(turn) + vec3f(0, 0, sin(turn) * lift) + t.n * mix(select(.10, -.55, t.past > .5), .80, back));
}
/** How much of the speed of the car a bit keeps: most of them hardly any, some fly on almost as fast. */
fn keeps(h: u32) -> f32 { return select(.12 * rnd(h, 9u), .25 + .6 * rnd(h, 9u), rnd(h, 13u) < .3); }

fn start(t: Throw, h: u32, jet: u32) -> Start {
  var s: Start; let r = vec4f(rnd(h, 0u), rnd(h, 1u), rnd(h, 2u), rnd(h, 3u)); let q = vec4f(rnd(h, 4u), rnd(h, 5u), rnd(h, 6u), rnd(h, 7u)); let up = vec3f(0, 0, 1);
  s.p = t.along * ((r.x * 2 - 1) * t.span.x) + up * ((r.y * 2 - 1) * t.span.y) + t.n * (r.z * t.span.z); s.late = t.late * q.x * q.x; let hard = (.9 + 1.2 * sqrt(t.force)) * (.32 + 1.25 * r.w * r.w); let way = fan(t, h, jet);
  // it comes out at the rim of the dent and not from under the car
  if (t.n.z < .7) { s.p += way * vec3f(1, 1, 1.3) * (t.span.x * .5 + .012 * min(t.force, 12.0)); }
  switch (t.kind) {
    case CRUMB: {
      // toughened glass, 4 mm thick: hundreds of crumbs that pour out of the frame, many still hang together in twos and fives
      let pane = cross(t.along, t.n); s.p = t.along * ((r.x * 2 - 1) * t.span.x) + pane * ((r.y * 2 - 1) * t.span.y) + t.n * .03;
      let one = grade(q.y, .0030, .0170, 2.2); s.half = vec3f(one * (.9 + .5 * q.z), one * (.6 + .5 * q.w), .0020);
      s.v = t.vel * (.84 + .16 * rnd(h, 9u)) + t.n * (.45 + (.5 + 1.5 * t.force) * r.w * r.w) + t.along * (.8 * sway(h, 10u) + .5 * sway(jet, 11u)) + up * (.7 * sway(h, 12u) + .3);
      s.air = .035 + .05 * q.y; s.bounce = .22 + .24 * q.z; s.rub = .3; s.spin = 8 + 26 * q.w; s.low = rests(s.half, h);
    }
    case SHARD: {
      let one = grade(q.y, .0022, .019, 2.1); s.half = vec3f(one, one * (.35 + .5 * q.z), .0011); s.v = t.vel * keeps(h) + (way + t.n * .3) * hard;
      s.air = .12; s.bounce = .2 + .2 * q.w; s.rub = .35; s.spin = 8 + 30 * q.w; s.low = rests(s.half, h);
    }
    case PAINT: {
      let one = grade(q.y, .0014, .011, 2.4); s.half = vec3f(one, one * (.3 + .6 * q.z), .0003); s.curl = (.25 + 2.1 * q.w * q.w) * select(1.0, -1.0, rnd(h, 8u) < .5); s.v = t.vel * keeps(h) + way * (hard * 1.15);
      s.air = .35 + .5 * q.x; s.bounce = .1; s.rub = .6; s.spin = 8 + 26 * q.w; s.low = .0008;
    }
    case PLASTIC: {
      // shards of bumper and grille: 3 mm thick, most of them no larger than a fingernail, some as long as a finger; a hard blow breaks out a handful of long strips as well
      let strip = rnd(h, 14u) < .06 * smoothstep(3.0, 9.0, t.force); let one = select(grade(q.y, .0055, .060, 1.65), .07 + .09 * q.y * q.y, strip); s.half = vec3f(one, one * select(.32 + .55 * q.z, .16 + .26 * q.z, strip), .0015); s.curl = (.35 + 1.3 * q.x * q.x) * select(1.0, -1.0, rnd(h, 8u) < .55); s.v = t.vel * (keeps(h) * .8) + way * (hard * (1 - 2.6 * one));
      s.air = .16; s.bounce = .28; s.rub = .4; s.spin = 5 + 17 * q.w; s.low = rests(s.half, h);
    }
    case SPLINTER: {
      // the tree stands still, but the car takes its bark and wood along for a moment
      let one = grade(q.y, .004, .045, 2.0); s.half = vec3f(one, .0007 + .06 * one * (.4 + q.z), 0); s.half.z = s.half.y * (.4 + .5 * q.w); s.v = t.vel * (.3 * rnd(h, 9u) * r.w) + way * (hard * 1.2);
      s.air = .2 + .15 * q.x; s.bounce = .22; s.rub = .5; s.spin = 6 + 22 * q.w; s.low = s.half.z;
    }
    case BARK: {
      let one = grade(q.y, .004, .034, 2.0); s.half = vec3f(one, one * (.3 + .5 * q.z), .0012 + .03 * one); s.curl = (.2 + .8 * q.w) * select(1.0, -1.0, rnd(h, 8u) < .5); s.v = t.vel * (.3 * rnd(h, 9u) * r.w) + way * hard;
      s.air = .3; s.bounce = .12; s.rub = .6; s.spin = 5 + 18 * q.w; s.low = rests(s.half, h);
    }
    case CLOD, CHIP: {
      // dirt out of the wheel arches keeps most of the speed of the car, earth and stone fly to the sides
      let earth = t.kind == CLOD; let one = grade(q.y, .0012, select(.007, .011, earth), 2.8); s.half = one * vec3f(.8 + .5 * q.z, .7 + .4 * q.w, .55 + .35 * q.x);
      s.v = select(t.vel * (keeps(h) * .6) + way * (hard * 1.1), t.vel * (.45 + .5 * rnd(h, 9u)) + vec3f(sway(h, 12u), sway(h, 13u), -.4 * r.w) * (.6 + .25 * t.force), t.own > .5);
      s.air = .05 + .06 * q.x; s.bounce = select(.35, .08, earth); s.rub = select(.3, .65, earth); s.spin = 8 + 25 * q.w; s.low = s.half.z * .8;
    }
    case DROP: {
      // water off the wet car and the wet bark: the smaller the sooner the air stops it
      let one = grade(q.y, .0007, .0032, 2.0); s.half = vec3f(one * (1 + .8 * q.z), one, one); s.v = t.vel * (keeps(h) * .5) + way * (hard * 1.3); s.air = .0011 / one * (.7 + .6 * q.x); s.bounce = 0; s.rub = .95; s.spin = 9 * q.w; s.low = .001;
    }
    default: {
      // leaves that the blow has shaken from the tree
      let one = .012 + .016 * q.y; s.half = vec3f(one, one * (.55 + .25 * q.z), .0004); s.curl = (.2 + 1.1 * q.w) * select(1.0, -1.0, rnd(h, 8u) < .5); s.v = vec3f(sway(h, 12u), sway(h, 13u), 0) * 1.2;
      s.air = 3.2 + 2.6 * q.x; s.bounce = 0; s.rub = .9; s.spin = 3 + 6 * q.w; s.low = .001;
    }
  }
  return s;
}

fn turned(v: vec3f, axis: vec3f, a: f32) -> vec3f { let c = cos(a); return v * c + cross(axis, v) * sin(a) + axis * (dot(axis, v) * (1 - c)); }
const WHITE = vec3f(.50, .495, .475); const BLUE = vec3f(.014, .018, .060); const RED = vec3f(.27, .011, .013); const DIRT = vec3f(.047, .036, .026); const BLACK = vec3f(.027, .027, .028);
/** Colour of a piece and how rough it is. */
fn stuff(t: Throw, h: u32, size: f32) -> vec4f {
  let r = rnd(h, 40u); let own = .78 + .3 * rnd(h, 41u); let m = rnd(h, 42u);
  switch (t.kind) {
    case CRUMB: { return vec4f(.55, .62, .575, .1); }
    case DROP: { return vec4f(1, 1, 1, .1); }
    case SHARD: { return vec4f(t.tint, .1); }
    case PAINT, PLASTIC: { if (r < t.tint.z + .2 * smoothstep(.02, .05, size)) {   // more of the large shards are black, they come from behind the painted shell
      return vec4f(BLACK * own, .5); } let q = (r - t.tint.z) / (1 - t.tint.z); let c = select(select(RED, BLUE, q < t.tint.x + t.tint.y), WHITE, q < t.tint.x); return vec4f(mix(c * own, DIRT, .35 * m * m), .34); }
    case SPLINTER: { return vec4f(mix(vec3f(.38, .26, .135), vec3f(.21, .125, .065), m) * own, .6); }
    case BARK: { return vec4f(mix(vec3f(.095, .074, .058), vec3f(.045, .036, .031), m) * own, .7); }
    case CLOD: { return vec4f(DIRT * (.6 + .7 * r), .75); }
    case CHIP: { return vec4f(vec3f(.17, .165, .155) * own, .6); }
    default: { return vec4f(select(mix(vec3f(.42, .24, .025), vec3f(.30, .10, .015), r), vec3f(.13, .15, .02), m > .72) * own, .45); }
  }
}

/** Glowing drops of steel. They shoot out of the place of contact, along the gap between car and obstacle: a few fast ones far out, most of them slow and close to it. They cool on their way, bounce once or twice, and some burst into smaller ones. */
fn spark(t: Throw, w: Shown, i: u32, j: u32) {
  let first = j - j % 4u; let h = hash_u(t.seed + j * 131u); let H = hash_u(t.seed + first * 131u); let part = j != first && rnd(h, 1u) < .3; let k = select(h, H, part); let hit = t.slide < 3; let jet = hash_u(t.seed + 55u + (hash_u(k + 3u) % 7u) * 977u);
  var s: Start; s.air = .10 + .2 * rnd(k, 8u); s.bounce = .5; s.rub = .25; s.low = .002;
  // two thirds of them fly in a few jets, the rest anywhere between; seldom downwards, there the road is in the way
  let c = cross(t.along, t.n); let high = c * select(1.0, -1.0, c.z < 0); var turn = select(6.2832 * rnd(jet, 4u) + .45 * sway(k, 4u), 6.2832 * rnd(k, 5u), rnd(k, 18u) < .35); if (sin(turn) < -.35 && rnd(k, 19u) < .7) { turn = -turn; }
  let fast = (.4 + 2.2 * rnd(k, 6u) + 9 * pow(rnd(k, 2u), 6.0)) * sqrt(clamp(t.force / 9, .12, 1.5)); let out = t.along * cos(turn) + high * (.8 * sin(turn)) + t.n * (.4 * rnd(k, 3u) - .45); let away = rnd(k, 7u); s.p = t.along * (cos(turn) * t.span.x * away) + high * (sin(turn) * t.span.y * away) - t.n * .03;
  s.v = select(t.along * (t.slide * (.12 + .75 * rnd(k, 20u))) + (out * .45 + vec3f(0, 0, .2)) * min(fast, 5.0), out * fast + t.vel * (.25 * rnd(k, 20u)), hit);
  var life = .10 + .52 * pow(rnd(k, 9u), 2.0); var age = w.age - t.late * rnd(k, 10u); var size = grade(rnd(k, 11u), .00022, .0008, 2.0); if (age < 0) { return; }
  if (part) { let split = life * (.3 + .5 * rnd(H, 12u)); let m = pose(t, NOWHERE, s, split, H); age -= split; if (age < 0) { return; } s.p = m.p; s.v = m.v * .8 + vec3f(sway(h, 13u), sway(h, 14u), sway(h, 15u) + .2) * 1.8; life = .06 + .14 * rnd(h, 16u); size *= .6; }
  if (age > life) { return; } let now = pose(t, NOWHERE, s, age, h); let was = pose(t, NOWHERE, s, max(age - 1.0 / 90, 0), h); let rel = (t.at - V.cam) + now.p; if (dot(V.forward, rel) < .1) { return; }
  let x = age / life; let heat = rnd(h, 21u); var b: Bit; b.at = rel; b.kind = SPARK; b.vel = was.p - now.p; b.half = vec3f(size); b.color = mix(vec3f(1, .36 + .20 * heat, .06 + .13 * heat), vec3f(1, .24, .03), sqrt(x)); b.light = mix(vec3f(1, .22, .018), vec3f(1, .10, .004), x); b.alpha = (1 - x) * (.7 + 2.6 * heat * (1 - x)); made[i] = b; put(2u, i);
}

/** Is a flying bit worth drawing? Most crumbs are so small and fast that their streak covers next to nothing, and from the seat doors, roof and dashboard hide all that is not in front of a window. */
fn worth(rel: vec3f, v: vec3f, half: vec3f) -> bool {
  let now = V.viewProjStill * vec4f(rel, 1); let was = X.prevVP * vec4f(rel - v * X.back + X.camStep, 1); if (now.w < .12 || was.w < .06) { return false; }
  let e = half.xy * X.size.x / (2 * V.tanX * now.w); let way = length((now.xy / now.w - was.xy / was.w) * .5 * X.size.xy) * X.gain; let r = max(e.x, .5); if (min(e.x * 2, 1.0) * min(e.y * 2, 1.0) * r / (r + way * .5) < .006) { return false; }
  if (X.seat == 0u) { return true; }
  // where the line from the eye to the bit leaves the cabin: at a side, at the slanted windscreen or at the rear
  let o = V.cam - F.carPos; let a = vec3f(dot(o, F.carX), dot(o, F.carY), dot(o, F.carZ)); let d = vec3f(dot(rel, F.carX), dot(rel, F.carY), dot(rel, F.carZ)); var t = (sign(d.x) * .70 - a.x) / select(d.x, 1e-4, abs(d.x) < 1e-4);
  if (d.y + d.z > 1e-4) { t = min(t, (1.65 - a.y - a.z) / (d.y + d.z)); } if (d.y < -1e-4) { t = min(t, (-1.64 - a.y) / d.y); } let z = a.z + d.z * t; return t < 1 && z > .82 && z < 1.48;
}

@compute @workgroup_size(64) fn move_bits(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= X.total) { return; } var lo = 0u; var hi = X.shown; while (hi - lo > 1u) { let m = (lo + hi) / 2u; if (shown[m].first <= i) { lo = m; } else { hi = m; } }
  let w = shown[lo]; let t = throws[w.which]; let j = i - w.first; if (t.kind == SPARK) { spark(t, w, i, j); return; }
  let h = hash_u(t.seed + j * 131u); let s = start(t, h, hash_u(t.seed + 77u + (j / 9u) * 977u)); let age = w.age - s.late; if (age < 0) { return; } let m = pose(t, w.land, s, age, h); if (!m.inside) { return; }
  let rel = (t.at - V.cam) + m.p; for (var k = 0; k < 6; k++) { if (dot(V.planes[k].xyz, rel) + V.planes[k].w < -.12 - .1 * length(rel) * f32(m.since >= 0)) { return; } }   // what lies is drawn one picture later, when the camera has turned
  // what would fly through the cabin has met the glass or the roof
  if (m.since < 0 && t.kind != CRUMB) { let o = rel + V.cam - F.carPos; let c = vec3f(dot(o, F.carX), dot(o, F.carY), dot(o, F.carZ)); if (abs(c.x) < .80 && c.y > -1.8 && c.y < .75 && c.z > .25 && c.z < min(1.42, .95 + (.75 - c.y) * .62)) { return; } }
  var b: Bit; b.at = rel; b.vel = m.v * f32(m.since < 0); b.kind = t.kind; b.seed = h; b.half = s.half; b.curl = s.curl; b.alpha = (1 - smoothstep(.06, .25, m.since)) * select(1.0, F.wet, t.kind == DROP);
  // it lies as the ground lets it, on a rough road never quite flat; before that it has turned about one axis
  let lean = rnd(h, 50u) * 6.2832; let up = normalize(m.up + vec3f(cos(lean), sin(lean), 0) * tilt(h)); let a = rnd(h, 52u) * 6.2832; let u = basis(up); let x = u[0] * cos(a) + u[1] * sin(a);
  let axis = normalize(vec3f(sway(h, 53u), sway(h, 54u), .5 * sway(h, 55u)) + cross(vec3f(0, 0, 1), s.v) * .06 + 1e-4); b.x = turned(x, axis, -m.left); b.z = turned(up, axis, -m.left);
  // soft light of the wood; on the ground it follows the shade that is baked into the road. Close to the lamps of the car it is limited, or the bits would be blinding
  let c = soft_fetch(m.sd, max(m.height, .03)); let near = 1 - smoothstep(.1, .5, m.height); let level = lum(c.e) * (1 + c.g.z + c.g.w * .6667); let here = clamp(lum(ground_light(m.sd, 0)) / max(level, 1e-5), .35, 1.5) * beside_sky(rel);
  b.light = c.e * mix(1, here, near) * (1 + vec3f(c.tint.x, 0, c.tint.y) * .6); let lamps = beside_lamps(rel, vec3f(0, 0, 1), 1); b.light += lamps * min(1, .3 / max(lamps.r, 1e-4)); b.g = c.g; b.sun = sun_visible_vertex(rel); let mat = stuff(t, h, s.half.x); b.color = mat.rgb; b.rough = mat.a; b.ground = pack2x16snorm(m.up.xy); made[i] = b;
  if (t.kind == DROP && (m.since >= 0 || F.wet < .05)) { return; }
  // it is drawn with the world from the moment it lies, and over the picture until the anti-aliasing has got used to it
  if (m.since >= 0) { put(0u, i); if (is_piece(t.kind) && s.half.x > .005 && dot(rel, rel) < 625) { put(3u, i); } } if (m.since < .25 && worth(rel, b.vel, s.half)) { put(1u, i); }
}

// ---------------------------------------------------------------- how they look
@group(2) @binding(0) var<uniform> Y: BitsFrame;
@group(2) @binding(1) var<storage, read> bits: array<Bit>;
@group(2) @binding(2) var<storage, read> order: array<u32>;
@group(2) @binding(3) var worldDepth: texture_depth_2d;
@group(2) @binding(4) var frontDepth: texture_depth_2d;
@group(2) @binding(5) var mistLight: texture_2d<f32>;                      // clouds of this picture as in fx/draw.wgsl
@group(2) @binding(6) var mistWhere: texture_2d<f32>;

struct BitOut {
  @builtin(position) pos: vec4f,
  @location(0) rel: vec3f, @location(1) n: vec3f,
  @location(2) at: vec3f,                             // plates: place on it, metres; blocks: z = 0 at the outline, 1 in the middle
  @location(3) @interpolate(flat) id: u32,
  @location(4) @interpolate(flat) cover: f32,         // share of what is drawn that the bit really covers
  @location(5) @interpolate(flat) fog: vec4f, @location(6) @interpolate(flat) dist: f32,
}
struct Corner { o: vec3f, n: vec3f, at: vec3f }
/** A bit of the last picture, seen from the camera of this view. */
fn earlier(b: Bit) -> vec3f { return b.at + Y.last + (Y.cam - V.cam); }
/** How a piece is bent: height of the middle of the sheet = high + q.x x² + q.y y² + q.z x y; lo, hi = the lowest and the highest place. */
struct Bend { q: vec3f, high: f32, lo: f32, hi: f32 }
fn bend(b: Bit) -> Bend {
  // a shell is bent in both directions and a little twisted, bark is a part of a trunk
  let r = rnd(b.seed, 61u); let k = abs(b.curl) * .25 / b.half.x; var q = vec3f(k, k * 1.3 * r, 0); if (b.kind == BARK) { q = vec3f(k * .2, k * 2.5, 0); } q.z = (rnd(b.seed, 62u) * 2 - 1) * 1.5 * sqrt(q.x * q.y); let H = b.half.xy; let top = q.x * H.x * H.x + q.y * H.y * H.y;
  if (b.curl < 0) { return Bend(-q, .7 * top, -.3 * top - b.half.z, .7 * top + b.half.z); } return Bend(q, 0, -b.half.z, top + b.half.z);
}
/** Corners of the outline of a block, one after the other: which axes are turned round. */
fn ring(k: u32) -> vec3f { return select(vec3f(1), vec3f(-1), (vec3u(0x23u, 0x0eu, 0x38u) >> vec3u(k)) % vec3u(2) == vec3u(1)); }
/** One of 18 corners, seen from the middle of the bit. Plates: three pieces of an arc. Blocks, and the boxes around the pieces: the three sides that look at the camera, as a fan around the nearest corner. */
fn corner(b: Bit, i: u32) -> Corner {
  var c: Corner; let y = cross(b.z, b.x);
  if (is_plate(b.kind)) {
    let q = vec2f(f32((0x32u >> (i % 6u)) & 1u), f32((0x2cu >> (i % 6u)) & 1u)); let u = (f32(i / 6u) + q.x) / 1.5 - 1; let w = q.y * 2 - 1; let k = max(abs(b.curl) * .5, .02); let R = b.half.x / k; let f = u * k; let bridge = b.curl < 0;
    c.o = b.x * (R * sin(f)) + y * (w * b.half.y) + b.z * (R * select(1 - cos(f), cos(f) - cos(k), bridge)); c.n = b.z * cos(f) - b.x * (sin(f) * select(1.0, -1.0, bridge)); c.at = vec3f(u * b.half.x, w * b.half.y, 0); return c;
  }
  var H = b.half; var middle = 0.0; let piece = is_piece(b.kind); if (piece) { let w = bend(b); H.z = (w.hi - w.lo) * .5; middle = (w.hi + w.lo) * .5; }
  let s = select(vec3f(-1), vec3f(1), vec3f(dot(b.at, b.x), dot(b.at, y), dot(b.at, b.z) + middle) < vec3f(0)); var e = s; let k = i / 3u;
  switch (i % 3u) { case 0u: { c.at.z = 1; } case 1u: { e *= ring(k); } default: { e *= ring((k + 1u) % 6u); } } c.n = b.z; if (piece || is_lump(b.kind)) { c.o = b.x * (e.x * H.x) + y * (e.y * H.y) + b.z * (e.z * H.z + middle); return c; }
  // no two blocks alike: every corner is pushed in by its own share; splinters run out to a point
  let n = u32(e.x > 0) + 2u * u32(e.y > 0) + 4u * u32(e.z > 0); var p = e * (1 - vec3f(rnd(b.seed, 60u + n), rnd(b.seed, 70u + n), rnd(b.seed, 80u + n)) * vec3f(.55, .55, .3)); if (b.kind == SPLINTER) { let thin = select(.12, .75, e.x > 0); p = vec3f(e.x * (1 - .3 * rnd(b.seed, 60u + n)), e.y * thin, e.z * thin); }
  p *= H; c.o = b.x * p.x + y * p.y + b.z * p.z; return c;
}

/** Half sizes on the picture, and by how much they have to grow: nothing gets smaller than a pixel, or it would flicker; then it covers only a part of what is drawn. */
struct Extent { k: vec2f, size: vec2f, cover: f32 }
fn at_least(b: Bit, least: f32) -> Extent {
  let y = cross(b.z, b.x); var H = b.half; if (!is_plate(b.kind) && !is_piece(b.kind)) { H.z = b.half.z; } else { H.z = max(H.z, b.half.x * abs(b.curl) * .125); } let e = vec2f(abs(dot(b.x, V.right)) * H.x + abs(dot(y, V.right)) * H.y + abs(dot(b.z, V.right)) * H.z, abs(dot(b.x, V.up)) * H.x + abs(dot(y, V.up)) * H.y + abs(dot(b.z, V.up)) * H.z) * .85;
  let k = max(vec2f(1), least / max(e, vec2f(1e-6))); return Extent(k, e * k, 1 / (k.x * k.y));
}
fn stretch(o: vec3f, k: vec2f) -> vec3f { return o + V.right * (dot(o, V.right) * (k.x - 1)) + V.up * (dot(o, V.up) * (k.y - 1)); }

// ---------------------------------------------------------------- broken pieces
/** Where a ray meets a piece: side 1 = upper side, -1 = lower side, 0 = the broken edge, 2 = nowhere. All in the axes of the piece. */
struct Met { t: f32, side: f32, n: vec3f }
const MISS = Met(1e9, 2, vec3f(0, 0, 1));
/** The outline: seven cuts around the middle (normal, distance), and where on its jagged line each of them begins. */
var<private> cuts: array<vec4f, 7>;
fn cut_out(b: Bit) { for (var k = 0u; k < 7u; k++) { let a = (f32(k) + .4 * rnd(b.seed, 90u + k)) * .8975979; let n = vec2f(cos(a), sin(a)) / b.half.xy; let l = length(n); cuts[k] = vec4f(n / l, (.36 + .44 * rnd(b.seed, 100u + k)) / l, 40 * rnd(b.seed, 110u + k)); } }
/** Nothing breaks along a straight line: how far the edge draws back at s metres along the cut. */
fn jag(s: f32, start: f32, size: f32) -> f32 { let x = s / size; return size * (.17 * abs(fract(x * .8 + start) - .5) + .08 * abs(fract(x * 2.9 + start * 3.1) - .5)); }
/** How far a place lies inside of the outline. */
fn inside(p: vec2f, size: f32) -> f32 { var d = 1e9; for (var k = 0; k < 7; k++) { let c = cuts[k]; d = min(d, c.z - jag(dot(p, vec2f(-c.y, c.x)), c.w, size) - dot(p, c.xy)); } return d; }
fn jags(b: Bit) -> f32 { return b.half.y + .2 * b.half.x; }
/** A t² + B t + C = 0, the smaller one first. */
fn roots(A: f32, B: f32, C: f32) -> vec2f { let D = B * B - 4 * A * C; if (D < 0) { return vec2f(1e9); } let q = -.5 * (B + select(-1.0, 1.0, B >= 0) * sqrt(D)); let u = q / A; let v = C / select(q, 1e-9, q == 0); return vec2f(min(u, v), max(u, v)); }
fn meet(o: vec3f, d: vec3f, w: Bend, thick: f32, size: f32) -> Met {
  // height over the middle of the sheet along the ray; the ray is inside of the sheet where this is between -thick and thick, once or twice
  let A0 = -dot(w.q, vec3f(d.xy * d.xy, d.x * d.y)); let A = select(A0, 1e-5, abs(A0) < 1e-5); let B = d.z - dot(w.q, vec3f(2 * o.xy * d.xy, o.x * d.y + o.y * d.x)); let C = o.z - w.high - dot(w.q, vec3f(o.xy * o.xy, o.x * o.y));
  let up = roots(A, B, C - thick); let down = roots(A, B, C + thick); let outer = select(down, up, A > 0); var inner = select(up, down, A > 0); if (outer.x > 1e8) { return MISS; } if (inner.x > 1e8) { inner = outer.yy; }
  for (var k = 0; k < 2; k++) {
    let a = max(select(inner.y, outer.x, k == 0), 0.0); let e = select(outer.y, inner.x, k == 0); if (e <= a) { continue; } var enter = a; var leave = e; var edge = vec2f(0);
    for (var j = 0; j < 7; j++) { let c = cuts[j]; let s0 = dot(d.xy, c.xy); let s = select(s0, 1e-6, abs(s0) < 1e-6); let g = c.z - dot(o.xy, c.xy); let p = o.xy + d.xy * clamp(g / s, a, e); let t = (g - jag(dot(p, vec2f(-c.y, c.x)), c.w, size)) / s; if (s > 0) { leave = min(leave, t); } else if (t > enter) { enter = t; edge = c.xy; } }
    if (enter < leave) { let p = o.xy + d.xy * enter; if (any(edge != vec2f(0))) { return Met(enter, 0, vec3f(edge, 0)); } let side = select(-1.0, 1.0, (A * enter + B) * enter + C > 0); return Met(enter, side, normalize(vec3f(-2 * w.q.xy * p - w.q.z * p.yx, 1)) * side); }
  }
  return MISS;
}
/** A lump: the space between ten planes that stand around it at all angles. */
fn meet_lump(o: vec3f, d: vec3f, b: Bit) -> Met {
  var enter = 0.0; var leave = 1e9; var n = vec3f(0, 0, 1); for (var k = 0u; k < 10u; k++) {
    let z = 1 - (2 * f32(k) + 1) * .1; let a = f32(k) * 2.39996 + 1.2 * rnd(b.seed, 90u + k); let c = vec3f(vec2f(cos(a), sin(a)) * sqrt(1 - z * z), z) / b.half; let s0 = dot(d, c); let s = select(s0, 1e-4, abs(s0) < 1e-4); let t = (.55 + .30 * rnd(b.seed, 100u + k) - dot(o, c)) / s;
    if (s > 0) { leave = min(leave, t); } else if (t > enter) { enter = t; n = c; }
  }
  if (enter >= leave || enter == 0) { return MISS; } return Met(enter, 1, normalize(n));
}
/** Smooth chance on a sheet, 0 .. 1. */
fn patch2(p: vec2f, seed: u32) -> f32 { let i = vec2i(floor(p)); let f = fract(p); let w = f * f * (3 - 2 * f); let h = vec4u(u32(i.x) * 73856093u, u32(i.x + 1) * 73856093u, u32(i.y) * 19349663u, u32(i.y + 1) * 19349663u) + seed; return mix(mix(hash1(h.x ^ h.z), hash1(h.y ^ h.z), w.x), mix(hash1(h.x ^ h.w), hash1(h.y ^ h.w), w.x), w.y); }
/** The way of a ray into the axes of a piece, and back. */
fn into(b: Bit, y: vec3f, v: vec3f) -> vec3f { return vec3f(dot(v, b.x), dot(v, y), dot(v, b.z)); }
/** Light that the piece sends to the camera from the place p (its own axes) of one of its sides. */
fn piece_light(b: Bit, y: vec3f, m: Met, p: vec2f, rel: vec3f) -> vec3f {
  let bark = b.kind == BARK; let painted = lum(b.color) > .021 && !bark; let outer = m.side * b.curl < 0; let own = rnd(b.seed, 63u); var c = b.color; var rough = b.rough; var coat = .7; var n = m.n; let dirt = patch2(p * 260.0, b.seed) * .5 + patch2(p * 700.0, b.seed + 9u) * .5;
  if (m.side == 0) {
    // the fracture is rough and paler than the skin; under the paint it is the plastic of the shell
    c = select(mix(vec3f(.055), vec3f(.13, .13, .127), own) * (.5 + dirt), vec3f(.105, .066, .042) * (.5 + dirt), bark); rough = .8; coat = .15; n = normalize(n + vec3f(0, 0, 1.2 * (dirt - .5)));
  } else if (bark) { if (outer) { c *= .45 + 1.1 * smoothstep(.25, .6, patch2(p * vec2f(110, 420), b.seed)); } else { c = vec3f(.095, .056, .034) * (.6 + .7 * patch2(p * vec2f(60, 900), b.seed)); } rough = .75; coat = .3; }
  else if (outer) { if (painted) { c = mix(c, DIRT, .10 + .70 * smoothstep(.62, .76, dirt)); let bare = smoothstep(.0, .0008, .0042 * patch2(p * 330.0, b.seed + 7u) * patch2(p * 90.0, b.seed + 8u) * 2 - inside(p, jags(b)) + .0002); c = mix(c, vec3f(.035), bare); rough = mix(.3, .6, bare); coat = select(1.0, .5, bare > .5); } else { c *= .8 + .5 * dirt; coat = .35; } n = normalize(n + vec3f(patch2(p * 60.0, b.seed + 3u) - .5, patch2(p * 60.0, b.seed + 5u) - .5, 0) * .3); }
  else {
    // the back of a bumper has ribs
    let a = own * 6.2832; let way = vec2f(cos(a), sin(a)); let s = (fract(dot(p, way) * 52 + own * 9) - .5) * 19; let rib = 1 - smoothstep(1.0, 1.5, abs(s)); c = mix(BLACK, vec3f(.05), own * own) * (.70 + .6 * dirt + .5 * rib); n = normalize(n + vec3f(way * (sign(s) * .9 * smoothstep(.7, 1.0, abs(s)) * rib), 0)); rough = .5; coat = .25;
  }
  return shine(b, b.x * n.x + y * n.y + b.z * n.z, rel, c, rough, coat);
}

fn lump_light(b: Bit, y: vec3f, m: Met, rel: vec3f) -> vec3f { return shine(b, b.x * m.n.x + y * m.n.y + b.z * m.n.z, rel, b.color, b.rough, .5); }

// ---------------------------------------------------------------- light
/** Light from a dull or painted surface with a film of water. coat = how closed and how smooth this film is; 1 = on fresh paint. */
fn shine(b: Bit, n: vec3f, rel: vec3f, c: vec3f, rough: f32, coat: f32) -> vec3f {
  let v = normalize(-rel); let NoV = max(dot(n, v), .03); let e = F.sunColor * (F.sun * b.sun); let l = F.sunDir; let NoL = dot(n, l); let h = normalize(l + v); let NoH = sat(dot(n, h)); let VoH = sat(dot(v, h)); let r = reflect(-v, n);
  let eb = env_brdf(rough, NoV); var o = c * soft_eval(b.light, b.g, n) + soft_eval(b.light, b.g, normalize(mix(r, n, rough * rough))) * (.034 * eb.x + eb.y);
  let f = fresnel1(select(.02, .035, coat == 1), NoV) * coat; o = o * (1 - f) + min(cube_at(rel, r, select(2.6, 1.4, coat == 1)), 4 * b.light) * f;
  if (F.sun > 0 && NoL > 0) { o += e * NoL * (c / PI + fresnel1(.034, VoH) * ggx(NoH, NoL, NoV, max(rough, .3)) + coat * .85 * fresnel1(.02, VoH) * min(ggx(NoH, NoL, NoV, .2), 30)); }
  return o;
}
/** Light that any other bit sends to the camera. n = normal of this side, back = lower side of a plate, rim = how much of the broken edge of glass is seen here. */
fn bit_light(b: Bit, n: vec3f, rel: vec3f, back: bool, rim: f32) -> vec3f {
  if (is_glass(b.kind)) {
    // one sees through it (hides); its broken edge is pale and catches the light from all sides, now and then its face mirrors the sky
    let v = normalize(-rel); let NoV = max(dot(n, v), .03); let e = F.sunColor * (F.sun * b.sun); let l = F.sunDir; let NoL = dot(n, l); let NoH = sat(dot(n, normalize(l + v))); let r = reflect(-v, n);
    let f = fresnel1(.042, NoV); let k = rnd(b.seed, 110u); let m = rnd(b.seed, 120u); var c = soft_eval(b.light, b.g, normalize(vec3f(n.xy * .6, .8))) * b.color * mix(.10 + .25 * k * k, .5 + 1.4 * k * k * k, rim) * (1 - f) + cube_at(rel, normalize(r + vec3f(0, 0, .05)), 1.4) * f;
    if (F.sun > 0 && b.sun > 0) { c += e * (min(f * ggx(NoH, max(NoL, .02), NoV, .13) * max(NoL, 0), 1.6) + (.5 * smoothstep(.985, 1.0, dot(normalize(n * (m * 1.4) - l), -v)) + .03 * m) * b.color); } return c;
  }
  if (b.kind == DROP) { return soft_eval(b.light, b.g, vec3f(0, 0, 1)) * (.25 + .7 * rnd(b.seed, 64u) * rnd(b.seed, 65u)); }
  let bare = b.kind == PAINT && back; var o = shine(b, n, rel, select(b.color, vec3f(.17, .165, .155), bare), select(b.rough, .6, bare), .7);
  if (b.kind == LEAF && F.sun > 0) { let through = -dot(n, F.sunDir); if (through > 0) { o += F.sunColor * (F.sun * b.sun * through * .25) * b.color * vec3f(1.4, 1.3, .7); } } return o;
}
/** How much of what is behind it a bit hides. */
fn hides(kind: u32, rim: f32) -> f32 { return select(select(1.0, mix(.22, .92, rim), is_glass(kind)), .6, kind == DROP); }
/** The broken edge of a piece of glass: a millimetre or two, never less than a pixel, but from far away paler, or all pieces would be equal white dots. d = distance to its outline, w = by how much that changes from pixel to pixel. */
fn rim_at(d: f32, w: f32) -> f32 { return sat(.5 + (d + max(.0014, .9 * w)) / w) * mix(min(.0014 / (.9 * w), 1.0), 1.0, .45); }
/** Distance to the edge of an irregular plate, metres, > 0 outside. */
fn outline(p: vec2f, b: Bit) -> f32 {
  let H = b.half.xy; let q = p / H; let small = min(H.x, H.y); if (b.kind == LEAF) { return (length(vec2f(q.x, q.y / max(1 - .45 * q.x * q.x - .25 * q.x, .05))) - 1) * small; }
  var d = max(abs(q.x), abs(q.y)) - 1; for (var k = 0u; k < 5u; k++) { let a = (f32(k) + .9 * rnd(b.seed, 90u + k)) * 1.25664; d = max(d, dot(q, vec2f(cos(a), sin(a))) - .38 - .55 * rnd(b.seed, 96u + k)); } return d * small;
}
/** The bit at this pixel; the derivatives of the place give the normal of the flat sides. */
fn bit_seen(i: BitOut, b: Bit, dx: vec3f, dy: vec3f, rim: f32) -> vec3f {
  let plate = is_plate(b.kind); var n = normalize(i.n); if (!plate) { n = normalize(cross(dx, dy) + vec3f(0, 0, 1e-12)); } let back = dot(n, i.rel) > 0; if (back) { n = -n; } return bit_light(b, n, i.rel, back && plate, rim);
}

// ---------------------------------------------------------------- what lies on the ground, drawn like the road
@vertex fn lying_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) at: u32) -> BitOut {
  var o: BitOut; let id = order[at]; var b = bits[id]; b.at = earlier(b); let c = corner(b, i); let f = at_least(b, max(dot(V.forward, b.at), V.near) * V.tanX * V.size.z * 1.05); o.id = id; o.cover = f.cover; o.rel = b.at + c.o; o.n = c.n; o.at = c.at;
  o.pos = V.viewProj * vec4f(b.at + stretch(c.o, f.k), 1); o.pos.z *= 1.0015 + .005 / o.pos.w;   // a little nearer: the road that is drawn is coarser than the ground that carries the wheels
  if (f.cover < .03) { o.pos = vec4f(0, 0, -1, 1); } return o;
}
/** Noise whose values are spread evenly in every 3 x 3 pixels, the size of the window that the anti-aliasing looks at. */
fn bit_noise(pix: vec2f) -> f32 { let p = floor(pix) + 5.588238 * f32(F.frame & 63u); return fract(52.9829189 * fract(dot(p, vec2f(.06711056, .00583715)))); }
@fragment fn lying_fs(i: BitOut) -> @location(0) vec4f {
  var b = bits[i.id]; let dx = dpdx(i.rel); let dy = dpdy(i.rel); let d = outline(i.at.xy, b); let rim = rim_at(d, max(fwidth(d), 1e-6)); let h = hides(b.kind, rim); if (i.cover * h < bit_noise(i.pos.xy)) { discard; }
  if (is_piece(b.kind)) { b.at = earlier(b); cut_out(b); let y = cross(b.z, b.x); let o = into(b, y, i.rel - b.at); let d = into(b, y, normalize(i.rel)); let m = meet(o, d, bend(b), b.half.z, jags(b)); if (m.side > 1) { discard; } return vec4f(piece_light(b, y, m, o.xy + d.xy * m.t, i.rel), 1); }
  if (is_lump(b.kind)) { b.at = earlier(b); let y = cross(b.z, b.x); let m = meet_lump(into(b, y, i.rel - b.at), into(b, y, normalize(i.rel)), b); if (m.side > 1) { discard; } return vec4f(lump_light(b, y, m, i.rel), 1); }
  if (is_plate(b.kind) && d > 0) { discard; } return vec4f(bit_seen(i, b, dx, dy, rim) / h, 1);
}

struct ShadeOut { @builtin(position) pos: vec4f, @location(0) rel: vec3f, @location(1) @interpolate(flat) id: u32 }
fn way_up(b: Bit) -> vec3f { let e = unpack2x16snorm(b.ground); return vec3f(e, sqrt(max(1 - dot(e, e), .01))); }
/** The shadow of a piece that lies: a patch of ground as large as the piece and as far as the sun can carry its shadow. */
@vertex fn shade_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) at: u32) -> ShadeOut {
  var o: ShadeOut; let id = order[at]; let b = bits[id]; let mid = earlier(b); let w = bend(b); let up = way_up(b); let e = normalize(b.x - up * dot(b.x, up)); let g = cross(up, e); let q = vec2f(f32((0x32u >> i) & 1u), f32((0x2cu >> i) & 1u)) * 2 - 1; let low = rests(b.half, b.seed); let high = w.hi + low; let l = dot(F.sunDir, up);
  var far = vec3f(0); if (F.sun * b.sun > .02 && l > 0) { far = (up * l - F.sunDir) * (high / max(l, .1)); } let c = q * (b.half.xy + .006 + high) + max(vec2f(dot(far, e), dot(far, g)) * q, vec2f(0)) * q; o.id = id; o.rel = mid - up * low + e * c.x + g * c.y; o.pos = V.viewProj * vec4f(o.rel, 1); o.pos.z *= 1.0012 + .0035 / o.pos.w; if (i > 5u) { o.pos = vec4f(0, 0, -1, 1); } return o;
}
/** How much light is left on the road, for the blending. */
@fragment fn shade_fs(i: ShadeOut) -> @location(0) vec4f {
  var b = bits[i.id]; b.at = earlier(b); cut_out(b); let y = cross(b.z, b.x); let w = bend(b); let o = into(b, y, i.rel - b.at); let up = way_up(b);
  // the sky: hidden by as much as the edge stands over this place
  let d = -inside(o.xy, jags(b)); let H = max(w.high + dot(w.q, vec3f(o.xy * o.xy, o.x * o.y)) - o.z, 0) * .7 + b.half.z * 1.5; let closed = .5 - .5 * d / sqrt(d * d + H * H);
  let soft = lum(soft_eval(b.light, b.g, up)); let direct = lum(F.sunColor) * F.sun * b.sun * max(dot(F.sunDir, up), 0) / PI; var seen = 1.0; if (direct > .02 * soft) { seen = f32(meet(o, into(b, y, F.sunDir), w, b.half.z, jags(b)).side > 1); } return vec4f(0, 0, 0, (soft * (1 - .9 * closed) + direct * seen) / (soft + direct));
}

/** How much of a bit is to be seen through the clouds in front of it. p = place in the picture (clip space), z = its distance. */
fn through(p: vec2f, z: f32) -> f32 {
  let uv = p * vec2f(.5, -.5) + .5; let m = textureSampleLevel(mistLight, linearClamp, uv, 0); if (m.a < .001) { return 1; } let w = textureSampleLevel(mistWhere, linearClamp, uv, 0).xy / m.a; return exp(-m.a / (1 + exp(-1.7 * (log2(z) - Y.far - w.x) / sqrt(max(w.y - w.x * w.x, 4e-4)))));
}
// ---------------------------------------------------------------- what flies: drawn out along its way during the exposure, and that much thinner
@vertex fn flying_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) at: u32) -> BitOut {
  var o: BitOut; let id = order[at]; let b = bits[id]; let c = corner(b, i); let now = V.viewProjStill * vec4f(b.at, 1); let was = Y.prevVP * vec4f(b.at - b.vel * Y.back + Y.camStep, 1); o.pos = vec4f(0, 0, -1, 1); if (now.w < .12 || was.w < .06) { return o; }
  let px = V.tanX * 2 * Y.size.z * now.w; let f = at_least(b, px * .5); let to = vec2f(.5, -.5) * Y.size.xy; let p = now.xy / now.w; let way = (p - was.xy / was.w) * to * Y.gain; let l = length(way); let e = select(vec2f(1, 0), way / max(l, 1e-4), l > .01);
  // a rim of half a pixel for the soft edge, then the stretch along the way
  let s = stretch(c.o, f.k); let ext = f.size / px; var q = vec2f(dot(s, V.right), -dot(s, V.up)) / px * (1 + .6 / ext); let reach = abs(e.x) * ext.x + abs(e.y) * ext.y; q += e * (dot(q, e) * l / (2 * reach)); q += p * to - way * .5;
  o.pos = vec4f(q / to, .5, 1); o.rel = b.at + c.o; o.n = c.n; o.at = c.at; o.id = id; o.dist = now.w; o.cover = f.cover * b.alpha * reach / (reach + l * .5) * through(p, now.w);
  // most crumbs are so small and fast that their streak covers next to nothing, but every pixel of it would be lit
  if (o.cover < .012) { o.pos = vec4f(0, 0, -1, 1); return o; } let g = fog_between(V.cam, V.cam + b.at); o.fog = vec4f(g.sky + g.sun, g.amount); return o;
}
/** Distance along the view of what stands in the picture here: the world, or the bonnet in front of it. */
fn stands_at(pix: vec2f) -> f32 {
  let uv = pix * Y.size.zw; var z = Y.inner.z / max(textureLoad(worldDepth, vec2i(clamp((uv + V.jitter.xy) * Y.inner.xy, vec2f(0), Y.inner.xy - 1)), 0), 1e-8); let n = textureDimensions(frontDepth); if (n.x > 1u) { z = min(z, Y.inner.w / max(textureLoad(frontDepth, vec2i(uv * vec2f(n)), 0), 1e-8)); } return z;
}
@fragment fn flying_fs(i: BitOut) -> @location(0) vec4f {
  let b = bits[i.id]; let dx = dpdx(i.rel); let dy = dpdy(i.rel); let d = outline(i.at.xy, b); let w = max(fwidth(d), 1e-6); let m = max(fwidth(i.at.z), 1e-4); let stands = stands_at(i.pos.xy);
  let lump = is_lump(b.kind); if (lump || is_piece(b.kind)) {
    // four rays per pixel, fewer where the blur of its movement hides the edges anyway; neighbours that meet the same side share its light
    let rays = select(select(4, 2, i.cover < .6), 1, i.cover < .3);
    if (!lump) { cut_out(b); } let y = cross(b.z, b.x); let w = bend(b); var c = vec3f(0); var n = 0.0; var last = 2.0; var light = vec3f(0);
    for (var k = 0; k < rays; k++) {
      let e = vec2f(.375 - .25 * f32(k), select(-.125, .125, k == 0 || k == 3) * select(1.0, 3.0, k == 1 || k == 2)) * f32(rays > 1); let rel = i.rel + dx * e.x + dy * e.y; let o = into(b, y, rel - b.at); let ray = into(b, y, normalize(rel)); var q: Met; if (lump) { q = meet_lump(o, ray, b); } else { q = meet(o, ray, w, b.half.z, jags(b)); }
      if (q.side > 1 || stands < dot(V.forward, rel) - .02) { continue; } let which = q.side + dot(q.n, vec3f(4, 8, 16)) * f32(lump); if (which != last) { last = which; if (lump) { light = lump_light(b, y, q, rel); } else { light = piece_light(b, y, q, o.xy + ray.xy * q.t, rel); } } c += light; n += 1;
    }
    let a = n / f32(rays) * i.cover; if (a < .004) { discard; } return vec4f(mix(c / n, i.fog.rgb, i.fog.a) * a, a);
  }
  var a = select(sat(i.at.z / m), sat(.5 - d / w), is_plate(b.kind)) * i.cover; if (stands < i.dist * .996 - .03) { a = 0; } if (a < .004) { discard; } let rim = rim_at(d, w); let h = hides(b.kind, rim); return vec4f(mix(bit_seen(i, b, dx, dy, rim), i.fog.rgb * h, i.fog.a) * a, a * h);
}

// ---------------------------------------------------------------- sparks
/** at = along and across the streak, size = half its length and how wide it is, pixels; its head is white hot, its tail glows out. */
struct SparkOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) size: vec2f, @location(2) @interpolate(flat) head: vec3f, @location(3) @interpolate(flat) tail: vec3f, @location(4) dist: f32 }
/** A streak from a (now) to b (pixels, z = distance), px = pixels per metre. least = width of a hair line: hardly any spark is really as wide as a pixel. */
fn streak(a: vec3f, b: vec3f, i: u32, s: Bit, px: f32, least: f32, clear: f32) -> SparkOut {
  let q = vec2f(f32((0x32u >> i) & 1u), f32((0x2cu >> i) & 1u)) * 2 - 1; let way = b.xy - a.xy; let l = length(way); let e = select(vec2f(1, 0), way / max(l, 1e-4), l > .01); let r = s.half.x * px; let w = max(r * .8, least); let at = vec2f(q.x * (l * .5 + w * 3), q.y * w * 3); let p = (a.xy + b.xy) * .5 + e * at.x + vec2f(-e.y, e.x) * at.y;
  let power = s.alpha * min(sqrt(r / w) * 1.6, 1.0) * clear / (1 + l * least / 20); var o: SparkOut; o.pos = vec4f(p, 0, 1); o.at = at; o.size = vec2f(l * .5, w); o.head = s.color * power; o.tail = s.light * power; o.dist = mix(a.z, b.z, q.x * .5 + .5); return o;
}
fn glow(i: SparkOut) -> vec3f { let d = vec2f(max(abs(i.at.x) - i.size.x, 0), i.at.y) / i.size.y; let u = sat(.5 + .5 * i.at.x / max(i.size.x, .3)); return mix(i.head, i.tail, sat(u * 2.2)) * (exp(-.5 * dot(d, d)) * (1 - u) * (1 - .55 * u)); }
@vertex fn spark_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) at: u32) -> SparkOut {
  let b = bits[order[at]]; let head = V.viewProjStill * vec4f(b.at, 1); let tail = V.viewProjStill * vec4f(b.at + b.vel, 1); let old = Y.prevVP * vec4f(b.at + Y.camStep, 1); let to = vec2f(.5, -.5) * Y.size.xy; var o: SparkOut; o.pos = vec4f(0, 0, -1, 1); if (min(head.w, min(tail.w, old.w)) < .1) { return o; }
  let h = head.xy / head.w; let q = tail.xy / tail.w + (old.xy / old.w - h) * Y.gain; o = streak(vec3f(h * to, head.w), vec3f(q * to, tail.w), i, b, Y.size.x / (2 * V.tanX * head.w), Y.size.y / 2400, (1 - fog_between(V.cam, V.cam + b.at).amount) * through(h, head.w)); o.pos = vec4f(o.pos.xy / to, .5, 1); return o;
}
@fragment fn spark_fs(i: SparkOut) -> @location(0) vec4f { let c = glow(i) * smoothstep(-.06, .0, stands_at(i.pos.xy) - i.dist); if (c.r < .01) { discard; } return vec4f(c, 0); }
/** The same in the mirror of the wet road, with a place in its depth, or the road would look for them at the distance of the wood behind them. */
@vertex fn spark_mirror_vs(@builtin(vertex_index) i: u32, @builtin(instance_index) at: u32) -> SparkOut {
  let b = bits[order[at]]; let rel = earlier(b); let head = V.viewProj * vec4f(rel, 1); let tail = V.viewProj * vec4f(rel + b.vel, 1); let to = vec2f(.5, -.5) * V.size.xy; var o: SparkOut; o.pos = vec4f(0, 0, -1, 1); if (min(head.w, tail.w) < .1) { return o; }
  o = streak(vec3f(head.xy / head.w * to, head.w), vec3f(tail.xy / tail.w * to, tail.w), i, b, V.size.x / (2 * V.tanX * head.w), .45, 1); o.pos = vec4f(o.pos.xy / to, head.z / head.w, 1); return o;
}
@fragment fn spark_mirror_fs(i: SparkOut) -> @location(0) vec4f { let c = glow(i); if (c.r < .08) { discard; } return vec4f(c, 0); }
`,P=6144,F=1024,I=32,L=2,R=70,z=1,B=10,V=128,H=160,U=18,W=0xffffffff,G=class{R;name=`bits`;total=0;throws=null;life=-1;sent=0;last=0;back=0;flying=!1;glowing=!1;moved=!1;set=0;old=!1;glowed=!1;eye=new Float64Array(3);f=new Float32Array(H/4);u=new Uint32Array(this.f.buffer);listF=new Float32Array(F*4);listU=new Uint32Array(this.listF.buffer);one=new Float32Array(h);slots=new Int16Array(I).fill(-1);used=new Uint32Array(I);turn=0;uniform;thrown;shown;land;made;lists;args;moveGroup;layout;none;air;lie;shaded;mirrored;flown;glow;bound=[];clearPipe;movePipe;shadePipe;liePipe;flyPipe;glowPipe;mirrorPipe;held=!1;constructor(e){this.R=e}async load(o){let u=this.R,d=u.gpu.device,f=GPUBufferUsage,{tex:p,uni:m,sto:_,rw:v}=i,y=(e,t,n)=>d.createBuffer({label:e,size:t,usage:n}),b=(e,t)=>({binding:e,resource:{buffer:t}});this.uniform=y(`bits`,H,f.UNIFORM|f.COPY_DST),this.thrown=y(`bits, throws`,g*32*4,f.STORAGE|f.COPY_DST),this.shown=y(`bits, throws of the picture`,F*16,f.STORAGE|f.COPY_DST),this.land=y(`bits, ground`,I*h*4,f.STORAGE|f.COPY_DST);let x=e=>[0,1].map(e);this.made=x(()=>y(`bits, places`,P*V,f.STORAGE)),this.lists=x(()=>y(`bits, lists`,P*16,f.STORAGE)),this.args=x(()=>n(d,new Uint32Array([U,0,0,0,U,0,0,0,6,0,0,0,6,0,0,0]),f.STORAGE|f.INDIRECT,`bits, draws`)),this.none=e(d,{w:1,h:1,format:c,label:`bits, no depth`}),this.air=e(d,{w:1,h:1,format:r,label:`bits, no mist`});let S=a(u.gpu,`bits move`,[m(0,!1,4),_(1,4),_(2,4),_(3,4),v(4),v(5),v(6)]);this.moveGroup=x(e=>d.createBindGroup({label:`bits move`,layout:S,entries:[this.uniform,this.thrown,this.shown,this.land,this.made[e],this.lists[e],this.args[e]].map((e,t)=>b(t,e))})),this.layout=a(u.gpu,`bits draw`,[m(0,!1,3),_(1,3),_(2,1),p(3,`depth`,`2d`,2),p(4,`depth`,`2d`,2),p(5,`float`,`2d`,1),p(6,`float`,`2d`,1)]),this.lie=this.groups(0,this.none,this.none),this.shaded=this.groups(3,this.none,this.none),this.mirrored=this.groups(2,this.none,this.none);let C=t(d,`${s}
const LAND_U = 40u; const LAND_V = 22u;
${N}`,`bits`),w=d.createPipelineLayout({bindGroupLayouts:[u.frameLayout,u.aroundLayout,this.layout]}),T=(e,t,n,i)=>d.createRenderPipelineAsync({label:`bits ${e}`,layout:w,vertex:{module:C,entryPoint:`${e}_vs`},fragment:{module:C,entryPoint:`${e}_fs`,targets:[{format:r,writeMask:n,...t?{blend:t}:{}}]},...i?{depthStencil:i}:{}}),E={srcFactor:`one`,dstFactor:`one`},D={srcFactor:`zero`,dstFactor:`src-alpha`},O={srcFactor:`one`,dstFactor:`one-minus-src-alpha`},k=e=>d.createComputePipelineAsync({label:e,layout:d.createPipelineLayout({bindGroupLayouts:[u.frameLayout,S]}),compute:{module:C,entryPoint:e}});[this.clearPipe,this.movePipe,this.shadePipe,this.liePipe,this.flyPipe,this.glowPipe,this.mirrorPipe]=await Promise.all([k(`clear_lists`),k(`move_bits`),T(`shade`,{color:D,alpha:D},7,l(!1)),T(`lying`,void 0,15,l()),T(`flying`,{color:O,alpha:O},7),T(`spark`,{color:E,alpha:E},7),T(`spark_mirror`,{color:E,alpha:E},7,l())]),u.over.push((e,t,n,r)=>{this.held||this.over(e,n,r)})}groups(e,t,n,r=[this.air,this.air]){return[0,1].map(i=>this.R.gpu.device.createBindGroup({label:`bits draw`,layout:this.layout,entries:[{binding:0,resource:{buffer:this.uniform}},{binding:1,resource:{buffer:this.made[i]}},{binding:2,resource:{buffer:this.lists[i],offset:e*P*4,size:P*4}},{binding:3,resource:t.createView()},{binding:4,resource:n.createView()},{binding:5,resource:r[0].createView()},{binding:6,resource:r[1].createView()}]}))}prepare(e){this.old=this.moved,this.glowed=this.old&&this.glowing,this.moved=!1,this.set=1-this.set,this.total=0;let t=e.damage,n=t?t.t-this.last:0;if(!t||(this.last=t.t,this.back=n,!t.state.bursts.length||!f.last))return;let r=this.throws??=new M(f.last),i=this.R.gpu.queue,a=r.f,o=this.listF,s=this.listU,c=e.camera[12],l=e.camera[13],u=this.slots;r.follow(t.state),r.life!==this.life&&(this.life=r.life,this.sent=0,u.fill(-1),this.old=!1),r.length>this.sent&&(i.writeBuffer(this.thrown,this.sent*32*4,a,this.sent*32,(r.length-this.sent)*32),this.sent=r.length);let d=0,p=0,g=L,_=++this.turn;this.flying=this.glowing=!1;for(let e=r.length-1;e>=0&&d<F&&p<P;e--){let n=t.t-r.time[e],f=r.kind[e]===m.spark,v=r.site[e];if(n<0||f&&n>z||Math.abs(a[e*32]-c)>R||Math.abs(a[e*32+1]-l)>R)continue;let y=0;if(v>=0){if((y=u.indexOf(v))<0){if(!g)continue;y=0;for(let e=1;e<I;e++)this.used[e]<this.used[y]&&(y=e);if(this.used[y]===_)continue;g--,r.survey(v,this.one,0),i.writeBuffer(this.land,y*h*4,this.one),u[y]=v}this.used[y]=_}let b=d++*4;s[b]=e,s[b+1]=p,s[b+2]=v<0?W:y*h/4,o[b+3]=n,p+=Math.min(r.bits[e],P-p),f?this.glowing=!0:n<B&&(this.flying=!0)}p&&(this.total=p,i.writeBuffer(this.shown,0,o,0,d*4),this.u[33]=d)}move(e){if(!this.total||this.moved)return;this.moved=!0;let t=this.R,n=t.input,r=t.main.data,i=this.f,a=n.dt>0&&!r.jumped&&!n.cut,o=t.opt.width,s=t.opt.height;i.set(r.f.subarray(a?32:16,a?48:32),0);for(let e=0;e<3;e++)i[16+e]=a?r.f[68+e]:0,i[20+e]=r.pos[e];i[19]=a?this.back:0,i[23]=a?n.shutter/Math.max(n.dt,1/240):0;for(let e=0;e<3;e++)i[36+e]=this.eye[e]-r.pos[e],this.eye[e]=r.pos[e];i[24]=o,i[25]=s,i[26]=1/o,i[27]=1/s,i[28]=t.t.depth.width,i[29]=t.t.depth.height,i[30]=n.near??.08,i[31]=.04;let c=n.camera,l=n.car;this.u[32]=this.total,this.u[34]=P,this.u[39]=+!!n.cockpit,i[35]=n.cockpit?2.3:Math.log2(Math.max(Math.hypot(c[12]-l[12],c[13]-l[13],c[14]-l[14]),1)),t.gpu.queue.writeBuffer(this.uniform,0,i),e.setBindGroup(0,t.group,[t.main.slot*512]),e.setBindGroup(1,this.moveGroup[this.set]),e.setPipeline(this.clearPipe),e.dispatchWorkgroups(1),e.setPipeline(this.movePipe),e.dispatchWorkgroups(Math.ceil(this.total/64))}cull(e,t){if(!this.total||this.moved||t.target!==`main`)return;let n=e.beginComputePass({label:`bits`,timestampWrites:this.R.timer.pass(`bits move`)});this.move(n),n.end()}draw(e,t){let n=t.target===`main`,r=1-this.set;this.total&&this.old&&(n||t.target===`mirror`&&this.glowed)&&(e.setPipeline(n?this.liePipe:this.mirrorPipe),e.setBindGroup(1,t.around),e.setBindGroup(2,(n?this.lie:this.mirrored)[r]),e.drawIndirect(this.args[r],n?0:32))}late(e,t){if(!this.total||!this.old||t.target!==`main`)return;let n=1-this.set;e.setPipeline(this.shadePipe),e.setBindGroup(1,t.around),e.setBindGroup(2,this.shaded[n]),e.drawIndirect(this.args[n],48)}fly(e,t,n){if(!this.inAir)return;let r=this.R,i=this.set,a=[r.t.depth,t,n?.[0]??null];a.some((e,t)=>e!==this.bound[t])&&(this.flown=this.groups(1,r.t.depth,t??this.none,n),this.glow=this.groups(2,r.t.depth,t??this.none,n),this.bound=a),e.setBindGroup(0,r.group,[r.main.slot*512]),e.setBindGroup(1,r.main.around),e.setBindGroup(2,this.flown[i]),e.setPipeline(this.flyPipe),e.drawIndirect(this.args[i],16),e.setBindGroup(2,this.glow[i]),e.setPipeline(this.glowPipe),e.drawIndirect(this.args[i],32)}get inAir(){return this.total>0&&(this.flying||this.glowing)}over(e,t,n){if(!this.inAir)return;let r=e.beginRenderPass({label:`bits over`,colorAttachments:[{view:t.createView({baseMipLevel:0,mipLevelCount:1}),loadOp:`load`,storeOp:`store`}],timestampWrites:this.R.timer.pass(`bits over`)});this.fly(r,n),r.end()}};export{G as Bits};