"""Plants of the film -> levels of detail for the game (public/assets/veg/veg.pack).

    python pipeline/veg/build.py make [name,name | kind ...]     builds variants, one file each in BUILD_DIR/veg/parts (default: all)
    python pipeline/veg/build.py pack                            joins them, squeezes the result and puts it into public/assets/veg (or the folder VEG_OUT)
Needs FILM_DIR, BUILD_DIR and the output of bark.py. Every level is measured against the plant of the film's cockpit shot in small numpy pictures: size of the elements (coverage), their colour and their light follow it per height band."""
import json, os, subprocess, sys, time
os.environ["OPENBLAS_NUM_THREADS"] = "1"                                                             # many processes side by side, each works with small matrices
import numpy as np
sys.dont_write_bytecode = True; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "../lib")]
import film as F, raster as R, sky as K, solids as M, plants as PL
from scipy.spatial import cKDTree
from lod import Pairs, Soup, Strand, blend, bundles, cost, pick
from veg_core import nrm, sst
ROOT = os.path.abspath(os.path.join(HERE, "../..")); OUT = os.path.join(ROOT, "public/assets/veg"); TMP = os.path.join(os.environ["BUILD_DIR"], "veg"); PARTS = os.environ.get("VEG_PARTS") or os.path.join(TMP, "parts"); LUM = np.array([.2126, .7152, .0722])
TREES = tuple(F.veg.SPEC[n][0].__name__ for n in ()) or ("spruce_edge", "spruce_deep", "young_spruce", "pine", "birch", "small_birch", "rowan", "shrub", "sapling")
FLAT = ("log", "stump", "root_plate", "boulder", "stone", "leaf")                                    # size of the elements is not fitted
SIDE, DOWN = .532, .069                                                                                               # light on a plate that looks sideways or down under the closed sky, up = 1 (trace.py)
TRACE = os.path.join(TMP, "trace")


def between(s, q): y = q - .4 * s; return (y + np.sqrt(y * y + .09 * s * s)) * .5 + .36459 * s                      # the end of ambient_eval() in ambient.wgsl


def light_on(N):
    """Light on plates in the open, up = 1; the same formula as ambient_eval() in the shader."""
    z = N[..., 2]; s = SIDE * (N[..., 0] ** 2 + N[..., 1] ** 2) + z * z * np.where(z > 0, 1, DOWN); return between(s, s + (1 - DOWN) * (z - z * np.abs(z)) * .5)


def shade(N, t, ao, ao2=None):
    """Light that a leaf sends to the viewer on the side of N; ao, ao2 = sky visibility of this and of the other side."""
    return ao * (1 - t) * light_on(N) + (ao if ao2 is None else ao2) * 1.25 * t * light_on(-N)


OPEN = np.array([[.3835, .3985, .4468], [.2048, .2118, .2253], [.0303, .0277, .0175]])                                 # the same in colour: up, side, down (irradiance / pi in the open, trace.py)


def cube(N): z = N[..., 2:]; s = OPEN[1] * (N[..., :1] ** 2 + N[..., 1:2] ** 2) + z * z * np.where(z > 0, OPEN[0], OPEN[2]); return between(s, s + (OPEN[0] - OPEN[2]) * (z - z * np.abs(z)) * .5)


MEAN6 = (OPEN[0] + 4 * OPEN[1] + OPEN[2]) / 6; TOP, BOTH = ((OPEN[0] - OPEN[2]) @ LUM) / 2 / (MEAN6 @ LUM), (((OPEN[0] + OPEN[2]) / 2 - OPEN[1]) @ LUM) / (MEAN6 @ LUM)


def linear(N): return MEAN6 * np.maximum(1 + TOP * N[..., 2:] + BOTH * (N[..., 2:] ** 2 - 1 / 3), .15)                 # soft_eval() in light.wgsl


def shader(C, N, t, ao, ro, v, kind="leaf"):
    """Light of a surface under the open sky with the formulas of scatter_shade.wgsl, v = direction to the viewer. kind = leaf | solid | impostor. Returns the part that is proportional to the colour, and the gloss."""
    f0, k, low, L = dict(leaf=(.034, .85, .05, cube), solid=(.028, .80, .05, linear), impostor=(.034, .80, .08, linear))[kind]; d = (N * v).sum(-1, keepdims=True); t, ao, ro = t[..., None], ao[..., None], ro[..., None]; near, far = L(N), 0
    if kind != "solid": far = L(-N)
    if kind == "leaf": w = np.clip(.5 + 2.5 * d, 0, 1); near, far = far + (near - far) * w, near + (far - near) * w; N = np.where(d < 0, -N, N); d = np.abs(d)      # a leaf has two sides; the change from one to the other is soft
    nv = np.clip(d, low, 1); r = (1 - ro, .0425 - .0275 * ro, 1.04 - .572 * ro, .022 * ro - .04); a = np.minimum(r[0] ** 2, 2 ** (-9.28 * nv)) * r[0] + r[1]; m = 2 * d * N - v
    if kind == "solid": m = nrm(m * (1 - ro * ro) + N * ro * ro); t = t * 0
    return C * ((1 - t) * near + F.TINT * t * far) * ao, L(m) * ((f0 * (r[2] - 1.04 * a) + 1.04 * a + r[3]) * k * ao)


GLOSS = (0, .35, .7, 1.05, 1.4)                                                                                          # factors for the smoothness 1 - roughness that fit() tries
SOFT = (.45, .85, 1.5, 1.9, 1.9)                                                                                            # leaf normals keep their own direction up close and turn to the light of the crown far away


def triangles(p): V, A, L = F.film_mesh(p, F.shown(p)); return np.concatenate([V[f] for f, _ in L]).astype(float), V, A, L


