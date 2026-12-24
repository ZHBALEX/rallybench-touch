"""stage/track.pack: centre line, heights for the wheels, water / dirt / softness, solid things, map world -> (s, d).

    FILM_DIR=… BUILD_DIR=… python pipeline/stage/make_track.py

Plain Python with numpy and scipy, about a minute. Formats: docs/ASSETS.md; everything a reader needs (steps, units, names) is in the meta of the file."""
import time
import numpy as np
from film import R, publish, sim, sd
from ground import Ground, Ditch
import solids as SO

T0 = time.time(); log = lambda *a: print(f"[{time.time() - T0:5.1f}s]", *a, flush=True)
ROAD = dict(ds=1 / 8, d0=-4.0, dd=1 / 16, unit=5e-5); LAND = dict(ds=.5, d0=-24.0, dd=.25, unit=5e-4); SURF = dict(ds=.25, d0=-8.0, dd=.125, waterUnit=.00025)
G = Ground(); D = Ditch(); log(f"ground, shoulder lowered by {G.low * 100:.1f} cm")


def axes(g): n = int(round(R.L / g["ds"])) + 1; k = int(round(-2 * g["d0"] / g["dd"])) + 1; g["ns"], g["nd"] = n, k; return np.arange(n) * g["ds"], g["d0"] + np.arange(k) * g["dd"]


def rows(s, d, fn, n=1500):
    """fn(S, D) in slices along s."""
    out = [fn(*np.meshgrid(s[i:i + n], d, indexing="ij")) for i in range(0, len(s), n)]; return [np.concatenate(c) for c in zip(*out)] if isinstance(out[0], tuple) else np.concatenate(out)


def heights():
    s, d = axes(ROAD); h = rows(s, d, G.top); log("road", h.shape, "range", h.min().round(3), h.max().round(3)); road = np.round(h / ROAD["unit"]); assert np.abs(road).max() < 32767
    # the coarse grid holds means over its cells: moss and tufts of the terrain mesh are finer than its step
    s, d = axes(LAND); h = 0; o = (np.arange(4) + .5) / 4 - .5
    for a in o:
        for b in o: h = h + rows(np.clip(s + a * LAND["ds"], 0, R.L), d + b * LAND["dd"], G.top) / 16
    log("land", h.shape, "range", h.min().round(3), h.max().round(3)); land = np.round(h / LAND["unit"]); assert np.abs(land).max() < 32767; return road.astype(np.int16), land.astype(np.int16)


def nature():
    s, d = axes(SURF)
    def f(S, D_):
        q = R.surface(S, D_); w, dirt, soft, patch = G.nature(S, D_, q); a = np.abs(D_); m = (a > 3.1) & (a < 6.4); w[m] = np.maximum(w[m], np.clip(D.level(S[m], D_[m]) - G.top(S[m], D_[m]), 0, None))
        return np.stack([np.clip(np.round(w / SURF["waterUnit"]), 0, 255), *(np.round(np.clip(v, 0, 1) * 255) for v in (dirt, soft, patch))], -1).astype(np.uint8)
    q = rows(s, d, f); log("surface", q.shape, "wet share of the road", (q[:, np.abs(d) < 2.3, 0] > 4).mean().round(3)); return q


def world_map(step=2.0, reach=140.0):
    """Nearest point of the centre line for a regular world grid."""
    x0, y0 = (np.floor((v.min() - reach) / step) * step for v in (R.X, R.Y)); w, h = (int(np.ceil((v.max() + reach - o) / step)) + 1 for v, o in ((R.X, x0), (R.Y, y0))); P = np.stack(np.meshgrid(x0 + step * np.arange(w), y0 + step * np.arange(h)), -1).reshape(-1, 2)
    s, d = sd(P); q = np.stack([np.round(s * 20), np.clip(np.round(d * 200), -32767, 32767)], 1).astype(np.int16).reshape(h, w, 2); log("sdmap", q.shape); return q, dict(x0=float(x0), y0=float(y0), step=step, w=w, h=h, sUnit=1 / 20, dUnit=1 / 200)


run = sim("run"); road, land = heights(); surf = nature(); smap, smeta = world_map(); so, _ = SO.collect(); log("solids", len(so), {SO.TYPES[i][0]: int((so[:, 4] == i).sum()) for i in range(len(SO.TYPES))})
line = {k: v.astype(np.float32) for k, v in dict(x=R.X, y=R.Y, z=R.Z, head=R.HEAD, k=R.K, bank=R.BANK, edgeL=R.edge(R.S, -1), edgeR=R.edge(R.S, 1), open=R.openness(R.S), line_d=np.interp(R.S, run["s"], run["d"]), line_v=np.interp(R.S, run["s"], run["v"])).items()}
s0 = np.concatenate([[0], np.cumsum([a for a, _ in R.SEG])]); L3 = lambda a: [[round(float(x), 3) for x in q] for q in a]
meta = dict(length=R.L, ds=R.DS, n=len(R.S), halfWidth=R.HALF_W, road=ROAD, land=LAND, surf=SURF, sdmap=smeta, solidTypes=[n for n, _, _ in SO.TYPES], solidInfo=[dict(name=n, kind=k, mass=m) for n, k, m in SO.TYPES],
            note="x y z head k bank edgeL edgeR open line_d line_v: one value every ds metres. Heading: 0 = +Y, clockwise positive; k = curvature 1/m, + = right turn; bank: slope, + = falls to the right (already part of h_road); edgeL / edgeR: paved half width, positive on both sides. "
                 "h_road, h_land: height above z(s), times unit. surf: water depth (times waterUnit m), loose dirt, 0 tarmac .. 255 soft, repair patch (> 127 = inside).",
            pools=dict(columns=["s", "d", "halfLength", "halfWidth", "depth"], rows=L3(R.POOL)), wash=dict(columns=["s", "halfLength", "side", "strength"], rows=L3(R.WASH)), patches=dict(columns=["s0", "s1", "d0", "d1", "skew"], rows=L3(R.PATCH)),
            segments=dict(columns=["s", "length", "radius (0 = straight, + = right)"], rows=L3((a, l, r) for a, (l, r) in zip(s0, R.SEG))), jump=1238.0,
            zones=dict(columns=["s", "clearLeft", "clearRight", "densityLeft", "densityRight", "deepForest", "birchLeft", "birchRight"], rows=L3(R.ZONE)), rough=dict(amp=.0035, ds=.23, dd=.3, seed=77, note="fine noise that the film's car felt on top of h_road: amp * vnoise(s / ds, d / dd, seed) of route.py"))
# No "vertex" or "index" hints in track.pack and run.pack, plain gzip only: the server of the leaderboard drives every run again with these files, and it cannot load the WebAssembly decoder of the mesh codecs.
publish("track.pack", meta, {**line, "h_road": road, "h_land": land, "surf": surf, "solids": so, "sdmap": smap}); log("done")
