"""Building blocks for levels of detail made of real triangles.

A plant is described by element sets: Leafy (flat little things: leaves, needle shoots, pinnae, seeds), Pairs (needles), Balls (berries) and Strand (long thin things: twigs, stems, blades). A level keeps some elements of every set, chosen by
how much of them can be seen and evenly spread in space (pick), and enlarges the kept ones until the level covers as much of the picture as the film's full plant (see build.py)."""
import numpy as np
from scipy.cluster.vq import kmeans2
from scipy.spatial import cKDTree
from veg_core import nrm, dot, perp, side_of, along, resample, expand, rsph, sst, LEAF


# ---------------------------------------------------------------- choosing elements
def morton(P):
    """Order along a space-filling curve."""
    P = np.asarray(P, float); q = ((P - P.min(0)) / (np.ptp(P, axis=0).max() + 1e-9) * 1023).astype(np.int64); o = np.zeros(len(P), np.int64)
    for b in range(10):
        for c in range(3): o |= (q[:, c] >> b & 1) << (3 * b + c)
    return np.argsort(o, kind="stable")


def pick(r, P, w, n, among=None):
    """About n of len(w) elements, chance proportional to w, evenly spread. Returns the sorted index and the chance of each. among = (index, chance) of the level before: only its elements are chosen, so that nothing jumps when the level changes."""
    if among is not None:
        i0, p0 = among
        if not len(i0): return i0, p0
        i, q = pick(r, np.asarray(P)[i0], np.asarray(w, float)[i0] / p0, min(n, len(i0))); return i0[i], p0[i] * q
    w = np.maximum(np.asarray(w, float), 0); m = w > 0; n = int(n)
    if n <= 0 or not m.any(): return np.zeros(0, int), np.zeros(0)
    if n >= m.sum(): return np.nonzero(m)[0], np.ones(int(m.sum()))
    lo, hi = 0.0, n / w[m].min()
    for _ in range(60): t = (lo + hi) / 2; lo, hi = (t, hi) if np.minimum(1, w * t).sum() < n else (lo, t)
    p = np.minimum(1, w * hi); o = morton(P); c = np.cumsum(p[o]) + r.random(); i = np.sort(o[np.floor(c) > np.floor(c - p[o])]); return i, p[i]


# ---------------------------------------------------------------- shapes of one flat element: x along, y across (-.5 .. .5), faces
TPL = dict(dart=([(0, -.5), (0, .5), (1, 0)], [(0, 1, 2)]), leaf1=([(0, 0), (.40, .60), (1, -.10)], [(0, 1, 2)]), kite=([(0, 0), (.36, .5), (.36, -.5), (1, 0)], [(0, 1, 3), (0, 3, 2)]), spike=([(0, -.5), (.12, .5), (1, 0)], [(0, 1, 2)]), fan=([(0, 0), (.80, .5), (1, -.5)], [(0, 1, 2)]),
           arrow=([(0, 0), (.62, .5), (.62, -.5), (1, 0)], [(0, 1, 3), (0, 3, 2)]))
TPL = {k: (np.array(v, float), np.array(f)) for k, (v, f) in TPL.items()}
for _k in ("birch", "birch4", "oval", "rhomb", "lance", "birch10", "ovate"): TPL[_k] = LEAF[_k]


def fill(shape): v, f = TPL[shape]; a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]; return float(np.abs((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]).sum() / 2)


