"""Sky light on the ground out to 85 m from the road, coarse (Blender, graphics card): random places on the land, the part that the picture of bake_ground.py leaves out.
   ... --python pipeline/light/bake_floor.py -- [n=4000000] [spp=16] [batch=0,1,2]     -> BUILD_DIR/light/floor.npz: s, d, L (n, 3); fit_volume.py turns it into one more layer of the light volume"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, numpy as np
from stage_scene import R, log
from grid import Grid

if __name__ == "__main__":
    o = T.options(); n = int(o.get("n", 4000000)); T.build(); T.cycles(int(o.get("spp", 16))); g = T.Ground(); [T.hide(x) for x in T.bpy.data.objects if x.name.startswith("DITCH")]; G = Grid(); out = []
    x = np.power(np.roots([1, 0, -1, -1]).real.max(), -np.arange(1.0, 3))                              # one endless evenly spread sequence for all batches
    for b in (int(q) for q in o.get("batch", "0,1,2").split(",")):
        u = (.5 + np.outer(np.arange(b * n, (b + 1) * n, dtype=np.float64), x)) % 1.0; s, d = u[:, 0] * R.L, G.a * np.sinh(G.b * (G.D - 1) / 2 * (u[:, 1] * 2 - 1)); xy = R.xy(s, d); z = g(s, d, xy); far = np.full(n, 99.0)
        h = [np.nan_to_num(g(s, far, xy + a) - g(s, far, xy - a)) for a in ((.5, 0), (0, .5))]         # slope of the land over one metre; near the road, where the picture is used, flat
        k = np.isfinite(z); N = np.stack([-np.clip(h[0], -1, 1), -np.clip(h[1], -1, 1), np.ones(len(z))], 1)[k]; N /= np.linalg.norm(N, axis=1, keepdims=True); P = np.concatenate([xy[k], z[k][:, None] + .015], 1); s, d = s[k], d[k]
        ob, w, ht = T.probes(P, N, .008); log("probes"); L = T.bake(ob, w, ht).reshape(-1, 3)[:len(P)]; T.remove(ob); out.append((s.astype(np.float32), d.astype(np.float32), L.astype(np.float16)))
    s, d, L = (np.concatenate(q) for q in zip(*out)); np.savez(f"{T.OUT}/floor.tmp.npz", s=s, d=d, L=L); os.replace(f"{T.OUT}/floor.tmp.npz", f"{T.OUT}/floor.npz"); log("saved", len(s))
    for lo, hi in ((0, 2.5), (4, 7), (7, 10), (10, 13), (13, 20), (20, 40), (40, 85)): k = (np.abs(d) >= lo) & (np.abs(d) < hi); print(lo, hi, L[k].astype(np.float32).mean(0).round(4), "black", float((L[k].max(1) < 1e-5).mean()))
