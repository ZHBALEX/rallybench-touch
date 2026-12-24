"""Flattening of surface charts: as-rigid-as-possible parametrisation (Liu et al. 2008), local/global iterations with one sparse factorisation per chart. numpy + scipy."""
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as sl
from out_lib import raster, stretch


def arap(P, T, iters=60, tol=2e-5):
    """P (n, 3) points, T (m, 3) triangles of one connected piece. Returns (n, 2) coordinates in metres."""
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; N = np.cross(b - a, c - a); d = N.sum(0); d /= np.linalg.norm(d) + 1e-30; n = len(P)
    q = P - P.mean(0); w, E = np.linalg.eigh(q.T @ q); e1 = E[:, 2] - d * (E[:, 2] @ d); e1 = E[:, 1] - d * (E[:, 1] @ d) if np.linalg.norm(e1) < 1e-6 else e1; e1 /= np.linalg.norm(e1); u = np.stack([q @ e1, q @ np.cross(d, e1)], 1)
    # every triangle laid flat
    l = np.linalg.norm(b - a, axis=1) + 1e-12; x = (b - a) / l[:, None]; h = ((c - a) * x).sum(1); k = np.linalg.norm((c - a) - x * h[:, None], axis=1) + 1e-12; X = np.zeros((len(T), 3, 2)); X[:, 1, 0] = l; X[:, 2, 0] = h; X[:, 2, 1] = k
    # half edges i -> j with the cotangent of the angle opposite
    I, J, C, D = [], [], [], []; tri = np.arange(len(T))
    for i in range(3):
        j, o = (i + 1) % 3, (i + 2) % 3; p, r = X[:, i] - X[:, o], X[:, j] - X[:, o]; cot = (p * r).sum(1) / (np.abs(p[:, 0] * r[:, 1] - p[:, 1] * r[:, 0]) + 1e-15); I.append(T[:, i]); J.append(T[:, j]); C.append(np.clip(cot, .02, 30)); D.append(X[:, i] - X[:, j])
    I, J, C, D, Q = np.concatenate(I), np.concatenate(J), np.concatenate(C), np.concatenate(D), np.tile(tri, 3); L = sp.coo_matrix((np.concatenate([C, C, -C, -C]), (np.concatenate([I, J, I, J]), np.concatenate([I, J, J, I]))), (n, n)).tocsc(); L = L + sp.csc_matrix(([L.diagonal().mean()], ([0], [0])), (n, n)); lu = sl.splu(L, permc_spec="MMD_AT_PLUS_A", diag_pivot_thresh=0, options=dict(SymmetricMode=True)); size = np.ptp(u, 0).max()
    for it in range(iters):
        e = u[I] - u[J]; s0 = np.bincount(Q, C * (e * D).sum(1), len(T)); s1 = np.bincount(Q, C * (e[:, 1] * D[:, 0] - e[:, 0] * D[:, 1]), len(T)); r = np.hypot(s0, s1) + 1e-30; cs, sn = (s0 / r)[Q], (s1 / r)[Q]
        g = np.stack([C * (cs * D[:, 0] - sn * D[:, 1]), C * (sn * D[:, 0] + cs * D[:, 1])], 1); v = np.stack([lu.solve(np.bincount(I, g[:, i], n) - np.bincount(J, g[:, i], n)) for i in range(2)], 1); v -= v.mean(0); m = np.abs(v - u).max(); u = v
        if m < tol * size: break
    return u


def judge(P, T, u):
    """Quality of a flat chart: share of the area stretched by more than 1.5, mean stretch, share turned over, share covered twice."""
    p, q = P[T], u[T]; A = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2; s = A.sum() + 1e-30; s1, s2, su = stretch(p, q); k = np.sqrt((np.abs(su).sum() + 1e-30) / s); d = np.minimum(np.maximum(s1 / k, k / np.maximum(s2, 1e-9)), 10); lo = q.reshape(-1, 2).min(0); f = min(1.0 / (np.sqrt(A.mean()) * .5 + 1e-9), 900 / (np.ptp(q.reshape(-1, 2), 0).max() + 1e-9)); px = (q - lo) * f + 1; w, h = (np.ptp(q.reshape(-1, 2), 0) * f).astype(int) + 3; cnt = np.zeros(w * h, np.int32)
    for t, x, y, _, _ in raster(px, w, h): cnt += np.bincount(y * w + x, minlength=w * h).astype(np.int32)
    return (A * (d > 1.5)).sum() / s, (A * d).sum() / s, (A * (su < 0)).sum() / s, (cnt > 1).sum() / max((cnt > 0).sum(), 1), (cnt > 0).sum()


