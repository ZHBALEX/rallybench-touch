/** Everything that is not the engine: tyres on the wet road, water, stones, suspension, loose trim, wind, rain, wiper, scrapes (blows: crash.ts). The formulas are those of sound_road.py of the film, but the car is driven live.
 *  Every source goes to places in the cabin, or to places on the car for a listener outside, or (for the 80 ms of a camera change) to both. */
import { Biquad, BLOCK, design, Partials, Rand, type Sampler, Slow, type SoundSet, SR, Tape, Voice } from './dsp.ts';
import { C, EV, MADE } from './controls.ts';
import type { Kit } from './kit.ts';

/** Places. Up to `windR` in the cabin, then on the car as seen from outside, then the wood around a listener outside. */
export const BUS = { clatter: 0, bang: 1, fl: 2, fr: 3, rl: 4, rr: 5, floor: 6, belt: 7, box: 8, roof: 9, glass: 10, windL: 11, windR: 12, front: 13, rear: 14, body: 15, woodL: 16, woodR: 17, count: 18 } as const;

const DT = BLOCK / SR, TREAD = 38 / (2 * Math.PI * .325), LATE = 330;
/** Loudness of what the film did not have; everything else comes from the film's mix. */
export const OWN: Record<'mud' | 'grass' | 'scrape' | 'shift' | 'lever' | 'clod' | 'wind', number> = { mud: .030, grass: .024, scrape: .10, shift: .18, lever: .17, clod: .45, wind: .30 };

/** Low pass of first or second order for curves that move once per block. */
const curve = (f: number, order: 1 | 2) => { const k = Math.tan(Math.PI * f * DT), q = Math.SQRT2, d = 1 / (1 + q * k + k * k); return new Biquad(order === 1 ? [k / (1 + k), k / (1 + k), 0, (k - 1) / (1 + k), 0] : [k * k * d, 2 * k * k * d, k * k * d, 2 * (k * k - 1) * d, (1 - q * k + k * k) * d]); };
const zero = (x: number) => (x > 1e-4 ? x : 0);

/** One wheel in water: the jet against the floor, what still runs off, the first slap. */
class Splash {
  private a = curve(13, 2); private b = curve(2.6, 1); private c = curve(22, 1); private d = curve(5, 1); private burst = 0; private rise = 0; body = 0; top = 0;
  slap(a: number) { this.burst = Math.max(this.burst, a); this.rise = 0; }
  next(e: number) { this.rise = Math.min(1, this.rise + DT / .004); const u = this.c.step(this.burst * this.rise); this.burst *= Math.exp(-DT / .070); if (this.burst < 1e-5) this.burst = 0; const low = this.b.step(e); this.body = zero(this.a.step(e) + .75 * Math.max(low - .25 * e, 0) + .55 * u); this.top = zero(this.d.step(this.body)); }
}

export class Road {
  /** which of the two worlds is heard */
  cabin = true; outside = false;
  private kit: Kit; private G: Record<string, number>; private s: Sampler; private r = new Rand(77); private bus: Float32Array[]; private tapes: Tape[] = []; private heads = new Map<string, Tape>();
  /** slow random curves: 0,1 hiss, 2,3 roar, 4,5 pitch of the tread, 6,7 its strength, 8 … 11 water, 12 scrub, 13 … 18 wind, 19,20 wiper, 21,22 wood, 23 scrape, 24,25 mud */
  private n = new Slow([9, 9, 7, 7, 6, 6, 12, 12, 11, 11, 11, 11, 8, 1.3, 6, 1.3, 6, 1.3, 6, 9, 30, .35, .25, 34, 5, 5], 91);
  // voices of the cabin, by wheel; of the car seen from outside, by axle
  private hiss: Voice[]; private roar: Voice[]; private cave: Voice[]; private wash: Voice[][]; private patter: Voice[]; private mud: Voice[]; private grass: Voice[]; private oHiss: Voice[]; private oRoar: Voice[]; private oCave: Voice[]; private oWash: Voice[][]; private oMud: Voice[]; private oGrass: Voice[];
  private scrub: Voice; private oScrub: Voice[]; private tremble: Voice; private drum: Voice; private wind: Voice[]; private roofFine: Voice; private glassFine: Voice; private rub: Voice[]; private motor: Voice; private scrape: Voice[]; private oScrape: Voice; private leaf: Voice[]; private breeze: Voice[];
  private tread = [new Partials([70, 120, 170], .05, 61), new Partials([70, 120, 170], .05, 62)]; private tone = new Float32Array(BLOCK); private ring = [new Float32Array(1024), new Float32Array(1024)]; private at = 0; private toneG = new Float64Array(6); private U = new Float64Array(4);
  private wet = new Float64Array(4).fill(.55); private splash = [0, 1, 2, 3].map(() => new Splash()); private tear = curve(6, 1); private judder = 0; private rasp = 0; private raspSide = 0; private rain = 0;
  private K: Record<string, SoundSet> = {};