class Leafy:
    """Flat elements. B base point, D direction, N upper normal, L length, W width, C0 / C1 linear colour at base and tip, t translucency, ro roughness; fold, curl as in the film. fl = share of L x W that the film's element fills."""
    F = ("B", "D", "N", "L", "W", "C0", "C1", "fold", "curl")

    def __init__(s, B, D, N, L, W, C0, C1=None, t=0.0, ro=.5, fl=.5, fold=0.0, curl=0.0, soft=.5):
        n = len(B); f = lambda x: np.broadcast_to(np.asarray(x, float), (n,)).copy(); s.B, s.D = np.asarray(B, float), nrm(np.asarray(D, float)); s.N = perp(s.D, np.asarray(N, float)); s.L, s.W = f(L), f(W); s.C0 = np.asarray(C0, float); s.C1 = s.C0 if C1 is None else np.asarray(C1, float); s.fold, s.curl = f(fold), f(curl); s.t, s.ro, s.fl, s.soft = t, ro, fl, soft

    def __len__(s): return len(s.B)
    def mid(s): return s.B + s.D * (s.L * .5)[:, None]
    def sub(s, i):
        q = object.__new__(Leafy); q.t, q.ro, q.fl, q.soft = s.t, s.ro, s.fl, s.soft
        for a in s.F: setattr(q, a, getattr(s, a)[i])
        return q

    def tris(s): return 1

    def emit(s, shape="kite", e=1.0, slim=.5, flat=False):
        """Triangles: dict of vertex arrays. e (n,) or number = growth of the area, slim = share of it that goes into the length. flat: every triangle has its own normal (folded leaves up close)."""
        T, F = TPL[shape]; n, k = len(s), len(T); e = np.broadcast_to(np.asarray(e, float), (n,)) * s.fl / fill(shape); L, W = (s.L * e ** slim)[:, None, None], (s.W * e ** (1 - slim))[:, None, None]; S = np.cross(s.N, s.D); sg = np.where(np.arange(n) * 7919 % 2, 1.0, -1.0)[:, None, None] if shape in ("leaf1", "spike") else 1.0
        x, y = T[:, 0][None, :, None], T[:, 1][None, :, None]; V = s.B[:, None] + s.D[:, None] * (x * L) + S[:, None] * (y * W * sg) + s.N[:, None] * (np.abs(y) * 2 * s.fold[:, None, None] * W * .5 - s.curl[:, None, None] * x * x * L)
        C = s.C0[:, None] * (1 - x) + s.C1[:, None] * x; Fc = (np.arange(n)[:, None, None] * k + F[None]).reshape(-1, 3); V, C = V.reshape(-1, 3), C.reshape(-1, 3)
        if flat and len(F) > 1: V, C = V[Fc].reshape(-1, 3), C[Fc].reshape(-1, 3); own = np.repeat(np.arange(n), len(F) * 3); Fc = np.arange(len(V)).reshape(-1, 3)
        else: own = np.repeat(np.arange(n), k)
        g = np.cross(V[Fc[:, 1]] - V[Fc[:, 0]], V[Fc[:, 2]] - V[Fc[:, 0]]); N = np.zeros_like(V)
        for c in range(3): np.add.at(N, Fc[:, c], g)
        N = nrm(N); return dict(P=V, F=Fc, C=C, N=N, own=own, t=np.full(len(V), s.t), ro=np.full(len(V), s.ro), soft=np.full(len(V), s.soft))


class Pairs:
    """Two needles that share their foot, as in the film. B foot, D1 / D2 directions, E edge of the foot, L1 / L2 lengths, W width at the foot, C0 linear colour."""
    F = ("B", "D1", "D2", "E", "L1", "L2", "W", "C0")

    def __init__(s, B, D1, D2, E, L1, L2, W, C0, t=0.0, ro=.5, soft=.5):
        n = len(B); f = lambda x: np.broadcast_to(np.asarray(x, float), (n,)).copy(); s.B, s.D1, s.D2, s.E = (np.asarray(x, float) for x in (B, D1, D2, E)); s.L1, s.L2, s.W = f(L1), f(L2), f(W); s.C0 = np.asarray(C0, float); s.t, s.ro, s.soft = t, ro, soft

    L = property(lambda s: (s.L1 + s.L2) / 2)
    def __len__(s): return len(s.B)
    def mid(s): return s.B + (s.D1 * s.L1[:, None] + s.D2 * s.L2[:, None]) / 4
    def sub(s, i):
        q = object.__new__(Pairs); q.t, q.ro, q.soft = s.t, s.ro, s.soft
        for a in s.F: setattr(q, a, getattr(s, a)[i])
        return q

    def join(s, o):
        q = s.sub(slice(None))
        for a in s.F: setattr(q, a, np.concatenate([getattr(s, a), getattr(o, a)]))
        return q

    def emit(s, shape="pair", e=1.0, slim=.4, flat=False):
        """pair = both needles, needle = only the first one."""
        n = len(s); e = np.broadcast_to(np.asarray(e, float), (n,)); L1, L2 = (s.L1 * e ** slim)[:, None], (s.L2 * e ** slim)[:, None]; h = s.E * (s.W * e ** (1 - slim) * .5)[:, None]; V = np.stack([s.B - h, s.B + h, s.B + s.D1 * L1] + ([s.B + s.D2 * L2] if shape == "pair" else []), 1); k = V.shape[1]
        g1 = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]); N = np.repeat(g1[:, None], k, 1); T = np.array([[0, 1, 2], [1, 0, 3]] if k == 4 else [[0, 1, 2]])
        if k == 4: g2 = np.cross(V[:, 0] - V[:, 1], V[:, 3] - V[:, 1]); g2 *= np.where((g1 * g2).sum(1, keepdims=True) < 0, -1, 1); N[:, :2] += g2[:, None]; N[:, 3] = g2
        nv = n * k; return dict(P=V.reshape(-1, 3), F=(np.arange(n)[:, None, None] * k + T[None]).reshape(-1, 3), C=np.repeat(s.C0, k, 0), N=nrm(N.reshape(-1, 3)), own=np.repeat(np.arange(n), k), t=np.full(nv, s.t), ro=np.full(nv, s.ro), soft=np.full(nv, s.soft))


