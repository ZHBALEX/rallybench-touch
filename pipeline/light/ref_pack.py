"""Turns the reference pictures of ref_views.py into small packs for test/light.html (not published): shots/light/ref/fog_<frame>.pack with a, b (rgb half floats: with and without fog), pos (rgba float, world position relative to the camera, w = hit).
   FILM_DIR=... BUILD_DIR=... python pipeline/light/ref_pack.py"""
import os, sys, glob, re
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [HERE, os.path.join(HERE, "..", "lib")]
import numpy as np, OpenEXR
from pack import write_pack


def layers(p):
    with OpenEXR.File(p, separate_channels=True) as f: return {k.split(".", 1)[-1]: np.asarray(c.pixels) for q in f.parts for k, c in q.channels.items()}


if __name__ == "__main__":
    B = os.path.join(os.environ["BUILD_DIR"], "light", "ref"); out = os.path.join(HERE, "../../shots/light/ref"); cam = np.load(os.path.join(os.environ["FILM_DIR"], "sim/cam_hero.npz"))["cam"]
    for n, f in (("closed", "sky"), ("sun", "sky_sun")):                                                 # camera looks along +Y, the map of the game has +X in its middle
        if os.path.exists(f"{B}/{f}.exr"): q = layers(f"{B}/{f}.exr"); a = np.stack([next(v for k, v in q.items() if k.split(".")[-1] == c) for c in "RGB"] + [np.ones_like(next(iter(q.values())))], -1); print(n, write_pack(f"{out}/sky_{n}.pack", {}, dict(a=np.roll(a, -a.shape[1] // 4, 1).astype(np.float16)), gz=True))
    q = os.path.join(B, "..", "vol_check_1000.npz")
    if os.path.exists(q):                                                                               # traced places that took no part in the fit: sky closed, and with the bright clouds around the sun (check_sun.py)
        z = np.load(q); L = z["L"].astype(np.float32); a = z["near"].astype(np.float32).mean(1) / 255; k = np.nonzero(L.max((1, 2)) > 2e-4)[0][:60000]; col = lambda z, k: np.stack([z[c][k] for c in "sdh"], 1).astype(np.float32); A = dict(place=np.concatenate([col(z, k), (a[k, None] ** 2).astype(np.float32)], 1), light=L[k].astype(np.float16))
        q = os.path.join(B, "..", "check_sun.npz")
        if os.path.exists(q): z = np.load(q); k = slice(0, 60000); A.update(sunPlace=np.concatenate([col(z, k), np.ones((len(z["s"][k]), 1), np.float32)], 1), sunLight=z["glow"][k].astype(np.float16))
        q = os.path.join(B, "..", "floor.npz")
        if os.path.exists(q): z = np.load(q); k = np.random.default_rng(3).choice(len(z["s"]), 300000, replace=False); A.update(groundPlace=np.stack([z["s"][k], z["d"][k]], 1).astype(np.float32), groundLight=z["L"][k])
        print("places", write_pack(f"{out}/places.pack", {}, A, gz=True))
    q = os.path.join(B, "..", "spheres.npz")
    if os.path.exists(q):                                                                               # made by ref_spheres.py
        z = np.load(q); four = lambda a: np.concatenate([a, np.isfinite(a[..., :1])], -1); g = lambda k: [round(float(v), 5) for v in z[k].ravel()]
        print("balls", write_pack(f"{out}/spheres.pack", dict(names=[str(n) for n in z["names"]], radius=float(z["radius"]), dist=float(z["dist"]), fov=float(z["fov"]), **{k: g(k) for k in ("s", "d", "h", "P", "ahead", "right")}), dict(pic=four(z["pic"]).astype(np.float16), cell=np.nan_to_num(four(z["cell"])).astype(np.float16)), gz=True))
    for p in sorted(glob.glob(f"{B}/a_*.exr")):
        f = int(re.search(r"a_(\d+)", p)[1]); a, b = layers(p), layers(p.replace("a_", "b_")); C = cam[f - 1]; pos = np.stack([a[f"Position.{c}"] for c in "XYZ"], -1); hit = np.abs(pos).sum(-1) > 0; pic = lambda q: np.stack([q[f"Combined.{c}"] for c in "RGB"] + [np.ones_like(q["Combined.R"])], -1).astype(np.float16)
        rel = np.concatenate([np.where(hit[..., None], pos - C[:3, 3], 0), hit[..., None]], -1).astype(np.float32); n = write_pack(f"{out}/fog_{f:04d}.pack", dict(frame=f, cam=C.T.ravel().tolist(), hfov=66.0), dict(a=pic(a), b=pic(b), pos=rel), gz=True); print(f, n)