class Frame:
    """How a plant is measured: pixel size, picture box, directions of view, height bands."""
    def __init__(s, p, T):
        lo, hi = T.min((0, 1)), T.max((0, 1)); s.lo, s.hi = lo, hi; s.H = float(hi[2]); s.R = float(np.abs(T[..., :2]).max()); big = p.kind in TREES; s.px = float(np.clip(max(s.H, 1.2 * s.R) / 520, .0016, .030))
        n = 10 if s.H > 6 else 6 if s.H > 1 else 4 if s.H > .12 else 1; s.bands = np.linspace(min(0, lo[2]), s.H * 1.0001, n + 1); s.box = (float(np.linalg.norm(T[..., :2], axis=-1).max()) * 1.02, float(min(lo[2], 0)) - .01 * s.H, s.H * 1.01)
        s.views = [(k * np.pi / 2 + .3, .03) for k in range(4)] if big else [(k * 2 * np.pi / 3 + e * 3 + .2, e) for e in (.04, .12, .28) for k in range(3)]
        s.low = [k for k, (_, e) in enumerate(s.views) if e < .2]                                                       # from further away nobody looks down on a plant


class Reference(Frame):
    """The film's full plant: light grid, coverage, mean colour and mean light per height band."""
    def __init__(s, p):
        s.T, V, A, L = triangles(p); Frame.__init__(s, p, s.T); C, t, two = [], [], []; f = os.path.join(TMP, "truth", "views.json"); q = json.load(open(f)).get(p.name) if os.path.exists(f) else None
        if q: s.px, s.box, s.bands = q["px"], tuple(q["box"]), np.array(q["bands"])                                    # exactly the frame of the Cycles pictures
        for f, m in L:
            a = A[f].mean(1).astype(float); ty = F.MAT[m]["type"]; c = V[f].mean(1)
            if ty in ("foliage", "twig", "mossbed", "plain"): k = F.colour(m, a[:, 0], np.clip(a[:, 1], 0, 1))
            elif ty == "rock": w = np.clip(a[:, :1] * 1.5 + .1, 0, 1) * F.MAT[m]["moss"]; k = M.MEAN["rock"] * (1.26 if m == "stone" else 1) * (1 - w) + M.MEAN["moss"] * .7 * w
            elif ty == "wood_end": k = np.broadcast_to(M.MEAN["wood"], c.shape)
            else:
                z = c[:, 2]; b = M.mean_colour(m) if m in ("birch_young", "log_bark") else None; k = np.broadcast_to(b, c.shape) if b is not None else None
                if k is None: w = np.clip((.55 - z) * 1.4 + .05, 0, 1) if m == "birch_bark" else np.clip((5.8 - z) * .45 + .5, 0, 1) if m == "pine_trunk" else 0 * z; a_, b_ = {"birch_bark": ("birch_bark", "birch_foot"), "pine_trunk": ("pine_top", "pine_bark")}.get(m, ("spruce_bark", "spruce_bark")); k = M.MEAN[a_] * (1 - w[:, None]) + M.MEAN[b_] * w[:, None]
            C.append(k); t.append(np.full(len(f), F.trans(m))); two.append(np.full(len(f), 0 if ty == "foliage" else 1 if ty in ("twig", "plain") and m != "soil" else 2))
        s.C, s.t, s.cls = np.concatenate(C), np.concatenate(t), np.concatenate(two); g = np.cross(s.T[:, 1] - s.T[:, 0], s.T[:, 2] - s.T[:, 0]); a = np.linalg.norm(g, axis=1); s.N = g / (a[:, None] + 1e-20); s.A = a / 2; s.mid = s.T.mean(1); cell = float(np.clip(max(s.H, 1.3 * s.R) / 170, .006, .12)); s.sky = K.Sky(s.mid, s.A * np.where(s.cls == 0, .5, 1.0) * 2, cell, 40, .5, floor=min(0.0, s.lo[2] * .5)); s.traced = K.Traced(os.path.join(TRACE, p.name + ".npz"), light_on, p.kind in ("log", "stump", "root_plate"))
        s.cov = np.stack([s.cover(s.T, [k]) for k in range(len(s.views))]); s.shots = s.truth(p.name)

    def cover(s, T, views):
        """Covered area (m²) per height band, mean of the views."""
        n = len(s.bands) - 1; cov = np.zeros(n)
        for k in views: P, Z, (w, h) = R.view(T, *s.views[k], s.px, s.box); i = R.ids(P, Z, w, h); cov += np.bincount(np.clip(np.searchsorted(s.bands, T[i[i >= 0]].mean(1)[:, 2]) - 1, 0, n - 1), None, n)
        return cov * s.px ** 2 / len(views)

    def cov_of(s, Ts, views): return s.cover(np.concatenate(Ts), views)

    def truth(s, name):
        """The Cycles pictures (truth.py, same cameras): sums per view and height band from which film() takes the means of leaves, twigs and bark. The mesh drawn by raster.py with 3 x 3 points per pixel tells how much of each a pixel holds."""
        f = os.path.join(TMP, "truth", name + ".npz"); n = len(s.bands) - 1; s.have = {}
        if not os.path.exists(f): print("no Cycles pictures of", name); return None
        z = np.load(f); out = []
        for k, (a, e) in enumerate(s.views):
            P, Z, (w, h) = R.view(s.T, a, e, s.px, s.box); i = R.ids(P * 3, Z, w * 3, h * 3); hit = i >= 0; cell = lambda x: x.reshape(h, 3, w, 3).sum((1, 3)); c = np.where(hit, s.cls[np.maximum(i, 0)], -1); m = cell(hit) > 0; W = np.stack([cell(c == q)[m] for q in range(3)], 1) / 9.0; y = cell(np.where(hit, s.mid[np.maximum(i, 0), 2], 0))[m] / cell(hit)[m]
            X = np.concatenate([z[f"{x}{k}"][m][:, :3].astype(float) for x in "cdg"], 1); b = np.clip(np.searchsorted(s.bands, y) - 1, 0, n - 1); add = lambda U, V: np.stack([[np.bincount(b, U[:, p] * V[:, q], n) for q in range(V.shape[1])] for p in range(3)]).transpose(2, 0, 1); out.append((add(W, W), add(W, X), add(W, np.ones((len(W), 1)))[..., 0].T * s.px ** 2))
        return out

    def film(s, views):
        """(kind, band, 10): covered area, area x light, base colour, gloss. The means of the kinds are the least squares solution over all pixels, thin bands lean on the mean of all bands."""
        key = tuple(views)
        if key not in s.have:
            A, B, C = (sum(s.shots[k][q] for k in views) / len(views) for q in range(3)); C = np.stack([C[q] for q in range(3)]); one = np.eye(3); m0 = np.linalg.solve(A.sum(0) + one * 1e-3 * np.trace(A.sum(0)) + one * 1e-9, B.sum(0)); M_ = np.stack([np.linalg.solve(A[b] + one * (.02 * np.trace(A[b]) + 1.0), B[b] + (.02 * np.trace(A[b]) + 1.0) * m0) for b in range(len(A))]); s.have[key] = np.concatenate([C[..., None], np.clip(M_, 0, None).transpose(1, 0, 2) * C[..., None]], 2)
        return s.have[key].copy()

    def sums(s, T, cls, look, views):
        """The same for the triangles T of a level: (kind, band, 1 + values). look(triangles, direction to the viewer) -> (m, values)."""
        n = len(s.bands) - 1; out = 0
        for k in views:
            a, e = s.views[k]; P, Z, (w, h) = R.view(T, a, e, s.px, s.box); i = R.ids(P, Z, w, h); u, c = np.unique(i[i >= 0], return_counts=True); q = cls[u] * n + np.clip(np.searchsorted(s.bands, T[u].mean(1)[:, 2]) - 1, 0, n - 1); X = np.concatenate([np.ones((len(u), 1)), look(u, np.array([np.cos(a) * np.cos(e), np.sin(a) * np.cos(e), np.sin(e)]))], 1); out = out + np.stack([np.bincount(q, X[:, v] * c, 3 * n) for v in range(X.shape[1])], -1).reshape(3, n, -1)
        return out * s.px ** 2 / len(views)

    def fit(s, L, views):
        """Factors per kind of surface and band that bring a level to the light of the Cycles pictures: colour (3, n, 3), sky visibility (3, n), smoothness (3, n). L = sums() with the values: light that is proportional to the colour,
        base colour, gloss for the smoothness x GLOSS. Kinds that the level does not have count for the one that stands in for them."""
        F_ = s.film(views); n = F_.shape[1]; L = L.copy(); have = L[:, :, 0].sum(1) > .02 * L[:, :, 0].sum(); kc, kl, kg = np.ones((3, n, 3)), np.ones((3, n)), np.ones((3, n))
        for k in (0, 1, 2):
            if not have[k]: q = next(q for q in ((1, 2), (2, 0), (1, 0))[k] if have[q]); F_[q] += F_[k]
        for k in np.nonzero(have)[0]:
            f, l = F_[k], L[k]; w = np.minimum(f[:, 0], l[:, 0]); ok = w > .02 * w.max(); full = lambda x: np.where((ok & (x[:, 0] > 0))[:, None], x[:, 1:] / np.maximum(x[:, :1], 1e-9), (x[ok, 1:] / x[ok, :1] * w[ok, None]).sum(0) / w[ok].sum()); f, l = full(f), full(l)
            rgb, alb, gl, D, A = f[:, :3], f[:, 3:6], f[:, 6:9] @ LUM, l[:, :3], l[:, 3:6]; G = l[:, 6:].reshape(n, len(GLOSS), 3); c = np.clip(alb / np.maximum(A, 1e-5), .4, 2.5); d = (D * c) @ LUM; T = rgb @ LUM; want = d * gl / np.maximum(T - gl, .1 * T)      # gloss that has the film's share of the light
            g = np.array([np.interp(want[i], np.maximum.accumulate(G[i] @ LUM), GLOSS) for i in range(n)]); Gg = np.stack([[np.interp(g[i], GLOSS, G[i, :, v]) for v in range(3)] for i in range(n)]); m = np.clip(T / np.maximum(d + Gg @ LUM, 1e-6), .3, 3.0); r = np.clip(np.maximum(rgb / m[:, None] - Gg, .1 * D * c) / np.maximum(D * c, 1e-6), .5, 2.0); kc[k], kl[k], kg[k] = c * r, m, g
        return kc, kl, kg

    def light(s, P, N, cls):
        """Sky visibility and mean direction of the light."""
        return np.clip(s.traced.at(P, N, cls), 0, 1), s.sky.at(P, N, True)[1]

    def seen(s, i, v):
        """Light of the film's triangles i seen from the direction v, one for all or one per triangle."""
        N = s.N[i]; N = np.where((N * v).sum(1, keepdims=True) < 0, -1, 1) * N; k = s.cls[i] == 0; a, b = np.empty(len(i)), np.empty(len(i)); a[k], b[k] = s.traced.side(s.mid[i][k], N[k]); a[~k] = b[~k] = s.traced.at(s.mid[i][~k], N[~k], s.cls[i][~k]); return shade(N, s.t[i], a, b)

    def points(s):
        """Points all over the film's plant (at least one per triangle, more on long ones) and their triangles."""
        if not hasattr(s, "dots"): e = np.linalg.norm(s.T - np.roll(s.T, 1, 1), axis=2).max(1); s.grain = max(float(1.2 * np.sqrt((s.A ** 2).sum() / s.A.sum())), .012 * s.H); n = np.clip(np.ceil(e / s.grain).astype(int), 1, 24); i = np.repeat(np.arange(len(e)), n); q = np.random.default_rng(3).random((len(i), 2)); f = q.sum(1) > 1; q[f] = 1 - q[f]; s.dots = np.concatenate([s.mid, s.T[i, 0] + (s.T[i, 1] - s.T[i, 0]) * q[:, :1] + (s.T[i, 2] - s.T[i, 0]) * q[:, 1:]]); s.of = np.concatenate([np.arange(len(e)), i]); s.tree = cKDTree(s.dots)
        return s.dots, s.of

    def wrap(s, P, tol):
        """Points further than tol away from the film's plant are pulled back to it: big elements of the coarse levels stay inside its outline."""
        s.points(); d, j = s.tree.query(P); f = np.maximum(1 - (tol + s.grain) / np.maximum(d, 1e-9), 0); return P + (s.dots[j] - P) * f[:, None]

    def cards(s, n, seed, leaves=False):
        """The film's plant as n triangles for the distance (lod.bundles), or only its leaves."""
        P, of = s.points(); k = len(s.T); a = R.seen(s.T, np.arange(k), k, s.px * 1.3, s.box, 8, (.03, .10)); a = a * (s.cls == 0) if leaves else a; w = (a / np.bincount(of, minlength=k))[of]; t = float((a * s.t).sum() / a.sum()); return bundles(P, w, s.C[of], n, seed, t, .7)

    def curve(s, v, z): c = (s.bands[1:] + s.bands[:-1]) / 2; return np.interp(z, c, v) if np.ndim(v) == 1 else np.stack([np.interp(z, c, v[:, k]) for k in range(v.shape[1])], -1)


