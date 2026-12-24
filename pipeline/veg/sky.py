"""How much of the sky a point inside a plant sees: light is followed through a voxel grid of leaf area (Beer-Lambert) along many directions.

The voxel grid (Sky) gives the direction from which the light comes; how much arrives is taken from a trace of the full plants in Cycles (Traced)."""
import numpy as np


def directions(n=40):
    """Even directions on the sphere above -20 degrees."""
    i = np.arange(n) + .5; z = 1 - i / n * (1 + np.sin(np.radians(20))); a = i * 2.399963; r = np.sqrt(np.clip(1 - z * z, 0, 1)); return np.stack([r * np.cos(a), r * np.sin(a), z], 1)


def radiance(D):
    """Brightness of the film's closed sky over the height above the horizon (zenith = 1) and of the ground."""
    return np.where(D[:, 2] > 0, .62 + .38 * np.clip(D[:, 2], 0, 1), .07)


class Sky:
    def __init__(s, P, A, cell, n=40, ext=.5, floor=None):
        """P (k,3) points with leaf area A (k,) m². ext = mean projection of a leaf. floor = height below which nothing is seen."""
        P = np.asarray(P, float); s.c = cell; s.lo = P.min(0) - 2.5 * cell; s.n = np.ceil((P.max(0) - s.lo) / cell).astype(int) + 3; idx = np.floor((P - s.lo) / cell).astype(int); G = np.zeros(s.n); np.add.at(G, tuple(idx.T), np.asarray(A) / cell ** 2 * ext)
        s.dirs = directions(n); s.L = radiance(s.dirs); s.T = np.zeros((n, *s.n), np.float32)
        for q, d in enumerate(s.dirs): s.T[q] = s._sweep(G, d)
        if floor is not None:
            z = s.lo[2] + (np.arange(s.n[2]) + .5) * cell
            for q, d in enumerate(s.dirs):
                if d[2] < 0: s.T[q] *= np.clip((z - floor) / cell, 0, 1)[None, None]

    @staticmethod
    def _sweep(G, d):
        """Transmission from every cell to the outside in direction d."""
        ax = int(np.argmax(np.abs(d))); o = [i for i in range(3) if i != ax]; A = np.moveaxis(G, ax, 0); st = d / abs(d[ax]); ln = np.sqrt((st ** 2).sum()); out = np.zeros(A.shape, np.float32); acc = np.zeros(A.shape[1:]); it = range(A.shape[0] - 1, -1, -1) if d[ax] > 0 else range(A.shape[0])
        for k in it: out[k] = np.exp(-(acc + A[k] * .5) * ln); acc = _shift(acc + A[k], st[o[0]], st[o[1]])
        return np.moveaxis(out, 0, ax)

    def sample(s, P):
        """Transmission of all directions at points: (k, n)."""
        x = (np.asarray(P) - s.lo) / s.c - .5; i = np.clip(np.floor(x).astype(int), 0, s.n - 2); f = np.clip(x - i, 0, 1); o = 0
        for c in range(8): q = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); j = i + q; o = o + s.T[:, j[:, 0], j[:, 1], j[:, 2]] * np.prod(np.where(q == 1, f, 1 - f), 1)
        return o.T

    def at(s, P, N=None, both=True, chunk=60000):
        """Sky visibility 0..1 of points with normals (both = light on both sides of a leaf counts) and the mean direction of the light (bent normal)."""
        if N is not None and not both: P = P + N * 1.3 * s.c                                       # solid surfaces: just outside of their own cells
        ao, bent = np.empty(len(P)), np.empty((len(P), 3))
        for a in range(0, len(P), chunk):
            T = s.sample(P[a:a + chunk]); W = s.L[None]
            if N is not None: c = N[a:a + chunk] @ s.dirs.T; W = W * (np.abs(c) if both else np.maximum(c, 0))
            ao[a:a + chunk] = (T * W).sum(1) / (W.sum(1) + 1e-9); b = (T * s.L[None]) @ s.dirs; bent[a:a + chunk] = b / (np.linalg.norm(b, axis=1, keepdims=True) + 1e-9)
        return ao, bent


class Traced:
    """Sky visibility traced in Cycles (trace.py): light on both sides of the real leaves and on the outside of twigs, bark and stone of a plant that stands alone on open ground, divided by the light on the same plate without the plant."""
    def __init__(s, path, plate, covered=False):
        """plate(N) = light on a plate with this normal in the open. covered: bark may lie under a shell of moss."""
        from scipy.spatial import cKDTree
        z = np.load(path); p, n, a, b = (z[k].astype(float) for k in ("p", "n", "front", "back")); c = z["cls"]; s.covered, s.set = covered, {}
        for k in (0, 1, 2):
            i = np.nonzero(c == k if not (covered and k) else c > 0)[0]
            if len(i) > 40: s.set[k] = (cKDTree(p[i]), n[i], np.clip(a[i], 0, 1.2), np.clip(b[i], 0, 1.2), np.clip((a[i] * plate(n[i]) + b[i] * plate(-n[i])) / (plate(n[i]) + plate(-n[i])), 0, 1.1))

    def at(s, P, N, cls):
        """Visibility at the points P with the normals N: for leaves (cls 0) mean of both sides, for twigs (1), bark and stone (2) the outside. Mean of the nearest samples of the same kind."""
        out = np.full(len(P), .95)
        for k in np.unique(cls) if s.set else []:
            j = np.nonzero(cls == k)[0]; q = next(q for q in ((0, 1, 2), (1, 2, 0), (2, 1, 0))[k] if q in s.set); t, n, a, _, m = s.set[q]
            if q == 0: d, i = t.query(P[j], 6); w = 1 / (d + np.median(d) * .5 + 1e-6); out[j] = (m[i] * w).sum(1) / w.sum(1); continue
            d, i = t.query(P[j], 24); w = np.clip((n[i] * N[j][:, None]).sum(2), .01, 1) ** 3 / (d + np.median(d) * .5 + 1e-6); w = w * (a[i] + .02) if s.covered else w; out[j] = (a[i] * w).sum(1) / w.sum(1)
        return out

    def side(s, P, N):
        """Visibility of the side of a leaf that looks along N, and of its other side."""
        if 0 not in s.set: v = s.at(P, N, np.ones(len(P), int)); return v, v
        t, n, a, b, _ = s.set[0]; d, i = t.query(P, 10); c = (n[i] * N[:, None]).sum(2); w = (np.abs(c) + .05) / (d + np.median(d) * .5 + 1e-6); u = w.sum(1); q = c > 0; return (np.where(q, a[i], b[i]) * w).sum(1) / u, (np.where(q, b[i], a[i]) * w).sum(1) / u


def _shift(a, dx, dy):
    """The sheet moved by minus (dx, dy) cells, zeros come in at the border."""
    def s1(a, d, ax):
        i = int(np.floor(d)); f = d - i; return _roll(a, -i, ax) * (1 - f) + _roll(a, -i - 1, ax) * f
    return s1(s1(a, dx, 0), dy, 1)


def _roll(a, k, ax):
    if not k: return a
    o = np.zeros_like(a); n = a.shape[ax]; k = max(-n, min(n, k)); src = [slice(None)] * 2; dst = [slice(None)] * 2
    if k > 0: src[ax], dst[ax] = slice(0, n - k), slice(k, n)
    else: src[ax], dst[ax] = slice(-k, n), slice(0, n + k)
    o[tuple(dst)] = a[tuple(src)]; return o
