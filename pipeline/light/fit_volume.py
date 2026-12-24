"""Random samples of bake_volume.py -> values of the grid (least squares with the interpolation that the game uses). Plain Python or Blender's Python (numpy only).
   BUILD_DIR=... python pipeline/light/fit_volume.py tag=big out=vol_fit.npz [S=803 ds=2 ...] [check=2]     check = number of batches that are kept out of the fit and used to measure the error"""
import glob, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path.insert(0, HERE)
import numpy as np
from grid import Grid, Normal


def load(p):
    """s, d, height, light and weight of the places. Places inside a trunk or a stone see nothing at all and are left out. Weight = square of the share of free air around the place: between the leaves of a plant it is dark
    because of this very plant, and the game multiplies with the plant's own sky visibility already. With this weight volume x own visibility gives the light of the film on leaves (docs/light.md)."""
    z = np.load(p); L = z["L"].astype(np.float32); ok = L.max((1, 2)) > 2e-4; a = z["near"].astype(np.float32).mean(1) / 255; return tuple(z[k][ok] for k in "sdh") + (L[ok], a[ok] ** 2 + 1e-3)


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]; o = dict(x.split("=", 1) for x in a if "=" in x); B = os.path.join(os.environ["BUILD_DIR"], "light"); g = Grid(**{k: (int if k in "SDH" else float)(o[k]) for k in ("S", "D", "H", "ds", "a", "b", "h0", "k", "q") if k in o})
    files = sorted(glob.glob(f"{B}/vol_{o.get('tag', 'big')}_[0-9]*.npz"), key=lambda p: int(p.rsplit("_", 1)[1][:-4])); nc = int(o.get("check", 0)); fit, chk = files[:len(files) - nc], files[len(files) - nc:]; f = Normal(g, 18); t = time.time()
    odd = Normal(g, 18)
    for i, p in enumerate(fit): s, d, h, L, w = load(p); (odd if i % 2 else f).add(s, d, h, L.reshape(len(s), 18), w)
    sm = float(o.get("smooth", .02))
    if odd.count:                                                                                       # two independent halves show the noise that is left
        a, b = (x.solve(sm).reshape(g.shape + (6, 3))[..., 1] for x in (f, odd)); m = (a + b) / 2; e = (a - b) / 2; k = np.abs(g.d) < 40; print("noise of the values, rms / mean per side:", (np.sqrt((e[:, k] ** 2).mean((0, 1, 2))) / m[:, k].mean((0, 1, 2))).round(4).tolist(), "median |error| / value:", np.median(np.abs(e[:, k]) / np.maximum(m[:, k], 1e-4), (0, 1, 2)).round(4).tolist()); f.A += odd.A; f.B += odd.B; f.count += odd.count
    V = f.solve(sm).reshape(g.shape + (6, 3)); print(f"{f.count} places, {f.count / g.n:.0f} per node, {time.time() - t:.0f} s, lowest value {V.min():.4f}, share below 0: {(V < 0).mean():.5f}"); V = np.maximum(V, 0)
    np.savez(f"{B}/{o.get('out', 'vol_fit.npz')}", V=V.astype(np.float32), grid=json.dumps({k: getattr(g, k) for k in ("S", "D", "H", "ds", "a", "b", "h0", "k", "q")}))
    for p in chk:
        s, d, h, L, w = load(p); r = g.sample(V, s, d, h) - L; print(os.path.basename(p), "rms error per side / mean per side (sampling noise and small-scale changes included)", (np.sqrt((r[..., 1] ** 2).mean(0)) / L[..., 1].mean(0)).round(3).tolist(), "bias", (r[..., 1].mean(0) / L[..., 1].mean(0)).round(4).tolist())
