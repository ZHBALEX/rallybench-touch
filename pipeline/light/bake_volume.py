"""Traces the light from the six world directions at random places along the stage (Blender, graphics card). fit_volume.py turns the result into the grid of the game.
   ... --python pipeline/light/bake_volume.py -- n=400000 spp=64 batch=0,1 [tag=quick]     -> BUILD_DIR/light/vol_<tag>_<batch>.npz: s, d, h, xyz, L (n, 6, 3) half floats,
   near (n, 5): share of free directions within a short distance for the sides +X -X +Y -Y +Z = how much air there is around the place"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, numpy as np
from stage_scene import R, log
NEAR = (0, .4, .25), (.4, 1.5, .5), (1.5, 99, 1.0)                                                          # heights from, to; distance in metres that counts as "around the place"
SIX = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)], float)


def places(n, first, g, s0=0.0):
    """Evenly spread places, dense near the road and near the ground: uniform in s (from s0 to the end), asinh(d / 6) and log(h + .35). They follow one endless low-discrepancy sequence, first = number of the first one, so all batches together are even too."""
    x = np.power(np.roots([1, 0, 0, -1, -1]).real.max(), -np.arange(1.0, 4)); u = (.5 + np.outer(np.arange(first, first + n, dtype=np.float64), x)) % 1.0
    s = s0 + u[:, 0] * (R.L - s0); D = np.arcsinh(76 / 6.0); d = 6.0 * np.sinh((u[:, 1] * 2 - 1) * D); a, b = np.log(.03 + .35), np.log(27 + .35); h = np.exp(a + (b - a) * u[:, 2]) - .35
    xy = R.xy(s, d); s2, d2 = T.project(xy); k = np.abs(np.abs(d2) - np.abs(d)) < .3; s, d, h, xy = s2[k], d2[k], h[k], xy[k]; z = g(s, d, xy); k = np.isfinite(z); return s[k], d[k], h[k], np.concatenate([xy[k], (z[k] + h[k])[:, None]], 1)


if __name__ == "__main__":
    o = T.options(); n, spp, tag = int(o.get("n", 100000)), int(o.get("spp", 32)), o.get("tag", "t"); T.build(plants=o.get("plants", "1") != "0"); T.cycles(spp, nee=o.get("nee", "1") != "0"); g = T.Ground()
    for b in (int(x) for x in o.get("batch", "0").split(",")):
        s, d, h, P = places(n, b * n, g); log("batch", b, len(s), "places"); size = np.clip(h * .3, .008, .05)
        ob, w, ht = T.probes(np.repeat(P, 6, 0), np.tile(SIX, (len(P), 1)), np.repeat(size, 6)); log("probes"); L = T.bake(ob, w, ht).reshape(-1, 3)[:len(P) * 6].reshape(-1, 6, 3); T.remove(ob); near = np.zeros((len(P), 5), np.float32)
        for lo, hi, dist in NEAR:
            k = np.nonzero((h >= lo) & (h < hi))[0]; T.cycles(16); ob, w, ht = T.probes(np.repeat(P[k], 5, 0), np.tile(SIX[:5], (len(k), 1)), np.repeat(size[k], 5)); near[k] = T.bake(ob, w, ht, dist)[..., 0].reshape(-1)[:len(k) * 5].reshape(-1, 5); T.remove(ob)
        T.cycles(spp); print("free air", near.mean(0).round(3).tolist())
        print("mean light per side", L.mean(0).round(4).tolist(), "black", float((L.max((1, 2)) < 1e-4).mean())); np.savez(f"{T.OUT}/vol_{tag}_{b}.tmp.npz", s=s.astype(np.float32), d=d.astype(np.float32), h=h.astype(np.float32), xyz=P.astype(np.float32), L=L.astype(np.float16), near=np.round(near * 255).astype(np.uint8)); os.replace(f"{T.OUT}/vol_{tag}_{b}.tmp.npz", f"{T.OUT}/vol_{tag}_{b}.npz"); log("saved")
