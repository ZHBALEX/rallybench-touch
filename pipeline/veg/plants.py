"""From the film's Plant to element sets (lod.Leafy, lod.Strand) and the recipe of every kind of plant: which elements each level keeps, how many and in which shape."""
import numpy as np
from scipy.spatial import cKDTree
import film as F
from solids import mean_colour
from lod import Balls, Leafy, Pairs, Strand, fill
from veg_core import nrm, dot, side_of, along, resample, expand, rsph, sst, UP

INF = 1e9


# ---------------------------------------------------------------- colours
def tube_colour(t):
    A = np.asarray(t["A"], float); return F.colour(t["mat"], A[..., 0], A[..., 1])


def needle_field(p, mats=("needle", "pneedle")):
    """Mean colour of the needles around a point."""
    B, C = [], []
    for d in p.needles:
        if d["mat"] in mats: B.append(d["B"]); C.append(F.colour(d["mat"], d["A"][:, 0], d["A"][:, 1]))
    B, C = np.concatenate(B), np.concatenate(C); t = cKDTree(B); return lambda P, k=8: C[t.query(P, k=min(k, len(B)))[1]].mean(1)


# ---------------------------------------------------------------- element sets that every plant has
def common(p):
    """Tubes, leaves and blades of the film as element sets; the names tell the order of the branch."""
    S = {}; r = np.random.default_rng(p.seed + 900)
    for t in p.tubes:
        if not len(t["P"]): continue
        k = {0: "root", 1: "limb", 2: "twig2", 3: "twig3", 9: "stem"}[t["o"]]; n = k
        while n in S: n += "_"
        S[n] = Strand(t["P"], t["R"], tube_colour(t), t=F.trans(t["mat"]), ro=F.rough(t["mat"]), soft=.35)
    for d in p.leaves:
        k = {"grass": "seed"}.get(d["mat"], "leaf"); n = k; sh = d["shape"][0]
        while n in S: n += "_"
        A = np.asarray(d["A"], float); tip = np.asarray(d["tipA"], float) if d.get("tipA") is not None else 0.0; m = len(d["B"]); S[n] = Leafy(d["B"], d["D"], d["N"], d["L"], d["W"], F.colour(d["mat"], A[:, 0], A[:, 1]), F.colour(d["mat"], A[:, 0] + tip, A[:, 1]), F.trans(d["mat"]), F.rough(d["mat"]), fill(sh) if sh != "pinna" else .62, np.broadcast_to(d["fold"], (m,)), np.broadcast_to(d["curl"], (m,)), soft=.40); S[n].mat = d["mat"]
    for d in p.bl:
        m, n, _ = d["P"].shape; s = np.linspace(0, 1, n); x = d["A"][:, :1] + d["tipA"][:, None] * s[None] ** 2; S["blade" + "_" * sum(k.startswith("blade") for k in S)] = Strand(d["P"], np.broadcast_to(d["W"][:, None] / 2, (m, n)), F.colour(d["mat"], x, np.broadcast_to(d["A"][:, 1:], x.shape)), t=F.trans(d["mat"]), ro=F.rough(d["mat"]), flat=True, tw=d["tw"], soft=.45)
    return S