# ---------------------------------------------------------------- levels
def weights(S, ref, trunks):
    """Visible area of every element of every set, all sets hide each other."""
    T, own, at, n = [], [], {}, 0
    for k, s in S.items():
        if k in ("spray", "frond", "pinnaL", "pinna") or k.startswith("cards"): continue
        g = s.emit("pair" if isinstance(s, Pairs) else "kite" if len(s) < 9000 else "leaf1") if not isinstance(s, Strand) else s.ribbon(min(4, s.P.shape[1])); T.append(g["P"][g["F"]]); own.append(g["own"][g["F"][:, 0]] + n); at[k] = (n, len(s)); n += len(s)
    T, own = np.concatenate(T), np.concatenate(own); hide = np.concatenate([d["P"][d["F"]] for d in trunks]) if trunks else None; a = R.seen(T, own, n, ref.px * 1.6, ref.box, 10, (-.03, .15) if ref.H > .8 else (.08, .25, .55), hide); out = {k: a[i:i + m] for k, (i, m) in at.items()}
    return out


def emit(layers, sets, chosen, ref, e, twigs=1.0, skirt=False, tol=None):
    """Triangles of the chosen elements (sets = one element set per layer). tol: see Reference.wrap()."""
    s = Soup()
    for lay, q, (i, pr) in zip(layers, sets, chosen):
        f = lay["form"]
        if not len(i): continue
        if lay["grow"] is True: g = ref.curve(e, q.mid()[:, 2])
        elif lay["grow"] is None: g = np.minimum((1 / pr) ** (.7 if isinstance(q, Strand) else .8), 3.0 if isinstance(q, Strand) else 8.0) * (twigs if isinstance(q, Strand) and not q.t else 1)
        else: g = lay["grow"]
        d = (q.tube(f[1], f[2], g) if f[0] == "tube" else q.sliver(g) if f[0] == "sliver" else q.ribbon(f[1], g)) if isinstance(q, Strand) else q.emit(f, g, lay["slim"], lay["flat"])
        if tol is not None and lay["grow"] is True and not isinstance(q, Strand): d["P"] = ref.wrap(d["P"], tol)
        if skirt: z = d["P"][:, 2]; k = z < .30; d["P"][k, 2] = .30 - .34 * (1 - np.exp((z[k] - .30) / .34))                      # low branches of spruces come to rest on the ground, as in the film
        s.add(d)
    return s