OCTA = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)], float), np.array([(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)])


class Balls:
    """Berries. C centre, R radius, C0 linear colour."""
    F = ("B", "R", "C0")

    def __init__(s, B, R, C0, t=0.0, ro=.3, soft=0.0): s.B, s.C0 = np.asarray(B, float), np.asarray(C0, float); s.R = np.broadcast_to(np.asarray(R, float), (len(B),)).copy(); s.t, s.ro, s.soft = t, ro, soft
    L = property(lambda s: 2 * s.R); W = property(lambda s: 2 * s.R)
    def __len__(s): return len(s.B)
    def mid(s): return s.B
    def sub(s, i):
        q = object.__new__(Balls); q.t, q.ro, q.soft = s.t, s.ro, s.soft
        for a in s.F: setattr(q, a, getattr(s, a)[i])
        return q

    def emit(s, shape="octa", e=1.0, slim=.5, flat=False):
        """octa = 8 triangles with round shading, else a flat piece that faces at random."""
        n = len(s); R = s.R * np.broadcast_to(np.asarray(e, float), (n,)) ** .5
        if shape != "octa": r = np.random.default_rng(n + 11); D = rsph(r, n); return Leafy(s.B - D * R[:, None], D, rsph(r, n), 2 * R, 2 * R, s.C0, None, s.t, s.ro, .785, soft=.5).emit(shape, 1.0, .5)
        V, T = OCTA; P = (s.B[:, None] + V[None] * (R * 1.14)[:, None, None]).reshape(-1, 3); nv = n * 6; return dict(P=P, F=(np.arange(n)[:, None, None] * 6 + T[None]).reshape(-1, 3), C=np.repeat(s.C0, 6, 0), N=np.tile(V, (n, 1)), own=np.repeat(np.arange(n), 6), t=np.full(nv, s.t), ro=np.full(nv, s.ro), soft=np.full(nv, s.soft))


