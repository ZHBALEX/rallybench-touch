"""Windscreen as polynomials: python pipeline/rain/surface.py -> src/rain/surface.json   (FILM_DIR = film project; numpy, scipy)

The film describes the glass as a surface ws(u, v) and unrolls it into a flat plane (rain_geom.py), so that water runs on an even grid and drops stay round.
The game needs the same maps in shaders. All of them are smooth, low polynomials are exact to a few hundredths of a millimetre.

  glass plane  X to the right, Y up along the glass, millimetres, origin at the middle of the lower edge
  sweep plane  p to the right, q up, millimetres, origin at the wiper pivot: radius = |(p, q)|, blade angle = atan2(p, q)

JSON: "even"/"odd" say how a polynomial depends on the first variable a: sum c[i][j] a^(2i) b^j, for odd ones times a. "full": sum c[i][j] a^i b^j.
  xy    (u -1..1, v 0..1)      -> X, Y            uv    (X / 700, Y / 800) -> u, v          sweep (X / 700, Y / 800) -> p, q
  unsweep  (p / 700, q / 800)  -> X, Y
  pos   (X / 700, Y / 800)     -> car space, metres, outer face             ex, ey, n  the same -> unit vectors of the plane axes and the normal (out of the car)"""
import json, os, sys
import numpy as np
sys.dont_write_bytecode = True; FILM = os.environ["FILM_DIR"]; sys.path.insert(0, os.path.join(FILM, "assets"))
import hardpoints as hp, rain_geom as geom, wiper
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "rain", "surface.json"); SX, SY = 700.0, 800.0
U = geom.Unroll(); u, v = np.meshgrid(np.linspace(-1.0, 1.0, 161), np.linspace(-.05, 1.02, 109)); X, Y = (q * 1e3 for q in U.xy(u, v)); O, A, e1, e2 = wiper.basis(); P = hp.ws(u, v); worst = {}


def fit(name, f, a, b, kind, ni, nj):
    pw = [(i, j) for i in range(ni) for j in range(nj) if kind != "full" or i + j < max(ni, nj)]; e = [(1 if kind == "full" else 2) * i + (kind == "odd") for i, j in pw]; M = np.stack([a.ravel() ** k * b.ravel() ** j for k, (i, j) in zip(e, pw)], 1)
    c = np.linalg.lstsq(M, f.ravel(), rcond=None)[0]; worst[name] = max(worst.get(name, 0), float(np.abs(M @ c - f.ravel()).max())); C = np.zeros((ni, nj))
    for (i, j), k in zip(pw, c): C[i, j] = k
    return dict(kind=kind, c=[[float(f"{k:.8g}") for k in r] for r in C])


x, y = X / SX, Y / SY; ex, ey, n = U.frame3d(u, v); q = (P - O) * 1e3; par = ("odd", "even", "even"); per = ("even", "odd", "odd")
out = dict(scale=[SX, SY], xy=[fit("xy mm", X, u, v, "odd", 3, 4), fit("xy mm", Y, u, v, "even", 3, 4)], uv=[fit("uv", u, x, y, "odd", 3, 4), fit("uv", v, x, y, "even", 3, 4)],
           sweep=[fit("sweep mm", q @ e2, x, y, "full", 5, 5), fit("sweep mm", q @ e1, x, y, "full", 5, 5)], unsweep=[fit("unsweep mm", X, q @ e2 / SX, q @ e1 / SY, "full", 5, 5), fit("unsweep mm", Y, q @ e2 / SX, q @ e1 / SY, "full", 5, 5)],
           pos=[fit("pos m", P[..., i], x, y, par[i], 3, 4) for i in range(3)],
           ex=[fit("frame", ex[..., i], x, y, per[i], 2, 3) for i in range(3)], ey=[fit("frame", ey[..., i], x, y, par[i], 2, 3) for i in range(3)], n=[fit("frame", n[..., i], x, y, par[i], 2, 3) for i in range(3)])
X1 = float(U.xy(np.array(1.0), np.array(0.0))[0]) * 1e3; Y1 = float(U.xy(np.array(1.0), np.array(1.0))[1]) * 1e3; Y2 = float(U.xy(np.array(0.0), np.array(1.0))[1]) * 1e3
out["box"] = [-716.0, -5.0, 716.0, 811.0]; assert X1 < 716 and max(Y1, Y2) < 811
out["pane"] = dict(halfWidth=[.704, -.106], height=.7901, corner=geom.CORNER, seal=geom.SEAL, thick=hp.WS_THICK)
out["wiper"] = dict(pivot=[float(k) for k in O], axis=[float(k) for k in A], up=[float(k) for k in e1], right=[float(k) for k in e2], r0=wiper.R0 * 1e3, r1=wiper.R1 * 1e3, park=float(wiper.PARK), end=float(wiper.END), stroke=wiper.STROKE, pause=wiper.PAUSE, flat=wiper.FLAT, lag=wiper.LAG)
a = np.linspace(wiper.PARK - .03, wiper.END + .03, 24); F = wiper._fit(); g = lambda n: np.interp(a, F["a"], F[n]); L = wiper.R_PIN - wiper.R_HINGE
out["wiper"]["poses"] = dict(angle0=float(a[0]), step=float(a[1] - a[0]), hinge=[float(f"{k:.6g}") for k in -np.arctan2(g("pin") - wiper.Z_HINGE, L)], z=[float(f"{k:.6g}") for k in g("z")], pitch=[float(f"{k:.6g}") for k in g("pitch")], bend=[float(f"{k:.6g}") for k in g("k")])
json.dump(out, open(OUT + ".tmp", "w"), separators=(",", ":")); os.replace(OUT + ".tmp", OUT); print("largest errors:", {k: float(f"{e:.2g}") for k, e in worst.items()}, os.path.getsize(OUT), "bytes")
