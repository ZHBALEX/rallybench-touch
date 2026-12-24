"""Grid of the light volume: evenly spaced along the stage, finer near the road and near the ground. Only numpy; used by the fit, the pack and the tests. The same formulas are in src/render/wgsl/ambient.wgsl."""
import numpy as np


class Grid:
    def __init__(g, S=803, D=39, H=7, ds=2.0, a=7.44, b=.165, h0=.15, k=1 / .85, q=1.765): g.S, g.D, g.H, g.ds, g.a, g.b, g.h0, g.k, g.q = S, D, H, ds, a, b, h0, k, q; g.shape = (S, D, H); g.n = S * D * H

    # places of the nodes
    s = property(lambda g: np.arange(g.S) * g.ds)
    d = property(lambda g: g.a * np.sinh(g.b * (np.arange(g.D) - (g.D - 1) / 2)))
    h = property(lambda g: g.h0 + (g.q ** np.arange(g.H) - 1.0) / g.k)

    def index(g, s, d, h):
        """Real-valued index (n, 3), clamped like the texture."""
        x = np.stack([np.asarray(s, np.float64) / g.ds, np.arcsinh(np.asarray(d, np.float64) / g.a) / g.b + (g.D - 1) / 2, np.log1p(np.maximum(np.asarray(h, np.float64) - g.h0, 0) * g.k) / np.log(g.q)], 1); return np.clip(x, 0, np.array(g.shape) - 1.0)

    def inverse(g, x):
        """(s, d, h) of real-valued indices (n, 3)."""
        return x[:, 0] * g.ds, g.a * np.sinh(g.b * (x[:, 1] - (g.D - 1) / 2)), g.h0 + (g.q ** x[:, 2] - 1.0) / g.k

    def corners(g, x):
        """The eight nodes around every point: indices (n, 8) and weights (n, 8), corner c = bits (s, d, h) = (c & 4, c & 2, c & 1)."""
        i = np.minimum(x.astype(np.int64), np.array(g.shape) - 2); f = x - i; I, W = np.empty((len(x), 8), np.int64), np.empty((len(x), 8))
        for c in range(8): p, q, r = c >> 2 & 1, c >> 1 & 1, c & 1; I[:, c] = ((i[:, 0] + p) * g.D + i[:, 1] + q) * g.H + i[:, 2] + r; W[:, c] = np.where(p, f[:, 0], 1 - f[:, 0]) * np.where(q, f[:, 1], 1 - f[:, 1]) * np.where(r, f[:, 2], 1 - f[:, 2])
        return I, W

    def sample(g, V, s, d, h):
        """Trilinear value of V (S, D, H, ...) as the game reads it."""
        I, W = g.corners(g.index(s, d, h)); v = V.reshape(g.n, -1); return np.einsum("nc,nck->nk", W, v[I]).reshape((len(I),) + V.shape[3:])

    def meta(g): return dict(ds=g.ds, d=[round(float(x), 4) for x in g.d], h=[round(float(x), 4) for x in g.h], S=g.S, D=g.D, H=g.H, a=g.a, b=g.b, h0=g.h0, k=g.k, q=g.q)

    def params(g):
        """The first four rows of AmbientParams. Every side has one layer more than heights; the spare layer of the last side holds the light on the ground."""
        n = 6 * (g.H + 1); return [1 / (g.ds * g.S), .5 / g.S, 1 / 6, 0, 1 / g.a, 1 / (g.b * g.D), 0, 0, g.h0, g.k, 1 / np.log2(g.q), g.H - 1, 1 / n, .5 / n, 0, 0]


class Normal:
    """Normal equations of the least squares fit of node values whose trilinear interpolation comes closest to the samples. add() as many batches as you like, then solve()."""
    def __init__(f, g, cols): f.g, f.A, f.B, f.cols, f.count = g, np.zeros((g.n, 27)), np.zeros((g.n, cols)), cols, 0

    def add(f, s, d, h, V, w=None):
        g = f.g; I, W = g.corners(g.index(s, d, h)); w = np.ones(len(I)) if w is None else w; f.count += len(I)
        for a in range(8):
            wa = W[:, a] * w
            for b in range(8): o = ((b >> 2 & 1) - (a >> 2 & 1) + 1) * 9 + ((b >> 1 & 1) - (a >> 1 & 1) + 1) * 3 + (b & 1) - (a & 1) + 1; f.A[:, o] += np.bincount(I[:, a], wa * W[:, b], g.n)
            for c in range(f.cols): f.B[:, c] += np.bincount(I[:, a], wa * V[:, c], g.n)

    def solve(f, smooth=.02, iters=400, tol=1e-6):
        """smooth = strength of the pull towards the mean of the neighbours, in units of the mean weight of a node: only matters where samples are rare."""
        g = f.g; sh = g.shape; A = f.A.reshape(sh + (27,)); m = A.sum(-1).mean() * smooth; off = [(p - 1, q - 1, r - 1) for p in range(3) for q in range(3) for r in range(3)]
        def shifted(x, o):                                                                             # x at node + o, and 0 outside
            y = np.zeros_like(x); a = tuple(slice(max(0, -k), n - max(0, k)) for k, n in zip(o, sh)); b = tuple(slice(max(0, k), n - max(0, -k)) for k, n in zip(o, sh)); y[a] = x[b]; return y
        near = [o for o in off if sum(map(abs, o)) == 1]; deg = sum(shifted(np.ones(sh + (1,)), o) for o in near)
        try:                                                                                            # ten times faster with scipy, same result
            from scipy.sparse import csr_matrix
            i = np.arange(g.n).reshape(sh); rows, cols, vals = [], [], []
            for k, o in enumerate(off): v = A[..., k] - m * (o in near) + (m * deg[..., 0] if k == 13 else 0); j = shifted(i[..., None] + 1, o)[..., 0] - 1; ok = j >= 0; rows.append(i[ok]); cols.append(j[ok]); vals.append(v[ok])
            M = csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), (g.n, g.n)); mul = lambda x: (M @ x.reshape(g.n, -1)).reshape(x.shape)
        except ImportError: mul = lambda x: sum(A[..., k:k + 1] * shifted(x, o) for k, o in enumerate(off)) + m * (deg * x - sum(shifted(x, o) for o in near))
        b = f.B.reshape(sh + (f.cols,)); D = A[..., 13:14] + m * deg; x = b / np.maximum(A.sum(-1, keepdims=True), 1e-9); r = b - mul(x); z = r / D; p = z.copy(); rz = (r * z).sum((0, 1, 2)); r0 = np.sqrt((b * b).sum((0, 1, 2)))
        for it in range(iters):
            q = mul(p); al = rz / np.maximum((p * q).sum((0, 1, 2)), 1e-30); x += al * p; r -= al * q
            if (np.sqrt((r * r).sum((0, 1, 2))) < tol * r0).all(): break
            z = r / D; n = (r * z).sum((0, 1, 2)); p = z + p * (n / np.maximum(rz, 1e-30)); rz = n
        return x