class Strand:
    """Long thin elements. P (m,n,3) points, R (m,n) radius or half width, C (m,n,3) linear colours. flat = blade (else round)."""
    def __init__(s, P, R, C, t=0.0, ro=.5, flat=False, tw=None, soft=.35):
        m, n, _ = P.shape; s.P, s.R = np.asarray(P, float), np.broadcast_to(np.asarray(R, float), (m, n)).copy(); C = np.asarray(C, float); s.C = np.broadcast_to(C[:, None] if C.ndim == 2 else C, (m, n, 3)).copy(); s.t, s.ro, s.flat, s.soft = t, ro, flat, soft; s.tw = np.zeros(m) if tw is None else np.broadcast_to(np.asarray(tw, float), (m,)).copy()

    def __len__(s): return len(s.P)
    def mid(s): return s.P[:, s.P.shape[1] // 2]
    def length(s): return np.linalg.norm(np.diff(s.P, axis=1), axis=2).sum(1)
    def sub(s, i): return Strand(s.P[i], s.R[i], s.C[i], s.t, s.ro, s.flat, s.tw[i], s.soft)

    def cut(s, n): return s.P if n >= s.P.shape[1] else resample(s.P, n), s.R if n >= s.P.shape[1] else resample(s.R[..., None], n)[..., 0], s.C if n >= s.P.shape[1] else resample(s.C, n)

    def ribbon(s, n, e=1.0, point=True):
        """Flat bands over n points that end in a point. Round strands are turned at random and widened by pi / 2, so that their mean width in the picture stays."""
        P, R, C = s.cut(n); m, n, _ = P.shape; e = np.broadcast_to(np.asarray(e, float), (m,))[:, None] * (1.0 if s.flat else np.pi / 2); T = _tangents(P); S = side_of(nrm(P[:, 1] - P[:, 0]) + np.array([1e-3, 0, 0])); S = perp(T, np.broadcast_to(S[:, None], T.shape)); U = np.cross(T, S); a = (s.tw if s.flat else np.arange(m) * 2.39996)[:, None, None]
        S = S * np.cos(a) + U * np.sin(a); N = np.cross(S, T); q = np.arange(n) / (n - 1); w = (np.clip(1.08 - q ** 2.2, 0, 1) * (1 - .25 * q))[None] if s.flat else 1.0; h = S * (R * w * e)[..., None]; k = 2 * n - 1 if point else 2 * n
        V = np.concatenate([np.stack([P[:, :-1] - h[:, :-1], P[:, :-1] + h[:, :-1]], 2).reshape(m, -1, 3), P[:, -1:] if point else np.stack([P[:, -1] - h[:, -1], P[:, -1] + h[:, -1]], 1)], 1); g = lambda A: np.concatenate([np.repeat(A[:, :-1], 2, 1), A[:, -1:] if point else np.repeat(A[:, -1:], 2, 1)], 1)
        b = np.arange(m)[:, None, None] * k; i = np.arange(n - 2 if point else n - 1) * 2; F = np.concatenate([np.stack([i, i + 1, i + 3], 1), np.stack([i, i + 3, i + 2], 1)] + ([np.array([[k - 3, k - 2, k - 1]])] if point else [])); nv = m * k
        return dict(P=V.reshape(-1, 3), F=(b + F[None]).reshape(-1, 3), C=g(C).reshape(-1, 3), N=(g(N) if s.flat else nrm(g(N) + g(S) * np.where(point & (np.arange(k) == 2 * n - 2), 0, np.where(np.arange(k) % 2, 1.0, -1.0))[None, :, None])).reshape(-1, 3), own=np.repeat(np.arange(m), k), t=np.full(nv, s.t), ro=np.full(nv, s.ro), soft=np.full(nv, s.soft if s.flat else 0.0))      # a round twig as a band: normals open to both sides, so that it is lit like a cylinder

    def sliver(s, e=1.0):
        """One triangle per blade: foot, widest point at 45 %, tip. It follows the bend as far as its width allows, so that a strongly bent blade does not become a wide triangle."""
        m = len(s.P); i = np.arange(m); P1, T = along(s.P, i, np.full(m, .45)); n = s.C.shape[1] - 1; k = int(.45 * n); C1 = s.C[:, k] + (s.C[:, k + 1] - s.C[:, k]) * (.45 * n - k); S = np.cross(T, perp(T, np.broadcast_to([1e-3, 0, 1.0], T.shape))); U = np.cross(T, S); a = s.tw[:, None]; S = S * np.cos(a) + U * np.sin(a); w = s.R.mean(1) * 2.5 * np.broadcast_to(np.asarray(e, float), (m,))
        mid = s.P[:, 0] * .55 + s.P[:, -1] * .45; bow = P1 - mid; bow = bow * np.minimum(1, .7 * w / (np.linalg.norm(bow, axis=1) + 1e-9))[:, None]; V = np.stack([s.P[:, 0], mid + bow + S * (w * np.where(i * 7919 % 2, 1.0, -1.0))[:, None], s.P[:, -1]], 1); C = np.stack([s.C[:, 0], C1, s.C[:, -1]], 1); N = np.repeat(np.cross(S, T), 3, 0); nv = 3 * m; return dict(P=V.reshape(-1, 3), F=np.arange(nv).reshape(-1, 3), C=C.reshape(-1, 3), N=nrm(N), own=np.repeat(i, 3), t=np.full(nv, s.t), ro=np.full(nv, s.ro), soft=np.full(nv, s.soft))

    def tube(s, k, n, e=1.0, tip=True):
        """Tubes with k sides over n points, closed to a point at the end (tip)."""
        P, R, C = s.cut(n); m, n, _ = P.shape; e = np.broadcast_to(np.asarray(e, float), (m,))[:, None]; T = _tangents(P); A = perp(T, np.broadcast_to(side_of(nrm(P[:, min(1, n - 1)] - P[:, 0]))[:, None], T.shape)); B = np.cross(T, A); an = 2 * np.pi * np.arange(k) / k + .4; c = {3: 1.21, 4: 1.11, 5: 1.07, 6: 1.05}.get(k, 1.02)
        N = A[:, :, None] * np.cos(an)[None, None, :, None] + B[:, :, None] * np.sin(an)[None, None, :, None]; V = P[:, :, None] + N * (R * e * c)[:, :, None, None]
        if tip: V[:, -1] = P[:, -1:]
        b = (np.arange(m)[:, None, None] * n + np.arange(n - 1)[None, :, None]) * k; j = np.arange(k); j2 = (j + 1) % k; F = np.stack([b + j, b + j2, b + k + j2, b + k + j], -1).reshape(-1, 4); last = np.broadcast_to((np.arange(n - 1) == n - 2)[None, :, None], (m, n - 1, k)).reshape(-1) & tip
        F = np.concatenate([F[:, [0, 1, 2]], F[~last][:, [0, 2, 3]]]); nv = m * n * k; return dict(P=V.reshape(-1, 3), F=F, C=np.repeat(C.reshape(-1, 3), k, 0), N=N.reshape(-1, 3), own=np.repeat(np.arange(m), n * k), t=np.full(nv, s.t), ro=np.full(nv, s.ro), soft=np.zeros(nv))


class Cards:
    """Far away: single triangles, each stands for a cloud of pieces of the plant (bundles()). P (n,3,3) corners, K (n,3,3) their colours."""
    def __init__(s, P, K, t=0.0, ro=.6, soft=.7): s.P, s.K, s.t, s.ro, s.soft = np.asarray(P, float), np.asarray(K, float), t, ro, soft
    L = property(lambda s: np.linalg.norm(s.P[:, 1] - s.P[:, 0], axis=1)); W = property(lambda s: np.linalg.norm(np.cross(s.P[:, 1] - s.P[:, 0], s.P[:, 2] - s.P[:, 0]), axis=1) / np.maximum(s.L, 1e-9))
    def __len__(s): return len(s.P)
    def mid(s): return s.P.mean(1)
    def sub(s, i): return Cards(s.P[i], s.K[i], s.t, s.ro, s.soft)
    def emit(s, shape="card", e=1.0, slim=.5, flat=False): n = len(s); m = s.mid()[:, None]; V = m + (s.P - m) * np.sqrt(np.broadcast_to(np.asarray(e, float), (n,)))[:, None, None]; N = np.repeat(np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]), 3, 0); nv = 3 * n; return dict(P=V.reshape(-1, 3), F=np.arange(nv).reshape(-1, 3), C=s.K.reshape(-1, 3), N=nrm(N), own=np.repeat(np.arange(n), 3), t=np.full(nv, s.t), ro=np.full(nv, s.ro), soft=np.full(nv, s.soft))