def kinds(d): return np.full(len(d["P"]), 2) if d["mat"] != "leaf" else np.where(d["t"] > 0, 0, 1)                      # 0 leaf, 1 twig, 2 bark or stone


def level(p, S, W, ref, layers, solid, r, near=0.0, fit=True, soft=1.0, before=None, far=False):
    """Chosen elements, fitted in size; vertices with colour, normal, light. near = distance at which the level begins. before = elements of the finer level per set (index, chance): only they are used again. Is replaced by the choice of this level."""
    chosen, now, views, tree = [], {}, ref.low if far else list(range(len(ref.views))), p.kind in TREES
    for lay in layers:
        s = S[lay["set"]]; z = s.mid()[:, 2]; w = W.get(lay["set"]); L = s.L * s.W if not isinstance(s, Strand) else s.length() * s.R.mean(1) * 2
        w = np.ones(len(s)) if w is None else (w + .04 * L) ** .8
        c = pick(r, s.mid(), w * ((z >= lay["z"][0]) & (z < lay["z"][1])), min(lay["n"], len(s)), (before or {}).get(lay["set"])); chosen.append(c); now.setdefault(lay["set"], []).append(c)
    if before is not None:
        for k, c in now.items():
            z = S[k].mid()[:, 2]; rest = np.nonzero(~np.any([(z >= l["z"][0]) & (z < l["z"][1]) for l in layers if l["set"] == k], 0))[0]; i, q = np.concatenate([x[0] for x in c] + [rest]), np.concatenate([x[1] for x in c] + [np.ones(len(rest))]); o = np.argsort(i, kind="stable"); before[k] = i[o], q[o]      # heights that this level leaves to other sets stay free
    px = near * PIXEL; sets = [blend(S[l["set"]], i, q, W.get(l["set"]), px) for l, (i, q) in zip(layers, chosen)]; tol = .6 * px if near else None; make = lambda e, tw: emit(layers, sets, chosen, ref, e, tw, p.skirt, tol)
    # size of the elements: covered area per band as in the film, all twigs together as much as there
    want = ref.cov[views].mean(0); e = np.ones(len(want)); tw = 1.0; free = [c[1] for l, c in zip(layers, chosen) if l["grow"] is True]; many = sum(len(c) for c in free) > 60 * len(e); film1 = ref.film(views)[1, :, 0].sum() if ref.shots else 0
    if p.kind == "stick" and not near: ref.cov[:] = want = np.stack([ref.cov_of([make(e, tw).corners()], [v]) for v in views])       # the film draws a flat band, here it is round
    if solid and near and not tree: q = want.sum() / ref.cov_of([make(e, tw).corners(), *[d["P"][d["F"]] for d, *_ in solid]], views).sum(); solid = [(dict(d, P=d["P"] * float(np.clip(q ** .5, 1, 1.25))), *x) for d, *x in solid] if not free else solid      # stones with few corners are too small
    hard = [d["P"][d["F"]] for d, *_ in solid]
    if free: e *= np.clip(1 / np.mean(np.concatenate(free)), 1, 6) ** .7
    for it in range(0 if not fit or not layers else 8 if free else 3):
        s = make(e, tw); T = np.concatenate([s.corners(), *hard]); c = np.concatenate([np.where(d["t"][d["F"][:, 0]] > 0, 0, 1) for d in s.g] + [np.full(len(h), 1 if m == "leaf" else 2) for h, (_, m, *_) in zip(hard, solid)]); L = ref.sums(T, c, lambda i, v: np.zeros((len(i), 0)), views)[..., 0]; c = L.sum(0)
        if film1 > 0 and L[1].sum() > 0: tw = float(np.clip(tw * (film1 / L[1].sum()) ** .8, .45, 1.5))
        if free: q = (want + 1e-6) / (c + 1e-6); q = np.clip(q if many else np.full_like(q, want.sum() / c.sum()), .5, 2.0); e = e * q ** 1.35; m = np.exp((np.log(e) * want).sum() / want.sum()); e = np.clip(e, m * .6, m * 1.6)
    s = make(e, tw)
    for d, m, a, b in solid: s.add(d, m, a, b)
    g = s.merged()
    for d in g:
        d["k"] = kinds(d); d["ao"], bent = ref.light(d["P"], d["N"], d["k"]); leaf = d["k"] == 0; n0 = d["N"]; d["soft"] = np.where(d["soft"] < .60, np.minimum(d["soft"] * soft, .85), d["soft"]); d["N"] = np.where(leaf[:, None], nrm(n0 * np.where((n0 * bent).sum(1, keepdims=True) < 0, -1.0, 1.0) * (1 - d["soft"])[:, None] + bent * d["soft"][:, None]), n0); d["base"] = d["C"].copy()
    log = dict(tw=round(tw, 2), e=[round(float(x), 2) for x in (e.min(), e.max())])
    # colour and light of the level follow the Cycles pictures of the film's plant
    if ref.shots:
        cat = lambda k: np.concatenate([d[k] for d in g]); F_ = np.concatenate([d["F"] + o for d, o in zip(g, np.cumsum([0] + [len(d["P"]) for d in g]))]); N, ro, ao, k = cat("N"), cat("ro"), cat("ao"), cat("k"); t = np.where(k == 0, cat("t"), 0.0); C = np.concatenate([d["C"] if d["mat"] == "leaf" else d["C"] * M.GAIN * mean_of(d) for d in g])

        def look(i, v):
            f = F_[i]; X = np.empty((len(i), 6 + 3 * len(GLOSS))); two = k[f[:, 0]] < 2
            for a, kind in ((np.nonzero(two)[0], "leaf"), (np.nonzero(~two)[0], "solid")):
                h = f[a]
                for q, x in enumerate(GLOSS): D, G = shader(C[h], N[h], t[h], ao[h], np.clip(1 - (1 - ro[h]) * x, 0, 1), v[None, None], kind); X[a, 6 + 3 * q:9 + 3 * q] = G.mean(1)
                X[a, :3] = D.mean(1); X[a, 3:6] = (C[h] * (1 + t[h][..., None] * (F.TINT - 1))).mean(1)
            return X
        L = ref.sums(cat("P")[F_], k[F_[:, 0]], look, views); kc, kl, kg = ref.fit(L, views); log["cov"] = np.round([(L[..., 0].sum(0) / np.maximum(ref.film(views)[..., 0].sum(0), 1e-6)).min(), L[..., 0].sum() / ref.film(views)[..., 0].sum()], 2).tolist(); log.update({f"k{q}": [round(float((x[q] * L[q, :, 0]).sum() / L[q, :, 0].sum()), 2) for x in (kc.mean(-1), kl, kg)] for q in range(3) if L[q, :, 0].sum() > 0})
        for d in g:
            z = d["P"][:, 2]
            for q in np.unique(d["k"]): j = d["k"] == q; a = d["ao"][j] * ref.curve(kl[q], z[j]); over = np.maximum(a / .985, 1); d["ao"][j] = np.clip(a / over, 0, 1); d["C"][j] = np.clip(d["C"][j] * ref.curve(kc[q], z[j]) * over[:, None], 0, 1); d["ro"][j] = np.clip(1 - (1 - d["ro"][j]) * ref.curve(kg[q], z[j]), .05, 1)
        if near:                                                                        # few elements cannot follow every band: at least the mean light of the whole plant is right
            C = np.concatenate([d["C"] if d["mat"] == "leaf" else d["C"] * M.GAIN * mean_of(d) for d in g]); ao, ro = cat("ao"), cat("ro")

            def whole(i, v):
                f = F_[i]; X = np.empty((len(i), 3)); two = k[f[:, 0]] < 2
                for a, kind in ((np.nonzero(two)[0], "leaf"), (np.nonzero(~two)[0], "solid")): h = f[a]; X[a] = sum(shader(C[h], N[h], t[h], ao[h], ro[h], v[None, None], kind)).mean(1)
                return X
            L = ref.sums(cat("P")[F_], k[F_[:, 0]], whole, views).sum((0, 1)); w = ref.film(views).sum((0, 1)); m = np.clip(w[1:4] / w[0] / (L[1:] / L[0]), .5, 2.0); log["m"] = np.round(m, 2).tolist(); y = m @ LUM
            for d in g: a = d["ao"] * y; over = np.maximum(a / .985, 1); d["ao"] = a / over; d["C"] = np.clip(d["C"] * (m / y) * over[:, None], 0, 1)
    return g, log


