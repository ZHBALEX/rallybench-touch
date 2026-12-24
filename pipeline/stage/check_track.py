"""How far are the grids of stage/track.pack from the functions of the film? Bilinear samples at 100,000 random points against route.surface() and the terrain meshes.
Also writes test/track.ref.json, a few hundred places with the values of route.py, for test/track.test.ts.

    FILM_DIR=… BUILD_DIR=… python pipeline/stage/check_track.py          (after make_track.py)"""
import json, os
import numpy as np
from film import BUILD, GAME, R, read_pack, sd, sim
from ground import Ground

meta, A = read_pack(os.path.join(BUILD, "track.pack")); g = np.random.default_rng(1); N = 100_000; G = Ground()


def bilinear(a, m, s, d):
    f = np.clip(s / m["ds"], 0, m["ns"] - 1.000001); i = f.astype(int); u = f - i; e = np.clip((d - m["d0"]) / m["dd"], 0, m["nd"] - 1.000001); j = e.astype(int); v = e - j; a = a.astype(float)
    return ((a[i, j] * (1 - v) + a[i, j + 1] * v) * (1 - u) + (a[i + 1, j] * (1 - v) + a[i + 1, j + 1] * v) * u) * m["unit"]


def show(name, e): e = np.abs(e) * 1000; print(f"{name:58s} mean {e.mean():6.3f} mm   99 % {np.percentile(e, 99):6.2f}   max {e.max():6.2f} mm   ({len(e)} points)")


s, d = g.uniform(0, R.L, N), g.uniform(-2.45, 2.45, N); q = R.surface(s, d); e = bilinear(A["h_road"], meta["road"], s, d) - q["z"] - R.verge(s, d); on = q["over"] < -.12; calm = on & (np.abs(q["patch"] + .01) > .16); show("h_road - route.surface(), tarmac without its edge", e[on]); show("   the same away from the edges of repair patches", e[calm]); show("   the outermost 12 cm of the tarmac", e[~on])
s, d = g.uniform(0, R.L, N), g.uniform(-4, 4, N); e = bilinear(A["h_road"], meta["road"], s, d) - G.top(s, d); show("h_road - visible ground, |d| < 4", e)
s, d = g.uniform(0, R.L, N), g.uniform(4, 24, N) * g.choice([-1, 1], N); e = bilinear(A["h_land"], meta["land"], s, d) - G.top(s, d); show("h_land - terrain mesh, 4 < |d| < 24", e)
m = meta["sdmap"]; s, d = g.uniform(5, R.L - 5, N), g.uniform(-12, 12, N); P = R.xy(s, d); f = (P - (m["x0"], m["y0"])) / m["step"]; i = f.astype(int); u, v = (f - i).T; T = A["sdmap"].astype(float); b = lambda k: (T[i[:, 1], i[:, 0], k] * (1 - u) + T[i[:, 1], i[:, 0] + 1, k] * u) * (1 - v) + (T[i[:, 1] + 1, i[:, 0], k] * (1 - u) + T[i[:, 1] + 1, i[:, 0] + 1, k] * u) * v
show("sdmap, bilinear, |d| < 12: s", b(0) * m["sUnit"] - s); show("sdmap, bilinear, |d| < 12: d", b(1) * m["dUnit"] - d)

# ---------------------------------------------------------------- values for the test of the TypeScript class
s = np.concatenate([[0, .1, R.L - .1, R.L], g.uniform(0, R.L, 396)]); d = np.concatenate([[0, 1, -1, 0], g.uniform(-2.3, 2.3, 196), g.uniform(-24, 24, 200)]); q = R.surface(s, d); P = R.xy(s, d); C = R.centre(s); run = sim("run"); t = g.uniform(0, run["t"][-1], 60); r5 = lambda v: [round(float(x), 5) for x in np.ravel(v)]
bed = np.stack([R.S[::16], R.X[::16]], 1); fine = np.abs(d) < 2.3
ref = dict(note="made by pipeline/stage/check_track.py from the film's route.py and run.npz", s=r5(s), d=r5(d), x=r5(P[:, 0]), y=r5(P[:, 1]), cz=r5(C[:, 2]), heading=r5(R.heading(s)), curvature=r5(R._i(s, R.K)), bank=r5(R._i(s, R.BANK)), edgeL=r5(R.edge(s, -1)), edgeR=r5(R.edge(s, 1)), open=r5(R.openness(s)),
           ground=r5(C[:, 2] + np.where(fine, q["z"] + R.verge(s, d), G.top(s, d))), water=r5(np.clip(q["water"], 0, None)), dirt=r5(q["dirt"]), patch=r5(q["patch"]), over=r5(q["over"]), run=dict(t=r5(t), **{k: r5(np.interp(t, run["t"], run[k])) for k in ("s", "d", "x", "y", "zb", "yaw", "pitch", "roll", "v", "wheel", "hyaw")}))
p = os.path.join(GAME, "test", "track.ref.json"); json.dump(ref, open(p, "w"), separators=(",", ":")); print("->", os.path.relpath(p, GAME), os.path.getsize(p) // 1000, "kB")
