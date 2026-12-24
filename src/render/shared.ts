/** WGSL text that every shader of the world starts with: uniforms, soft light, sky and fog, materials, sun. */
import frame from './wgsl/frame.wgsl?raw';
import ends from './wgsl/ends.wgsl?raw';
import ambient from './wgsl/ambient.wgsl?raw';
import brdf from './wgsl/brdf.wgsl?raw';
import surface from './wgsl/surface.wgsl?raw';
import sun from './wgsl/sun.wgsl?raw';
import light from './wgsl/light.wgsl?raw';
import around from './wgsl/around.wgsl?raw';
import beside from './wgsl/outside_light.wgsl?raw';

export const SHARED = [frame, ends, ambient, brdf, surface, sun, light, beside].join('\n');
/** For road, ditch water, props: uses group 1. */
export const SHARED_GROUND = SHARED + '\n' + around;
