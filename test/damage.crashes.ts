/** Crashes against real things of the stage with the real physics, the same in Node and in the browser. For judging what the damage model makes of them:
 *
 *    node test/damage.crashes.ts              the whole list, one paragraph per crash
 *    node test/damage.crashes.ts tree25 roll  only these
 *    in the page:  const { crash } = await import('/test/damage.crashes.ts'); crash(__app.game, 'tree25')        then let the game run
 *
 * The car is put some metres in front of the thing and rolls into it; nobody steers. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import { PARTS } from '../src/damage/types.ts';

const R = Math.PI / 180;
/** into: number of the solid thing, or s and d of a place · way: heading of the travel against the road, degrees · from: metres of run-up · v: speed, m/s · off: how far the middle of the car goes past it to the left, metres · turn: the car stands so far turned against its way, degrees · up, tip, roll: height, attitude (degrees), spin: turning in rad/s about the axes of the car, fall: speed downwards · gas: the foot stays on it afterwards · run: seconds to watch */
export const CRASHES = {
  tree2: { what: 'head on into a tree, walking pace', into: 2148, way: 34, from: 6, v: 4.2 },
  tree4: { what: 'head on into a tree, 4 m/s', into: 2148, way: 34, from: 5, v: 5.6 },
  tree8: { what: 'head on into a tree, 8 m/s', into: 2148, way: 34, from: 9, v: 9 },
  tree15: { what: 'head on into a tree, 15 m/s', into: 2148, way: 34, from: 9, v: 15.4 },
  tree25: { what: 'head on into a tree, 25 m/s', into: 2148, way: 34, from: 9, v: 25.4 },
  tree35: { what: 'head on into a tree, 35 m/s', into: 2148, way: 34, from: 9, v: 35.3 },
  lamp: { what: 'tree between middle and corner, 22 m/s', into: 5967, way: 16, from: 9, v: 22.8, off: .55 },
  corner: { what: 'corner against a tree, 22 m/s', into: 4648, way: 16, from: 9, v: 22.8, off: .95 },
  graze: { what: 'corner just touches a tree, 25 m/s', into: 4648, way: 16, from: 9, v: 25.4, off: 1.05 },
  side: { what: 'sideways into a tree with the left door, 13 m/s', into: 6112, way: 80, from: 6, v: 14, turn: 90 },
  sidefast: { what: 'sideways into a tree with the right door, 21 m/s', into: 6112, way: 80, from: 6, v: 22, turn: -90 },
  quarter: { what: 'tail out into a tree, rear wheel, 16 m/s', into: 6112, way: 62, from: 7, v: 17, turn: 62, off: -1.25 },
  tail: { what: 'tail first into a tree, 12 m/s', into: 2148, way: 34, from: 8, v: 13.4, turn: 180 },
  tail4: { what: 'tail first into a tree, 5 m/s', into: 2148, way: 34, from: 5, v: 6, turn: 180, off: .3 },
  boulder: { what: 'big boulder, 20 m/s', into: 4459, way: 34, from: 9, v: 21, off: .3 },
  stone: { what: 'low stone under the bumper, 20 m/s', into: 7823, way: 12, from: 7, v: 21, off: .2 },
  stump: { what: 'stump, 18 m/s', into: 952, way: 22, from: 8, v: 19 },
  stack: { what: 'along a stack of timber, 25 m/s', into: 7256, way: 14, from: 14, v: 25, off: 1.395, gas: 1, run: 2 },
  rock: { what: 'along a rock, 25 m/s', into: 8748, way: 9, from: 14, v: 25, off: 1.42, gas: 1, run: 2 },
  bank: { what: 'over the ditch into a bank, 25 m/s', s: 1156, d: 5.2, way: 20, from: 15, v: 25, gas: 1, run: 2 },
  fence: { what: 'through a fence, 25 m/s', s: 524, d: 8.4, way: 10, from: 22, v: 25, gas: 1, run: 3 },
  post: { what: 'marker post, 36 m/s', into: 3478, way: 3, from: 14, v: 36, off: .6, gas: 1, run: 2 },
  pole: { what: 'snow poles, 36 m/s', into: 3413, way: 3, from: 14, v: 36, off: .6, gas: 1, run: 2 },
  sign: { what: 'road sign, 36 m/s', into: 10107, way: 3, from: 14, v: 36, off: .6, gas: 1, run: 2 },
  board: { what: 'board of a corner, 36 m/s', into: 1152, way: 3, from: 14, v: 36, off: .6, gas: 1, run: 1.2 },
  nose: { what: 'lands on its nose', s: 1240, d: 0, from: 0, v: 17, up: 2.6, tip: -34, spin: [-.5, 0, 0], run: 4 },
  flat: { what: 'lands hard on its wheels', s: 1240, d: 0, from: 0, v: 26, up: 2.2, fall: 4, run: 3 },
  roll: { what: 'rolls several times over the roof', s: 420, d: -1, from: 0, v: 22, turn: 90, up: 1.5, spin: [0, -6.5, 0], run: 5 },
  touches: { what: 'twelve small touches one after the other, 1 to 4 m/s', into: 2148, way: 34, from: 4.5, v: 4.6, times: 12, run: 1.6, offs: [0, .3, -.4, .6, -.7, .1, -.2, .5, -.6, .8, -.8, 0] },
  moderate: { what: 'five moderate hits one after the other, 4 to 7 m/s', into: 2148, way: 34, from: 6, v: 7, times: 5, run: 1.8, offs: [0, .5, -.6, .2, -.3] },
};