  constructor(kit: Kit, sampler: Sampler) {
    this.kit = kit; this.G = kit.g; this.s = sampler; const B = this.bus = sampler.bus; for (const k in kit.meta.kernels) this.K[k] = sampler.set(k);
    const v = (colour: string, start: number, bus: number, late = 0) => new Voice(this.head(colour, start), B[bus], late), wheels = [0, 1, 2, 3], axles = [0, 1];
    // the right wheel of an axle runs over the same road a little later: the same noise, 7 ms behind
    this.hiss = wheels.map(i => v('hiss_in', (i >> 1) * .5, BUS.fl + i, i & 1 ? LATE : 0)); this.roar = wheels.map(i => v('roar_in', (i >> 1) * .5, BUS.fl + i, i & 1 ? LATE : 0)); this.cave = wheels.map(i => v(`cav${i >> 1}_in`, 0, BUS.fl + i, i & 1 ? LATE : 0));
    this.wash = [0, 1, 2].map(k => wheels.map(i => v(`wash${k}_in`, i * .23, BUS.fl + i))); this.mud = wheels.map(i => v('mud', i * .21, BUS.fl + i)); this.grass = wheels.map(i => v('grass', i * .21, BUS.fl + i));
    this.oHiss = axles.map(a => v('hiss', a * .5, BUS.front + a)); this.oRoar = axles.map(a => v('roar', a * .5, BUS.front + a)); this.oCave = axles.map(a => v('cav' + a, 0, BUS.front + a)); this.oWash = [0, 1, 2].map(k => axles.map(a => v('wash' + k, a * .41, BUS.front + a))); this.oMud = axles.map(a => v('mud', a * .42, BUS.front + a)); this.oGrass = axles.map(a => v('grass', a * .42, BUS.front + a));
    // drops against the sheet metal of the arches: thousands per second, so they are a loop; the way through the metal and the lift above 1.5 kHz are filters
    const drops = kit.patter('patter', 9000, .45), dull = [design.lp1(4500), design.lp1(4500), design.shelf(1500, 2)]; for (const c of dull) new Biquad(c).run(drops, drops, drops.length); this.patter = wheels.map(i => { const t = new Tape(drops, i * 30011); this.tapes.push(t); return new Voice(t, B[BUS.fl + i]); });
    this.scrub = v('scrub_in', 0, BUS.floor); this.oScrub = axles.map(a => v('scrub', a * .5, BUS.front + a)); this.tremble = v('tremble', 0, BUS.floor); this.drum = v('drum', 0, BUS.floor);
    this.wind = [v('wind', 0, BUS.windL), v('wind', .33, BUS.windR), v('wind', .66, BUS.windL), v('wind', .66, BUS.windR)]; this.roofFine = v('roofFine', 0, BUS.roof); this.glassFine = v('glassFine', 0, BUS.glass); this.rub = [0, 1, 2].map(k => v('rub' + k, k * .2, BUS.glass)); this.motor = v('motor', 0, BUS.glass);
    this.scrape = [v('scrape', 0, BUS.fl), v('scrape', 0, BUS.fr), v('scrape', .4, BUS.rl), v('scrape', .4, BUS.rr)]; this.oScrape = v('scrape', .2, BUS.body);
    const wide = (colour: string) => [v(colour, 0, BUS.woodL), v(colour, .33, BUS.woodR), v(colour, .66, BUS.woodL), v(colour, .66, BUS.woodR)]; this.leaf = wide('leaf'); this.breeze = wide('breeze');
  }
  private head(colour: string, start: number) { const k = colour + start; let t = this.heads.get(k); if (!t) { t = this.kit.tape(colour, start); this.heads.set(k, t); this.tapes.push(t); } return t; }

  /** One of the variants of a short sound, into the cabin with gain a and outside with gain b. */
  private play(name: string, cabin: number, a: number, car: number, b: number, late = 0) { const q = this.K[name], i = this.r.int(q.count); if (this.cabin && a > 0) this.s.play(q, i, cabin, a, late); if (this.outside && b > 0) this.s.play(q, i, car, b, late); }