def shown_sets(p, lod=None, target=None):
    """The pieces of the level that the film shows close to the road (film.pieces) as element sets: limb, twig2, stem (tubes by order), blade, seed, leaf, pair (needles), dart, berry; core = needle-covered shoots."""
    S = {}; lod = lod or F.shown(p); order = iter(F.tube_orders(p, lod)); K = {0: "root", 1: "limb", 2: "twig2", 3: "twig3", 9: "stem"}

    def put(n, x):
        if isinstance(x, Pairs) and n in S: S[n] = S[n].join(x); return
        while n in S: n += "_"
        S[n] = x
    for fn, a in F.pieces(p, lod, target):
        m = a["mat"]; A = np.asarray(a["A"], float)
        if F.MAT[m]["type"] not in ("foliage", "twig", "mossbed", "plain"): continue                      # bark: see solids.py
        if fn == "tubes":
            o = next(order, None); P = np.asarray(a["P"], float)
            if not len(P): continue
            A = np.broadcast_to(A[None] if A.ndim == 1 else A, (len(P), *A.shape[-1:]) if A.ndim < 3 else A.shape); C = F.colour(m, A[..., 0], A[..., 1]); put(K[o] if o is not None else "core", Strand(P, a["R"], C, t=F.trans(m), ro=F.rough(m), soft=.35 if o is not None else .7))
        elif fn == "blades":
            m_, n = a["P"].shape[:2]
            if not m_: continue
            s = np.linspace(0, 1, n); x = A[:, :1] + np.asarray(a["tipA"], float).reshape(-1, 1) * s[None] ** 2; put("blade", Strand(a["P"], np.broadcast_to((np.asarray(a["W"], float) / 2).reshape(-1, 1), (m_, n)), F.colour(m, x, np.broadcast_to(A[:, 1:], x.shape)), t=F.trans(m), ro=F.rough(m), flat=True, tw=a["twist"], soft=.45))
        elif fn == "leaves":
            n = len(a["B"])
            if not n: continue
            tip = np.asarray(a["tipA"], float).reshape(-1) if a.get("tipA") is not None else 0.0; f = lambda x: np.broadcast_to(np.asarray(x, float).reshape(-1), (n,)); s = Leafy(a["B"], a["D"], a["N"], f(a["L"]), f(a["W"]), F.colour(m, A[:, 0], A[:, 1]), F.colour(m, A[:, 0] + tip, A[:, 1]), F.trans(m), F.rough(m), fill(a["shape"]), f(a["fold"]), f(a["curl"]), soft=.40); s.mat, s.shape = m, a["shape"]; put("seed" if m == "grass" else "leaf", s)
        elif fn == "darts" and len(a["P0"]):
            D = a["P1"] - a["P0"]; r = np.random.default_rng(p.seed + 910); put("dart", Leafy(a["P0"], D, rsph(r, len(D)), np.linalg.norm(D, axis=1), 2 * np.broadcast_to(np.asarray(a["R"], float).reshape(-1), (len(D),)), F.colour(m, A[:, 0], A[:, 1]), None, F.trans(m), F.rough(m), .5, soft=.7))
        elif fn == "needle_pairs" and len(a["B"]): L = np.asarray(a["L"], float); L1, L2 = (L, L) if L.ndim == 1 else (L[:, 0], L[:, 1]); put("pair", Pairs(a["B"], a["D1"], a["D2"], a["E"], L1, L2, a["W"], F.colour(m, A[:, 0], A[:, 1]), F.trans(m), F.rough(m), soft=.55))
        elif fn == "balls" and len(a["C"]): A = np.broadcast_to(A, (len(a["C"]), 2)); put("berry", Balls(a["C"], a["R"], F.colour(m, A[:, 0], A[:, 1]), ro=F.rough(m)))
    return S


