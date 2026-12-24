"""Sky light on road and land (Blender, graphics card): irradiance / pi on the smooth ground, all plants and props in place, bounces included.
   ... --python pipeline/light/bake_ground.py -- spp=256 [texel=.125] [half=14] [parts=4] [tag=quick]     -> BUILD_DIR/light/ground_<tag>.npz: L (ns, nd, 3) half floats, row = s, column = d from -half, ds = dd = texel"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, numpy as np
from stage_scene import R, log


def surface(g, s, d):
    """Centre and the two edge vectors of the texels (s, d arrays of texel centres): a plane that touches the drawn ground from above, tilted like the ground around it."""
    S, D = np.meshgrid(s, d, indexing="ij"); a, b = S.ravel(), D.ravel(); xy = R.xy(a, b); z = g(a, b, xy).reshape(S.shape); st = s[1] - s[0]
    f = np.pad(z, 3, mode="edge"); k = np.array([1, 2, 3, 2, 1.0]) / 9; sm = np.apply_along_axis(np.convolve, 0, np.apply_along_axis(np.convolve, 1, f, k, "valid"), k, "valid"); zs, zd = np.gradient(sm, st); zs, zd = zs[1:-1, 1:-1].ravel(), zd[1:-1, 1:-1].ravel()
    top = np.full(S.shape, -99.0)                                                                      # highest point of the ground above this plane within the texel, on a 3 x 3 grid
    for u in (-.4, 0, .4):
        for v in (-.4, 0, .4): q = g(a + u * st, b + v * st, R.xy(a + u * st, b + v * st)) - (zs * u + zd * v) * st; top = np.maximum(top, q.reshape(S.shape))
    P = np.concatenate([xy, top.reshape(-1, 1) + .008], 1); t, r = R.ahead(a), R.right(a); k = np.clip(1 - R._i(a, R.K) * b, .2, 3)[:, None]; return P, np.concatenate([t * k, zs[:, None]], 1) * st, np.concatenate([r, zd[:, None]], 1) * st


if __name__ == "__main__":
    o = T.options(); spp, tag, st, half, parts = int(o.get("spp", 64)), o.get("tag", "t"), float(o.get("texel", .125)), float(o.get("half", 14)), int(o.get("parts", 4)); T.build(); T.cycles(spp); g = T.Ground(); water = [x for x in T.bpy.data.objects if x.name.startswith("DITCH")]; print("water without shadow:", [x.name for x in water]); [T.hide(x) for x in water]      # the bed below the water in the ditch gets the light of the water's surface
    ns, nd = int(round(R.L / st)), int(round(2 * half / st)); out = np.empty((ns, nd, 3), np.float16)
    c = np.array([(-.5, -.5), (1.46, -.5), (-.5, 1.46)])                                               # triangle that holds the whole texel but not the centre of a neighbour
    for q in range(parts):
        i = np.arange(ns * q // parts, ns * (q + 1) // parts); s, d = (i + .5) * st, (np.arange(nd) + .5) * st - half; P, X, Y = surface(g, s, d); x, y = np.meshgrid(np.arange(len(i)), np.arange(nd), indexing="ij"); u = np.stack([y.ravel() + .5, x.ravel() + .5], 1)
        ob = T.triangles(np.stack([P + X * a[1] + Y * a[0] for a in c[[0, 1, 2]]], 1), u[:, None] + c[None], nd, len(i)); log("surface", q, len(P)); L = T.bake(ob, nd, len(i)); T.remove(ob); out[i] = L; print("mean", L.mean((0, 1)), "road", L[:, nd // 2 - 8:nd // 2 + 8].mean((0, 1)), flush=True)
    np.savez(f"{T.OUT}/ground_{tag}.tmp.npz", L=out, texel=st, half=half); os.replace(f"{T.OUT}/ground_{tag}.tmp.npz", f"{T.OUT}/ground_{tag}.npz"); log("saved")
