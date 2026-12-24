/** Simple trees and bushes for the test pages as long as veg/veg.pack does not exist: same format, a few hundred triangles each. */
import { Loader } from '../src/core/loader';
import { Pack } from '../src/core/pack';

interface Ring { z: number; r: number }
const SHAPES: [RegExp, { h: number; trunk?: [number, number, number]; crown: Ring[]; color: number[]; wood?: number[]; trans?: number }][] = [
  [/^spruce_edge/, { h: 18, trunk: [.17, 1.2, .9], crown: [{ z: .6, r: 2.3 }, { z: 6, r: 1.9 }, { z: 12, r: 1.1 }, { z: 18, r: .03 }], color: [38, 50, 30], trans: .1 }],
  [/^spruce_deep/, { h: 20, trunk: [.17, 9, .8], crown: [{ z: 8, r: .5 }, { z: 9.5, r: 1.9 }, { z: 14, r: 1.4 }, { z: 20, r: .03 }], color: [34, 45, 28], trans: .1 }],
  [/^pine/, { h: 18, trunk: [.16, 11, .7], crown: [{ z: 10, r: .4 }, { z: 12, r: 1.9 }, { z: 15.5, r: 1.8 }, { z: 18, r: .3 }], color: [52, 66, 40], wood: [120, 84, 60], trans: .15 }],
  [/^birch/, { h: 12, trunk: [.09, 4, .8], crown: [{ z: 3, r: .3 }, { z: 5, r: 1.7 }, { z: 9, r: 1.6 }, { z: 12, r: .2 }], color: [176, 132, 36], wood: [190, 186, 178], trans: .5 }],
  [/^young_spruce/, { h: 3, crown: [{ z: .1, r: .8 }, { z: 1.2, r: .6 }, { z: 3, r: .02 }], color: [44, 58, 32], trans: .1 }], [/^(small_birch|sapling)/, { h: 3.4, trunk: [.02, 1, .8], crown: [{ z: .8, r: .2 }, { z: 1.8, r: .7 }, { z: 3.4, r: .1 }], color: [150, 122, 40], trans: .5 }], [/^rowan/, { h: 4, trunk: [.03, 1.4, .8], crown: [{ z: 1, r: .2 }, { z: 2.4, r: 1 }, { z: 4, r: .1 }], color: [186, 84, 34], trans: .5 }],
  [/^shrub/, { h: 1.3, crown: [{ z: 0, r: .3 }, { z: .7, r: .7 }, { z: 1.3, r: .1 }], color: [110, 100, 44], trans: .4 }], [/^(fern|bracken)/, { h: .6, crown: [{ z: 0, r: .1 }, { z: .5, r: .6 }, { z: .6, r: .1 }], color: [150, 106, 44], trans: .4 }], [/^(blueberry|lingonberry|heather)/, { h: .3, crown: [{ z: 0, r: .3 }, { z: .2, r: .3 }, { z: .3, r: .05 }], color: [96, 62, 38], trans: .3 }],
  [/^grass_tall/, { h: .6, crown: [{ z: 0, r: .06 }, { z: .5, r: .22 }, { z: .6, r: .02 }], color: [150, 134, 62], trans: .4 }], [/^grass_short/, { h: .2, crown: [{ z: 0, r: .1 }, { z: .15, r: .18 }, { z: .2, r: .02 }], color: [104, 118, 44], trans: .4 }], [/^(boulder|root)/, { h: .9, crown: [{ z: -.2, r: .7 }, { z: .5, r: .7 }, { z: .9, r: .2 }], color: [104, 104, 100] }], [/^(stump|log)/, { h: .5, crown: [{ z: 0, r: .25 }, { z: .5, r: .22 }], color: [92, 76, 58] }],
];

export class TreeLoader extends Loader {
  /** true when the simple shapes were used */ used = false;
  async pack<M = any>(path: string): Promise<Pack<M>> { if (path !== 'veg/veg.pack') return super.pack<M>(path); try { return await super.pack<M>(path); } catch { this.used = true; const sc = await super.pack<any>('stage/scatter.pack'); return build(sc.meta.variants) as Pack<M>; } }
}