  /** Belt buckles, door cards, the lamp of the co-driver: two to six hits, faster and weaker. */
  private rattle(a: number, late = 0) { const r = this.r, g = this.G.trim; let q = late + r.range(.002, .02), d = r.range(.018, .05); for (let k = 2 + r.int(5); k > 0; k--) { const e = a * r.range(.4, 1) * g; this.play('metal', BUS.belt, .5 * e, BUS.body, 0, q * SR); this.play('card', BUS.belt, .8 * e, BUS.body, 0, (q + .004) * SR); q += d; d *= r.range(.6, .95); a *= .72; } }

  event(type: number, s: number, side: number, wheel: number) {
    const G = this.G, r = this.r, i = wheel >= 0 ? wheel : side < 0 ? 0 : 1, a = i >> 1;
    if (type === EV.splash) { const e = 1.25 * Math.pow(Math.max(s, 0), .8); this.play('thump', BUS.fl + i, e * G.water, BUS.front + a, e * (a ? G.oWater1 : G.oWater0)); this.splash[i].slap(e); }
    else if (type === EV.knock || type === EV.bang) { const e = Math.pow(type === EV.bang ? .3 + 2.7 * s : s, 1.15); this.play('knock', BUS.floor, e * G.knock, BUS.body, e * G.oKnock); }
    else if (type === EV.rattle) this.rattle(s);
    else if (type === EV.land) { const e = Math.min(.35 + .9 * s, 1.3); this.play('land', BUS.floor, e * G.land, BUS.body, e * G.oLand); this.rattle(.6 + s, .03); }
    else if (type === EV.scrape) { this.rasp = Math.max(this.rasp, (.25 + s) * (wheel === MADE.stone || wheel === MADE.road || wheel === MADE.metal ? 1.2 : wheel === MADE.earth || wheel === MADE.soft ? .4 : .5)); this.raspSide = side; }
    else if (type === EV.shiftUp || type === EV.shiftDown) this.play('shift', BUS.box, OWN.shift * r.range(.85, 1.15), BUS.body, OWN.shift * .15, (type === EV.shiftUp ? .022 : .070) * SR);
    else if (type === EV.lever) this.play('lever', BUS.box, OWN.lever * s, BUS.body, 0);
    else if (type === EV.flip) this.play('flip', BUS.glass, s * r.range(.85, 1.1) * G.tick, BUS.body, 0);
  }