# ---------------------------------------------------------------- conifers: one card per shoot
def shoot_cards(p, S):
    """Needle-covered shoots as flat pieces about 10 cm long; long shoots become a chain of overlapping darts."""
    r = np.random.default_rng(p.seed + 901); near = needle_field(p); young = p.kind == "young_spruce"; w = .034 if young else .041; B, T, W, K = [], [], [], []

    def chain(P, L, piece, width, over=.4, spread=.16):
        n = np.maximum(1, np.round(L / piece)).astype(int); i, j = expand(n); a, b = j / n[i], np.minimum(1, (j + 1 + over) / n[i]); q0, _ = along(P, i, a); q1, d = along(P, i, b); e = q1 - q0; ln = np.linalg.norm(e, axis=1); D = nrm(nrm(e) + rsph(r, len(i)) * spread); B.append(q0); T.append(q0 + D * (ln + .008)[:, None]); W.append(np.full(len(i), width) * np.minimum(1, .5 + ln / .06)); K.append(np.full(len(i), len(K)))
    length = lambda P: np.linalg.norm(np.diff(P, axis=1), axis=2).sum(1)
    if p.kind == "pine":
        for c in p.cores:                                                                   # brushes of long needles: three slim cards that open towards the tip
            P0, P1 = c["P"][:, 0], c["P"][:, -1]; m = len(P0); t = nrm(P1 - P0); ln = np.linalg.norm(P1 - P0, axis=1)
            for k in range(3): D = nrm(t + rsph(r, m) * .62); st = P0 + (P1 - P0) * r.uniform(.15, .75, (m, 1)); B.append(st); T.append(st + D * (.050 + .35 * ln)[:, None]); W.append(np.full(m, .050)); K.append(np.zeros(m))
    else:
        for c in p.cores: chain(c["P"], length(c["P"]), .10 if not young else .07, w)
        L1 = length(S["limb"].P); live = p.tubes[[t["o"] for t in p.tubes].index(1)]["A"][:, 0] < .625; q = np.nonzero(live)[0]; f = np.minimum(.9, .55 / L1[q]); P = S["limb"].P[q]; cut = np.stack([along(P, np.arange(len(q)), 1 - f * (1 - s))[0] for s in np.linspace(0, 1, 6)], 1); chain(cut, L1[q] * f, .08, w * 1.05, .5, .2)
        C = p.trunks[0][0]; it = .3 if not young else .15 * p.H; z = C[-1, 2] - it * r.random(26) ** .8; a = np.arange(26) * 2.39996; O = np.stack([np.interp(z, C[:, 2], C[:, 0]), np.interp(z, C[:, 2], C[:, 1]), z], 1); D = nrm(np.stack([np.cos(a) * .6, np.sin(a) * .6, np.ones(26)], 1)); B.append(O); T.append(O + D * .045); W.append(np.full(26, .02)); K.append(np.zeros(26))
    B, T, W = np.concatenate(B), np.concatenate(T), np.concatenate(W); D = T - B; L = np.linalg.norm(D, axis=1); m = "pneedle" if p.kind == "pine" else "needle"
    return Leafy(B, D, rsph(r, len(B)), L, W, near(B + D * .15), near(B + D * .85), F.trans(m), F.rough(m), .5, soft=.62)


def spray_cards(S, src, name="twig2", wide=.45, t=.2, ro=.4):
    """One big card per branch, for the simplest level. The colour is the mean of the leaves around it."""
    P = S[name].P; m = len(P); B, _ = along(P, np.arange(m), np.full(m, .08)); E = P[:, -1]; D = E - B; L = np.linalg.norm(D, axis=1); r = np.random.default_rng(7); M = src.mid(); tr = cKDTree(M); K = src.C0[tr.query(B + D * .6, k=min(40, len(M)))[1]].mean(1); return Leafy(B, D, nrm(UP + rsph(r, m) * .8), L * 1.15, L * wide, K, None, t, ro, .5, soft=.70)


NEAR = dict(young_spruce_a=24e3, young_spruce_b=40e3, young_spruce_c=60e3)                    # triangles of the tree when the film's own thinning makes its needles for level 0; others: as many as in the film


def tree_sets(p):
    k = p.kind
    if k in ("spruce_edge", "spruce_deep", "young_spruce", "pine"):
        S = common(p); S["leaf"] = shoot_cards(p, S)
        if k in ("spruce_edge", "spruce_deep"): dead = p.tubes[[t["o"] for t in p.tubes].index(1)]["A"][:, 0] >= .625; S["dead"] = S["limb"].sub(dead); S["limb"] = S["limb"].sub(~dead)
        S["spray"] = spray_cards(S, S["leaf"], "twig2" if k == "pine" else "limb", dict(spruce_edge=.42, spruce_deep=.42, young_spruce=.45, pine=.55)[k])
        if k in ("young_spruce", "spruce_edge"): Q = shown_sets(p, "mid", NEAR.get(p.name)); S.update({n: Q[n] for n in ("core", "dart", "pair") if n in Q})
        return S
    S = shown_sets(p); S["spray"] = spray_cards(S, S["leaf"], "twig2" if k != "sapling" else "limb", .55, S["leaf"].t, S["leaf"].ro); return S