function build(names: string[]): Pack<any> {
  const V: number[][] = [], I: number[] = [], variants: Record<string, any> = {};
  for (const name of names) {
    const s = SHAPES.find(q => q[0].test(name))?.[1]; if (!s) continue; const R = Math.max(...s.crown.map(c => c.r), .05), lo = [-R, -R, Math.min(0, s.crown[0].z)], size = [2 * R, 2 * R, s.h - lo[2]], lods = [];
    for (const n of [14, 8, 5]) {
      const first = I.length, tube = (rings: Ring[], c: number[], trans: number, rag: number) => {
        const base = V.length, k = n * (rag ? 2 : 1); for (let q = 0; q < rings.length; q++) for (let a = 0; a < k; a++) { const w = a / k * 2 * Math.PI, r = rings[q].r * (rag && a & 1 ? 1 - rag : 1), x = Math.cos(w), y = Math.sin(w), z = q + 1 < rings.length ? (rings[q].r - rings[q + 1].r) / (rings[q + 1].z - rings[q].z) : .5; V.push([(x * r - lo[0]) / size[0], (y * r - lo[1]) / size[1], (rings[q].z - lo[2]) / size[2], x, y, Math.min(1.5, Math.max(-1.5, z)), trans, ...c, .5 + .5 * rings[q].z / s.h]); }
        for (let q = 0; q + 1 < rings.length; q++) for (let a = 0; a < k; a++) { const b = (a + 1) % k, p = base + q * k, u = p + k; I.push(p + a, p + b, u + b, p + a, u + b, u + a); }
      };
      if (s.trunk) tube([{ z: 0, r: s.trunk[0] }, { z: s.trunk[1], r: s.trunk[0] * s.trunk[2] }], s.wood ?? [84, 72, 62], 0, 0); tube(s.crown, s.color, s.trans ?? 0, .45); lods.push({ tris: (I.length - first) / 3, until: [18, 45, 1e9][lods.length], parts: [{ mat: 'leaf', zlo: lo[2], zhi: s.h, first, count: I.length - first }] });
    }
    variants[name] = { kind: 'plant', height: s.h, radius: Math.hypot(R, s.h / 2), lo, size, lods, impostor: null };
  }
  const vb = new Uint8Array(V.length * 20), dv = new DataView(vb.buffer); V.forEach((v, i) => {
    const o = i * 20; for (let k = 0; k < 3; k++) dv.setUint16(o + k * 2, Math.round(Math.min(1, Math.max(0, v[k])) * 65535), true); let [x, y, z] = [v[3], v[4], v[5]]; const l = Math.abs(x) + Math.abs(y) + Math.abs(z); x /= l; y /= l; if (z < 0) { const t = x; x = (1 - Math.abs(y)) * Math.sign(t || 1); y = (1 - Math.abs(t)) * Math.sign(y || 1); }
    dv.setInt8(o + 8, Math.round(x * 127)); dv.setInt8(o + 9, Math.round(y * 127)); vb[o + 10] = Math.round(v[10] * 255); vb[o + 11] = Math.round(v[6] * 255); vb[o + 12] = v[7]; vb[o + 13] = v[8]; vb[o + 14] = v[9]; vb[o + 15] = 180;
  });
  const ib = new Uint8Array(new Uint32Array(I).buffer), data = new Uint8Array(vb.length + ib.length); data.set(vb); data.set(ib, vb.length); const raw = (offset: number, bytes: number) => ({ offset, bytes, rawBytes: bytes, codec: 'raw' as const });
  return new Pack('simple trees', { variants, impostors: [], bark: [] }, { vb: { dtype: 'u8', shape: [V.length, 20], ...raw(0, vb.length) }, ib: { dtype: 'u32', shape: [I.length], ...raw(vb.length, ib.length) } }, data, 0);
}
