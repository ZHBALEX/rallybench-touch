/** Bind group layouts and render state that all passes share. */
import type { Gpu } from '../core/gpu';

const ALL = 7 /* vertex | fragment | compute */, VF = 3;
export const HDR: GPUTextureFormat = 'rgba16float', DEPTH: GPUTextureFormat = 'depth32float'; /** movement of the cabin in the picture */ export const MOVE: GPUTextureFormat = 'rg16float';
export const VIEW_BYTES = 512, FRAME_BYTES = 256;

const tex = (binding: number, sampleType: GPUTextureSampleType = 'float', viewDimension: GPUTextureViewDimension = '2d', visibility = ALL): GPUBindGroupLayoutEntry => ({ binding, visibility, texture: { sampleType, viewDimension } });
const smp = (binding: number, type: GPUSamplerBindingType = 'filtering'): GPUBindGroupLayoutEntry => ({ binding, visibility: ALL, sampler: { type } });
const uni = (binding: number, dynamic = false, visibility = ALL, minBindingSize = 0): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: { type: 'uniform', hasDynamicOffset: dynamic, minBindingSize } });
const sto = (binding: number, visibility = VF): GPUBindGroupLayoutEntry => ({ binding, visibility, buffer: { type: 'read-only-storage' } });
const rw = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: 4, buffer: { type: 'storage' } });
export const entry = { tex, smp, uni, sto, rw };

/** Reversed depth: near = 1. */
export const depthState = (write = true, compare: GPUCompareFunction = 'greater'): GPUDepthStencilState => ({ format: DEPTH, depthWriteEnabled: write, depthCompare: compare });
export const layoutOf = (gpu: Gpu, label: string, entries: GPUBindGroupLayoutEntry[]) => gpu.device.createBindGroupLayout({ label, entries });