def mean_of(d):
    a = M.MEAN[M.LAYERS[d["tex"]]["name"]]; return a if d["tex2"] is None else a * (1 - d["t"][:, None]) + M.MEAN[M.LAYERS[d["tex2"]]["name"]] * d["t"][:, None]


PIXEL = 2 * np.tan(np.radians(33)) / 1920                                                                               # size of a pixel at a distance of 1 m


def affordable(ref, S, layers, d, lo, hi, pixels=5.0):
    """Numbers of elements so that a level has one triangle per so many covered pixels at its near end d. Stems and fronds stay complete, the rest shares what is left in the proportions of the recipe."""
    want = float(np.clip(ref.cov.sum(1).mean() / (d * PIXEL) ** 2 / pixels, lo, hi))
    if layers[0]["set"] == "cards": return [dict(layers[0], n=int(round(want))), *layers[1:]]
    fixed = [l["n"] >= len(S[l["set"]]) and isinstance(S[l["set"]], Strand) and l["set"] != "blade" or l["set"] == "berry" for l in layers]; n = [min(l["n"], len(S[l["set"]])) for l in layers]; c = [cost(l["form"]) for l in layers]; left = max(want - sum(a * b for a, b, f in zip(n, c, fixed) if f), .35 * want); at = lambda f: sum(min(a * f, len(S[l["set"]])) * b for a, b, l, k in zip(n, c, layers, fixed) if not k); x, y = 0.0, 50.0
    for _ in range(50): m = (x + y) / 2; x, y = (m, y) if at(m) < left else (x, m)
    return [l if k else dict(l, n=max(1, int(round(a * y)))) for l, a, k in zip(layers, n, fixed)]