/** Puts the car on its way; k = which one of several. */
export function begin(g, name, k = 0) {
  const c = CRASHES[name], T = g.track, B = g.body, o = c.into === undefined ? null : T.solids[c.into], at = { s: c.s ?? 0, d: c.d ?? 0 }, w = { x: 0, y: 0, z: 0 }; if (o) { T.project(o.x, o.y, NaN, at); w.x = o.x; w.y = o.y; } else T.toWorld(at.s, at.d, w);
  const h = T.sample(at.s).heading + Math.sign(at.d || 1) * (c.way ?? 0) * R, side = (c.offs?.[k] ?? c.off ?? 0) * Math.sign(at.d || 1), x = w.x - Math.sin(h) * c.from - Math.cos(h) * side, y = w.y - Math.cos(h) * c.from + Math.sin(h) * side, p = { s: 0, d: 0 }; T.project(x, y, at.s, p);
  g.auto = false; g.put(p.s, p.d, 0); B.place(p.s, p.d, h - T.sample(p.s).heading + (c.turn ?? 0) * R, c.turn ? 0 : c.v); if (c.turn) { B.vel[0] = Math.sin(h) * c.v; B.vel[1] = Math.cos(h) * c.v; }
  if (c.up) { B.pos[2] += c.up; B.attitude(B.yaw, (c.tip ?? 0) * R, (c.roll ?? 0) * R); B.vel[2] = -(c.fall ?? 0); } if (c.spin) for (let i = 0; i < 3; i++) B.rot[i] = c.spin[i];
  B.write(g.a); B.write(g.b); const I = g.input, D = g.driver, out = { steer: 0, throttle: c.gas ? 1 : 0, brake: 0, handbrake: 0, rear: 1, clutch: c.gas ? 0 : 1 }; I.poll = () => { const i = I.drive; I.actions.clear(); i.steer = i.brake = i.handbrake = i.throttle = 0; };
  let n = 480 * (c.gas ? c.run ?? 3 : c.from ? c.from / c.v + .5 : .1); D.step = (i, m) => { if (n-- > 0) return out; delete D.step; return D.step(i, m); };      // nobody steers until it has happened
}
/** A new run that starts with this crash. */
export function crash(g, name) { g.demo(CRASHES[name].s ?? 60); begin(g, name); }
/** The whole of it, picture by picture; several blows one after the other, the car is only put back in between. */
export function play(g, name, each = () => {}) {
  const c = CRASHES[name]; crash(g, name); for (let k = 0; k < (c.times ?? 1); k++) { if (k) { g.body.body.mend(); begin(g, name, k); } for (let i = 0; i < 60 * (c.run ?? 3); i++) { g.update(1 / 60); each(); } } return g.damage.state;
}

