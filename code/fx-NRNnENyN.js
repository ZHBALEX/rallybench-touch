import{C as e,H as t,S as n,T as r,V as i}from"./ui-C67DTFHs.js";import{E as a,T as o,c as s,d as c,f as l,r as u,s as d,v as f,y as p}from"./main-R-6M48fQ.js";var m=1/240,h={tread:1,side:2,sheet:3,bow:4,plough:5,mud:6,leaf:8,mist:10,skin:11,front:12,steam:13,haze:15,soot:16},g=1028,_=2048,v=.85,y=(e,t=0,n=1)=>e<t?t:e>n?n:e,b=(e,t)=>{let n=Math.imul(e^Math.imul(t,0x9e3779b1),0x85ebca6b);return((n=Math.imul(n^n>>>13,0xc2b2ae35))^n>>>16)>>>0},x=17,S=68,C=71,w=[.4125,-1.99,.33],T=[0,-1.75,.1],E={tread:3,side:3,sheet:.9,bow:5,mist:.85,veil:.45,skin:.3,skinMist:4.2,frontMist:2.2,plough:1.6,steam:1,haze:2.6,soot:1},D=class{f=new Float32Array(23040);u=new Uint32Array(this.f.buffer);dropJobs=0;puffJobs=0;drops=0;puffs=0;now=0;fresh=!0;slots=new Float32Array(g*16);fresh0=0;fresh1=0;strips=new Uint32Array(_);stripCount=0;moment=0;a=new Float64Array(80);b=new Float64Array(80);last=NaN;sd=[0,0,0,0].map(()=>({s:NaN,d:0}));ground=r();n={x:0,y:0,z:1};film=1;haze=0;veil=0;room=1;way=[0,0,0,0];reset(){this.last=NaN;for(let e of this.sd)e.s=NaN}look(e,t){let r=e.state,i=e.car,a=n.last,o=Math.hypot(r.vx,r.vy),s=r.wheels.every(e=>e.x===0&&e.y===0);for(let e=0;e<4;e++){let n=r.wheels[e],o=e*x,c=r.yaw+n.steer,{x:l,y:u,z:d,water:f,dirt:m,soft:h}=n,g=n.contact;if(s){let t=e&1?p.trackHalf:-p.trackHalf,r=e<2?p.yFront:p.yRear;l=i[0]*t+i[4]*r+i[12],u=i[1]*t+i[5]*r+i[13],d=n.z,g=!0}let _=0,v=0;if(a){let t=this.sd[e];a.project(l,u,Number.isFinite(t.s)?t.s:r.s,t);let n=a.normal(t.s,t.d,this.n,.35);if(_=-n.x/n.z,v=-n.y/n.z,s){let e=a.surface(t.s,t.d,this.ground);f=e.water,m=e.dirt,h=e.soft}}let y=Math.sin(c),b=Math.cos(c),S=l-r.x,C=u-r.y,w=r.vx+(s?0:r.yawRate*C),T=r.vy-(s?0:r.yawRate*S),E=Math.hypot(w,T),D=E>2.5,O=w*y+T*b<0?-1:1,k=D?w/E:y*O,A=D?T/E:b*O;t[o+13]=y,t[o+14]=b,t[o+15]=n.slipLong,t[o+16]=n.slipLat,t[o]=l,t[o+1]=u,t[o+2]=d,t[o+3]=k,t[o+4]=A,t[o+5]=E,t[o+6]=n.spinVel*p.tyreR,t[o+7]=f,t[o+8]=m,t[o+9]=h,t[o+10]=+!!g,t[o+11]=_,t[o+12]=v}t[S]=r.vx,t[69]=r.vy,t[70]=r.vz;for(let e=0;e<3;e++)t[C+e]=i[e]*w[0]+i[4+e]*w[1]+i[8+e]*w[2]+i[12+e],t[74+e]=i[e]*T[0]+i[4+e]*T[1]+i[8+e]*T[2]+i[12+e],t[77+e]=i[4+e];return o}step(e){this.dropJobs=this.puffJobs=this.drops=this.puffs=0,this.fresh0=this.fresh1=this.moment;let t=e.state;if(!t)return;let n=this.now=t.t;if(this.fresh=!1,!(n>=this.last&&n-this.last<.4)){this.fresh=!0;for(let e of this.sd)e.s=NaN;this.look(e,this.a),this.last=n,this.dry(n);return}if(n===this.last)return;this.look(e,this.b);let r=this.a,i=this.b,a=n-this.last;if(Math.hypot(i[0]-r[0],i[1]-r[1])>25){this.fresh=!0,r.set(i),this.last=n,this.dry(n);return}this.film=.55+.45*y(e.rain*1.6);let o=Math.floor(n/m),s=Math.floor(this.last/m);for(let t=s+1;t<=o;t++){let n=(t*m-this.last)/a,s=n-m/a;for(let e=0;e<4;e++)t>o-24&&this.wheel(t,e,Math.max(s,0),n,r,i),t&1||this.slot(t/2%256*4+e,e,t*m,n,r,i);t&1||(this.moment=t/2),t>o-24&&this.car(t,e,Math.max(s,0),n,r,i),this.veil+=(this.haze-this.veil)*m/.22,this.haze=0}this.fresh1=this.moment;for(let e=0;e<4;e++)this.slot(1024+e,e,n,1,r,i);this.sheets(n),this.last=n,this.a=i,this.b=r}dry(e){this.veil=0,this.slots.fill(0),this.stripCount=0,this.moment=this.fresh0=this.fresh1=Math.floor(e/m/2)}slot(e,t,n,r,i,a){let o=this.slots,s=e*16,c=t*x,l=e=>i[c+e]+(a[c+e]-i[c+e])*r,u=l(3),d=l(4),f=1/(Math.hypot(u,d)||1),p=l(5),m=l(7),h=e>=1024,g=(this.moment%256*4+t)*16,_=y((m-.002)/.024,0,1.6)*y((Math.abs(p)-2)/9)*(l(10)<.5?0:1)*(1-.8*l(9)),v=p*(n-o[g+3]),b=o[g+15]+(v>-2&&v<8?v:0);o[s]=l(0),o[s+1]=l(1),o[s+2]=l(2),o[s+3]=n,o[s+4]=u*f,o[s+5]=d*f,o[s+6]=p,o[s+7]=m,o[s+8]=l(11),o[s+9]=l(12),o[s+10]=l(6),o[s+11]=_*E.skin*(t>1?1.1:1),o[s+12]=t&1?1:-1,o[s+13]=+(t>1),o[s+14]=0,o[s+15]=h?b:b%1e3}sheets(e){let t=this.slots,n=this.strips,r=Math.max(this.moment-Math.floor(v/m/2),0),i=0;for(let a=0;a<4;a++)for(let o=r;o<=this.moment;o++){let r=o%256*4+a,s=o===this.moment?1024+a:(o+1)%256*4+a;if(!(!(t[r*16+11]>0||t[s*16+11]>0)||e-t[r*16+3]>v))for(let e=0;e<(a<2?2:1)&&i<2048;e++)n[i++]=r|s<<11|e<<22}this.stripCount=i}wheel(e,t,n,r,i,a){let o=t*x,s=e=>i[o+e]+(a[o+e]-i[o+e])*r;if(s(10)<.5)return;let c=s(5),l=s(6),u=Math.max(Math.abs(c),Math.abs(l)*.7),d=s(7),f=s(9),p=this.film*(1-.85*f),g=+(t>1);if(u<1.5)return;let _=Math.min(u/30,1.5)**1.6,v=y((d-.0025)/.024,0,1.8),S=((.0011+d)/.0011)**.4,C=(o,s,c,l)=>this.job(o,e,t,s*m,c*m,n,r,i,a,l),w=Math.abs(s(15)),T=Math.abs(s(16)),D=Math.hypot(w,T),O=s(8);C(h.tread,.3*(g?1.3:1)*_*S*p*E.tread,2300*Math.min(_,1.2)*(1+.15*S)),C(h.side,.44*_*p*E.side,2e3*Math.min(_,1.2)),v>0&&C(h.sheet,(g?5.1:8.9)*_*v*E.sheet,(g?6e3:1e4)*Math.min(_,1.2)*Math.min(v,1.2)),v>.12&&!g&&C(h.bow,.5*_*v*E.bow,12e3*Math.min(_,1.2)*Math.min(v,1.2)),v>0&&C(h.skin,(g?.6:1)*_*v*E.skinMist,(g?900:1600)*Math.min(_*1.3,1)*Math.min(v,1)),v>.12&&!g&&C(h.front,_*v*E.frontMist,300*Math.min(_*1.3,1)*Math.min(v,1));let k=3.9*_*(g?1.25:.75)*(1+2.2*y(d/.025,0,1.3))*p;this.haze+=k*E.veil,C(h.mist,k*E.mist,1300*Math.min(_*1.3,1)*(1+.5*Math.min(v,1)));let A=y((T-1.2)/9),j=y((D-1.5)/13,0,1.3);if(A>0&&C(h.plough,1.5*A*p*E.plough,5200*A*p,{water:Math.min(T,16)}),j>0&&f<.8){let e=s(3)*c-s(13)*l,t=s(4)*c-s(14)*l,n=Math.hypot(e,t)||1;C(h.steam,2.6*j*(1-f)*E.steam,420*Math.min(j,1),{fx:e/n,fy:t/n,spin:.3*Math.min(n,18),hx:s(3),hy:s(4),v:c*.38})}let M=y(O+f*1.2)+.05*p;C(h.mud,.01,900*M*Math.min(1.4,.25+u/26+D/9)*(.55+.9*b(e>>4,t)/4294967296)),f>.25&&C(h.leaf,.01,26*f*Math.min(1,u/14))}gas=0;car(e,t,n,r,i,a){let o=t.state,s=(e,t)=>i[e]+(a[e]-i[e])*t,c=Math.hypot(o.vx,o.vy),l=c>.5?o.vx/c:0,u=c>.5?o.vy/c:1,d=-s(77,r),f=-s(78,r),p=o.throttle,g=[0,1,2].map(e=>s(C+e,n)).concat([0,1,2].map(e=>s(C+e,r))),_=Math.max(0,p-this.gas);this.gas+=(p-this.gas)*m*9;let v={p:g,fx:d,fy:f,spin:1.6+5*p*y(o.rpm/6e3),hx:l,hy:u,v:c*.85};if(this.job(h.haze,e,4,(.1+.2*p)*m*E.haze,(46+90*p)*m,n,r,i,a,v),_>.25&&o.rpm>1500&&this.job(h.soot,e,4,1.1*_*m*E.soot,150*_*m,n,r,i,a,v),c>9){let t=[3,4,5].map(e=>s(C+e,n)).concat([3,4,5].map(e=>s(C+e,r)));this.job(h.leaf,e,4,.01*m,11*y((c-9)/14)*m,n,r,i,a,{p:t,fx:l,fy:u,v:c})}}job(e,t,n,r,i,a,o,s,c,l){let u=n<4,d=e>=10,f=b(t*4+n,e),p=Math.floor(i*this.room+f/4294967296);if(p<1||(d?this.puffJobs>=320:this.dropJobs>=640))return;let h=this.f,g=(d?640+this.puffJobs++:this.dropJobs++)*24,_=(u?n:0)*x,v=(e,t)=>s[_+e]+(c[_+e]-s[_+e])*t;h[g]=v(0,a),h[g+1]=v(1,a),h[g+2]=v(2,a),h[g+3]=(t-1)*m,h[g+4]=v(0,o),h[g+5]=v(1,o),h[g+6]=v(2,o),h[g+7]=t*m;let y=v(3,o),S=v(4,o),C=1/(Math.hypot(y,S)||1);if(h[g+8]=y*C,h[g+9]=S*C,h[g+10]=v(5,o),h[g+11]=n&1?1:-1,h[g+12]=v(11,o),h[g+13]=v(12,o),h[g+14]=v(7,o),h[g+15]=r/Math.max(i*this.room,.25),h[g+16]=l?.hx??v(13,o),h[g+17]=l?.hy??v(14,o),h[g+18]=l?.spin??v(6,o),l){if(l.p)for(let e=0;e<3;e++)h[g+e]=l.p[e],h[g+4+e]=l.p[3+e];l.fx!==void 0&&(h[g+8]=l.fx,h[g+9]=l.fy),l.v!==void 0&&(h[g+10]=l.v),l.water!==void 0&&(h[g+14]=l.water)}h[g+19]=+(n>1),this.u[g+20]=f,this.u[g+21]=d?this.puffs:this.drops,this.u[g+22]=p,this.u[g+23]=e,d?this.puffs+=p:this.drops+=p}},O=2,k=500,A=20,j=90,M=80,N=2.8,P=(e,t,n)=>e<t?t:e>n?n:e,F=(e,t,n)=>e+(t-e)*n,I=[1,.94,.82],L=[.95,.93,.89],R=[.8,.69,.54],z=[1,.98,.93],B=[.9,.8,.64],V=class{f=new Float32Array(576);u=new Uint32Array(this.f.buffer);length=0;parcels=0;time=new Float64Array(k);blows=new Float32Array(k*A);count=0;done=0;last=null;track;at={s:0,d:0};hint=NaN;ground=r();steam={since:0,leak:0,life:0,x:0,open:0,n:0};constructor(e){this.track=e}follow(e){let t=e.bursts;for((t.length<this.done||this.done&&t[this.done-1]!==this.last)&&(this.done=this.count=0,this.last=null);this.done<t.length;){let e=this.last=t[this.done++];e.kind===`touch`&&e.force>1.2&&this.blow(e)}}blow(e){let t=this.track;t.project(e.x,e.y,this.hint,this.at),this.hint=this.at.s;let{soft:n,dirt:r}=t.surface(this.at.s,this.at.d,this.ground),i=1-P(n*1.6+r*.8,0,1),a=e.force-1,o=e.made===`stone`?z:e.made===`wood`?B:R,s=P(e.z-e.floor,.05,1.2),c=Math.hypot(e.nx,e.ny)>.7,l=(t,n,r,a,o,s,c,l,u,d,f,p)=>{let m=this.count;if(m>=k)return;let h=m*A;this.blows.set([t,n,r,a,e.vx*o+e.nx*s,e.vy*o+e.ny*s,0,c,d[0],d[1],d[2],u,l,e.seed,f,i,e.nx,e.ny,e.nz,+!!p],h),this.time[m]=e.t,this.count++},u=[0,1,2].map(e=>F(F(I[e],R[e],n),L[e],i)),d=[0,1,2].map(e=>F(o[e],u[e],.5)),f=Math.min(a,14);c?l(e.x,e.y,e.z,s,.1,.04*e.force,1.6+1.9*Math.sqrt(e.force),.3,.75*a,d,14+5*f,!0):l(e.x,e.y,e.z,s,.16,.5+.1*e.force,1.1+.26*e.force,.16,.5*a,d,12+2.5*f,!1),a>2&&l(e.x+e.nx*.7,e.y+e.ny*.7,e.floor+.16,.12,.1,0,.9+.16*e.force,.6,.3*a,u,12+2.5*f,!1)}list(e,t,n,r){this.length=this.parcels=this.steam.n=0;let i=e.state,a=this.f,o=this.u;if(!i.bursts.length)return;this.follow(i),this.leak(e,r);let s=P(t*1.4,0,1);for(let t=this.count-1;t>=0&&this.length<24;t--){let r=e.t-this.time[t],i=t*A,c=this.blows;if(r<=0)continue;if(r>O)break;if(Math.abs(c[i]-n[12])>j||Math.abs(c[i+1]-n[13])>j)continue;let l=this.length++*24,u=Math.round(c[i+14]),d=1-.18*s,f=c[i+15];a[l]=c[i],a[l+1]=c[i+1],a[l+2]=c[i+2],a[l+3]=r;for(let e=4;e<8;e++)a[l+e]=c[i+e];for(let e=8;e<11;e++)a[l+e]=c[i+e]*d;a[l+11]=c[i+11]*(1-f*(.48+.24*s))/u,a[l+12]=c[i+3],a[l+13]=s,a[l+14]=c[i+12],o[l+15]=Math.floor(c[i+13]*0xffffffff)^Math.imul(t,0x9e3779b1),o[l+16]=this.parcels,o[l+17]=u,o[l+18]=Math.round(s*(45+35*f)),o[l+19]=0;for(let e=0;e<4;e++)a[l+20+e]=c[i+16+e];this.parcels+=u}}leak(e,t){let n=e.state,r=this.steam,i=e.t-n.steam;if(!(i>0))return;let a=0;r.x=.2;for(let e of n.dents)e.y>1.3&&e.t0<=n.steam+.02&&e.depth>a&&(a=e.depth,r.x=P(e.x*.7,-.42,.42));r.since=i,r.leak=n.leak,r.life=N/(1+t/13),r.open=P((e.t-n.fate[f.bonnet].gone)/.25,0,1),r.n=Math.ceil(Math.min(i,r.life)*M)+1}},ee=`// Part 2: births. A job is one wheel, one kind of water and 1/240 s. Drops do not leave the tyre evenly but in sheets and strings: speeds and angles follow a smooth noise of time and angle.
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
`,te=`// Part 3b: clouds after a blow. Nothing is remembered: where a parcel is follows from its number and its age, so a replay can run in any direction.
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
`,ne=`// Water in the air around the car, part 1: data and flight. Everything flies on a path in closed form: where a drop is at any time follows from its birth alone.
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

const G9 = 9.81; const TREAD = .205; const RADIUS = .325; const ROUND = .350;   // of a tyre: how high its middle is above the road; where water leaves it (outside of the blocks)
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
`,re=`// Part 4: drawing over the finished picture of the world. Mist goes into a small picture first: sums of optical depth, light, distance and its square, so the order does not matter and the mist fades softly behind and in front of things.
struct Streak { a: vec4f, b: vec4f, c: vec4f }
struct Blob { a: vec4f, b: vec4f, c: vec4f }
@group(1) @binding(1) var<storage, read> streaks: array<Streak>;
@group(1) @binding(2) var<storage, read> blobs: array<Blob>;
@group(1) @binding(3) var worldDepth: texture_depth_2d;
@group(1) @binding(4) var frontDepth: texture_depth_2d;
@group(1) @binding(5) var mistLight: texture_2d<f32>;                      // light * optical depth, optical depth
@group(1) @binding(6) var mistWhere: texture_2d<f32>;                      // log2 of the distance against that of the car * optical depth, the square of it * optical depth

/** Distance (along the view) of what stands in the picture at this place: world, or the bonnet in front of it. */
fn solid_at(uv: vec2f) -> f32 {
  let p = vec2i(clamp((uv + V.jitter.xy) * X.inner.xy, vec2f(0), X.inner.xy - 1)); var z = X.inner.z / max(textureLoad(worldDepth, p, 0), 1e-8);
  let n = textureDimensions(frontDepth); if (n.x > 1u) { z = min(z, X.inner.w / max(textureLoad(frontDepth, vec2i(uv * vec2f(n)), 0), 1e-8)); } return z;
}

// ---------------------------------------------------------------- mist
struct BlobOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) c: vec4f, @location(2) @interpolate(flat) z: vec2f, @location(3) @interpolate(flat) seed: vec3f }
@vertex fn blob_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> BlobOut {
  let b = blobs[k]; let q = (vec2f(f32(i & 1u), f32(i >> 1u)) * 2 - 1) * 2.6; var o: BlobOut; let hs = X.mist.xy * .5; let e = normalize(b.b.xy * hs + vec2f(1e-6, 0)); o.pos = vec4f(b.a.xy + b.b.xy * q.x + vec2f(-e.y, e.x) * (b.b.z * q.y) / hs, .5, 1); o.at = q; o.c = b.c; o.z = b.a.zw; o.seed = vec3f(fract(b.b.w * vec2f(1, 7.31)), floor(b.b.w)); return o;
}
struct BlobSum { @location(0) light: vec4f, @location(1) way: vec4f }
@fragment fn blob_fragment(i: BlobOut) -> BlobSum { var g = exp(-.5 * dot(i.at, i.at)) - .034; if (g <= 0) { discard; }
  // torn outline, so that no parcel can be seen as a ball
  let n = textureSampleLevel(pattern, wrap, i.at * .060 + i.seed.xy, 5).yz * .6 + textureSampleLevel(pattern, wrap, i.at * .17 + i.seed.yx, 4).yz * .4; g *= mix(sat((n.x - .30) * 2.4 + (n.y - .24) * 1.6) * 1.5, .8, i.seed.z * .4); let t = i.c.w * g; var o: BlobSum; o.light = vec4f(i.c.rgb * t, t); o.way = vec4f(i.z.x * t, (i.z.x * i.z.x + i.z.y * i.z.y) * t, 0, 0); return o; }

struct FsOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn over_vertex(@builtin(vertex_index) i: u32) -> FsOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: FsOut; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); o.uv = p; return o; }
/** Mist behind the car without any structure: a soft body in its wake, summed up along the ray. */
@fragment fn veil_fragment(i: FsOut) -> BlobSum {
  let d = V.forward + V.right * ((i.uv.x * 2 - 1) * V.tanX + 1e-5) + V.up * ((1 - i.uv.y * 2) * V.tanY + 1e-5); let v = length(X.carVel.xy); let a = select(-normalize(F.carY.xy), -X.carVel.xy / max(v, .01), v > 2.5); let s = vec2f(-a.y, a.x);
  let c = V.cam - F.carPos; let p0 = vec3f(dot(c.xy, s), dot(c.xy, a), c.z); let pd = vec3f(dot(d.xy, s), dot(d.xy, a), d.z) + 1e-6;
  let lo = (vec3f(-4.6, 1.1, -.3) - p0) / pd; let hi = (vec3f(4.6, X.veil.w, 3.2) - p0) / pd; let n0 = min(lo, hi); let n1 = max(lo, hi); let t0 = max(max(n0.x, max(n0.y, n0.z)), .3); let t1 = min(n1.x, min(n1.y, n1.z)); if (t1 <= t0) { discard; }
  let dt = (t1 - t0) / 10; var sum = vec4f(0); var way = vec2f(0); var sun = 0.0;
  for (var k = 0; k < 10; k++) {
    let t = t0 + (f32(k) + .5) * dt; let q = p0 + pd * t; let y = q.y - 1.1; let w = vec2f(.78 + 1.15 * (1 - exp(-y / 9)), .38 + .85 * (1 - exp(-y / 4.5))); let e = vec2f(q.x - X.veil.y * .5 * q.y * q.y, q.z - .10) / w; let n = noise3((V.cam + d * t) / 1.9);
    let r = smoothstep(0, 2.4, y) * smoothstep(X.veil.w - 1.1, (X.veil.w - 1.1) * .5, y) * exp(-y / (.55 * max(X.veil.z, 6.0)) - .5 * dot(e, e)) / (w.x * w.y) * max(1 + .9 * n.x + .5 * n.y, 0); let l = log2(t) - X.lens.z; sum += vec4f(d * t, 1) * r; way += vec2f(l, l * l) * r; if (F.sun > 0) { sun += r * sun_visible_vertex(d * t); }
  }
  let m = X.veil.x * .31831 * dt * length(d); let tau = sum.w * m; if (tau < .0015) { discard; } let rel = sum.xyz / sum.w; let p = V.cam + rel; var o: BlobSum; o.light = vec4f(in_fog(air_lit(p, rel, max(p.z - F.carPos.z, .1), .55, sun / sum.w), p) * tau, tau); o.way = vec4f(way * m, 0, 0); return o;
}
/** Share of the mist that lies in front of the distance z (log2). */
fn before(z: f32, w: vec2f) -> f32 { let s = sqrt(max(w.y - w.x * w.x, 4e-4)); return 1 / (1 + exp(-1.7 * (z - w.x) / s)); }
@fragment fn mist_over(i: FsOut) -> @location(0) vec4f {
  let m = textureSampleLevel(mistLight, linearClamp, i.uv, 0); if (m.a < .0004) { discard; } let w = textureSampleLevel(mistWhere, linearClamp, i.uv, 0).xy / m.a;
  let t = exp(-m.a * before(log2(solid_at(i.uv)) - X.lens.z, w)); return vec4f(m.rgb / m.a * (1 - t), t);
}

// ---------------------------------------------------------------- drops
struct StreakOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) size: vec3f, @location(2) @interpolate(flat) c: vec4f, @location(3) dist: f32 }
@vertex fn streak_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> StreakOut {
  let s = streaks[k]; let hs = X.size.xy * .5; let a = s.a.xy * hs; let b = s.b.xy * hs; let way = a - b; let l = length(way); let e = select(vec2f(1, 0), way / max(l, 1e-4), l > .01); let hl = l * .5; let hw = s.a.w; let side = f32(i & 1u) * 2 - 1; let end = f32(i >> 1u) * 2 - 1;
  let rim = hw + s.c.w + .5; let at = vec2f(end * (hl + rim), side * rim); let p = (a + b) * .5 + e * at.x + vec2f(-e.y, e.x) * at.y; var o: StreakOut; o.pos = vec4f(p / hs, .5, 1); o.at = at; o.size = vec3f(hl, hw, s.c.w); o.dist = mix(s.b.z, s.a.z, end * .5 + .5);
  // mist in front of the drop
  let uv = vec2f(.5 + (a.x + b.x) / hs.x * .25, .5 - (a.y + b.y) / hs.y * .25); let m = textureSampleLevel(mistLight, linearClamp, uv, 0); var t = 1.0; if (m.a > .001) { let w = textureSampleLevel(mistWhere, linearClamp, uv, 0).xy / m.a; t = exp(-m.a * before(log2(s.a.z) - X.lens.z, w)); }
  o.c = vec4f(s.c.rgb, s.b.w * t); return o;
}
@fragment fn streak_fragment(i: StreakOut) -> @location(0) vec4f {
  let q = vec2f(max(abs(i.at.x) - i.size.x, 0), i.at.y); let r = length(q); var c = sat((i.size.y - r) / (2 * i.size.z) + .5); c = c * c * (3 - 2 * c); c *= smoothstep(0, .055 + .004 * i.dist, solid_at(i.pos.xy * X.size.zw) - i.dist); let a = c * i.c.a; if (a < .002) { discard; } return vec4f(i.c.rgb * a, a);
}
`,H=`// Part 2: light on water in the air, and the way of a point during the exposure.
/** How much light a small cloud sends on in a direction with this cosine to its way, per steradian. */
fn phase(c: f32, g: f32) -> f32 { let q = 1 + g * g - 2 * g * c; return (1 - g * g) / (12.566371 * q * sqrt(q)); }
/** Light that water in the air at p sends to the camera, for full coverage: sky and wood through it and from all sides, sun mostly from behind, tail lamps. g = how much it goes straight on. */
fn air_light(p: vec3f, rel: vec3f, height: f32, g: f32) -> vec3f { var sun = 0.0; if (F.sun > 0) { sun = sun_visible_vertex(rel); } return air_lit(p, rel, height, g, sun); }
fn air_lit(p: vec3f, rel: vec3f, height: f32, g: f32, sun: f32) -> vec3f {
  let dir = normalize(rel); let off = p - F.carPos; let sd = F.carSD + vec2f(dot(off.xy, X.along), dot(off.xy, vec2f(X.along.y, -X.along.x))); let amb = ambient_fetch(sd, max(height, .1));
  var c = ambient_mean(amb) * .5 + ambient_eval(amb, dir) * .5;
  if (F.sun > 0) { let cs = dot(dir, F.sunDir); c += F.sunColor * (F.sun * sun * (phase(cs, g) * select(.32, .55, g > .6) + phase(cs, .2) * .22)); }
  let q = vec3f(dot(off, F.carX), dot(off, F.carY), dot(off, F.carZ));
  if (q.y < -1.7 && q.y > -9 && F.lamps.z + F.lamps.w > 0) { for (var s = -1.0; s < 2; s += 2) { let to = q - vec3f(s * .62, -1.84, .74); let d2 = dot(to, to) + .45; let back = max(-to.y / sqrt(d2), 0.0); c += vec3f(1, .035, .012) * (((.040 * F.lamps.w + .10 * F.lamps.z) * select(1.0, .45, g > .6)) * back * (.3 + .7 * back) * .16 * (1 + dot(to, vec3f(dot(dir, F.carX), dot(dir, F.carY), dot(dir, F.carZ))) * -.6 / sqrt(d2)) / d2); } }
  if (q.y > 2.0 && F.lamps.x + F.lamps.y > 0) { let to = q - vec3f(clamp(q.x, -.5, .5), 1.95, .62); let d2 = dot(to, to) + .3; let cone = to.y / sqrt(d2); c += vec3f(1, .86, .66) * ((F.lamps.x + 1.5 * F.lamps.y) * 5 * exp(-(1 - cone) * 60) / d2); }
  if (X.lens.w > 0) { let to = q - vec3f(.4125, -2.05, .33); let d2 = dot(to, to); let reach = max(1 - d2 / 1.44, 0.0); c += vec3f(1, .40, .10) * (X.lens.w * reach * reach / (d2 + .25)); }
  return c * vec3f(.985, .983, .975);
}
fn in_fog(c: vec3f, p: vec3f) -> vec3f { let f = fog_between(V.cam, p); return mix(c, f.sky + f.sun, f.amount); }
struct Seen { now: vec4f, old: vec4f, ok: bool }
/** Both ends of the way during the exposure, in clip space. */
fn seen(rel: vec3f, vel: vec3f) -> Seen { var s: Seen; s.now = V.viewProjStill * vec4f(rel, 1); let was = X.prevVP * vec4f(rel - vel * X.back + X.camStep, 1); s.ok = s.now.w > .06 && was.w > .06; let n = s.now.xy / s.now.w; let o = was.xy / max(was.w, .06); s.now = vec4f(n, s.now.w, 0); s.old = vec4f(n + (o - n) * X.gain, s.now.z + (was.w - s.now.z) * X.gain, 0); s.ok = s.ok && s.old.z > .05; return s; }
`,U=`// The pattern in which a sheet of water breaks up, made once at the start (tiles in both directions). Four stages side by side: whole sheet with ripples, holes, threads, drops.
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
`,ie=`// Part 3, once per picture: where is everything now and one exposure earlier, which light does it get, is it in the picture. Result: two short lists for the drawing.
struct Streak { a: vec4f, b: vec4f, c: vec4f }                             // a: end now (clip x, y / w), distance, half width in pixels; b: the other end, distance, opacity; c: colour, softness of the edge in pixels
struct Blob { a: vec4f, b: vec4f, c: vec4f }                               // a: middle (clip), logarithm of the distance, its spread; b: long half axis (clip), short one in pixels, chance (+ 1: hardly torn); c: colour, optical depth in the middle
@group(1) @binding(2) var<storage, read_write> drops: array<Drop>;
@group(1) @binding(3) var<storage, read_write> puffs: array<Puff>;
@group(1) @binding(4) var<storage, read_write> streaks: array<Streak>;
@group(1) @binding(5) var<storage, read_write> blobs: array<Blob>;
@group(1) @binding(6) var<storage, read_write> args: array<atomic<u32>>;    // two indirect draws: 4 corners, number, 0, 0

/** A drop of the simulation stands for a string of real ones that fly close together and move apart: up to 14 of them are drawn. */
@compute @workgroup_size(64) fn move_drops(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= X.births.w) { return; } let slot = (X.births.z + id.x) & (DROPS - 1u); let d = drops[slot]; let a = X.now - d.t0; if (a < 0 || a >= d.life) { return; }
  let s = fly(d.p, d.d, d.s0, d.air, d.k, a); let rel = s.p - V.cam; let q = seen(rel, s.v); if (!q.ok) { return; }
  let far = log(1 + d.k * d.s0 * a) / d.k; let loose = .008 + far * .07; let hs = X.size.xy * .5; let per = vec2f(1 / V.tanX, 1 / V.tanY) / q.now.z; let reach = per * loose * 2.5;
  let lo = min(q.now.xy, q.old.xy) - reach; let hi = max(q.now.xy, q.old.xy) + reach; if (any(lo > vec2f(1.02)) || any(hi < vec2f(-1.02))) { return; }
  let px = hs.x * per.x; let way = length((q.now.xy - q.old.xy) * hs); let all = d.w * px * px; let near = smoothstep(.2, .8, q.now.z); if (all * near < .02) { return; }
  if (d.kind >= 6u) {
    // mud, stones, leaves: opaque, tumbling
    dice = hash_u(slot * 7u + 3u); let off = s.p - F.carPos; let sd = F.carSD + vec2f(dot(off.xy, X.along), dot(off.xy, vec2f(X.along.y, -X.along.x))); let amb = ambient_fetch(sd, max(s.p.z - d.p.z, .1)); var tint = vec3f(.055, .042, .030); var long = d.r * (.2 + 1.2 * roll()); var half = d.r; let turn = a * (12 + 30 * roll()) + 6.28 * roll(); let which = roll();
    if (d.kind == 8u) { tint = mix(vec3f(.40, .25, .05), vec3f(.24, .095, .03), roll()); if (which > .8) { tint = vec3f(.15, .15, .04); } long = d.r * 1.1; half *= .12 + .42 * abs(sin(turn * .7)); }
    let axis = normalize(vec3f(gauss(), gauss(), gauss())); let e = vec2f(dot(axis, V.right), dot(axis, V.up)) * cos(turn) + vec2f(dot(axis, V.up), -dot(axis, V.right)) * sin(turn); let o = e * long * per; let hw = max(half * px, .5); let way = length((q.now.xy + o - q.old.xy + o) * hs); let still = length(o * hs) * 2; let need = sat(half * px / hw) * min((still + 2 * hw) / (way + 2 * hw), 1.0);
    if (need < .01) { return; } let n = atomicAdd(&args[1], 1u); if (n >= STREAKS) { return; } let blur = X.lens.x * px * abs(1 - q.now.z * X.lens.y); let light = ambient_mean(amb) * .6 + ambient_eval(amb, vec3f(0, 0, 1)) * .4 + F.sunColor * (F.sun * sun_visible_vertex(rel) * .25);
    streaks[n] = Streak(vec4f(q.now.xy + o, q.now.z, hw + blur * .5), vec4f(q.old.xy - o, q.old.z, need * near * hw / (hw + blur)), vec4f(in_fog(light * tint, s.p), max(min(blur, 12.0), .5))); return;
  }
  // when a blow has stopped the car, the spray behind it goes on and lands on the tail: half of it is gone at once
  let ahead = smoothstep(2.0, 6.0, dot(s.v.xy - X.carVel.xy, X.along)); if (hash1(slot * 17u + 9u) < .6 * ahead) { return; }
  let n = u32(clamp(all * 1.1 * X.flame.w, 1, 10)); let blur = X.lens.x * px * abs(1 - q.now.z * X.lens.y); let first = atomicAdd(&args[1], n); if (first + n > STREAKS) { return; }
  let c = air_light(s.p, rel, s.p.z - d.p.z, .72); let fog = fog_between(V.cam, s.p); let up = normalize(cross(d.d, vec3f(d.d.y, -d.d.x, .3))); let side = cross(d.d, up); dice = hash_u(slot * 13u + 5u);
  for (var k = 0u; k < n; k++) {
    var o = vec2f(0); if (k > 0u) { let r = d.d * (gauss() * far * .10 + .008 * gauss()) + up * (gauss() * far * .042) + side * (gauss() * far * .042); o = vec2f(dot(r, V.right), dot(r, V.up)) * per; }
    let big = exp(.35 * gauss()); var half = max(d.r * big * px, .5); let area = (way + half * 1.6) * half * 2; var need = all / f32(n) * big / area; let grown = clamp(need / .8, 1, 2.2); need = 1 - exp(-need / grown); let shine = roll();
    // a drop that hangs in the picture is a lens and not a streak: one sees through it, and only a few of them flash
    let hangs = max(1 - smoothstep(2.0, 12.0, way / half), ahead); need *= 1 - .6 * hangs;
    // out of focus: wider, softer, thinner
    half *= grown; let soft = min(blur, 24.0); need *= half / (half + soft); streaks[first + k] = Streak(vec4f(q.now.xy + o, q.now.z, half + soft * .5), vec4f(q.old.xy + o, q.old.z, need * near), vec4f(mix(c * mix(.5 + 1.2 * shine * shine, .22 + 1.5 * pow(shine, 6.0), hangs), fog.sky + fog.sun, fog.amount), max(soft, .5)));
  }
}

/** Eddies of the air behind the car, four sizes. */
fn stir(at: vec3f, a: f32, ground: f32, born: f32) -> vec3f { var p = at; p += noise3(p / 2.6 + vec3f(0, 0, born * .2)) * (.75 * (1 - exp(-a / .9))) + noise3(p / 1.15 + 7.3) * (.36 * (1 - exp(-a / .5))) + noise3(p / .5 + 3.1) * (.17 * (1 - exp(-a / .31))) + noise3(p / .22 + 1.7) * (.075 * (1 - exp(-a / .22))); p.z = max(p.z, ground + .04); return p; }
/** Place of a parcel of mist a seconds after its birth: rises behind the car, spreads, is dragged along and torn by eddies. */
fn drift(m: Puff, a: f32) -> vec3f {
  if (m.kind > 10u) { let s0 = max(length(m.u.xyz), .05); let k = m.u.w; let c = pow(1 + a / .34, .3333333) - 1; var p = m.p + m.u.xyz * (log(1 + k * s0 * a) / (k * s0)) + vec3f(m.f * (m.v * .24 * c) + F.wind.xy * (a * .5), select(-.75, .30, m.kind >= 13u) * (a - .25 * (1 - exp(-a * 4)))); return stir(p, a, m.p.z, m.t0); }
  let xi = m.v * a; let rt = vec2f(m.f.y, -m.f.x); let b0 = max(xi - mix(2.6, .35, m.rear), 0); let T = .42;
  let rise = 1.95 * (1 - exp(-pow(b0 / 4.2, 1.15))) * (.05 + .95 * pow(m.u.x, 1.7)) + .16 * max(m.u.z, 0) * (1 - exp(-xi / .5));
  let sd = m.side * (1.35 * (1 - exp(-max(xi - mix(2.9, .5, m.rear), 0) / 2.6)) * (m.u.y - .60) + .55 * (1 - exp(-xi / 9)) * m.u.y + .22 * (1 - exp(-a / .08)) * (m.u.z - .20));
  var p = m.p + vec3f(m.f * (m.v * (.16 + .26 * m.u.w) * 3 * T * (pow(1 + a / T, .3333333) - 1)) + rt * sd + F.wind.xy * (a * .6), rise);
  return stir(p, a, m.p.z, m.t0);
}

@compute @workgroup_size(64) fn move_puffs(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= X.puffs.w) { return; } let slot = (X.puffs.z + id.x) & (PUFFS - 1u); let m = puffs[slot]; let a = X.now - m.t0; if (a < 0 || a >= m.life) { return; }
  let p = drift(m, a); var r = .050 + .19 * sqrt(a); if (m.kind == 11u || m.kind == 12u) { r = .055 + .22 * sqrt(a); } else if (m.kind >= 15u) { r = .022 + .16 * sqrt(a); }
  put_blob(p, (p - drift(m, max(a - .012, 0))) / .012, r, m.w * exp(-a / 1.1) * smoothstep(0, .05, a) * (1 - smoothstep(m.life * .75, m.life, a)), vec2f(.5 + r, 2.8 + 2 * r), p.z - m.p.z, select(vec3f(1), vec3f(.10, .095, .09), m.kind == 16u), hash1(slot * 31u + 7u));
}
/** A parcel of mist for the drawing. r = its size, area = what its drops cover together, near = distances between which it fades in before the lens, chance = its own pattern, + 1: hardly torn. */
fn put_blob(p: vec3f, vel: vec3f, r: f32, area: f32, near: vec2f, height: f32, tint: vec3f, chance: f32) { put_long(p, vel, vec3f(0), r, area, near, height, tint, chance); }
/** The same, drawn out in the world: from p - reach to p + reach. */
fn put_long(p: vec3f, vel: vec3f, reach: vec3f, r: f32, area: f32, near: vec2f, height: f32, tint: vec3f, chance: f32) {
  let rel = p - V.cam; let q = seen(rel, vel); if (!q.ok) { return; } let px = X.mist.x * .5 / (V.tanX * q.now.z); let small = max(r * px, .8); let hs = X.mist.xy * .5; let way = (q.now.xy - q.old.xy) * hs; let mid = (q.now.xy + q.old.xy) * .5; var long = sqrt(small * small + dot(way, way) / 12); var thin = small; var e = select(vec2f(1, 0), normalize(way + 1e-9), dot(way, way) > 1e-4);
  let head = V.viewProjStill * vec4f(rel + reach, 1); let tail = V.viewProjStill * vec4f(rel - reach, 1); if (dot(reach, reach) > 1e-6 && min(head.w, tail.w) > .1) {
    // both ways together make an ellipse
    let run = (head.xy / head.w - tail.xy / tail.w) * hs; let xx = small * small + (way.x * way.x + run.x * run.x) / 12; let yy = small * small + (way.y * way.y + run.y * run.y) / 12; let xy = (way.x * way.y + run.x * run.y) / 12; let half = (xx + yy) * .5; let far = length(vec2f((xx - yy) * .5, xy)); let turn = .5 * atan2(2 * xy, xx - yy + 1e-6); long = sqrt(half + far); thin = sqrt(max(half - far, .64)); e = vec2f(cos(turn), sin(turn));
  }
  let rim = vec2f(long * 2.6 + 1) / hs; if (any(abs(mid) > 1 + rim)) { return; } let tau = area * smoothstep(near.x, near.y, q.now.z) * px * px / (6.2831853 * thin * long); if (tau < .0006) { return; }
  let n = atomicAdd(&args[5], 1u); if (n >= PUFFS) { return; } let c = in_fog(air_light(p, rel, height, .55) * tint, p); blobs[n] = Blob(vec4f(mid, log2(q.now.z) - X.lens.z, r / q.now.z * 1.4427), vec4f(e * long / hs, thin, chance), vec4f(c, tau));
}

/** Not more than there is room for. */
@compute @workgroup_size(1) fn settle() { atomicStore(&args[1], min(atomicLoad(&args[1]), STREAKS)); atomicStore(&args[5], min(atomicLoad(&args[5]), PUFFS)); }
`,ae=`// Part 7: unburnt fuel that goes off behind the exhaust: a small glowing cloud, summed up along the ray.
struct FlameOut { @builtin(position) pos: vec4f, @location(0) at: vec2f }
fn flame_mouth() -> vec3f { return F.carPos - V.cam + F.carX * .4125 - F.carY * 1.985 + F.carZ * .318; }
@vertex fn flame_vertex(@builtin(vertex_index) i: u32) -> FlameOut {
  var o: FlameOut; o.pos = vec4f(0, 0, -1, 1); let a = V.viewProjStill * vec4f(flame_mouth(), 1); let b = V.viewProjStill * vec4f(flame_mouth() - F.carY * X.flame.x, 1); if (a.w < .1 || b.w < .1) { return o; }
  let r = .20 / min(a.w, b.w) * vec2f(1 / V.tanX, 1 / V.tanY); let p = a.xy / a.w; let q = b.xy / b.w; let c = vec2f(f32(i & 1u), f32(i >> 1u)); o.at = mix(min(p, q) - r, max(p, q) + r, c); o.pos = vec4f(o.at, .5, 1); return o;
}
@fragment fn flame_fragment(i: FlameOut) -> @location(0) vec4f {
  let d = normalize(V.forward + V.right * (i.at.x * V.tanX) + V.up * (i.at.y * V.tanY)); let m = flame_mouth(); let L = X.flame.x; let mid = m - F.carY * (L * .5); let t0 = dot(mid, d) - L * .5 - .12; let n = 18; let dt = (L + .24) / f32(n); let wall = solid_at(vec2f(i.at.x * .5 + .5, .5 - i.at.y * .5)) / dot(d, V.forward); dice = hash_u(u32(i.pos.x) * 1973u + u32(i.pos.y) * 9277u); let shift = roll(); var c = vec3f(0);
  for (var k = 0; k < n; k++) {
    let t = t0 + (f32(k) + shift) * dt; if (t > wall) { break; } let p = d * t - m; let u = -dot(p, F.carY); if (u < 0 || u > L) { continue; } let s = u / L; let q = vec3f(dot(p, F.carX), u, dot(p, F.carZ) - .35 * u * u); let w = noise3(q * vec3f(17, 8, 17) + vec3f(X.flame.y, -X.flame.y * 7, 0)); let v = noise3(q * vec3f(41, 19, 41) + vec3f(0, X.flame.y * 3, 1)); let r = length(q.xz + (w.xz * .035 + v.xz * .014) * (.25 + s));
    let R = (.030 + .085 * sqrt(s)) * (1 - .55 * s) * (1 + .45 * w.y + .2 * v.y); let e = sat(1 - r / max(R, .004)) * sat(1.35 - s - .3 * v.y); let hot = mix(vec3f(1, .10, .012), vec3f(1, .62, .24), smoothstep(.05, .75, e)); c += hot * (pow(e, 1.7) * 105 * dt);
  }
  // blue root right at the mouth
  return vec4f(c * X.flame.z, 0);
}
`,oe=`// Part 6: rain in the air around the camera. No memory: every drop has its place in a box that repeats itself, and falls through it.
struct RainOut { @builtin(position) pos: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) size: vec2f, @location(2) @interpolate(flat) c: vec4f, @location(3) dist: f32 }
const RAIN_BOX = vec3f(17, 17, 9);
@vertex fn rain_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> RainOut {
  var o: RainOut; o.pos = vec4f(0, 0, -1, 1); dice = hash_u(k * 2654435761u + 17u); let h = vec3f(roll(), roll(), roll()); let r = .00058 * exp(.38 * gauss()); let fall = 9.65 - 10.3 * exp(-1200 * r); let v = vec3f(F.wind.xy * .8 + vec2f(.25, .1) + vec2f(gauss(), gauss()) * .25, -fall);
  // near drops are many and seen one by one, so most of them live in a smaller box
  let box = RAIN_BOX * select(1.0, .42, (k & 3u) != 0u); let middle = V.cam + V.forward * box.x * .32; let rel = (fract(h + (v * F.time - middle) / box) - .5) * box + middle - V.cam; let p = rel + V.cam;
  let c = p - F.carPos; let q = vec3f(dot(c, F.carX), dot(c, F.carY), dot(c, F.carZ)); if (abs(q.x) < .92 && q.y > -2.0 && q.y < 2.05 && q.z < 1.50 && q.z > -.1 && (q.y < .8 || q.z < .95)) { return o; }
  let g = seen(rel, v); if (!g.ok) { return o; } let hs = X.size.xy * .5; let a = g.now.xy * hs; let b = g.old.xy * hs; let way = a - b; let l = length(way); let e = select(vec2f(0, 1), way / max(l, 1e-4), l > .01); let px = hs.x / (V.tanX * g.now.z); if (max(abs(g.now.x), abs(g.now.y)) > 1.6) { return o; }
  // out of focus and thin: what a drop hides is spread over its streak; shown stronger than it is, or nobody would see the rain
  let soft = .6 + X.lens.x * px * abs(1 - g.now.z * X.lens.y); let hw = max(r * px, .35) + soft * .5; let hide = (2 * r * px) * (2 * r * px + 1) / ((l + 2 * hw) * 2 * hw); let side = f32(i & 1u) * 2 - 1; let end = f32(i >> 1u) * 2 - 1; let hl = l * .5;
  let edge = smoothstep(.5, .36, max(abs(rel.x - (middle - V.cam).x) / box.x, abs(rel.y - (middle - V.cam).y) / box.y)); let dir = normalize(rel); let amb = ambient_fetch(F.carSD, 1.5); var light = ambient_eval(amb, dir) * .75 + ambient_mean(amb) * .35;
  if (F.sun > 0) { let cs = dot(dir, F.sunDir); light += F.sunColor * (F.sun * sun_visible_vertex(rel) * (phase(cs, .80) * .55 + phase(cs, .2) * .15)); } if (q.y > 2 && F.lamps.x > 0) { let to = q - vec3f(clamp(q.x, -.5, .5), 1.95, .62); let d2 = dot(to, to) + .3; light += vec3f(1, .86, .66) * ((F.lamps.x + 1.5 * F.lamps.y) * 5 * exp(-(1 - to.y / sqrt(d2)) * 60) / d2); }
  let at = vec2f(end * (hl + hw + .5), side * (hw + .5)); let m = (a + b) * .5 + e * at.x + vec2f(-e.y, e.x) * at.y; o.pos = vec4f(m / hs, .5, 1); o.at = at; o.size = vec2f(hl, hw); o.dist = g.now.z; o.c = vec4f(light, min(hide * 6, .20) * sat(F.rain * 1.6) * edge * smoothstep(.35, 1.0, g.now.z)); return o;
}
@fragment fn rain_fragment(i: RainOut) -> @location(0) vec4f { let along = sat(1 - abs(i.at.x) / (i.size.x + i.size.y)); let across = sat(1 - abs(i.at.y) / i.size.y); let a = i.c.a * across * smoothstep(0, .35, along); if (a < .002 || solid_at(i.pos.xy * X.size.zw) < i.dist) { discard; } return vec4f(i.c.rgb * a, a); }
`,se=`// Part 5: sheets of water out of puddles. The water that a wheel throws away in one moment lies on one line; line after line makes a skin that flies outwards, tears, and falls into threads and drops.
@group(1) @binding(7) var pattern: texture_2d<f32>;                        // four stages of the tearing: make.wgsl
@group(1) @binding(8) var wrap: sampler;
@group(1) @binding(11) var smeared: texture_2d<f32>;                       // the same, smeared along the road
@group(1) @binding(9) var<storage, read> slots: array<Slot>;               // where the wheels were, every 1/120 s; the last four are the wheels right now
@group(1) @binding(10) var<storage, read> strips: array<u32>;              // piece between two moments: older slot, younger slot << 11, layer << 22

const ROWS = 24.0; const TILE = 1.25;
struct SheetOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) way: vec2f, @location(2) c: vec3f, @location(3) water: vec3f, @location(4) dist: f32, @location(5) stage: vec2f, @location(6) @interpolate(flat) shift: f32, @location(7) @interpolate(flat) hurry: f32 }
fn water_at(o: Slot, be: f32, layer: f32) -> Flight { var w = throw_side(o, be, o.side, layer, 0); let air = o.f * (o.v * .12); w.v -= vec3f(air, 0); let s0 = max(length(w.v), .05); return fly(w.p, w.v / s0, s0, air, .27 + .08 * layer, max(X.now - o.t, 0)); }

@vertex fn sheet_vertex(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> SheetOut {
  let s = strips[k]; let o = slots[select(s & 2047u, (s >> 11u) & 2047u, (i & 1u) == 1u)]; let layer = f32((s >> 22u) & 3u); let be = f32(i >> 1u) / ROWS * 1.12 - .03;
  var r: SheetOut; let age = max(X.now - o.t, 0); let q = water_at(o, be, layer); let rel = q.p - V.cam; let g = seen(rel, q.v); let hs = X.size.xy * .5;
  // neighbours along the road and along the line: how much is the skin stretched, how thick is the water that is left
  var n = o; let ds = 1 / 160.0; n.t += ds; n.p += vec3f(o.f, dot(o.f, o.slope)) * (o.v * ds); let a = (water_at(n, be, layer).p - q.p) / max(o.v * ds, .002); let b = (water_at(o, be + .02, layer).p - q.p) / .02;
  let fw = V.viewProjStill * vec4f(rel, 1); let w0 = max(fw.w, .05); let nn = cross(a, b); let open = max(length(nn), .004); let turned = dot(nn, normalize(rel));
  // how much water: less at both ends of the line, with a torn upper edge
  let y = o.side * 9 + 37.7 * (o.side + 2.3 * o.rear) + layer * 5.1; let top = .84 + .24 * noise2(o.t * 17, y) + .22 * noise2(o.t * 52, y + 9) + .12 * noise2(o.t * 110, y + 4); let low = .05 + .06 * noise2(o.t * 23, y + 20) + .06 * noise2(o.t * 70, y + 27); let hem = smoothstep(low - .08, low + .15, be) * smoothstep(top + .10, top - .50, be) * (1.25 - .5 * be);
  let c = q.p - F.carPos; let inside = in_body(vec3f(dot(c, F.carX), dot(c, F.carY), dot(c, F.carZ)));
  r.water = vec3f(o.amount * hem * select(1.0, 0.0, inside || !g.ok) * mix(1, .30, smoothstep(.05, .40, age)) * smoothstep(.85, .30, age) * smoothstep(0, .004, age) * smoothstep(.15, .8, w0), turned, open); r.stage = vec2f(age, length(b)); r.uv = vec2f(o.way, be); r.way = (g.now.xy - g.old.xy) * hs * vec2f(1, -1); r.dist = w0; r.shift = y; r.hurry = 1.7 * smoothstep(5, 17, abs(o.v));
  r.pos = vec4f(fw.xy, .5 * fw.w, fw.w); if (fw.w < .05) { r.pos = vec4f(0, 0, -1, 1); }
  let light = air_light(q.p, rel, q.p.z - o.p.z, .72); let fog = fog_between(V.cam, q.p); r.c = mix(light, fog.sky + fog.sun, fog.amount);
  let uv = vec2f(.5 + g.now.x * .5, .5 - g.now.y * .5); let m = textureSampleLevel(mistLight, linearClamp, uv, 0); if (m.a > .001) { let z = textureSampleLevel(mistWhere, linearClamp, uv, 0).xy / m.a; r.water.x *= exp(-m.a * before(log2(w0) - X.lens.z, z)); }
  return r;
}

const SMEAR = TILE * .25;
/** The torn water at a place of the skin: mean over the pixel and over the way that it moves during the exposure. */
fn torn(uv: vec2f, tall: f32, shift: f32, along: vec2f, across: vec2f) -> vec4f {
  // the pattern keeps its size in the world: while the skin grows, one piece of it becomes two
  let l = log2(max(tall, .02) / TILE); let k = floor(l); let f = smoothstep(.25, .75, l - k); let s0 = vec2f(1 / TILE, exp2(k)); let s1 = vec2f(1 / TILE, exp2(k + 1)); var c = vec4f(0);
  // most cameras move with the car: then the way goes along the road, and the smeared pattern has most of it already
  let bu = abs(along.x); let m = smoothstep(.6 * SMEAR, SMEAR, bu) * (1 - smoothstep(.25, .6, abs(along.y) * tall / max(bu, 1e-4)));
  if (m > 0) { let rest = along * sqrt(max(1 - SMEAR * SMEAR / (bu * bu + 1e-6), .02)); if (f < 1) { c += textureSampleGrad(smeared, wrap, uv * s0 + shift, rest * s0, across * s0) * (m * (1 - f)); } if (f > 0) { c += textureSampleGrad(smeared, wrap, uv * s1 + shift + .37, rest * s1, across * s1) * (m * f); } }
  if (m < 1) { if (f < 1) { c += textureSampleGrad(pattern, wrap, uv * s0 + shift, along * s0, across * s0) * ((1 - m) * (1 - f)); } if (f > 0) { c += textureSampleGrad(pattern, wrap, uv * s1 + shift + .37, along * s1, across * s1) * ((1 - m) * f); } }
  return c;
}

@fragment fn sheet_fragment(i: SheetOut) -> @location(0) vec4f {
  let dx = dpdx(i.uv); let dy = dpdy(i.uv); let f = abs(i.water.y) / i.water.z; let tau = i.water.x / (i.water.z * max(f, .3)); let fold = smoothstep(.10, .85, f); let clear = sat((solid_at(i.pos.xy * X.size.zw) - i.dist) / .06); if (tau * fold * clear < .003) { discard; } let l = length(i.way); let e = select(vec2f(1, 0), i.way / max(l, 1e-4), l > .01); let soft = 1 + X.lens.x * abs(1 / i.dist - X.lens.y) * X.size.x / 2 / V.tanX;
  let along = (dx * e.x + dy * e.y) * max(l, soft); let across = (dy * e.x - dx * e.y) * soft; let c = torn(i.uv, i.stage.y, i.shift * .173, along, across);
  // sheet -> holes -> threads -> drops
  let x = clamp(max(log2(max(i.stage.x, .004) / .018) / 1.15, i.hurry), 0, 3); let k = max(vec4f(0), 1 - abs(vec4f(0, 1, 2, 3) - x)); let mean = dot(k, vec4f(.80, .52, .24, .10));
  let q = dot(c, k) / mean; let t = tau * q * sqrt(q); var a = 1 - exp(-min(t, 6.0)); a *= mix(.72, 1, sat(x)) * fold * clear;
  return vec4f(i.c * (a * (.66 + .42 * min(q, 1.6))), a);
}
`,ce=`// Part 8: steam out of the engine after a blow to the nose. One plume, narrow where it leaks out and wide above: puffs leave one after the other, follow the same air and overlap. Each one is drawn at the full size of the picture, with folds, a lit upper side and an edge that dissolves.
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
`,W=t(),G=W&&i(),K=W?32768:65536,q=W?8192:16384,J=W?81920:163840,le=`const DROPS = ${K}u; const PUFFS = ${q}u; const STREAKS = ${J}u;`,Y=W?.5:1,X=`rg16float`,Z=G?7:6,Q=1024,$=256,ue=9e3,de=class{size;life;total=0;t=[];n=[];constructor(e,t){this.size=e,this.life=t}clear(){this.t.length=this.n.length=0}add(e,t){let n=this.total;for(t&&(this.t.push(e),this.n.push(n),this.total+=t);this.t.length&&this.t[0]<e-this.life;)this.t.shift(),this.n.shift();let r=Math.max(this.t.length?this.n[0]:this.total,this.total-this.size);return[n%this.size,r%this.size,this.total-r]}},et=class{R;emit=new D;skip=0;drops=new de(K,1.6);puffs=new de(q,2.7);f=new Float32Array(72);u=new Uint32Array(this.f.buffer);uniform;jobs;args;compute;birthLayout;drawLayout;streaks;blobs;birth;pipe;blobPipe;mistPipe;streakPipe;sheetPipe;rainPipe;flamePipe;veilPipe;steamPipe;pattern;smeared;folds;wrap;slots;strips;none;light=null;where;groups=new Map;bound=[];busy=!1;alive=[0,0,0];fog=[0,0,0];rain=0;old=[];back=1/60;gain=0;flame=0;length=0;pops=[];at=e();bits;clouds=null;cloudList;constructor(e){this.R=e}async load(e){let t=this.R;this.bits=t.parts.find(e=>e.name===`bits`);let n=t.gpu.device,r=GPUBufferUsage,{tex:i,uni:f,sto:p,rw:m}=c,h=(e,t,r)=>n.createBuffer({label:e,size:t,usage:r});this.uniform=h(`fx`,288,r.UNIFORM|r.COPY_DST),this.jobs=h(`fx jobs`,this.emit.f.byteLength,r.STORAGE|r.COPY_DST),this.args=h(`fx draws`,32,r.STORAGE|r.INDIRECT|r.COPY_DST);let v=h(`fx drops`,K*64,r.STORAGE),y=h(`fx mist`,q*64,r.STORAGE);this.streaks=h(`fx streaks`,J*48,r.STORAGE),this.blobs=h(`fx blobs`,q*48,r.STORAGE),this.slots=h(`fx wheels`,g*16*4,r.STORAGE|r.COPY_DST),this.strips=h(`fx sheets`,_*4,r.STORAGE|r.COPY_DST),this.none=a(n,{w:1,h:1,format:d,label:`fx no bonnet`}),this.cloudList=h(`fx clouds`,2304,r.STORAGE|r.COPY_DST),this.birthLayout=l(t.gpu,`fx birth`,[f(0,!1,4),p(1,4),m(2),m(3)]);let b=l(t.gpu,`fx move`,[f(0,!1,4),p(1,4),m(2),m(3),m(4),m(5),m(6)]);this.drawLayout=l(t.gpu,`fx draw`,[f(0,!1,3),p(1,1),p(2,1),i(3,`depth`,`2d`,2),i(4,`depth`,`2d`,2),i(5,`float`,`2d`,3),i(6,`float`,`2d`,3),i(7,`float`,`2d`,2),c.smp(8),p(9,1),p(10,1),i(11,`float`,`2d`,2),i(12,`float`,`2d`,2)]);let x=(e,t)=>({binding:e,resource:{buffer:t}});this.birth=n.createBindGroup({label:`fx birth`,layout:this.birthLayout,entries:[x(0,this.uniform),x(1,this.jobs),x(2,v),x(3,y)]}),this.compute=n.createBindGroup({label:`fx move`,layout:b,entries:[x(0,this.uniform),x(1,this.cloudList),x(2,v),x(3,y),x(4,this.streaks),x(5,this.blobs),x(6,this.args)]});let S=`${u}
${le}
${ne}
`,C=o(n,S+ee,`fx birth`),w=o(n,`${S}${H}
${ie}
${te}`,`fx move`),T=o(n,`${S}${H}
${re}
${se}
${oe}
${ae}
${ce}`,`fx draw`),E=e=>n.createPipelineLayout({bindGroupLayouts:[t.frameLayout,e]}),D=(e,t,r)=>n.createComputePipelineAsync({label:t,layout:E(r),compute:{module:e,entryPoint:t}}),O=e=>({srcFactor:`one`,dstFactor:e}),k=(e,t,r,i)=>n.createRenderPipelineAsync({label:t,layout:E(this.drawLayout),vertex:{module:T,entryPoint:e},fragment:{module:T,entryPoint:t,targets:r},primitive:{topology:i}}),A={color:O(`one`),alpha:O(`one`)},j=e=>({format:s,writeMask:7,blend:{color:O(e),alpha:O(`one`)}}),[M,N,P,F,I,L,R,z,B,V,U,W,G,Y]=await Promise.all([D(C,`birth_drops`,this.birthLayout),D(C,`birth_puffs`,this.birthLayout),D(w,`move_drops`,b),D(w,`move_puffs`,b),D(w,`move_clouds`,b),D(w,`settle`,b),k(`blob_vertex`,`blob_fragment`,[{format:s,blend:A},{format:X,blend:A}],`triangle-strip`),k(`over_vertex`,`mist_over`,[j(`src-alpha`)],`triangle-list`),k(`streak_vertex`,`streak_fragment`,[j(`one-minus-src-alpha`)],`triangle-strip`),k(`sheet_vertex`,`sheet_fragment`,[j(`one-minus-src-alpha`)],`triangle-strip`),k(`rain_vertex`,`rain_fragment`,[j(`one-minus-src-alpha`)],`triangle-strip`),k(`flame_vertex`,`flame_fragment`,[j(`one`)],`triangle-strip`),k(`over_vertex`,`veil_fragment`,[{format:s,blend:A},{format:X,blend:A}],`triangle-list`),k(`steam_vertex`,`steam_fragment`,[j(`one-minus-src-alpha`)],`triangle-strip`),this.tear()]);this.pipe={birthDrops:M,birthPuffs:N,moveDrops:P,movePuffs:F,moveClouds:I,settle:L},this.blobPipe=R,this.mistPipe=z,this.streakPipe=B,this.sheetPipe=V,this.rainPipe=U,this.flamePipe=W,this.veilPipe=G,this.steamPipe=Y,this.hook()}async tear(){let e=this.R.gpu.device,t=o(e,U,`fx pattern`),n=(t,n,r=Q)=>e.createTexture({label:n,size:[t,r],format:`rgba8unorm`,mipLevelCount:8,usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.TEXTURE_BINDING}),r=(e,t)=>e.createView({baseMipLevel:t,mipLevelCount:1});this.pattern=n(Q,`fx pattern`),this.smeared=n(Q/4,`fx pattern, smeared`),this.folds=n($,`fx folds`,$),this.wrap=e.createSampler({label:`fx wrap`,addressModeU:`repeat`,addressModeV:`repeat`,magFilter:`linear`,minFilter:`linear`,mipmapFilter:`linear`,maxAnisotropy:12});let i=await Promise.all([`make`,`smear`,`half`,`folds`].map(n=>e.createComputePipelineAsync({label:`fx ${n}`,layout:`auto`,compute:{module:t,entryPoint:n}}))),a=e.createCommandEncoder({label:`fx pattern`}),s=(t,n,r,i,o)=>{let s=a.beginComputePass();s.setPipeline(t),s.setBindGroup(0,e.createBindGroup({layout:t.getBindGroupLayout(0),entries:[{binding:0,resource:n},...o?[{binding:1,resource:o}]:[]]})),s.dispatchWorkgroups(Math.ceil(r/8),Math.ceil(i/8)),s.end()};s(i[0],r(this.pattern,0),Q,Q),s(i[1],r(this.smeared,0),Q/4,Q,r(this.pattern,0)),s(i[3],r(this.folds,0),$,$);for(let e of[this.pattern,this.smeared,this.folds])for(let t=1;t<8;t++)s(i[2],r(e,t),e.width>>t,e.height>>t,r(e,t-1));e.queue.submit([a.finish()])}hook(){this.R.before.push((e,t)=>this.early(e,t));let e=this.bits;e&&(e.held=!0),this.R.over.push((t,n,r,i)=>{this.late(t,n,r,i)||e?.over(t,r,i)})}reset(){this.emit.reset(),this.drops.clear(),this.puffs.clear()}early(e,t){let n=this.R,r=n.gpu.queue,i=this.emit;this.busy=!1;for(let e of this.old.splice(0))e.destroy();if(!t.state)return;i.room=Math.min(Y,(t.lodScale||1)**-1.5),i.step(t),i.fresh&&(this.drops.clear(),this.puffs.clear());let a=this.alive=this.drops.add(i.now,i.drops),o=this.fog=this.puffs.add(i.now,i.puffs),s=this.rain=this.skip&4?0:Math.round(ue*i.room*Math.min(1,t.rain*1.25)),c=this.smoke(t);if(!a[2]&&!o[2]&&!i.stripCount&&!s&&!c&&!this.clouds?.steam.n)return;if(this.busy=!0,i.dropJobs&&r.writeBuffer(this.jobs,0,i.f,0,i.dropJobs*24),i.puffJobs&&r.writeBuffer(this.jobs,61440,i.f,15360,i.puffJobs*24),r.writeBuffer(this.args,0,new Uint32Array([4,0,0,0,4,0,0,0])),i.stripCount&&r.writeBuffer(this.strips,0,i.strips,0,i.stripCount),i.fresh1-i.fresh0>=256||i.fresh)r.writeBuffer(this.slots,0,i.slots);else{let e=(i.fresh0+1)%256,t=i.fresh1-i.fresh0,n=Math.min(t,256-e);n>0&&r.writeBuffer(this.slots,e*64*4,i.slots,e*64,n*64),t>n&&r.writeBuffer(this.slots,0,i.slots,0,(t-n)*64),r.writeBuffer(this.slots,65536,i.slots,16384,64)}let l=[n.main.slot*512],u=n.timer,d=e.beginComputePass({label:`fx move`,timestampWrites:u.pass(`fx move`)}),f=(e,t)=>{t&&!(this.skip&16)&&(d.setPipeline(e),d.dispatchWorkgroups(Math.ceil(t/64)))};if(d.setBindGroup(0,n.group,l),d.setBindGroup(1,this.birth),f(this.pipe.birthDrops,i.drops),f(this.pipe.birthPuffs,i.puffs),d.setBindGroup(1,this.compute),f(this.pipe.moveDrops,this.skip&1?0:a[2]),f(this.pipe.movePuffs,this.skip&2?0:o[2]),f(this.pipe.moveClouds,c),f(this.pipe.settle,1),this.bits?.move(d),d.end(),!this.light||this.skip&32)return;let p=e.beginRenderPass({label:`fx mist`,colorAttachments:[this.light,this.where].map(e=>({view:e.createView(),loadOp:`clear`,storeOp:`store`,clearValue:[0,0,0,0]})),timestampWrites:u.pass(`fx mist`)});p.setBindGroup(0,n.group,l),p.setBindGroup(1,this.groups.get(`blobs`)),p.setPipeline(this.blobPipe),p.drawIndirect(this.args,16),i.veil>.05&&!t.cockpit&&!(this.skip&2)&&(p.setPipeline(this.veilPipe),p.draw(3)),p.end()}smoke(e){let t=e.damage,r=e.state;if(this.clouds&&(this.clouds.steam.n=0),!t||!t.state.bursts.length||!n.last||this.skip&256)return 0;let i=this.clouds??=new V(n.last);return i.list(t,e.rain,e.camera,Math.hypot(r.vx,r.vy)),i.length&&this.R.gpu.queue.writeBuffer(this.cloudList,0,i.f,0,i.length*24),i.parcels}late(e,t,n,r){if(!this.busy||this.skip&64)return!1;let i=this.R,a=this.emit,o=this.rain,s=[i.main.slot*512],c=i.timer,l=this.clouds?.steam.n??0;this.sizes(n,r),this.write(t,this.alive,this.fog,n);let u=e.beginRenderPass({label:`fx over`,colorAttachments:[{view:n.createView({baseMipLevel:0,mipLevelCount:1}),loadOp:`load`,storeOp:`store`}],timestampWrites:c.pass(`fx over`)});return u.setBindGroup(0,i.group,s),u.setBindGroup(1,this.groups.get(`over`)),this.length>.02&&!t.cockpit&&(u.setPipeline(this.flamePipe),u.draw(4)),this.skip&128||(u.setPipeline(this.mistPipe),u.draw(3)),l&&(u.setPipeline(this.steamPipe),u.draw(4,l)),a.stripCount&&!(this.skip&8)&&(u.setPipeline(this.sheetPipe),u.draw(50,a.stripCount)),u.setPipeline(this.streakPipe),u.drawIndirect(this.args,0),o&&(u.setPipeline(this.rainPipe),u.draw(4,o)),this.bits?.fly(u,r,[this.light,this.where]),u.end(),!0}sizes(e,t){let n=this.R,r=n.gpu.device,i=[e,t,n.t.depth,e.width,e.height];if(this.light&&i.every((e,t)=>e===this.bound[t]))return;this.bound=i;let o=Math.ceil(e.width/Z),c=Math.ceil(e.height/Z);this.light&&this.light.width===o&&this.light.height===c||(this.light&&this.old.push(this.light,this.where),this.light=a(r,{w:o,h:c,format:s,label:`fx mist`}),this.where=a(r,{w:o,h:c,format:X,label:`fx mist, distance`}));let l=(e,t,n,i)=>r.createBindGroup({label:`fx draw`,layout:this.drawLayout,entries:[{binding:0,resource:{buffer:this.uniform}},{binding:1,resource:{buffer:this.streaks}},{binding:2,resource:{buffer:this.blobs}},{binding:3,resource:n.createView()},{binding:4,resource:i.createView()},{binding:5,resource:e.createView()},{binding:6,resource:t.createView()},{binding:7,resource:this.pattern.createView()},{binding:8,resource:this.wrap},{binding:9,resource:{buffer:this.slots}},{binding:10,resource:{buffer:this.strips}},{binding:11,resource:this.smeared.createView()},{binding:12,resource:this.folds.createView()}]});this.groups.set(`blobs`,l(n.white,n.white,this.none,this.none)),this.groups.set(`over`,l(this.light,this.where,n.t.depth,t??this.none))}write(e,t,r,i){let a=this.R,o=this.f,s=this.u,c=a.main.data,l=e.state,u=this.emit,d=e.car,f=i.width,p=i.height;e.dt>0&&!c.jumped&&!e.cut?(o.set(c.f.subarray(32,48),0),o.set(c.f.subarray(68,71),16),this.back=e.dt,this.gain=e.shutter/Math.max(e.dt,1/240)):(o.set(c.f.subarray(16,32),0),o[16]=o[17]=o[18]=0,this.back=Math.max(e.shutter,1e-4),this.gain=+(e.shutter>0)),o[19]=u.now;let m=n.last,h=m?m.sample(e.sd[0],this.at).heading:l.yaw,g=Math.sin(h),_=Math.cos(h);o[20]=g,o[21]=_,o[22]=this.back,o[23]=this.gain,o.set([f,p,1/f,1/p,a.t.depth.width,a.t.depth.height,e.near??.08,.04,l.vx,l.vy,l.vz,0],24),s.set([u.drops,t[0],t[1],t[2],u.puffs,r[0],r[1],r[2],u.dropJobs,u.puffJobs,640,this.clouds?.length??0],36),o.set([this.light.width,this.light.height,1/this.light.width,1/this.light.height],48);let v=e.camera,y=e.cockpit?30:Math.max(Math.hypot(v[12]-d[12],v[13]-d[13],v[14]-d[14])-1,2),b=Math.max(Math.hypot(v[12]-d[12],v[13]-d[13],v[14]-d[14]),1);(u.fresh||e.cut)&&(this.pops.length=0);for(let t of e.events??[])t.type===`backfire`&&this.pops.push({t:u.now,size:.26+.5*t.strength});this.pops=this.pops.filter(e=>u.now>=e.t&&u.now-e.t<.14),this.length=this.flame=0;for(let e of this.pops){let t=(u.now-e.t)/.14,n=(u.now-e.t)/.045;this.length=Math.max(this.length,e.size*(1-t*t)),this.flame=Math.max(this.flame,e.size*.36*(1-n*n))}o.set([.0024/e.tanX,1/y,e.cockpit?2.3:Math.log2(b),this.flame>.02?this.flame:0,this.length,Math.floor(u.now*60)%97*1.37,1,u.room],52);let x=Math.hypot(l.vx,l.vy);o.set([u.veil/Math.max(x,6),Math.max(-.05,Math.min(.05,l.yawRate/Math.max(x,6))),x,1.1+Math.min(Math.max(x,6)*1.1,26)],60);let S=this.clouds?.steam;S?.n&&o.set([S.since,S.leak,S.life,l.yawRate,S.x,S.open,+!!e.cockpit,S.n],64),this.R.gpu.queue.writeBuffer(this.uniform,0,o)}};export{et as Effects};