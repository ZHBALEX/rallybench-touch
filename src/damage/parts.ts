/** The parts that can get loose: where they sit and what they bear. */
import { ID, PARTS, type DamageNow, type PartName } from './types.ts';

/** Box around the part (car space), speed that a blow at this place has to take away until it gets loose / comes off (lamps and panes: cracked / broken), m/s; `from`: only blows from there count (front, rear, side, top). `mass` kg and `drag` for the flight. Windscreen: `loose` = load of a hard blow, the rest is in model.ts. */
export interface PartInfo { lo: readonly [number, number, number]; hi: readonly [number, number, number]; loose: number; gone: number; from?: 'front' | 'rear' | 'side' | 'top'; mass: number; }
const I = Infinity;
export const INFO: Record<PartName, PartInfo> = {
  body: { lo: [-.9, -1.84, .2], hi: [.9, 2.02, 1.5], loose: I, gone: I, mass: 900 },
  bumperF: { lo: [-.9, 1.6, .24], hi: [.9, 2.02, .54], loose: 3.0, gone: 8.5, mass: 7 },
  bonnet: { lo: [-.65, .79, .67], hi: [.65, 1.94, .86], loose: 6, gone: 24, mass: 11 },
  pod: { lo: [-.39, 1.95, .55], hi: [.39, 2.02, .72], loose: 2.4, gone: 8, from: 'front', mass: 5 },
  mirrorL: { lo: [-.97, .5, .92], hi: [-.75, .59, 1.03], loose: .35, gone: 1.5, mass: .8 },
  mirrorR: { lo: [.75, .5, .92], hi: [.97, .59, 1.03], loose: .35, gone: 1.5, mass: .8 },
  bumperR: { lo: [-.9, -1.84, .31], hi: [.9, -1.58, .54], loose: 3.0, gone: 8.5, mass: 6 },
  spoiler: { lo: [-.56, -1.58, 1.4], hi: [.56, -1.25, 1.52], loose: 3.5, gone: 7.5, mass: 3 },
  scoop: { lo: [-.17, -.29, 1.47], hi: [.17, .03, 1.52], loose: 1.0, gone: 2.2, from: 'top', mass: 1 },
  skirtL: { lo: [-.82, -.83, .22], hi: [-.78, .83, .29], loose: 1.6, gone: 4.5, mass: 3 },
  skirtR: { lo: [.78, -.83, .22], hi: [.82, .83, .29], loose: 1.6, gone: 4.5, mass: 3 },
  flapFL: { lo: [-.9, .78, .08], hi: [-.67, .82, .3], loose: I, gone: 2.4, mass: .6 },
  flapFR: { lo: [.67, .78, .08], hi: [.9, .82, .3], loose: I, gone: 2.4, mass: .6 },
  flapRL: { lo: [-.88, -1.66, .08], hi: [-.67, -1.63, .32], loose: I, gone: 2.4, mass: .6 },
  flapRR: { lo: [.67, -1.66, .08], hi: [.88, -1.63, .32], loose: I, gone: 2.4, mass: .6 },
  headL: { lo: [-.66, 1.87, .55], hi: [-.45, 1.93, .66], loose: I, gone: 3.0, mass: 1 },
  headR: { lo: [.45, 1.87, .55], hi: [.66, 1.93, .66], loose: I, gone: 3.0, mass: 1 },
  cornerL: { lo: [-.76, 1.8, .55], hi: [-.67, 1.9, .66], loose: I, gone: 2.2, mass: .3 },
  cornerR: { lo: [.67, 1.8, .55], hi: [.76, 1.9, .66], loose: I, gone: 2.2, mass: .3 },
  aux0: { lo: [-.38, 1.98, .56], hi: [-.21, 2.01, .72], loose: I, gone: 3.4, mass: 1 },
  aux1: { lo: [-.18, 1.98, .56], hi: [-.01, 2.02, .72], loose: I, gone: 3.4, mass: 1 },
  aux2: { lo: [.01, 1.98, .56], hi: [.18, 2.02, .72], loose: I, gone: 3.4, mass: 1 },
  aux3: { lo: [.21, 1.98, .56], hi: [.38, 2.01, .72], loose: I, gone: 3.4, mass: 1 },
  tailL: { lo: [-.77, -1.75, .62], hi: [-.48, -1.68, .79], loose: I, gone: 2.6, mass: 1 },
  tailR: { lo: [.48, -1.75, .62], hi: [.77, -1.68, .79], loose: I, gone: 2.6, mass: 1 },
  fog: { lo: [-.48, -1.83, .25], hi: [-.36, -1.79, .3], loose: I, gone: 1.8, mass: .3 },
  doorL: { lo: [-.76, -.4, .9], hi: [-.64, .56, 1.41], loose: 2.6, gone: 4.2, mass: 4 },
  doorR: { lo: [.64, -.4, .9], hi: [.76, .56, 1.41], loose: 2.6, gone: 4.2, mass: 4 },
  quarterL: { lo: [-.76, -1.32, .91], hi: [-.64, -.47, 1.41], loose: 2.8, gone: 4.6, mass: 3 },
  quarterR: { lo: [.64, -1.32, .91], hi: [.76, -.47, 1.41], loose: 2.8, gone: 4.6, mass: 3 },
  rear: { lo: [-.59, -1.64, .92], hi: [.59, -1.32, 1.4], loose: 4.0, gone: 6.5, mass: 5 },
  windscreen: { lo: [-.7, .2, .85], hi: [.7, .8, 1.45], loose: 6.5, gone: I, mass: 12 },
};
export const infoOf = (id: number) => INFO[PARTS[id]];
export const centreOf = (id: number): [number, number, number] => { const i = infoOf(id); return [(i.lo[0] + i.hi[0]) / 2, (i.lo[1] + i.hi[1]) / 2, (i.lo[2] + i.hi[2]) / 2]; };
/** Parts that sit on another part and leave with it. */
export const SITS_ON: Partial<Record<number, number>> = { [ID.aux0]: ID.pod, [ID.aux1]: ID.pod, [ID.aux2]: ID.pod, [ID.aux3]: ID.pod, [ID.fog]: ID.bumperR };
/** How long a loose part holds. Air tears at bonnet, spoiler and scoop above the speed `wind`; what hangs down to the road holds for so many metres. */
export const HOLDS: Partial<Record<number, { wind?: number; metres?: number }>> = { [ID.bonnet]: { wind: 18 }, [ID.spoiler]: { wind: 21 }, [ID.scoop]: { wind: 17 }, [ID.bumperF]: { metres: 260 }, [ID.bumperR]: { metres: 330 }, [ID.pod]: { metres: 420 }, [ID.skirtL]: { metres: 240 }, [ID.skirtR]: { metres: 240 }, [ID.mirrorL]: { metres: 300 }, [ID.mirrorR]: { metres: 300 } };
/** Share of the lamps that still burn: head lamps, lamp pod, tail lamps. */
export function burning(now: DamageNow | null | undefined, out: [number, number, number] = [1, 1, 1]): [number, number, number] {
  out[0] = out[1] = out[2] = 1; if (!now) return out; const F = now.state.fate, dark = (k: number) => F[k].gone <= now.t ? 1 : 0; out[0] = 1 - (dark(ID.headL) + dark(ID.headR)) / 2; out[1] = dark(ID.pod) ? 0 : 1 - (dark(ID.aux0) + dark(ID.aux1) + dark(ID.aux2) + dark(ID.aux3)) / 4; out[2] = 1 - (dark(ID.tailL) + dark(ID.tailR)) / 2; return out;
}
