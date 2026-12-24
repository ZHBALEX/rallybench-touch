"""Carries the simulated leather over to all points of the finished glove (seams, straps, knit, lining)."""
from body_rig import *
import body_glove as GL
from scipy.spatial import cKDTree
_b = {}
def bind(s, z):
    """Every point of the finished glove: triangle of the outer surface at the straight wheel and its place in the frame of that triangle. Leather touches itself in folds: the triangle has to fit at five steering angles."""
    if 'i' in _b: return _b
    V, Q, P0, Pin, _, _, _, _ = GL.film_glove(); T = GL.tris(Q); nv = len(V); o, o2 = s.ob['GLOVE_R'][1], s.ob['GLOVE_R.in'][1]; ids = np.r_[o['vfirst']:o['vfirst'] + o['vcount'], o2['vfirst']:o2['vfirst'] + o2['vcount']]; A = np.stack([s.film(ids, a) for a in (0, -110, -50, 50, 110)]); BP = A[:, :nv]
    ct = np.concatenate([BP[k][T].mean(1) for k in range(5)], 1); tr = cKDTree(ct); dd, k = tr.query(np.concatenate(list(A), 1), k=20, workers=-1); n = len(ids); best = np.full(n, 1e9); far = np.zeros(n); bi = np.zeros(n, int); bw = np.zeros((n, 3))
    for j in range(k.shape[1]):
        t = T[k[:, j]]; w = bary(A[0], BP[0][t[:, 0]], BP[0][t[:, 1]], BP[0][t[:, 2]]); F0 = frame_of(BP[0], t); off = np.einsum('nij,ni->nj', F0, A[0] - (BP[0][t] * w[:, :, None]).sum(1)); e = np.linalg.norm(off, axis=1) ** 2 * 1.5
        for m in range(1, 5): e += ((np.einsum('nij,nj->ni', frame_of(BP[m], t), off) + (BP[m][t] * w[:, :, None]).sum(1) - A[m]) ** 2).sum(1)
        m = e < best; best[m] = e[m]; bi[m] = k[m, j]; bw[m] = w[m]; far[m] = np.linalg.norm(off[m], axis=1)
    t = T[bi]; off = np.einsum('nij,ni->nj', frame_of(BP[0], t), A[0] - (BP[0][t] * bw[:, :, None]).sum(1)); _b.update(i=bi, w=bw, o=off, T=T, n=len(P0)); print('finished glove lies %.2f mm (95 %%) .. %.2f mm from the outer surface; carried to other steering angles it is wrong by %.2f mm (95 %%) .. %.2f mm' % (np.percentile(far, 95) * 1e3, far.max() * 1e3, np.sqrt(np.percentile(best, 95) / 4) * 1e3, np.sqrt(best.max() / 4) * 1e3)); return _b
def bary(p, a, b, c):
    """Closest point of triangles, as weights."""
    ab, ac, ap = b - a, c - a, p - a; d1, d2, d3, d4, d5 = (ab * ab).sum(1), (ab * ac).sum(1), (ac * ac).sum(1), (ap * ab).sum(1), (ap * ac).sum(1); den = np.maximum(d1 * d3 - d2 * d2, 1e-30); v = (d3 * d4 - d2 * d5) / den; w = (d1 * d5 - d2 * d4) / den; u = 1 - v - w; W = np.stack([u, v, w], 1)
    for _ in range(3): W = np.maximum(W, 0); W /= W.sum(1, keepdims=True)
    inside = (u >= 0) & (v >= 0) & (w >= 0)
    if (~inside).any():                                                                          # outside: closest point of the three edges
        k = np.flatnonzero(~inside); P = np.stack([a[k], b[k], c[k]], 1); bd = np.full(len(k), 1e9)
        for i, j in ((0, 1), (1, 2), (2, 0)): e = P[:, j] - P[:, i]; t = np.clip(((p[k] - P[:, i]) * e).sum(1) / np.maximum((e * e).sum(1), 1e-30), 0, 1); q = P[:, i] + e * t[:, None]; l = np.linalg.norm(p[k] - q, axis=1); m = l < bd; bd[m] = l[m]; X = np.zeros((len(k), 3)); X[:, i] = 1 - t; X[:, j] = t; W[k[m]] = X[m]
    return W
def frame_of(P, t): e = nrm(P[t[:, 1]] - P[t[:, 0]]); n = nrm(np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])); return np.stack([e, np.cross(n, e), n], 2)
def full(s, X, z):
    """Simulated leather (hand frame) -> all points of GLOVE_R and GLOVE_R.in (hand frame)."""
    b = bind(s, z); T = b['T']; BP = X + GL.vnormals(X, T) * z['lift'][:, None]; t = T[b['i']]; return (BP[t] * b['w'][:, :, None]).sum(1) + np.einsum('nij,nj->ni', frame_of(BP, t), b['o'])