def flatten(job):
    """(points, triangles) -> coordinates and quality; a piece that cannot be solved counts as bad."""
    P, T = job
    try: u = arap(P, T); r = judge(P, T, u); return (u, r) if np.isfinite(u).all() else (np.zeros((len(P), 2)), (1, 10, 1, 1, 1))
    except Exception: return np.zeros((len(P), 2)), (1, 10, 1, 1, 1)


def split(job):
    """Cuts a piece in two or more where its surface turns: two-means on the normals, borders pulled to creases, no tiny leftovers. Returns a label per triangle."""
    P, T = job; m = len(T)
    if m < 2: return np.zeros(m, int)
    for hard in (0, 1, 2):                                                        # if everything flows together again: less smoothing, then a cut through the middle
        g = _split(P, T, hard)
        if g.max() > 0: return g
    return g


def _split(P, T, hard):
    from scipy.sparse.csgraph import connected_components as cc
    from out_lib import tri_pairs
    m = len(T); p = P[T]; N = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); A = np.linalg.norm(N, axis=1) + 1e-16; N /= A[:, None]; X = N; mu = (A[:, None] * X).sum(0) / A.sum(); Y = X - mu; cov = (A[:, None] * Y).T @ Y / A.sum()
    if np.trace(cov) < .03 or hard == 2: X = p.mean(1) / (np.ptp(P, 0).max() + 1e-9); mu = (A[:, None] * X).sum(0) / A.sum(); Y = X - mu; cov = (A[:, None] * Y).T @ Y / A.sum()
    f = Y @ np.linalg.eigh(cov)[1][:, 2]; s = f > 0
    for _ in range(15):
        c0, c1 = (np.average(X[q], axis=0, weights=A[q]) if q.any() else mu for q in (~s, s)); s2 = ((X - c1) ** 2).sum(1) < ((X - c0) ** 2).sum(1)
        if (s2 == s).all(): break
        s = s2
    a, b, va, vb = tri_pairs(T); l = np.linalg.norm(P[va] - P[vb], axis=1) * np.maximum((N[a] * N[b]).sum(1), .06) ** 3; own = np.bincount(a, l, m) + np.bincount(b, l, m); v = np.where(s, 1.0, -1.0)
    for _ in range((14, 4, 4)[hard]): v = np.where(np.bincount(a, l * v[b], m) + np.bincount(b, l * v[a], m) + .35 * own * v > 0, 1.0, -1.0)
    e = v[a] == v[b]; _, g = cc(sp.coo_matrix((np.ones(e.sum()), (a[e], b[e])), (m, m)), False); el = np.linalg.norm(P[va] - P[vb], axis=1)
    for _ in range(8):
        g = np.unique(g, return_inverse=True)[1]; G = g.max() + 1; ar = np.bincount(g, A, G); e = g[a] != g[b]
        if G < 3 or not e.any(): break
        small = ar < ar.sum() * (.035, .004, .004)[hard]; M = sp.coo_matrix((np.r_[el[e], el[e]], (np.r_[g[a[e]], g[b[e]]], np.r_[g[b[e]], g[a[e]]])), (G, G)).tocsr(); to = np.arange(G); done = np.zeros(G, bool); any_ = False
        for i in np.argsort(ar):
            if not small[i] or done[i]: continue
            r = M.getrow(i)
            if r.nnz: j = r.indices[np.argmax(r.data)]; to[i] = to[j]; done[j] = True; any_ = True
        if not any_: break
        for _ in range(8): to = to[to]
        g = to[g]
    return np.unique(g, return_inverse=True)[1]
