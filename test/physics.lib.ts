/** Shared by the tests of the physics: the stage in Node, an endless flat place, small helpers. */
// @ts-nocheck – runs in Node, and the project does without the types of Node
import fs from 'node:fs';
import path from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { Track } from '../src/world/track.ts';

const dir = path.join(import.meta.dirname, '../public/assets/stage/');
export const loadTrack = async (): Promise<Track> => Track.from(parsePack(new Uint8Array(fs.readFileSync(dir + 'track.pack'))), parsePack(new Uint8Array(fs.readFileSync(dir + 'run.pack'))));
export const deg = (x: number) => x * 180 / Math.PI;
/** number with n decimals in w characters */
export const f = (x: number, n = 2, w = 7) => x.toFixed(n).padStart(w);

/** An endless plane of wet tarmac with the functions of Track that the car needs: s = y, d = x. `ground` may change the surface, `hill` the height. */
export class Plane {
  length = 1e6; solids: any[] = []; meta: any = { jump: 0 }; ground: (s: number, d: number, o: any) => void = () => {}; hill: (s: number, d: number) => number = () => 0;
  sample(s: number, o: any = {}) { return Object.assign(o, { s, x: 0, y: s, z: 0, heading: 0, slope: 0, curvature: 0, bank: 0, edgeL: 1e6, edgeR: 1e6, open: 1, lineD: 0, lineV: 30 }); }
  profile() { return 0; }
  toWorld(s: number, d: number, o: any = {}) { o.x = d; o.y = s; o.z = this.hill(s, d); return o; }
  project(x: number, y: number, _h: number, o: any = {}) { o.s = y; o.d = x; return o; }
  height(s: number, d: number) { return this.hill(s, d); }
  surface(s: number, d: number, o: any = {}) { o.water = o.dirt = o.soft = o.patch = 0; this.ground(s, d, o); return o; }
  solidsNear(x: number, y: number, r: number, o: any[] = []) { o.length = 0; for (const q of this.solids) if (Math.hypot(q.x - x, q.y - y) < r + q.r) o.push(q); return o; }
}
export const plane = () => new Plane() as any;