# ---------------------------------------------------------------- one variant
def flexibility(p, ref, P, mat):
    """0 = stiff ... 1 = follows the wind; a smooth function of the place, so that nothing tears."""
    k, z = p.kind, np.clip(P[:, 2], 0, None)
    if mat != "leaf" or k in ("stone", "boulder", "log", "stump", "root_plate", "stick", "leaves", "leaf"): return np.zeros(len(P)) if mat != "bark" or k not in TREES else np.clip(.12 * (z / p.H) ** 2, 0, 1)
    if k in TREES:
        C = p.trunks[0][0]; q = np.hypot(P[:, 0] - np.interp(z, C[:, 2], C[:, 0]), P[:, 1] - np.interp(z, C[:, 2], C[:, 1])) / ref.R; a = dict(birch=.60, small_birch=.70, rowan=.6, shrub=.7, sapling=.8, pine=.35).get(k, .40); return np.clip(.12 * (z / p.H) ** 2 + a * np.clip(q, 0, 1) ** .9, 0, 1)
    if k == "moss": return np.clip(.25 * z / ref.H, 0, 1)
    return np.clip(z / ref.H, 0, 1) ** .9


def variant(name):
    t0 = time.time(); p = F.plant(name); ref = Reference(p); r = np.random.default_rng(p.seed + 77); tree = p.kind in TREES
    if tree: S = PL.tree_sets(p); rec = [(u, L, sl, [x for tr in p.trunks for x in M.trunk(p, tr, tk, plain=q == 2)]) for q, (u, tk, L, sl) in enumerate(PL.tree_recipe(p, S))]
    else: S = PL.floor_sets(p); sol = M.solid_levels(p); rec = [(u, L, (0,), sol[q]) for q, (u, L) in enumerate(PL.floor_recipe(p, S))]
    S = {k: v for k, v in S.items() if v is not None and len(v)}; rec = [(u, [l for l in L if l["set"] in S or l["set"] == "cards"], sl, x) for u, L, sl, x in rec]
    if not tree and p.kind not in ("leaf", "root_plate", "log", "stump"): near = [0] + [u for u, *_ in rec]; rec = [(u, affordable(ref, S, L, near[q], *((8, 20) if q == 4 else (12, 1e9)), 5.0 if q > 2 or p.kind in ("heather", "grass_tall") else 8.0) if q and L else L, sl, x) for q, (u, L, sl, x) in enumerate(rec)]
    for q, (u, L, sl, x) in enumerate(rec):
        if L and L[0]["set"] == "cards": n = f"cards{q}"; S[n] = ref.cards(L[0]["n"], p.seed + q, len(L) > 1); rec[q] = (u, [dict(L[0], set=n, n=1e9), *L[1:]], sl, x)
    W = weights(S, ref, [d for d, *_ in rec[0][3]]) if S and any(L for _, L, _, _ in rec) else {}; levels, log, before = [], [], {}
    for q_, (u, L, sl, x) in enumerate(rec):
        g, info = level(p, S, W, ref, L, x, r, rec[q_ - 1][0] if q_ else 0, p.kind not in FLAT, SOFT[q_], before, q_ > 1); parts = []
        for d in g:
            c = d["P"][d["F"]].mean(1)[:, 2]; b = np.searchsorted(np.array([*sl[1:], 1e9]), c, "right")
            for q in np.unique(b): parts.append((d, d["F"][b == q]))
        levels.append(dict(until=u, parts=parts, tris=sum(len(f) for _, f in parts))); log.append((levels[-1]["tris"], info))
    A = np.concatenate([d["P"] for l in levels for d in {id(d): d for d, _ in l["parts"]}.values()]); lo, hi = A.min(0), A.max(0); lo[:2] = -np.abs(A[:, :2]).max(0); hi[:2] = -lo[:2]; size = np.maximum(hi - lo, 1e-4); zc = lo[2] + size[2] / 2; rad = float(np.sqrt((A[:, :2] ** 2).sum(1) + (A[:, 2] - zc) ** 2).max()); vb, ib, meta, nv, ni = [], [], [], 0, 0
    for l in levels:
        ps, at = [], {}
        for d, f in l["parts"]:
            if id(d) not in at: at[id(d)] = nv; vb.append(vertices(p, ref, d, lo, size)); nv += len(d["P"])
            z = d["P"][f][:, :, 2]; e = dict(mat=d["mat"], zlo=round(float(z.min()), 3), zhi=round(float(z.max()), 3), first=ni, count=int(f.size)); ib.append((f + at[id(d)]).astype(np.uint32).ravel()); ni += f.size
            if d["tex"] is not None: e["tex"] = d["tex"]
            if d["tex2"] is not None: e["tex2"] = d["tex2"]
            ps.append(e)
        meta.append(dict(tris=l["tris"], until=min(l["until"], 1e5), parts=ps))
    m = dict(kind=p.kind, height=round(ref.H, 3), radius=round(rad, 3), lo=[round(float(x), 4) for x in lo], size=[round(float(x), 4) for x in size], lods=meta, impostor=None, vary=variation(p), film=dict(tris=int(len(ref.T)), bands=np.round(ref.bands, 3).tolist(), cover=np.round(ref.cov.mean(0), 4).tolist()))
    os.makedirs(PARTS, exist_ok=True); np.savez(os.path.join(PARTS, name + ".tmp.npz"), vb=np.concatenate(vb), ib=np.concatenate(ib), meta=json.dumps(m)); os.replace(os.path.join(PARTS, name + ".tmp.npz"), os.path.join(PARTS, name + ".npz"))
    print(f"{name:15s} {time.time() - t0:5.1f}s", " | ".join(f"{t} " + " ".join(f"{k}{v}".replace(" ", "") for k, v in i.items()) for t, i in log), flush=True); return name