def bundles(P, w, C, n, seed=0, t=0.0, ro=.6):
    """n Cards for the points P of a plant with the visible areas w and the colours C: the points are divided into n clouds, a triangle takes the length, the breadth and the area of its cloud."""
    r = np.random.default_rng(seed); i = r.choice(len(P), 6000, p=w / w.sum()); at, lab = kmeans2(P[i], n, 30, minit="++", seed=seed + 1); lab = cKDTree(at).query(P)[1]; tree = cKDTree(P[i]); V, area = [], np.bincount(lab, w, n)
    for k in range(n):
        q = lab == k; a = w[q]
        if not q.any() or a.sum() <= 0: continue
        m = (P[q] * a[:, None]).sum(0) / a.sum(); X = P[q] - m; S = (X * a[:, None]).T @ X / a.sum() + np.eye(3) * 1e-8; e, U = np.linalg.eigh(S); d = U[:, 2]; f = perp(d[None], np.array([[.3, .2, 1.0]]))[0]; f = f * np.cos(k * 2.39996) + np.cross(d, f) * np.sin(k * 2.39996); s1, s2 = np.sqrt(e[2]), np.sqrt(f @ S @ f)
        g = np.sqrt(2 * area[k] / (1.299 * 8 * s1 * s2)); a1, a2 = (s1 * g ** .5, s2 * g ** 1.5) if g < 1 else (s1 * g, s2 * g); h = r.random() * 2 * np.pi + np.arange(3) * 2 * np.pi / 3; V.append(m + 8 ** .5 * (np.cos(h)[:, None] * a1 * d + np.sin(h)[:, None] * a2 * f))
    V = np.array(V); K = C[i][tree.query(V.reshape(-1, 3), k=max(8, 6000 // n // 2))[1]].mean(1).reshape(-1, 3, 3); return Cards(V, K, t, ro)


def _tangents(P):
    T = np.empty_like(P); T[:, 1:-1] = P[:, 2:] - P[:, :-2]; T[:, 0] = P[:, 1] - P[:, 0]; T[:, -1] = P[:, -1] - P[:, -2]; return nrm(T)


# ---------------------------------------------------------------- far away
def blend(s, i, chance, w, px):
    """The chosen elements i with the mean colour of the elements that they stand for, as far as pixels of the size px cannot show them one by one: a level far away has the calm colours of the full plant in the distance."""
    q = s.sub(i)
    if px <= 0 or not len(i) or isinstance(s, (Balls, Cards)): return q
    wide, long = (2 * q.R.mean(1), q.length()) if isinstance(s, Strand) else (q.W * getattr(q, "fl", .5), q.L); k = np.clip(np.round(np.minimum(1 / chance, 2 * np.maximum(px / wide, 1) * np.maximum(px / long, 1))), 1, 256).astype(int); K = min(int(k.max()), len(s))
    if K < 2: return q
    j = cKDTree(s.mid()).query(q.mid(), k=K)[1]; g = (np.arange(K)[None] < k[:, None]) * (np.ones(len(s)) if w is None else w + 1e-9 * w.max() + 1e-12)[j]; g /= g.sum(1, keepdims=True)
    for a in ("C", "C0", "C1"):
        if hasattr(q, a): v = getattr(s, a); setattr(q, a, np.einsum("ij,ij...->i...", g, v[j]))
    return q


# ---------------------------------------------------------------- triangle soup of one level
def cost(form):
    """Triangles of one element in this form."""
    if isinstance(form, str): return 2 if form == "pair" else 1 if form in ("needle", "card") else 8 if form == "octa" else len(TPL[form][1])
    return 1 if form[0] == "sliver" else 2 * form[1] - 3 if form[0] == "ribbon" else form[1] * (2 * form[2] - 3)


KEYS = ("P", "C", "N", "t", "ro", "soft")


class Soup:
    """Collects the pieces of one level. mat: leaf, bark, rock, wood; tex, tex2 = layers of the texture array (bark, rock), uv in tiles, mix = weight of tex2 (kept in the place of the translucency)."""
    def __init__(s): s.g = []

    def add(s, d, mat="leaf", tex=None, tex2=None, uv=None):
        if len(d["F"]): s.g.append(dict(d, mat=mat, tex=tex, tex2=tex2, uv=uv if uv is not None else d.get("uv", np.zeros((len(d["P"]), 2)))))
        return s

    def count(s): return sum(len(d["F"]) for d in s.g)
    def corners(s): return np.concatenate([d["P"][d["F"]] for d in s.g]) if s.g else np.zeros((0, 3, 3))

    def merged(s):
        """One group per material and texture."""
        out = {}
        for d in s.g: out.setdefault((d["mat"], d["tex"], d["tex2"]), []).append(d)
        r = []
        for k, L in out.items():
            o = np.cumsum([0] + [len(d["P"]) for d in L]); r.append(dict({a: np.concatenate([d[a] for d in L]) for a in KEYS}, uv=np.concatenate([d["uv"] for d in L]), F=np.concatenate([d["F"] + a for d, a in zip(L, o)]), mat=k[0], tex=k[1], tex2=k[2]))
        return r