// ---------------------------------------------------------------- the list, only in Node
if (globalThis.process?.argv[1]?.endsWith('damage.crashes.ts')) {
  const { loadTrack } = await import('./physics.lib.ts'), { Game } = await import('../src/game/game.ts'), { DEFAULT_SETTINGS } = await import('../src/types.ts'), track = await loadTrack(), args = process.argv.slice(2), only = args.filter(a => a in CRASHES), loud = args.includes('-v'), n = (x, k = 2) => x.toFixed(k);
  for (const name of only.length ? only : Object.keys(CRASHES)) {
    const c = CRASHES[name], g = new Game(track, null, { ...DEFAULT_SETTINGS }); g.counts = false; const S = g.damage.state, told = g.body.body.onTouch, blows = new Map(); let first = NaN, v0 = 0;
    g.body.body.onTouch = q => { const t = g.tick / 480; if (q.dv > .15) { if (!(first >= 0)) { first = t; v0 = Math.hypot(...g.body.body.before); } let b = blows.get(q.solid); if (!b || t - b.t1 > .15) blows.set(q.solid, b = { solid: q.solid, t0: t, t1: t, dv: 0, w: 0, x: 0, y: 0, z: 0, v: Math.hypot(...g.body.body.before) }); b.t1 = t; b.dv += q.dv; b.w += q.dv; b.x += q.x * q.dv; b.y += q.y * q.dv; b.z += q.z * q.dv; list.add(b); } told(q); }; const list = new Set();
    play(g, name); const f = S.fate, T0 = first >= 0 ? first : S.dents[0]?.t0 ?? 0, at = t => `${t - T0 >= 0 ? '+' : ''}${n(t - T0)}`, what = b => b.solid < 0 ? 'ground' : track.solids[b.solid].type; console.log(`\n${name}: ${c.what}`); console.log(`  blows   ${[...list].filter(b => b.dv > .3).slice(0, 12).map(b => `${what(b)} ${n(b.dv, 1)} m/s at ${n(b.x / b.w)} ${n(b.y / b.w)} ${n(b.z / b.w)} ${at(b.t0)}${b.t1 - b.t0 > .02 ? '…' + n(b.t1 - T0) : ''}`).join(' | ') || 'none'}`);
    const deep = [...S.dents].sort((a, b) => b.depth - a.depth); console.log(`  dents   ${S.dents.length}: ${deep.slice(0, loud ? 99 : 6).map(d => `${n(d.depth * 100, 0)} cm at ${n(d.x)} ${n(d.y)} ${n(d.z)} from ${n(-d.nx, 1)} ${n(-d.ny, 1)} ${n(-d.nz, 1)}${Math.hypot(d.sx, d.sy, d.sz) > .05 ? ` way ${n(Math.hypot(d.sx, d.sy, d.sz))}` : ''} scratch ${n(d.scratch, 1)} ${at(d.t0)}`).join(' | ')}`);
    const rows = PARTS.map((p, i) => [p, f[i]]).filter(([, q]) => q.loose < 1e9 || q.gone < 1e9), one = ([p, q]) => q.gone < 1e9 ? `${p} ${at(q.gone)}${q.loose < q.gone ? ` (loose ${at(q.loose)})` : ''}` : `${p} ${at(q.loose)}`; console.log(`  off     ${rows.filter(([, q]) => q.gone < 1e9).sort((a, b) => a[1].gone - b[1].gone).map(one).join(', ') || '-'}`); console.log(`  loose   ${rows.filter(([, q]) => !(q.gone < 1e9)).map(one).join(', ') || '-'}`);
    console.log(`  cracks ${S.stars.length} (${S.stars.map(q => n(q.force)).join(' ')})  steam ${S.steam < 1e9 ? `${n(S.leak)} ${at(S.steam)}` : '-'}  wheels ${S.bent.map(b => n(b.camber * 57.3, 1)).join(' ')}  bursts ${S.bursts.length}  v before ${n(v0, 1)}`);
  }
}