def variation(p):
    """Mean colour of the plant for the instance numbers r1 = 0 and 1 relative to r1 = .5 (the film shifts the colour ramps per instance); the brightness varies by itself."""
    tot = np.zeros((3, 3)); src = [(d["mat"], np.asarray(d["A"], float), d["W"] * (d["L"] if np.ndim(d["L"]) == 1 else d["L"].mean(1))) for d in p.needles] + [(d["mat"], np.asarray(d["A"], float), np.asarray(d["L"]) * np.asarray(d["W"])) for d in p.leaves] + [(d["mat"], np.asarray(d["A"], float), d["W"]) for d in p.bl]
    for m, A, w in src:
        if F.MAT[m]["type"] == "foliage":
            for k, r1 in enumerate((0, .5, 1)): tot[k] += (F.colour(m, A[:, 0], A[:, 1], r1) * w[:, None]).sum(0)
    a = [1.0] * 3, [1.0] * 3
    if p.kind in ("log", "stump", "root_plate", "boulder", "stone"): return dict(tint0=a[0], tint1=a[1], bright=[.85, 1.15])
    return dict(tint0=[round(float(x), 3) for x in tot[0] / tot[1]], tint1=[round(float(x), 3) for x in tot[2] / tot[1]], bright=[.82, 1.18]) if tot[1].sum() else dict(tint0=a[0], tint1=a[1], bright=[.8, 1.2])


def vertices(p, ref, d, lo, size):
    from pack import oct_encode, snorm, unorm, interleave
    srgb = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-9) ** (1 / 2.4) - .055); pos = np.concatenate([(d["P"] - lo) / size, flexibility(p, ref, d["P"], d["mat"])[:, None]], 1); return interleave(unorm(pos, 16), snorm(oct_encode(d["N"]), 8), np.stack([unorm(d["ao"], 8), unorm(d["t"], 8) if d["mat"] == "leaf" else np.minimum(d["tex"] + 8 * np.round(np.clip(d["t"], 0, 1) * 31), 254).astype(np.uint8)], 1), unorm(np.concatenate([srgb(np.clip(d["C"], 0, 1)), d["ro"][:, None]], 1), 8), d["uv"].astype(np.float16))


SMALL = ("grass_short", "grass_tall", "lingonberry", "blueberry", "heather", "fern", "bracken", "moss", "leaves", "leaf", "stick", "stone")                         # may be thinned out far away
FAR = dict(leaves=70, leaf=30, stick=60, stone=70, moss=130, log=200, stump=140, grass_short=230, lingonberry=170, blueberry=230, heather=230, fern=230, bracken=260, grass_tall=260)      # metres at which a plant is about two pixels high