  /** One block, `at` samples into the frame. x = the row of controls at the end of the block. */
  block(x: Float64Array, at: number) {
    const G = this.G, r = this.r, n = this.n.v, v = Math.max(x[C.speed], 0), V = v / 28, V2 = V * V, V14 = Math.pow(V, 1.4), V15 = Math.pow(V, 1.5), V16 = Math.pow(v / 27, 1.6), stoneRate = Math.pow(v / 27, 1.3) * DT, stoneGain = Math.pow(v / 27, 1.2), inn = this.cabin, out = this.outside, U = this.U; this.n.next(); let shake = 0, mudOut = 0;
    for (let a = 0; a < 2; a++) {
      let hiss = 0, roar = 0, cave = 0, tone = 0, w0 = 0, w1 = 0, w2 = 0, soft2 = 0; const back = a ? .7 : 1, gHiss = (a ? G.hiss1 : G.hiss0) * G.tyres, gRoar = (a ? G.roar1 : G.roar0) * G.tyres;
      for (let i = 2 * a; i < 2 * a + 2; i++) {
        const c = x[C.touch + i], ld = Math.min(x[C.load + i], 2.2), dirt = x[C.dirt + i], soft = x[C.soft + i], hard = c * (1 - .85 * soft); this.wet[i] += (Math.sqrt(.0011 + x[C.wet + i]) / .06 - this.wet[i]) * .09;
        // ---- film of water, tread, air in the tyre
        const h = V2 * (.45 + .55 * this.wet[i]) * hard * (1 + .12 * n[a]), o = V15 * (.35 + .65 * Math.pow(ld, .7)) * c * (1 + .9 * dirt) * (1 - .3 * soft) * (1 + .16 * n[2 + a]), q = V * ld * hard; U[i] = V14 * Math.pow(ld, .6) * hard * Math.max(0, 1 + .3 * n[6 + a]); hiss += h; roar += o; cave += q; tone += U[i];
        if (inn) { this.hiss[i].to(at, h * gHiss); this.roar[i].to(at, o * gRoar); this.cave[i].to(at, q * gRoar); }
        // ---- standing water
        const S = this.splash[i]; S.next(x[C.pool + i] * V16); const lump = Math.exp(.14 * n[8 + i]), b = S.body * lump, t = S.top * lump, p0 = b, p1 = .8 * b + .3 * t, p2 = .4 * b + .9 * t; w0 += p0; w1 += p1; w2 += p2;
        if (inn) { this.wash[0][i].to(at, p0 * G.water); this.wash[1][i].to(at, p1 * G.water); this.wash[2][i].to(at, p2 * G.water); this.patter[i].to(at, .07 * .9 * Math.sqrt(Math.min(t, 1.3)) * G.water); }
        // ---- soft ground: a dull rumble and grass along the floor
        const m = soft * c * Math.min(1.5, Math.pow(v / 20, 1.2)); soft2 += m; if (inn) { this.mud[i].to(at, zero(m * (.6 + .5 * ld) * Math.max(.2, 1 + .3 * n[24 + a]) * OWN.mud)); this.grass[i].to(at, zero(m * OWN.grass)); }
        // ---- grit against arch and floor: a few on clean tarmac, a hail on the washed-out bits; clods on soft ground
        for (let k = r.poisson(stoneRate * c * (3.2 + 210 * Math.pow(dirt, 1.5) * (1 - .5 * soft)) * back); k > 0; k--) { const e = Math.min((Math.pow(1 - r.next(), -1 / 1.9) - 1) * .16 + .04, 1.5) * stoneGain; this.play('stone', BUS.fl + i, e * G.stones * (a ? 1 : 1.25), BUS.front + a, e * (a ? G.oStones1 : G.oStones0), r.next() * BLOCK + (a ? .009 : .012) * SR); }
        if (soft > .05) for (let k = r.poisson(9 * stoneRate * c * soft); k > 0; k--) { const e = Math.min(r.lognormal(-.9, .6), 1.6) * stoneGain * OWN.clod; this.play('knock', BUS.fl + i, e * G.knock, BUS.body, e * G.oKnock, r.next() * BLOCK); }
        const s = .44 * x[C.shake + i]; shake += s * s;
      }
      if (out) { this.oHiss[a].to(at, .5 * hiss * (a ? G.oHiss1 : G.oHiss0)); const g = a ? G.oRoar1 : G.oRoar0; this.oRoar[a].to(at, .5 * roar * g); this.oCave[a].to(at, .5 * cave * g); const w = a ? G.oWater1 : G.oWater0; this.oWash[0][a].to(at, w0 * w); this.oWash[1][a].to(at, w1 * w); this.oWash[2][a].to(at, w2 * w); this.oMud[a].to(at, zero(soft2 * OWN.mud)); this.oGrass[a].to(at, zero(soft2 * OWN.grass)); mudOut += soft2; }
      this.hum(a, v * TREAD * (1 + .003 * n[4 + a]), at, .5 * tone, inn, out);
    }
    this.at = (this.at + BLOCK) & 1023; shake = Math.sqrt(shake); if (inn) { this.tremble.to(at, zero(shake) * G.drum); this.drum.to(at, 2.2 * .8 * zero(shake) * G.drum); }
    // ---- tyres that slide: no squeal on the wet road, a dull tearing. Wheels that spin tear as well
    const e = zero(this.tear.step(Math.min(1.5, x[C.scrub] + .8 * x[C.spin]))) * Math.exp(.14 * n[12]) * Math.pow(Math.max(v, 6 * x[C.spin]) / 22, .8); if (inn) this.scrub.to(at, e * G.scrub); if (out) { this.oScrub[0].to(at, e * G.oScrub0); this.oScrub[1].to(at, e * G.oScrub1); }
    // ---- metal along wood or stone
    this.rasp *= Math.exp(-DT / .10); const z = zero(this.rasp * Math.max(.1, 1 + .55 * n[23]) * Math.min(1, .25 + v / 15)) * OWN.scrape; if (inn) for (let i = 0; i < 4; i++) this.scrape[i].to(at, z * (1 + (i & 1 ? 1 : -1) * .85 * this.raspSide) * (i < 2 ? .6 : .5)); if (out) this.oScrape.to(at, z * 2);
    // ---- wind: outside only for a microphone on the car
    const g = Math.pow(V, 2.3) * G.wind * (inn ? 1 : x[C.still] > .5 ? 0 : OWN.wind / Math.max(1, Math.hypot(x[C.lx], x[C.ly]) / 2.5)); this.wind[0].to(at, g * Math.exp(.30 * n[13] + .16 * n[14])); this.wind[1].to(at, g * Math.exp(.30 * n[15] + .16 * n[16])); const both = .5 * g * Math.exp(.30 * n[17] + .16 * n[18]); this.wind[2].to(at, both); this.wind[3].to(at, both);
    this.weather(x, at, V, inn, out); for (const t of this.tapes) t.skip();
  }

