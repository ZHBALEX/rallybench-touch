/** What the parts of the damage know of each other. Car space: X right, Y forward, Z up, origin on the ground between the axles; metres, seconds, m/s.
 *
 *   physics/collide.ts tells every touch → model.ts makes dents, broken parts, panes and lamps out of them, each with its time on the tape → pictures (dents, parts, bits) and sound ask for the state at a time
 *
 * The drive does not depend on any of this. Everything carries the time at which it happened and nothing is ever taken back, so the state is a function of the time: the replay can run backwards, fast and slowly. */

// ---------------------------------------------------------------- told by the physics
/** The body touches something, told by the collider once per step of the physics and contact. */
export interface Touch {
  /** index in Track.solids, −1 = the ground */
  solid: number;
  /** place on the body (the simple one of the physics: half width .89, nose 2.0, tail −1.83, round corners) */
  x: number; y: number; z: number;
  /** direction away from the obstacle, into the car */
  nx: number; ny: number; nz: number;
  /** upwards in the world: trunks and stones stand along it */
  ux: number; uy: number; uz: number;
  /** radius of the obstacle, 0 = ground; its upper end, height in car space */
  r: number; top: number;
  /** speed that this contact took away */
  dv: number;
  /** how the body slides along the obstacle */
  sx: number; sy: number; sz: number;
}
export const newTouch = (): Touch => ({ solid: -1, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, ux: 0, uy: 0, uz: 1, r: 0, top: 0, dv: 0, sx: 0, sy: 0, sz: 0 });

/** What the model wants to know about the car (physics/car.ts fits). R = axes of the car in the world: right 0–2, forward 3–5, up 6–8; pos = centre of mass; rot = turning about the axes of the car. */
export interface Mover { readonly pos: ArrayLike<number>; readonly vel: ArrayLike<number>; readonly rot: ArrayLike<number>; readonly R: ArrayLike<number>; readonly s: number; readonly d: number; readonly p: { cgY: number; cgZ: number } }

// ---------------------------------------------------------------- the parts
/** Everything that can get loose, fall off or break. The number is written into the vertices of the car as well (4th value of the tangent · 127).
 * 0 the bodywork itself · 1–14 parts that hang loose first and then fly off · 15–25 lamps · 26–31 panes */
export const PARTS = ['body', 'bumperF', 'bonnet', 'pod', 'mirrorL', 'mirrorR', 'bumperR', 'spoiler', 'scoop', 'skirtL', 'skirtR', 'flapFL', 'flapFR', 'flapRL', 'flapRR', 'headL', 'headR', 'cornerL', 'cornerR', 'aux0', 'aux1', 'aux2', 'aux3', 'tailL', 'tailR', 'fog', 'doorL', 'doorR', 'quarterL', 'quarterR', 'rear', 'windscreen'] as const;
export type PartName = typeof PARTS[number];
export const ID = Object.fromEntries(PARTS.map((n, i) => [n, i])) as Record<PartName, number>;
export const FIRST_LAMP = ID.headL, FIRST_PANE = ID.doorL, COUNT = PARTS.length;

/** What became of one part. Times are seconds on the tape, Infinity = not (yet).
 * Parts: `loose` = it hangs and flutters, `gone` = it is off the car. Lamps: `gone` = broken and dark. Panes: `loose` = burst, `gone` = fallen out, some hundredths of a second later. Windscreen: single cracks are in `stars`, `loose` = cracked from edge to edge, `gone` = out, with the same blow, the next one or a hard landing. */
export interface Fate {
  loose: number; gone: number;
  /** which end has come off: −1 … 1, left / right for things across the car, rear / front for the skirts */
  side: number;
  /** 0 … 1: how hard it was hit */
  force: number;
  /** where the blow was that did it (car space) */
  x: number; y: number; z: number;
  /** 0 … 1, for everything that must look accidental but always the same */
  seed: number;
  /** the car at the moment when the part came off */
  off: Launch | null;
}
/** Car space to world (16 numbers, column by column, as everywhere in the pictures), its speed just before the blow and its turning (rad/s), both in the world; the blow: direction in which the obstacle pushes (world) and the speed it has taken so far (0 = the part came off by itself). */
export interface Launch { car: Float64Array; vx: number; vy: number; vz: number; wx: number; wy: number; wz: number; kx: number; ky: number; kz: number; hit: number }

/** A place where something has pressed the metal in. The obstacle stands along u; it came from outside in the direction n and is `depth` deep at the end. While it pressed it moved along the body by s. */
export interface Dent {
  /** from the first to the last touch */
  t0: number; t1: number;
  x: number; y: number; z: number; depth: number;
  nx: number; ny: number; nz: number; /** radius of the obstacle */ r: number;
  ux: number; uy: number; uz: number; /** how far the obstacle reaches up from the place, along u */ top: number;
  sx: number; sy: number; sz: number; /** 0 … 1: how much paint is gone */ scratch: number;
}

/** Star in the windscreen: place on the glass (car space) and strength. */
export interface Star { t: number; x: number; y: number; z: number; force: number; seed: number }

export type Made = 'wood' | 'stone' | 'earth' | 'metal' | 'none';
/** Short thing that throws bits around or makes a noise, in the world.
 * touch: the body hits or rubs `made` (told up to 60 times a second while it lasts) · drag: a hanging part scrapes over the road · part: `part` comes off (or gets loose: force < .5) · lens: a lamp breaks · glass: a pane falls out or cracks (force < .5) */
export interface Burst {
  t: number; kind: 'touch' | 'drag' | 'part' | 'lens' | 'glass'; made: Made; /** number in PARTS */ part: number;
  /** place in the world, direction away from the obstacle (lens and glass: out of the car), speed of the car there */
  x: number; y: number; z: number; nx: number; ny: number; nz: number; vx: number; vy: number; vz: number;
  /** height of the ground below */
  floor: number;
  /** touch: speed lost since the last one, m/s; others 0 … 1 */
  force: number;
  /** how fast the body slides along the obstacle, m/s */
  slide: number;
  /** −1 left … 1 right of the car */
  side: number; seed: number;
}

// ---------------------------------------------------------------- read by pictures and sound
export interface DamageState {
  /** changes with everything that happens and when the car is repaired */
  readonly version: number;
  readonly dents: readonly Dent[]; readonly stars: readonly Star[]; readonly bursts: readonly Burst[];
  /** one per PARTS */
  readonly fate: readonly Fate[];
  /** water runs out of the radiator since then (Infinity = tight), 0 … 1 how much */
  readonly steam: number; readonly leak: number;
  /** wheels knocked out of line, front left … rear right: since when, camber and toe in rad */
  readonly bent: readonly { t: number; camber: number; toe: number; back: number }[];
}
/** The state and the moment of it that is to be seen: seconds on the tape. */
export interface DamageNow { state: DamageState; t: number }