def coarser(vb, size, step):
    """Positions rounded to steps that nobody can see: the low bits of the 16 bit numbers become 0 and the file smaller."""
    p = vb[:, :8].copy().view(np.uint16)
    for c in range(3): q = 1 << int(np.clip(np.floor(np.log2(max(step / (size[c] / 65535), 1))), 0, 8)); p[:, c] = np.minimum(np.round(p[:, c] / q) * q, 65536 - q)
    w = p[:, 3].astype(float); p[:, 3] = np.minimum(np.round(w / 512) * 512, 65024); o = vb.copy(); o[:, :8] = p.view(np.uint8).reshape(-1, 8); return o


# The levels are fitted to a plant that stands alone under the open sky. In the forest its neighbours take light away and colour the rest: film / game per kind, measured in the frames 30, 150, 270 and 420 of the film (light that is proportional to the colour).
AMONG = dict(grass_short=(.61, .60, .73), grass_tall=(.45, .48, .50), moss=(.57, .49, .71), fern=(.69, .68, .86), bracken=(.74, .77, .90), blueberry=(.81, .81, 1.08), heather=(.79, .90, .67), lingonberry=(1.3, 1.2, 1.3), birch=(.76, .81, .95), small_birch=(.83, .82, 1.1), shrub=(.86, .84, 1.06), rowan=(.72, .74, .91), sapling=(.72, .71, .94), spruce_deep=(1.08, .98, .80), pine=(.8, .83, .63), spruce_edge=(2.40, 1.66, 1.29), young_spruce=(2.05, 1.42, 1.23))
# The game takes the light of a tree at its trunk, the darkest place of its own crown: factor for the sky visibility of its leaves and of its bark (levels only, the impostors are right).
MIDST = dict(spruce_edge=(1.45, 2.2), young_spruce=(1, 1.8), small_birch=(1, 1.3), pine=(1, 1.3))


def pack():
    from pack import write_pack
    vb, ib, V, nv, ni = [], [], {}, 0, 0; info = os.path.join(TMP, "impostors.json"); imp = json.load(open(info)) if os.path.exists(info) else dict(impostors=[], impostorPages=0); at = {m["name"]: i for i, m in enumerate(imp["impostors"])}
    for n in F.NAMES:
        f = os.path.join(PARTS, n + ".npz")
        if not os.path.exists(f): print("missing", n); continue
        z = np.load(f); m = json.loads(str(z["meta"])); L = m["lods"]; v = z["vb"].copy()
        for leaf, f in zip((True, False), MIDST.get(F.kind(n), ())):
            u = np.unique(np.concatenate([z["ib"].reshape(-1)[q["first"]:q["first"] + q["count"]] for l in L for q in l["parts"] if (q["mat"] == "leaf") == leaf])); v[u, 10] = np.minimum(np.round(v[u, 10] * f), 255).astype(np.uint8)
        for l in L:
            for q in l["parts"]: q["first"] += ni
        vb.append(coarser(v, m["size"], .0010 if m["height"] > 5 else .0005 if m["height"] > 1.2 else .00025)); ib.append(z["ib"] + np.uint32(nv)); nv += len(v); ni += len(z["ib"]); m["impostor"] = at.get(n); m["far"] = FAR.get(m["kind"], 400); m["thin"] = 60 if m["kind"] in SMALL else 0; V[n] = m
        for t in ("tint0", "tint1"): m["vary"][t] = [round(a * f, 3) for a, f in zip(m["vary"][t], AMONG.get(F.kind(n), (1, 1, 1)))]
    bark = [dict(d, uvTile=d["uvTile"][0], uvTileV=d["uvTile"][1]) for d in M.LAYERS]; second = {M.LAYER[a]: M.LAYER[b] for a, b in (("birch_bark", "birch_foot"), ("pine_top", "pine_bark"), ("rock", "moss"), ("spruce_bark", "moss"), ("wood", "moss"))}
    meta = dict(variants=V, classes=F.CLASSES, bark=bark, barkGain=M.GAIN, barkSecond=[second.get(i, i) for i in range(len(bark))], transTint=[1.45, 1.38, .80], **imp, doc="docs/vegetation.md")
    raw = os.path.join(TMP, "veg_raw.pack"); write_pack(raw, meta, dict(vb=np.concatenate(vb), ib=np.concatenate(ib)), dict(vb="vertex", ib="index")); to = os.environ.get("VEG_OUT", OUT); tmp = os.path.join(to, ".veg.tmp.pack"); os.makedirs(to, exist_ok=True); subprocess.run(["node", os.path.join(ROOT, "pipeline/lib/squeeze.mjs"), raw, tmp], check=True); os.replace(tmp, os.path.join(to, "veg.pack")); os.remove(raw); print(len(V), "variants", nv, "vertices", ni // 3, "triangles")


if __name__ == "__main__":
    if sys.argv[1] == "make":
        opt = dict(a.split("=") for a in sys.argv[2:] if "=" in a); want = [n for a in sys.argv[2:] if "=" not in a for n in a.split(",")]; names = [n for n in F.NAMES if not want or n in want or F.kind(n) in want]; jobs = int(opt.get("jobs", 3))
        if len(names) == 1 or jobs == 1: [variant(n) for n in names]
        else:
            from multiprocessing import get_context
            with get_context("spawn").Pool(jobs, maxtasksperchild=8) as pool: [None for _ in pool.imap_unordered(variant, sorted(names, key=lambda n: n not in F.veg.SPEC), 1)]
    if sys.argv[1] == "pack": pack()