  /** Hum of the 38 tread blocks of an axle. */
  private hum(a: number, f: number, at: number, mean: number, inn: boolean, out: boolean) {
    const y = this.tone, P = this.tread[a], R = this.ring[a], w = this.at, G = this.G, g = (a ? G.hum1 : G.hum0) * G.tyres, h = this.toneG, o = 3 * a; P.next(); y.fill(0); if (f > 12) { const k = (q: number) => this.kit.curve('bay', q); P.add(0, f, k(f), y, 0); P.add(1, 2 * f, .7 * k(2 * f), y, 0); P.add(2, 3 * f, .45 * k(3 * f), y, 0); }
    const l0 = h[o], r0 = h[o + 1], m0 = h[o + 2], l1 = inn ? this.U[2 * a] * g : l0, r1 = inn ? this.U[2 * a + 1] * g : r0, m1 = out ? mean * (a ? G.oHum1 : G.oHum0) : m0; h[o] = l1; h[o + 1] = r1; h[o + 2] = m1; const dl = (l1 - l0) / BLOCK, dr = (r1 - r0) / BLOCK, dm = (m1 - m0) / BLOCK; for (let j = 0; j < BLOCK; j++) R[(w + j) & 1023] = y[j];
    if (inn) { const L = this.bus[BUS.fl + 2 * a], Q = this.bus[BUS.fr + 2 * a]; for (let j = 0; j < BLOCK; j++) { L[at + j] += y[j] * (l0 + dl * j); Q[at + j] += R[(w + j - LATE) & 1023] * (r0 + dr * j); } } if (out) { const B = this.bus[BUS.front + a]; for (let j = 0; j < BLOCK; j++) B[at + j] += y[j] * (m0 + dm * j); }
  }

  /** Rain on roof and glass, the wiper; outside the wood: rain on leaves, drops falling into moss and puddles, a slow breath of wind. */
  private weather(x: Float64Array, at: number, V: number, inn: boolean, out: boolean) {
    const G = this.G, r = this.r, n = this.n.v; this.rain += (x[C.rain] - this.rain) * .01; const q = zero(this.rain);
    if (inn) {
      for (let k = r.poisson(520 * q * DT); k > 0; k--) this.play('dropRoof', BUS.roof, r.lognormal(0, .7) * G.roofDrop * G.roof, 0, 0, r.next() * BLOCK); for (let k = r.poisson(900 * (.4 + .6 * V) * q * DT); k > 0; k--) this.play('dropGlass', BUS.glass, r.lognormal(0, .7) * G.glassDrop * G.glass, 0, 0, r.next() * BLOCK); this.roofFine.to(at, .8 * q * G.roof); this.glassFine.to(at, .85 * q * G.glass);
      const e = zero(x[C.wiper]), up = x[C.wiperUp]; this.judder = (this.judder + (24 + 20 * e) * DT) % 1; const g = Math.pow(e, 1.2) * (1 + .10 * e * Math.sin(2 * Math.PI * this.judder + 1.6 * n[20])) * Math.exp(.2 * n[19]) * G.rub * 1.14; this.rub[0].to(at, g); this.rub[1].to(at, g * (.55 + .45 * up) * e); this.rub[2].to(at, g * e * e); this.motor.to(at, e > 0 ? (.4 + .6 * e) * G.motor : 0);
    }
    if (out) {
      const w = .3 + .9 * q, a = G.forest * .010 * w * Math.exp(.22 * n[21]), b = G.forest * .012 * Math.exp(.45 * n[22]); for (let k = 0; k < 4; k++) { this.leaf[k].to(at, a * (k < 2 ? .8 : .45)); this.breeze[k].to(at, b * (k < 2 ? .8 : .45)); }
      for (let m = 0; m < 2; m++) for (let k = r.poisson((m ? 2.6 : 90) * w * DT); k > 0; k--) { const e = Math.min(r.lognormal(-1.1, .75), 2.2) * (m ? .026 : .014) * G.forest, p = r.range(-.95, .95), set = this.K[m ? 'pool' : 'moss'], i = r.int(set.count), late = r.next() * BLOCK; this.s.play(set, i, BUS.woodL, e * Math.sqrt(1 - p), late); this.s.play(set, i, BUS.woodR, e * Math.sqrt(1 + p), late); }
    }
  }
}
