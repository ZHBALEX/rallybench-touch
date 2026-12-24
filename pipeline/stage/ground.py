"""Height and nature of the ground anywhere on the stage, as one function of (s, d), put together from what the film draws:

    |d| < 3.0        the finished road: route.surface() (ruts, patches, bumps, broken edge) + route.verge() (gravel shoulder, ditch), the shoulder a little lower as in road_mat.shape()
    3.0 .. 3.5       the road mesh dives into the terrain
    up to 13.4       env_verge.npz, strips along the road
    up to 42         env_mid.npz, a regular grid in the world
    further out      env_far.npz

Heights are given above the profile z(s) of the centre line."""
import numpy as np
from film import R, sim
from route import sst, fbm


class Strips:
    """env_verge: the same columns of d on both sides, one row every 14 cm."""
    def __init__(t):
        z = sim("env_verge"); s, d = z["s"], z["d"]; t.k = k = int(np.argmax(np.diff(s) > 0)) + 1; n = len(s) // 2 // k; t.dd = np.abs(d[:k]).astype(float); t.ds = float(s[k]); t.n = n
        both = lambda a: a.reshape(2, n, k)                                                  # [side, row, column], side 0 = left
        t.z = both(z["v"][:, 2] - R._i(s, R.Z)); t.m = {a: both(z[a]).astype(np.float32) / 255 for a in ("bare", "turf", "moss", "mud", "wet")}; t.lo, t.hi = t.dd[0], t.dd[-1]

    def at(t, grids, s, d):
        """Bilinear values of several grids at (s, d); d is clamped to the strip."""
        a = np.clip(np.abs(d), t.lo, t.hi - 1e-6); j = np.clip(np.searchsorted(t.dd, a, "right") - 1, 0, t.k - 2); v = (a - t.dd[j]) / (t.dd[j + 1] - t.dd[j]); f = np.clip(s / t.ds, 0, t.n - 1.000001); i = f.astype(int); u = f - i; q = (d > 0).astype(int)
        return [(g[q, i, j] * (1 - u) + g[q, i + 1, j] * u) * (1 - v) + (g[q, i, j + 1] * (1 - u) + g[q, i + 1, j + 1] * u) * v for g in grids]


class Grid:
    """env_mid / env_far: vertices of a regular world grid, only a corridor of it exists."""
    def __init__(t, name, step):
        z = sim(name); v = z["v"].astype(float); t.h = step; t.o = v[:, :2].min(0); i = np.round((v[:, :2] - t.o) / step).astype(int); t.g = np.full(i.max(0) + 2, np.nan); t.g[i[:, 0], i[:, 1]] = v[:, 2]

    def __call__(t, P):
        """World heights at points (n, 2); nan where the grid has no cell."""
        f = (P - t.o) / t.h; i = np.floor(f).astype(int); ok = (i >= 0).all(1) & (i < np.array(t.g.shape) - 1).all(1); o = np.full(len(P), np.nan); a, b = i[ok].T; u, v = (f[ok] - i[ok]).T
        o[ok] = (t.g[a, b] * (1 - u) + t.g[a + 1, b] * u) * (1 - v) + (t.g[a, b + 1] * (1 - u) + t.g[a + 1, b + 1] * u) * v; return o