# ---------------------------------------------------------------- recipes
# layer = (set, how many elements, form, options). Forms: shape of a flat element | ("tube", sides, points) | ("ribbon", points).
# options: z = height range, grow = True: size follows the calibration of the coverage; number: fixed growth of the area; None: 1 / share that was kept ^ .7
def Lr(name, n, form, z=(-INF, INF), grow=None, flat=False, slim=.5): return dict(set=name, n=n, form=form, z=z, grow=grow, flat=flat, slim=slim)


def trunk(k0, k1, split, rings): return dict(k0=k0, k1=k1, split=split, rings=rings)


R0 = (0, .06, .15, .28, .5, .85, 1.35, 2.0, 2.8, 3.7, 4.7, 6.2, 8, 10, 12.5, 15.5)
R1 = (0, .12, .4, 1.2, 3.0, 6.0, 10, 14)
R2 = (0, .3, INF)


def tree_recipe(p, S):
    """(until, trunk, layers, slices) per level. Level 0 = the leaves of the film's cockpit shot, the next levels keep a part of the same leaves."""
    k, H = p.kind, p.H; T = lambda k, n: ("tube", k, n); Rb = lambda n: ("ribbon", n); sl0, sl1 = (0, 2.5, 5, 8, 12), (0, 3, 6, 10); G = dict(grow=True)
    if k == "spruce_edge":                                                                                                  # up to 5.5 m the needles of the film, above cards
        lo, up, one = (-INF, 5.5), (5.5, INF), dict(grow=1.0)
        return [(20, trunk(16, 8, 4.7, R0), [Lr("dead", 60, T(3, 6)), Lr("limb", 260, Rb(5), lo), Lr("limb", 260, Rb(3), up), Lr("twig2", 420, Rb(3), lo), Lr("twig2", 160, Rb(2), up), Lr("core", INF, Rb(2), lo, **one), Lr("dart", INF, "dart", lo, **one), Lr("pair", 18000, "pair", lo, True), Lr("leaf", 13000, "dart", up, True)], sl0),
                (45, trunk(8, 6, 3.0, R1), [Lr("dead", 40, Rb(3)), Lr("limb", 110, Rb(3)), Lr("twig2", 200, Rb(2)), Lr("core", 1400, Rb(2), lo), Lr("dart", 5200, "dart", lo, True, slim=.7), Lr("leaf", 5600, "dart", up, True, slim=.75)], sl1),
                (45, trunk(5, 5, 0, R2), [Lr("spray", 520, "dart", **G)], (0,))]
    if k == "spruce_deep":
        return [(20, trunk(16, 8, 4.7, R0), [Lr("dead", 170, T(3, 6), (-INF, 7)), Lr("dead", 90, Rb(4), (7, INF)), Lr("limb", 200, Rb(4)), Lr("twig2", 1100, Rb(3), (-INF, 6)), Lr("twig2", 300, Rb(2), (6, INF)), Lr("twig3", 1500, Rb(2), (-INF, 6)), Lr("leaf", 17000, "dart", **G)], sl0),
                (45, trunk(8, 6, 3.0, R1), [Lr("dead", 160, Rb(4), (-INF, 9)), Lr("limb", 90, Rb(3)), Lr("twig2", 420, Rb(2), (-INF, 9)), Lr("leaf", 6600, "dart", **G)], sl1),
                (45, trunk(5, 5, 0, R2), [Lr("dead", 40, Rb(2)), Lr("spray", 460, "kite" if len(S["spray"]) < 260 else "dart", **G)], (0,))]
    if k == "young_spruce":
        n = {"a": (900, 80), "b": (2000, 130), "c": (3800, 220)}[p.name[-1]]
        return [(14, trunk(7, 5, .5 * H, (0, .1, .4, .3 * H, .5 * H, .75 * H)), [Lr("limb", INF, Rb(4)), Lr("core", INF, Rb(2), grow=1.0), Lr("dart", INF, "dart", **G), Lr("pair", INF, "pair", **G)], (0,) if H < 2 else (0, 1.4)), (45, trunk(4, 4, 0, (0, .3 * H, .7 * H)), [Lr("limb", 80, Rb(2)), Lr("leaf", n[0], "dart", **G)], (0,)), (45, trunk(3, 3, 0, R2), [Lr("spray", n[1], "dart", **G)], (0,))]
    if k == "pine":
        return [(20, trunk(16, 8, 4.7, R0), [Lr("limb", 113, T(4, 6)), Lr("limb_", 60, T(3, 5)), Lr("twig2", 620, Rb(4)), Lr("twig2_", 60, Rb(3)), Lr("twig3", 700, Rb(2)), Lr("leaf", 21000, "spike", **G)], sl0),
                (45, trunk(8, 6, 3.0, R1), [Lr("limb", 80, Rb(5)), Lr("limb_", 30, Rb(3)), Lr("twig2", 260, Rb(3)), Lr("leaf", 8000, "spike", **G)], sl1), (45, trunk(5, 5, 0, R2), [Lr("limb", 50, Rb(3)), Lr("spray", 430, "dart", **G)], (0,))]
    if k == "birch":
        n = len(S["leaf"]); return [(20, trunk(16, 8, 4.7, R0), [Lr("limb", INF, T(4, 6)), Lr("twig2", 750, Rb(3)), Lr("leaf", int(n * .62), "rhomb", **G)], sl0),
                (45, trunk(8, 6, 3.0, R1), [Lr("limb", INF, Rb(4)), Lr("twig2", 300, Rb(2)), Lr("leaf", int(n * .30), "leaf1", **G)], sl1), (45, trunk(5, 5, 0, R2), [Lr("limb", 40, Rb(2)), Lr("spray", 240, "kite", **G)], (0,))]
    if k == "small_birch":
        n = len(S["leaf"]); return [(15, trunk(6, 5, .8, (0, .3, .7, 1.2, 1.9, 2.7)), [Lr("limb", INF, T(3, 6)), Lr("twig2", INF, Rb(3)), Lr("leaf", INF, "rhomb", grow=1.0)], (0, 1.6)), (45, trunk(4, 4, 0, (0, .6, 1.6)), [Lr("limb", INF, Rb(3)), Lr("twig2", 120, Rb(2)), Lr("leaf", int(n * .48), "leaf1", **G)], (0,)), (45, trunk(3, 3, 0, R2), [Lr("limb", 20, Rb(2)), Lr("spray", 170, "dart", **G)], (0,))]
    if k == "rowan":
        return [(16, trunk(8, 6, 1.5, (0, .3, .8, 1.5, 2.4, 3.4)), [Lr("limb", INF, T(3, 6)), Lr("twig2", INF, Rb(3)), Lr("stem", INF, Rb(2)), Lr("leaf", INF, "kite", **G), Lr("berry", INF, "octa", grow=1.0)], (0, 2.0)), (45, trunk(5, 4, 1.5, (0, .8, 2.2)), [Lr("limb", INF, Rb(3)), Lr("twig2", 60, Rb(2)), Lr("leaf", 3400, "leaf1", **G), Lr("berry", 240, "kite")], (0,)), (45, trunk(3, 3, 0, R2), [Lr("spray", 200, "dart", **G), Lr("berry", 16, "leaf1")], (0,))]
    if k == "shrub":
        n = len(S["leaf"]); return [(14, trunk(5, 4, 1.0, (0, .3, .8, 1.5)), [Lr("limb", INF, T(3, 5)), Lr("twig2", INF, Rb(3)), Lr("leaf", INF, "rhomb", grow=1.0)], (0, 1.5)), (45, trunk(3, 3, 0, (0, .8)), [Lr("limb", INF, Rb(3)), Lr("twig2", 120, Rb(2)), Lr("leaf", int(n * .72), "leaf1", **G)], (0,)), (45, trunk(3, 3, 0, R2), [Lr("limb", 24, Rb(2)), Lr("spray", 190, "dart", **G)], (0,))]
    if k == "sapling": return [(12, trunk(5, 5, 0, (0, .2, .5)), [Lr("limb", INF, T(3, 6)), Lr("twig2", INF, Rb(4)), Lr("leaf", INF, "rhomb", grow=1.0)], (0,)), (45, trunk(3, 3, 0, (0, .4)), [Lr("limb", INF, Rb(3)), Lr("twig2", INF, Rb(2)), Lr("leaf", INF, "leaf1", **G)], (0,)), (45, trunk(3, 3, 0, R2), [Lr("limb", 8, Rb(2)), Lr("leaf", 70, "leaf1", **G)], (0,))]
    raise KeyError(k)


