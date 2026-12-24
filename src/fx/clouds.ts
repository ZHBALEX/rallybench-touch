/** Clouds that a blow leaves in the air: dust, in the rain more spray than dust, and the steam of a leaking radiator. Which parcels of mist there are follows from the damage and its clock alone, so a replay shows the same ones whichever way it runs.
 * This part makes a short list for every picture, cloud.wgsl and steam.wgsl do the rest. Runs without a graphics card. */
import { ID, type Burst, type DamageNow, type DamageState } from '../damage/types.ts';
import { surfacePoint, type Track } from '../world/track.ts';

/** Numbers of a cloud as in cloud.wgsl; clouds of one picture. */
export const CLOUD = 24, CLOUDS = 24;
/** Seconds after which no dust is left, blows that raise some, numbers of such a blow, metres from the camera. */
const LIFE = 2, MOST = 500, BLOW = 20, FAR = 90;
/** Steam: puffs per second (as in steam.wgsl) and how long the oldest ones can be seen. */
const RATE = 80, PLUME = 2.8;
const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x, mix = (a: number, b: number, k: number) => a + (b - a) * k;
type Three = readonly [number, number, number];
/** Colours of the dust: gravel beside the road, what little lies on asphalt, earth, what comes off a stone or a tree. */
const GRAVEL: Three = [1, .94, .82], GREY: Three = [.95, .93, .89], EARTH: Three = [.80, .69, .54], STONE: Three = [1, .98, .93], WOOD: Three = [.90, .80, .64];

export class Clouds {
  readonly f = new Float32Array(CLOUDS * CLOUD); private u = new Uint32Array(this.f.buffer); /** clouds and parcels of this picture */ length = 0; parcels = 0;
  private time = new Float64Array(MOST); private blows = new Float32Array(MOST * BLOW); private count = 0; private done = 0; private last: Burst | null = null; private track: Track; private at = { s: 0, d: 0 }; private hint = NaN; private ground = surfacePoint();
  /** The steam of this picture: seconds since the leak began, its size, how long a puff can be seen, where it leaks across the car, 1 = the bonnet is gone; puffs now, 0 = none. */
  readonly steam = { since: 0, leak: 0, life: 0, x: 0, open: 0, n: 0 };

  constructor(track: Track) { this.track = track; }

  private follow(state: DamageState) {
    const b = state.bursts; if (b.length < this.done || (this.done && b[this.done - 1] !== this.last)) { this.done = this.count = 0; this.last = null; }
    while (this.done < b.length) { const q = this.last = b[this.done++]; if (q.kind === 'touch' && q.force > 1.2) this.blow(q); }
  }
  /** Two clouds: one bursts out between car and obstacle, up over the edge of the bonnet and to both sides, the other one is shaken out from under the car and lies over the ground. There is little to stir up on asphalt, and what there is comes as spray when it is wet. */
  private blow(b: Burst) {
    const T = this.track; T.project(b.x, b.y, this.hint, this.at); this.hint = this.at.s; const { soft, dirt } = T.surface(this.at.s, this.at.d, this.ground), bare = 1 - clamp(soft * 1.6 + dirt * .8, 0, 1), hard = b.force - 1, of = b.made === 'stone' ? STONE : b.made === 'wood' ? WOOD : EARTH, high = clamp(b.z - b.floor, .05, 1.2), wall = Math.hypot(b.nx, b.ny) > .7;
    const put = (x: number, y: number, z: number, high: number, push: number, away: number, spread: number, wide: number, area: number, tint: Three, many: number, wall: boolean) => {
      const k = this.count; if (k >= MOST) return; const o = k * BLOW; this.blows.set([x, y, z, high, b.vx * push + b.nx * away, b.vy * push + b.ny * away, 0, spread, tint[0], tint[1], tint[2], area, wide, b.seed, many, bare, b.nx, b.ny, b.nz, wall ? 1 : 0], o); this.time[k] = b.t; this.count++;
    };
    const land: Three = [0, 1, 2].map(k => mix(mix(GRAVEL[k], EARTH[k], soft), GREY[k], bare)) as unknown as Three, mixed = [0, 1, 2].map(k => mix(of[k], land[k], .5)) as unknown as Three, few = Math.min(hard, 14);
    if (wall) put(b.x, b.y, b.z, high, .10, .04 * b.force, 1.6 + 1.9 * Math.sqrt(b.force), .30, .75 * hard, mixed, 14 + 5 * few, true); else put(b.x, b.y, b.z, high, .16, .5 + .10 * b.force, 1.1 + .26 * b.force, .16, .5 * hard, mixed, 12 + 2.5 * few, false);
    if (hard > 2) put(b.x + b.nx * .7, b.y + b.ny * .7, b.floor + .16, .12, .10, 0, .9 + .16 * b.force, .60, .3 * hard, land, 12 + 2.5 * few, false);
  }

  /** The list for this picture. */
  list(D: DamageNow, rain: number, camera: ArrayLike<number>, speed: number) {
    this.length = this.parcels = this.steam.n = 0; const S = D.state, f = this.f, u = this.u; if (!S.bursts.length) return; this.follow(S); this.leak(D, speed); const wet = clamp(rain * 1.4, 0, 1);
    for (let k = this.count - 1; k >= 0 && this.length < CLOUDS; k--) {
      const age = D.t - this.time[k], q = k * BLOW, B = this.blows; if (age <= 0) continue; if (age > LIFE) break; if (Math.abs(B[q] - camera[12]) > FAR || Math.abs(B[q + 1] - camera[13]) > FAR) continue;
      const o = this.length++ * CLOUD, n = Math.round(B[q + 14]), dark = 1 - .18 * wet, bare = B[q + 15]; f[o] = B[q]; f[o + 1] = B[q + 1]; f[o + 2] = B[q + 2]; f[o + 3] = age; for (let j = 4; j < 8; j++) f[o + j] = B[q + j]; for (let j = 8; j < 11; j++) f[o + j] = B[q + j] * dark; f[o + 11] = B[q + 11] * (1 - bare * (.48 + .24 * wet)) / n; f[o + 12] = B[q + 3]; f[o + 13] = wet; f[o + 14] = B[q + 12];
      u[o + 15] = Math.floor(B[q + 13] * 4294967295) ^ Math.imul(k, 0x9E3779B1); u[o + 16] = this.parcels; u[o + 17] = n; u[o + 18] = Math.round(wet * (45 + 35 * bare)); u[o + 19] = 0; for (let j = 0; j < 4; j++) f[o + 20 + j] = B[q + 16 + j]; this.parcels += n;
    }
  }
  /** The same puff keeps its number as long as it can be seen, so it stays itself from picture to picture. It leaks where the nose is pushed in most. */
  private leak(D: DamageNow, speed: number) {
    const S = D.state, z = this.steam, since = D.t - S.steam; if (!(since > 0)) return; let deep = 0; z.x = .2;
    for (const q of S.dents) if (q.y > 1.3 && q.t0 <= S.steam + .02 && q.depth > deep) { deep = q.depth; z.x = clamp(q.x * .7, -.42, .42); }
    z.since = since; z.leak = S.leak; z.life = PLUME / (1 + speed / 13); z.open = clamp((D.t - S.fate[ID.bonnet].gone) / .25, 0, 1); z.n = Math.ceil(Math.min(since, z.life) * RATE) + 1;
  }
}
