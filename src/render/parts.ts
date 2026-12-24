/** What the parts of the world have in common, so that each of them can be drawn into every view: the picture itself, the mirror in the wet road, the cube around the car, the shadows of the sun. */
import type { Mat4, Vec3 } from '../core/math';
import type { ViewData } from './view';
import type { FilmLook } from './post/looks';
import type { ScatterView } from './scatter';
import type { CarEvent, CarState } from '../types';
import type { DamageNow } from '../damage/types';

/** Everything a frame depends on. */
export interface FrameInput {
  time: number; dt: number;
  /** camera to world (column-major, looks along -Z), and tangent of half the opening of the lens */
  camera: ArrayLike<number>; tanX: number; tanY: number; near?: number;
  /** 0 = closed clouds .. 1 = the sun of the film; unit vector to the sun; its irradiance at normal incidence; brightness of the sky, fog and rain (1 = film) */
  sun: number; sunDir: Vec3; sunColor: Vec3; sky: number; fog: number; rain: number;
  /** strength of the haze in front of the sun: .8 in the cockpit shot of the film, .45 at its end */
  haze?: number; wind: Vec3;
  /** car space to world, speed in m/s, place on the stage */
  car: Mat4; speed: number; sd: [number, number];
  /** plane of the road in front of the car for reflections: unit normal and distance, dot(n, world) + d = 0 */
  road: [number, number, number, number];
  /** true: the camera sits in the car, cabin and glass are drawn over the world; false: the car stands in the world */
  cockpit: boolean;
  /** exposure time of the film camera in seconds, 0 = no motion blur */
  shutter: number;
  /** head lamps, lamp pod, tail lamps 0 … 1; the brake lamps follow the state of the car */
  lamps?: { head: number; aux: number; tail: number };
  /** > 1: coarser plants */
  lodScale: number;
  /** the car itself: steering, wheels, head, lever, engine speed (none = everything at rest) and what has just happened to it */
  state?: CarState | null; events?: readonly CarEvent[];
  /** what is bent and broken, and the moment of it that is to be seen (seconds on the tape; runs backwards in a replay that is wound back). none = the car is whole */
  damage?: DamageNow | null;
  /** the car of the best run: car space to world, its state, how clearly it may be seen 0 … 1 */
  ghost?: { car: Mat4; state: CarState; show: number } | null;
  /** the camera has jumped: forget the pictures of the past */
  cut?: boolean;
  /** lens, film stock and print (default: HERO in the cockpit, OUTSIDE elsewhere); strength of the grain, 1 = film; how much the exposure follows the light, 1 = film */
  look?: Readonly<FilmLook>; grain?: number; autoExposure?: number;
}

export type ViewTarget = 'main' | 'mirror' | 'cube' | 'shadow';
export interface WorldView {
  name: string; target: ViewTarget;
  /** number of the view in the uniform buffer: dynamic offset of group 0 = slot * VIEW_BYTES */
  slot: number; data: ViewData;
  /** the plants this view shows (null = none) */
  scatter: ScatterView | null;
  /** format of the colour target; null = only depth */
  format: GPUTextureFormat | null;
  /** mirrored pictures (mirror, cube faces) turn the triangles around */
  frontFace: GPUFrontFace;
  /** group 1 of the ground shaders: what wet surfaces reflect (see wgsl/around.wgsl) */
  around: GPUBindGroup;
  /** nothing farther away than this is drawn, metres */
  far: number;
}

/** A part of the world: road, land, plants, props ... */
export interface WorldPart {
  name: string;
  /** once per frame, before everything else: upload what has changed */
  prepare?(i: FrameInput): void;
  /** once per view, outside of render passes: choose what is visible */
  cull?(enc: GPUCommandEncoder, v: WorldView): void;
  /** inside the render pass, group 0 is set by the renderer and must stay */
  draw(pass: GPURenderPassEncoder, v: WorldView): void;
  /** the same after all parts and the sky: things one can look through */
  late?(pass: GPURenderPassEncoder, v: WorldView): void;
}