# ---------------------------------------------------------------- floor plants
def fern_sets(p, S):
    """Pinnae and fronds of the ferns as strips; their outlines come from the generator."""
    P, B, D, U, lp, hp, u, i = p.fronds[0]; r = np.random.default_rng(p.seed + 902); n = len(B); leaf = S["leaf"]; tr = cKDTree(leaf.mid()); col = lambda Q, k=10: leaf.C0[tr.query(Q, k=min(k, len(leaf)))[1]].mean(1); br = p.kind == "bracken"
    if br: ax = S["twig3"].P[:, [0, 1, 2, 3, 4, 5, 6]]; half = lambda s: np.interp(s, [0, .2, .6, 1], [.85, 1, .72, .10]) * np.minimum(lp * .30, .075)[:, None]
    else: s = np.linspace(0, 1, 7); ax = B[:, None] + D[:, None] * (lp[:, None] * (.03 + .97 * s))[..., None] - UP * (.10 * lp[:, None] * s * s)[..., None]; half = lambda s: np.interp(s, [0, .3, 1], [1, .95, .15]) * (lp * .20)[:, None] * .9
    m = 9; s = np.linspace(0, 1, m); Q = np.stack([along(ax, np.arange(n), np.full(n, v))[0] for v in s], 1); saw = np.where(np.arange(m) % 2, 1.10, .62)[None]; W = half(s) * saw; K = np.stack([col(Q[:, k]) for k in range(m)], 1); t, ro = F.trans("fern"), F.rough("fern"); S["pinna"] = Strand(Q, W / 1.0, K, t, ro, True, None, .45); S["pinna"].up = U
    S["pinnaL"] = Leafy(Q[:, 0], Q[:, -1] - Q[:, 0], U + rsph(r, n) * .25, np.linalg.norm(Q[:, -1] - Q[:, 0], axis=1), np.maximum(half(np.array([.2]))[:, 0] * 2, .004), K[:, 1:4].mean(1), K[:, 5:8].mean(1), t, ro, .62, soft=.45); S["pinnaL"].mat = "fern"
    fr = P[:, 2:]; ln = np.linalg.norm(np.diff(P, axis=1), axis=2).sum(1); s = np.linspace(0, 1, fr.shape[1]); wd = np.stack([np.bincount(i[(u > a) & (u <= a + .125)], lp[(u > a) & (u <= a + .125)], len(P)) / np.maximum(1, np.bincount(i[(u > a) & (u <= a + .125)], None, len(P))) for a in np.arange(8) / 8], 1); x = np.clip((s - (.44 if br else .16)) / (.56 if br else .84), 0, 1); W = np.stack([np.interp(x, (np.arange(8) + .5) / 8, w) for w in wd]) * np.where(x > 0, 1, .02)[None] * .85; S["frond"] = Strand(fr, W, np.stack([col(fr[:, k], 30) for k in range(fr.shape[1])], 1), t, ro, True, None, .5); return S