class Ground:
    def __init__(t):
        import road_mat
        t.bites = road_mat.bites; t.strips = Strips(); t.mid = Grid("env_mid", .55); t.far = Grid("env_far", 2.6)
        q = sim("env_scatter"); s, d, z = q["grass_short|s"].astype(float), q["grass_short|d"].astype(float), q["grass_short|p"][:, 2]; k = (np.abs(d) < 3.3) & (np.abs(d) > 2.7); e = z[k] - (R._i(s[k], R.Z) + R.surface(s[k], d[k])["z"] + R.verge(s[k], d[k]))
        t.low = float(np.clip(-np.median(e) - .025, 0, .10))                                 # road_mat.Terrain: the shoulder goes down to the roots of the grass

    def land(t, s, d):
        """Terrain meshes only."""
        s, d = np.asarray(s, float).ravel(), np.asarray(d, float).ravel(); a = np.abs(d); z = t.strips.at([t.strips.z], s, d)[0]; m = a > 13.0
        if m.any():
            P = R.xy(s[m], d[m]); q = t.mid(P); w = t.far(P); q = np.where(np.isfinite(q), q, np.where(np.isfinite(w), w, np.nan)) - R._i(s[m], R.Z); k = sst(13.0, 13.38, a[m]); z[m] = np.where(np.isfinite(q), z[m] * (1 - k) + np.nan_to_num(q) * k, z[m])
        return z

    def top(t, s, d, q=None):
        """The ground that one sees and that carries a wheel. q = route.surface(s, d) if it is known already."""
        s, d = np.broadcast_arrays(np.asarray(s, float), np.asarray(d, float)); shape = s.shape; s, d = s.ravel(), d.ravel(); a = np.abs(d); z = np.empty(len(s)); m = a < 4.2
        if m.any():
            sm, dm, am = s[m], d[m], a[m]; r = R.surface(sm, dm) if q is None else {k: v.ravel()[m] for k, v in q.items()}; x = r["z"] + R.verge(sm, dm) - t.low * sst(.05, .46, r["over"] + t.bites(sm, np.sign(dm))); o = am > 3.0
            if o.any():
                n = fbm(sm[o] / .8, dm[o] / .8, 83, 3); l = t.strips.at([t.strips.z], sm[o], dm[o])[0]; w = sst(3.05, 3.50, am[o] + .15 * n); x[o] = np.maximum(x[o] * (1 - w) + (l + .014 + .045 * n - .085 * sst(3.35, 4.0, am[o])) * w, np.where(am[o] > 3.05, l, -9))
            z[m] = x
        if (~m).any(): z[~m] = t.land(s[~m], d[~m])
        return z.reshape(shape)

    def nature(t, s, d, q):
        """What lies there: standing water (m), loose dirt, softness, repair patch (0..1, .5 = its border, 25 cm wide ramp). q = route.surface(s, d)."""
        s, d = np.broadcast_arrays(np.asarray(s, float), np.asarray(d, float)); a = np.abs(d); over = q["over"]; bare, turf, moss, mud = (x.reshape(s.shape) for x in t.strips.at([t.strips.m[k] for k in ("bare", "turf", "moss", "mud")], s.ravel(), d.ravel()))
        out = sst(2.85, 3.55, a); edge = sst(-.05, .10, over + t.bites(s, np.sign(d)))                    # 0 -> 1: from the shoulder to the meadow; from the tarmac to the shoulder
        dirt = np.clip(q["dirt"], 0, 1) * (1 - out) + np.clip(.95 * np.maximum(bare, mud) + .25 * (1 - turf), 0, 1) * out; soft = .42 * edge * (1 - out) + np.clip(.92 - .48 * bare * (1 - mud) + .08 * np.maximum(moss, mud), 0, 1) * out
        return np.where(over < .25, np.clip(q["water"], 0, None), 0), dirt, soft, np.where(over < 0, np.clip(.5 - q["patch"] / .25, 0, 1), 0)


class Ditch:
    """Water that stands in the ditches (env_ditch.npz): depth above the ground at (s, d), 0 where it is dry."""
    def __init__(t):
        from scipy.spatial import cKDTree
        z = sim("env_ditch"); t.z = z["v"][:, 2] - R._i(z["s"], R.Z); t.tree = cKDTree(z["v"][:, :2])

    def level(t, s, d):
        """Height of the water above z(s), or -99."""
        dist, i = t.tree.query(R.xy(np.asarray(s, float).ravel(), np.asarray(d, float).ravel()), distance_upper_bound=.17, workers=-1); return np.where(np.isfinite(dist), t.z[np.minimum(i, len(t.z) - 1)], -99.0).reshape(np.shape(s))
