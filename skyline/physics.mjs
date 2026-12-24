// Skyline Drive uses Trollvei 84's actual Car and Driver. The adapter below
// replaces the packed stage with a moving patch of the Park Explore GIS.
// Original solver © 2026 @matthewabides (MIT, see physics-core.mjs).
import { CAR, Car, Driver, DT, newInput } from './physics-core.mjs';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const unit = x => clamp(x, 0, 1);
const terrainTicks = Math.round(1 / (60 * DT));
const empty = {};

// A planar footprint with one twist term fits the four tyre contacts exactly.
// 4 terrain probes plus up to 2 road queries at 60 Hz instead of 16 taps
// and several collider queries at 480 Hz.
// Stored in a temporary horizontal frame aligned with the body. Local s,d
// point forwards and to the right. In Park x is east and s is north.
class WheelPatch {
  constructor(at) {
    this.at = at;
    this.solids = [];
    this.contacts = Array.from({length:4}, () => ({}));
  }

  solidsNear(x, y, radius, out) { out.length = 0; }

  refresh(x, s, yaw, wet) {
    this.x = x;
    this.y = s;
    this.yaw = yaw;
    const sin = this.dx = Math.sin(yaw), cos = this.ds = Math.cos(yaw);
    const p = this.car.p;
    const road = this.contacts;
    for (let i=0; i<4; ++i) {
      const d = this.car.wx[i], f = this.car.wy[i];
      const v = this.at(x + f*sin + d*cos, s + f*cos - d*sin);
      const w = road[i];
      w.y = v.y;
      w.surface = v.surface;
      const trail = v.surface === 'trail' || v.surface === 'dirt';
      const verge = v.surface === 'grass' || v.surface === 'mud';
      const rain = v.sheltered ? 0 : wet;
      w.dirt = trail ? 1 : verge ? .85 : v.surface === 'rock' ? .4 : 0;
      w.soft = v.surface === 'mud' ? 1 : verge ? .38 + .24*rain : trail ? .11*rain : 0;
      // Metres of standing water, not a second friction multiplier. The
      // original tyre solver applies spray drag and high-speed aquaplaning.
      w.water = clamp(v.water ?? rain * (.002 + .010*unit(v.puddle ?? 0)), 0, .024);
      w.patch = unit(v.patch ?? 0);
    }
    const a = road[0].y, b = road[1].y, c = road[2].y, d = road[3].y;
    this.z = (a+b+c+d)*.25;
    this.grade = (a+b-c-d)*.5/p.wheelbase;
    this.bank = (b+d-a-c)*.25/p.trackHalf;
    this.twist = (b-a-d+c)/(2*p.trackHalf*p.wheelbase);
    const g = this.car;
    g.s = g.d = 0;
    // During the next eight substeps the driver's one look-ahead query
    // points down the road. Off road use the direction of travel so that
    // the driver can still catch a slide without following an invisible lane.
    const v = Math.hypot(g.vel[0], g.vel[1]);
    this.lookX = v > 1 ? g.vel[0]/v : sin;
    this.lookS = v > 1 ? g.vel[1]/v : cos;
    if (v > 3 && this.at.roadAt && road.some(onAsphalt)) {
      const far = clamp(5 + v*.55, 7, 26);
      const hint = this.at.roadAt(x + far*this.lookX, s + far*this.lookS);
      if (!hint || Math.abs(hint.offset) > 8 || !Number.isFinite(hint.edge)) return;
      const sign = Math.sign(hint.dx*this.lookX + hint.ds*this.lookS);
      if ((hint.dx*sin + hint.ds*cos)*sign < .75) return;
      const here = this.at.roadAt(x, s);
      const keep = clamp((here?.offset ?? 0)*.85, 1.35-hint.edge, hint.edge-1.35);
      this.lookX = (hint.x + hint.ds*keep - x)/far;
      this.lookS = (hint.s - hint.dx*keep - s)/far;
    }
  }

  sample(s, out) {
    // Driver.look requests 7–26 m ahead. The car itself never travels
    // more than a metre inside a patch between terrain refreshes.
    const ahead = s > 4;
    out.x = this.x + s*(ahead ? this.lookX : this.dx);
    out.y = this.y + s*(ahead ? this.lookS : this.ds);
    out.z = this.z + s*this.grade;
    out.heading = this.yaw;
    out.edgeL = out.edgeR = 3.75;
    out.curvature = 0;
    return out;
  }

  project(x, y, previous, out) {
    const u = x - this.x, v = y - this.y;
    out.s = u*this.dx + v*this.ds;
    out.d = u*this.ds - v*this.dx;
    return out;
  }

  height(s, d) {
    return this.z + s*this.grade + d*(this.bank + s*this.twist);
  }

  surface(s, d) {
    return this.contacts[(s < 0 ? 2 : 0) + (d > 0 ? 1 : 0)];
  }
}
function onAsphalt(contact) { return !contact.dirt; }

export class SkylineDrive {
  constructor(sample) {
    this.track = new WheelPatch(sample);
    // The stock tarmac is damp. Give dry asphalt more bite and rain a
    // slightly lower peak, independently of any individual puddles.
    const params = {...CAR, tarmac:{...CAR.tarmac}};
    this.car = this.track.car = new Car(this.track, params);
    this.driver = new Driver(this.car);
    this.input = newInput();
    this.mode = { gearbox:'auto', help:.88, analogSteer:false, analogPedals:false };
    this.state = { wheels:Array.from({length:4}, () => ({})) };
    this.wheels = this.state.wheels;
    this.tyres = Array.from({length:4}, () => ({pressure:1}));
  }