def heather_sets(p, S):
    """Every sprig as two darts: green foot, flowering top."""
    near = needle_field(p, ("heather",)); Q = S["twig2_"].P if "twig2_" in S else S["twig2"].P; m = np.arange(len(Q)); f = lambda t: along(Q, m, np.full(len(m), t))[0]; r = np.random.default_rng(p.seed + 903); B, E = np.concatenate([f(.0), f(.42)]), np.concatenate([f(.55), f(1.0)]); D = E - B; L = np.linalg.norm(D, axis=1); t, ro = F.trans("heather"), F.rough("heather")
    S["leaf"] = Leafy(B, D, rsph(r, len(B)), L + .006, np.full(len(B), .0125), near(B + D * .3), near(B + D * .8), t, ro, .5, soft=.65); return S


def floor_sets(p):
    """Sets of the shown level; what the film draws only in its finest level (outlines of fern pinnae, sprigs of heather) comes from the full plant under other names."""
    k = p.kind; S = shown_sets(p)
    if k in ("fern", "bracken"): Q = fern_sets(p, common(p)); S.update({n: Q[n] for n in ("pinna", "pinnaL", "frond")})
    if k == "heather": S["leaf"] = heather_sets(p, common(p))["leaf"]
    if k == "stick":
        for fn, a in F.pieces(p):                                                                           # a stick with birch bark: here only its mean colour
            if fn == "tubes" and F.MAT[a["mat"]]["type"] == "bark": P = np.asarray(a["P"], float); S["limb"] = Strand(P, np.broadcast_to(a["R"], P.shape[:2]), np.broadcast_to(mean_colour(a["mat"]), (len(P), 3)), ro=.8, soft=0)
    return S


U = (6, 13, 28, 55, INF)                                                                   # where the levels of the floor plants change


def floor_recipe(p, S):
    """(until, layers) per level. Level 0 = the plant of the film's cockpit shot, piece by piece. From level 1 on the numbers only give the proportions, build.affordable() fits them to the size on the screen."""
    k = p.kind; Rb = lambda n: ("ribbon", n); T = lambda k, n: ("tube", k, n); G = dict(grow=True); one = dict(grow=1.0); sliver = ("sliver",)
    far = [[Lr("cards", 1, "card", **G)]] * 2                                                              # from 28 m on: triangles that each stand for a cloud of leaves (Reference.cards)
    if k == "blueberry": L = [[Lr("limb", INF, T(3, 5)), Lr("leaf", INF, "rhomb", **one)], [Lr("limb", INF, Rb(3)), Lr("leaf", 2500, "leaf1", **G)], [Lr("limb", 20, Rb(2)), Lr("leaf", 540, "leaf1", **G)], *far]
    elif k == "lingonberry": L = [[Lr("leaf", INF, "rhomb", **one), Lr("berry", INF, "octa", **one)], [Lr("leaf", INF, "kite", **G), Lr("berry", INF, "kite", **one)], [Lr("leaf", 260, "leaf1", **G), Lr("berry", 18, "leaf1")], *far]
    elif k == "bracken": L = [[Lr("stem", INF, T(4, 5)), Lr("leaf", INF, "rhomb", **one)], [Lr("stem", INF, Rb(5)), Lr("leaf", 1700, "leaf1", **G)], [Lr("stem", INF, Rb(3)), Lr("pinna", INF, Rb(4), **G)], [*far[0], Lr("stem", INF, Rb(2))], far[1]]
    elif k == "fern": L = [[Lr("stem", INF, Rb(5)), Lr("leaf", INF, "rhomb", **one)], [Lr("stem", INF, Rb(4)), Lr("leaf", 1300, "leaf1", **G)], [Lr("pinnaL", 420, "dart", **G)], *far]
    elif k == "grass_tall": L = [[Lr("stem", INF, Rb(5)), Lr("blade", INF, Rb(5), **one), Lr("seed", INF, "rhomb", **one)], [Lr("stem", INF, Rb(3)), Lr("blade", 460, Rb(4), **G), Lr("seed", 700, "leaf1")], [Lr("stem", 20, Rb(2)), Lr("blade", 300, sliver, **G), Lr("seed", 100, "leaf1")], *far]
    elif k == "grass_short":
        ex = [n for n in S if n.startswith("leaf")]; L = [[Lr("stem", INF, Rb(5)), Lr("blade", INF, Rb(5), **one), *[Lr(n, INF, "rhomb") for n in ex], Lr("seed", INF, "rhomb", **one)], [Lr("stem", INF, Rb(3)), Lr("blade", 440, Rb(3), **G), *[Lr(n, INF, "kite") for n in ex], Lr("seed", 40, "leaf1")], [Lr("blade", 320, sliver, **G)], *far]
    elif k == "heather": L = [[Lr("twig2", INF, Rb(3)), Lr("twig2_", INF, Rb(3)), Lr("pair", INF, "pair", **one)], [Lr("twig2_", 90, Rb(2)), Lr("pair", 1500, "pair", **G)], [Lr("leaf", 420, "fan", **G)], *far]
    elif k == "moss": L = [[Lr("pair", INF, "pair", **one)], [Lr("pair", 260, "needle")], [Lr("pair", 44, "needle")], [], []]
    elif k == "stick":
        nd = [[Lr("pair", INF, "pair", **one)], [Lr("pair", 160, "pair", **G)], [Lr("pair", 40, "needle", **G)], [Lr("pair", 14, "needle", **G)], [Lr("pair", 6, "needle", **G)]] if "pair" in S else [[]] * 5; a = [n for n in S if n != "pair"]; q = len(S[a[0]]) == 1
        L = [[*[Lr(n, INF, f, grow=True if i > 2 and not d else None) for n in a], *d] for i, (f, d) in enumerate(zip((T(6, 12), T(4, 7), T(3, 4), Rb(3), Rb(2)) if q else (T(5, 7), T(3, 4), Rb(3), Rb(2), Rb(2)), nd))]
    elif k == "leaves": L = [[Lr("leaf", INF, "birch", flat=True, **one)], [Lr("leaf", INF, "kite", **G)], [Lr("leaf", INF, "leaf1", **G)], [Lr("leaf", 14, "leaf1", **G)], [Lr("leaf", 8, "leaf1", **G)]]
    elif k in ("log", "stump"): e = [Lr("limb", INF, T(4, 5)), Lr("limb", INF, Rb(3)), Lr("limb", INF, Rb(2))] if "limb" in S else []; L = [[Lr("pair", INF, "pair", **one), *e[:1]], [Lr("pair", 700, "needle"), *e[1:2]], e[2:], [], []]
    elif k == "stone": L = [[]] * 5
    elif k == "leaf": return [(U[0], [Lr("leaf", INF, "birch10", flat=True, **one)]), (U[1], [Lr("leaf", INF, "kite", **one)]), (INF, [Lr("leaf", INF, "leaf1", **one)])]
    elif k == "boulder": return [(12, []), (30, []), (60, [])]                                                # the film draws no moss shoots on them here, only its colour
    elif k == "root_plate": a = [n for n in S if n != "pair"]; return [(14, [Lr(n, INF, T(5, 8)) for n in a]), (30, [Lr(n, INF if q < 2 else 30, T(3, 5) if q < 1 else Rb(4)) for q, n in enumerate(a)]), (INF, [Lr(a[0], INF, Rb(3))])]
    else: raise KeyError(k)
    return list(zip(U, L))