  reset(x, s, heading=0, velocity=0) {
    const car = this.car;
    this.tick = this.remaining = 0;
    car.vel.fill(0);
    this.track.refresh(x, s, -heading, 0);
    car.place(0, 0, 0, velocity);
    car.t = 0;
    car.spin.fill(0);
    // Car.place resets the chassis. Contact caches, however, are normally
    // filled on the following tick, so seed them for a paused start frame.
    const sin = this.track.dx, cos = this.track.ds;
    for (let i=0; i<4; i++) {
      const contact = this.track.contacts[i];
      car.cx[i] = x + car.wy[i]*sin + car.wx[i]*cos;
      car.cy[i] = s + car.wy[i]*cos - car.wx[i]*sin;
      car.cz[i] = contact.y;
      car.water[i] = contact.water;
      car.dirt[i] = contact.dirt;
      car.soft[i] = contact.soft;
    }
    this.heading = heading;
    car.events.length = 0;
    this.driver.reset();
    if (velocity < 0) {
      this.driver.reverse = true;
      car.drive.reset(Math.max(CAR.idle, -velocity*8200/CAR.topReverse), -1);
    }
    return this.read();
  }

  // dt in seconds. Positive steering turns right. Brake held after coming
  // to a stop engages reverse. Set analog for a slider instead of keys.
  update(dt, controls=empty, wet=0) {
    const input = this.input, car = this.car;
    input.steer = clamp(controls.steer ?? 0, -1, 1);
    input.throttle = unit(controls.throttle ?? 0);
    input.brake = unit(controls.brake ?? 0);
    input.handbrake = unit(controls.handbrake ?? 0);
    this.mode.analogSteer = !!controls.analog;
    wet = unit(wet);
    car.p.tarmac.mu = CAR.tarmac.mu + .105 - .222*wet;
    // Limit a background-tab resume to 48 fixed steps. The fractional
    // remainder makes the same inputs at 30, 60 and 120 fps reproducible.
    this.remaining += clamp(dt, 0, .1);
    car.events.length = 0;
    while (this.remaining + 1e-10 >= DT) {
      this.remaining -= DT;
      if (this.tick++ % terrainTicks === 0)
        this.track.refresh(car.pos[0], car.pos[1], car.yaw, wet);
      const pedals = this.driver.step(input, this.mode);
      // Hill hold while stopped. Do this *after* driver input so it can't
      // be interpreted as pressing the reverse key.
      if (!input.throttle && !input.brake && Math.abs(car.speed) < .2 && Math.abs(car.sideSpeed) < .2)
        pedals.brake = pedals.rear = pedals.clutch = 1;
      car.step(pedals);
    }
    return this.read();
  }

  read() {
    const v = this.state, car = this.car;
    car.write(v);
    this.x = v.x;
    this.s = v.y;
    this.y = v.z;
    this.velocity = v.speed;
    this.speed = Math.abs(v.speed);
    // A smoothed chase camera can cross the southerly ±π bearing on
    // Skyland's first bend without rotating all the way round.
    const error = -v.yaw - this.heading;
    this.heading += Math.atan2(Math.sin(error), Math.cos(error));
    this.yawRate = -v.yawRate;
    this.pitch = v.pitch;
    this.roll = -v.roll;
    this.verticalSpeed = v.vz;
    this.ax = v.ax;
    this.ay = v.ay;
    this.rpm = v.rpm;
    this.gear = v.gear;
    this.steer = car.steerNow;
    this.slip = Math.atan2(car.sideSpeed, Math.max(this.speed, 1));
    this.heave = this.wheelSpin = 0;
    for (let i=0; i<4; ++i) {
      const wheel = v.wheels[i], contact = this.tyres[i];
      this.wheelSpin += .25*wheel.spin;
      this.heave -= .25*wheel.heave;
      // Park's garage takes a roll multiplier plus excess tread speed,
      // rather than the absolute wheel angle used by the rally solver.
      const tread = wheel.spinVel*car.p.tyreR;
      contact.spin = this.speed > .5 ? clamp(tread/v.speed,-2,3) : 1;
      contact.digSpeed = tread-v.speed*contact.spin;
      contact.load = wheel.load/((car.p.bodyMass+4*car.p.cornerMass)*9.81);
      contact.surface = wheel.contact ? this.track.contacts[i].surface : 'air';
    }
    return this;
  }

  // Call after createTourCar().update(). The root already carries sprung
  // body pitch and roll. Use real hub travel instead of adding a second
  // layer of the garage's procedural brake dive and cornering lean.
  applySuspension(model) {
    if (this.rig?.root !== model.root) {
      const group = model.root.children[0];
      const hubs = group.children.filter(o=>o.name==='Steering'||o.name==='Rear axle');
      this.rig = { root:model.root, group, hubs, rest:hubs.map(o=>o.position.y),
        body:group.getObjectByName('Coachwork') };
    }
    const { group, hubs, rest, body } = this.rig;
    if (!body || hubs.length !== 4) return;
    body.rotation.x = body.rotation.z = 0;
    for (let i=0; i<4; ++i) {
      hubs[i].position.y = rest[i]+this.wheels[i].heave;
      if (i<2) hubs[i].rotation.y = -this.wheels[i].steer;
    }
    group.userData.syncSuspension?.();
  }
}
