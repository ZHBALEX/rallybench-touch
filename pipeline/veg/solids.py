"""Solid parts with textures: trunks, logs, stumps, boulders, stones, moss cushions, the root plate.

The vertex colour of a textured part is a factor: base colour = texture x colour (linear) x GAIN. Where a second layer exists, its weight stands in the byte of the translucency."""
import json, os
import numpy as np
from scipy.spatial import cKDTree
import film as F
from veg_core import nrm, perp, dot, sst, ico, fbm, Geo, UP

GAIN = 2.0
LAYERS = json.load(open(os.path.join(os.environ["BUILD_DIR"], "veg", "bark.json"))); LAYER = {d["name"]: i for i, d in enumerate(LAYERS)}; MEAN = {d["name"]: np.array(d["mean"]) for d in LAYERS}; TILE = {d["name"]: d["uvTile"] for d in LAYERS}
GREEN = np.array([.040, .052, .014])                                                    # algae at the foot of trunks


def noise(P, scale, octaves=3, seed=0): return np.clip(.5 + .5 * fbm(np.asarray(P) * scale, seed, octaves), 0, 1)
def pack(P, Fc, N, fac, mix=0.0, ro=.5, uv=None): n = len(P); return dict(P=np.asarray(P, float), F=np.asarray(Fc, np.int64), C=np.broadcast_to(fac, (n, 3)) / GAIN, N=nrm(np.asarray(N, float)), t=np.broadcast_to(np.asarray(mix, float), (n,)).copy(), ro=np.broadcast_to(np.asarray(ro, float), (n,)).copy(), soft=np.zeros(n), uv=np.zeros((n, 2)) if uv is None else np.asarray(uv, float))


def grid_faces(n, k): b = np.arange(n - 1)[:, None] * (k + 1); j = np.arange(k)[None]; Q = np.stack([b + j, b + j + 1, b + k + 2 + j, b + k + 1 + j], -1).reshape(-1, 4); return np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])


def grid_normals(V, closed=True):
    """Normals of a lathe grid (n, k + 1, 3) whose last column repeats the first."""
    du = np.roll(V[:, :-1], -1, 1) - np.roll(V[:, :-1], 1, 1); du = np.concatenate([du, du[:, :1]], 1); dv = np.gradient(V, axis=0); return nrm(np.cross(du, dv))


# ---------------------------------------------------------------- trunks
def trunk(p, tr, rec, plain=False):
    """One or two pieces (many sides below, fewer above). plain: colours in the vertices instead of the texture."""
    C, Rk, uv, mat = tr; z = C[:, 2]; top = z[-1]; bottom = min(z[0], 0) - .10 * min(1, p.H / 4); S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]); T = nrm(np.gradient(C, axis=0)); A = perp(T, np.broadcast_to([1.0, 0, 0], T.shape)); B = np.cross(T, A); K = Rk.shape[1]; out = []
    rz = np.array(sorted({min(max(q, bottom), top) for q in rec["rings"]})); rz = np.unique(np.concatenate([[bottom], rz[rz < top - .04 * p.H], [top]])); at = lambda a, q: np.stack([np.interp(q, z, a[:, c]) for c in range(a.shape[1])], 1); split = rec["split"]
    pieces = [(rec["k0"], np.append(rz[rz < split], split))] + [(rec["k1"], np.concatenate([[split - .02], rz[rz > split]]))] if 0 < split < top - .05 else [(rec["k1"], rz)]
    for k, q in pieces:
        c, a, b, s = at(C, q), at(A, q), at(B, q), np.interp(q, z, S) + np.minimum(q - z[0], 0); R = at(Rk, q); an = np.arange(k + 1) / k; j = an * K; j0 = np.floor(j).astype(int) % K; f = j - np.floor(j); R = (R[:, j0] * (1 - f) + R[:, (j0 + 1) % K] * f) * {3: 1.21, 4: 1.12, 5: 1.08, 6: 1.05, 7: 1.04}.get(k, 1.02)
        cs, sn = np.cos(an * 2 * np.pi), np.sin(an * 2 * np.pi); V = c[:, None] + R[..., None] * (a[:, None] * cs[None, :, None] + b[:, None] * sn[None, :, None]); N = grid_normals(V); n = len(q); P = V.reshape(-1, 3); U = np.stack(np.broadcast_arrays((an * uv[0])[None], -(s / uv[1])[:, None]), -1).reshape(-1, 2); out.append((P, grid_faces(n, k), N.reshape(-1, 3), U))
    res = []
    for P, f, N, U in out:
        zz = P[:, 2]; big = noise(P, 2.3, 3, p.seed); wet = (.78 + .40 * np.clip((big - .3) / .4, 0, 1)) / .98; t2, mix = None, 0.0
        if mat == "rowan_bark": c = F.ramp("rowan_bark", noise(P, 6, 2, 3)) * (.65 + .65 * np.clip(zz / .5, 0, 1))[:, None]; res.append((dict(pack(P, f, N, c * GAIN, ro=.42, uv=U)), "leaf", None, None)); continue
        if mat == "spruce_bark": t1, fac, m = "spruce_bark", np.ones(3), (.9, .75)
        elif mat == "birch_bark": t1, t2, fac, m = "birch_bark", "birch_foot", np.ones(3), (.35, .6); mix = np.clip((.55 - zz) * 1.4 + (big - .5) * 3, 0, 1)
        elif mat == "birch_young": q = F.MAT["birch_young"]; t1, fac, m = "birch_bark", np.array(q["tint"]) * q["wet"] / F.MAT["birch_bark"]["wet"], (.25, .5)
        else: t1, t2, fac, m = "pine_top", "pine_bark", np.ones(3), (.45, .5); mix = np.clip(((5.8 - zz) * .30 + (big - .5) * 3) * 1.5 + .5, 0, 1)
        mean = MEAN[t1] if t2 is None else MEAN[t1] * (1 - np.asarray(mix)[:, None]) + MEAN[t2] * np.asarray(mix)[:, None]; k = (np.clip((m[0] - zz) * 1.1 / m[0] + (noise(P, 9, 3, p.seed + 1) - .52) * 3.2, 0, 1) * m[1])[:, None]; fac = fac * wet[:, None] * (1 - k) + GREEN / mean * k
        ro = F.rough(mat)
        if plain: res.append((dict(pack(P, f, N, fac * mean * GAIN, ro=ro, uv=U)), "leaf", None, None))
        else: res.append((pack(P, f, N, np.clip(fac, 0, GAIN), mix, ro, U), "bark", LAYER[t1], LAYER[t2] if t2 else None))
    return res


# ---------------------------------------------------------------- the film's solid parts
def chunks(p):
    """Solid pieces of the full plant by material: list of (vertices, attribute, faces)."""
    out = {}
    for lods, fn in p.extra:
        if "hi" not in lods: continue
        g = Geo(); fn(g, "hi"); at = np.cumsum([0] + [len(v) for v in g.v]); V, A = np.concatenate(g.v).astype(float), np.concatenate(g.a).astype(float)
        for f, m, _ in g.f: i = int(np.searchsorted(at, f.min(), "right") - 1); j = int(np.searchsorted(at, f.max(), "right")); out.setdefault(m, []).append((V[at[i]:at[j]], A[at[i]:at[j]], f - at[i]))
    return out


class Moss:
    """The moss shells of the film: how far they lift the surface below them, and their hue."""
    def __init__(s, ch): L = ch.get("mossbed", []); s.t = cKDTree(np.concatenate([v for v, _, _ in L])) if L else None; s.x = np.concatenate([a[:, 0] for _, a, _ in L]) if L else None

    def lift(s, P, N, reach=.07):
        """Moved points, weight of the moss 0..1, colour factor of the moss."""
        if s.t is None: return P, np.zeros(len(P)), np.ones((len(P), 3))
        d, i = s.t.query(P, k=4, distance_upper_bound=reach); ok = np.isfinite(d); i = np.where(ok, i, 0); h = ((s.t.data[i] - P[:, None]) * N[:, None]).sum(-1); side = np.linalg.norm(s.t.data[i] - P[:, None] - h[..., None] * N[:, None], axis=-1); w = ok / (side + .004); h = (h * w).sum(1) / np.maximum(w.sum(1), 1e-9) * ok.any(1); hue = np.where(ok.any(1), (s.x[i] * w).sum(1) / np.maximum(w.sum(1), 1e-9), .4)
        return P + N * np.maximum(h, 0)[:, None], sst(.001, .012, h), F.ramp("mossbed", hue) / F.ramp("mossbed", .40)


def box_uv(P, Fc, N, scale):
    """Box projection: every face takes the axis it looks along; vertices between two projections are doubled. Returns the source index of the new vertices, faces, uv."""
    g = np.abs(np.cross(P[Fc[:, 1]] - P[Fc[:, 0]], P[Fc[:, 2]] - P[Fc[:, 0]])); ax = np.argmax(g * [1, 1, 1.15], 1); key = Fc * 3 + ax[:, None]; u, inv = np.unique(key, return_inverse=True); v, a = u // 3, u % 3; uv = np.where((a == 0)[:, None], P[v][:, [1, 2]], np.where((a == 1)[:, None], P[v][:, [0, 2]], P[v][:, [0, 1]])) * scale; return v, inv.reshape(-1, 3), uv * [1, -1]


def vnormals(P, Fc):
    g = np.cross(P[Fc[:, 1]] - P[Fc[:, 0]], P[Fc[:, 2]] - P[Fc[:, 0]]); N = np.zeros_like(P)
    for c in range(3): np.add.at(N, Fc[:, c], g)
    return nrm(N)


def rocky(V, Fc, N, moss, stain, fac, scale, ground=None, ro=.66):
    """Rock with moss: lifted by the moss shell, second layer = moss."""
    P, w, hue = moss.lift(V, N); w = np.maximum(w, stain); keep = np.ones(len(Fc), bool) if ground is None else (P[Fc][:, :, 2] > ground).any(1); Fc = Fc[keep]; v, f, uv = box_uv(P, Fc, N, scale); N2 = nrm(vnormals(P, Fc) + N * .5); fc = fac * (1 - w[:, None]) + hue * w[:, None]; return pack(P[v], f, N2[v], np.clip(fc[v], 0, GAIN), w[v], ro + .2 * w[v], uv), "rock", LAYER["rock"], LAYER["moss"]


def lathe(V, A, k, rows, step, moss, fac, top=.9, seed=0):
    """Part of a log: grid (n, k + 1) thinned out to the given rows and every step-th column, lifted by moss."""
    G, U = V.reshape(-1, k + 1, 3), A.reshape(-1, k + 1, 2); n = len(G); r = np.unique(np.round(np.linspace(0, n - 1, rows)).astype(int)); c = np.arange(0, k + 1, step); c = np.append(c, k) if c[-1] != k else c; full = grid_normals(G); g, N, u = G[r][:, c], full[r][:, c], U[r][:, c]; P, w, hue = moss.lift(g.reshape(-1, 3), N.reshape(-1, 3)); nz = N.reshape(-1, 3)[:, 2]
    w = np.maximum(w, .75 * np.clip((nz - .30) * 1.3 + (noise(P, 5, 3, seed) - .5) * 4, 0, 1) * top); f = grid_faces(len(r), len(c) - 1); g = np.cross(P[f[:, 1]] - P[f[:, 0]], P[f[:, 2]] - P[f[:, 0]]); f = f if (g * N.reshape(-1, 3)[f[:, 0]]).sum() > 0 else f[:, ::-1]; big = noise(P, 2.3, 3, seed); fc = (np.array(fac) * ((.78 + .40 * np.clip((big - .3) / .4, 0, 1)) / .98)[:, None]) * (1 - w[:, None]) + hue * w[:, None]
    return (pack(P, f, N.reshape(-1, 3), np.clip(fc, 0, GAIN), w, .57 + .2 * w, u.reshape(-1, 2) * [1, -1]), "bark", LAYER["spruce_bark"], LAYER["moss"]), c


def cap(V, A, k, cols, rings, moss):
    """End of a log: rings of the film's cap plus the centre."""
    m = (len(V) - 1) // k; G, U = V[:-1].reshape(m, k, 3), A[:-1].reshape(m, k, 2); r = np.unique(np.round(np.linspace(0, m - 1, rings)).astype(int)) if rings > 1 else np.array([0]); c = cols % k; P = np.concatenate([G[r][:, c].reshape(-1, 3), V[-1:]]); U = np.concatenate([U[r][:, c].reshape(-1, 2), A[-1:]]); n = len(c) - 1; f = [grid_faces(len(r), n)] if len(r) > 1 else []; b = (len(r) - 1) * (n + 1); f.append(np.stack([b + np.arange(n), b + np.arange(n) + 1, np.full(n, len(P) - 1)], 1)); f = np.concatenate(f); N = vnormals(P, f); ax = nrm(np.cross(P[1] - P[-1], P[n // 3] - P[-1])); out = P[-1] - V.mean(0)
    s = nrm(N.mean(0)); N = nrm(N + s * .8); P, w, hue = moss.lift(P, np.broadcast_to(s, P.shape)); return pack(P, f, N, np.clip(1 - w[:, None] + hue * w[:, None], 0, GAIN), w, .56 + .2 * w, .5 + U / TILE["wood"][0]), "wood", LAYER["wood"], LAYER["moss"]


def mean_colour(mat):
    """Mean colour of a young or thin bark that needs no texture."""
    return {"birch_young": MEAN["birch_bark"] * [.69, .60, .54], "log_bark": MEAN["spruce_bark"]}.get(mat, MEAN["spruce_bark"])


def solid_levels(p):
    """For every level the list of textured pieces ((vertex dict), material, layer, second layer)."""
    ch = chunks(p); k = p.kind; moss = Moss(ch); out = [[], [], [], [], []]; bark = np.array(F.MAT["log_bark"]["tint"]) * F.MAT["log_bark"]["wet"] / F.MAT["spruce_bark"]["wet"]
    if k == "stone":
        V, A, f = ch["stone"][0]; N = vnormals(V, f)
        for q, s in enumerate((2, 1, 1, 0, 0) if len(V) > 200 else (1, 1, 0, 0, 0)): n = 10 * 4 ** s + 2; out[q] = [rocky(V[:n], ico(s)[1], N[:n], moss, np.zeros(n), F.MAT["stone"]["gain"] * F.MAT["stone"]["wet"] / (F.MAT["rock"]["gain"] * F.MAT["rock"]["wet"]), F.MAT["stone"]["scale"], .25 * V[:, 2].max() if q == 4 else None)]
    elif k == "boulder":
        V, A, f = ch["rock"][0]; N = vnormals(V, f); h = V[:, 2].max(); big = h > .55
        for q, s in enumerate((4, 3, 2, 1) if big else (3, 2, 1, 1)): n = 10 * 4 ** s + 2; X = V[:n]; st = np.clip(A[:n, 0] * 1.5 + (noise(X, 7, 4, p.seed) - .58) * 3.2, 0, 1); f1 = 1 + .25 * (noise(X, 1.7, 3, p.seed + 3) - .5) * 2; out[q] = [rocky(X, ico(s)[1], N[:n], moss, st, f1[:, None], F.MAT["rock"]["scale"], -.12 * h)]
        out = out[:3]
    elif k in ("log", "stump", "root_plate"):
        n = {"log": 30, "stump": 56, "root_plate": 28}[k]; V, A, _ = ch["log_bark"][0]; R = np.linalg.norm(np.ptp(V.reshape(-1, n + 1, 3)[len(V) // (n + 1) // 2], axis=0)) / 2; L = np.linalg.norm(V.reshape(-1, n + 1, 3)[0].mean(0) - V.reshape(-1, n + 1, 3)[-1].mean(0)); caps = {}
        for v, a, f in ch.get("wood", []): caps.setdefault(round(float(v[:, 0].mean()), 3) if k == "log" else 0, []).append((v, a))
        for q, (rows, step, rings) in enumerate(((max(5, int(L / .16)) if k != "stump" else 9, 2, 4), (max(4, int(L / .45)) if k != "stump" else 5, 3 if n == 30 else 4, 2), (3, 5 if n == 30 else 8 if n == 56 else 4, 1), (2, 6 if n == 30 else 14 if n == 56 else 7, 1), (2, 8 if n == 30 else 19 if n == 56 else 10, 1))):
            part, c = lathe(V, A, n, rows, step, moss, bark, .9, p.seed); out[q].append(part)
            for L_ in caps.values(): v, a = max(L_, key=lambda x: len(x[0])); out[q].append(cap(v, a, n, c, rings, moss))
        if k == "root_plate":
            V, A, f = ch["soil"][0]; far = next(g for lods, fn in p.extra if lods == ("far",) for g in [Geo()] if fn(g, "far") or g.f[0][1] == "soil"); X = np.concatenate(far.v).astype(float); N0 = vnormals(X, far.f[0][0]); soil = np.array([[.041, .028, .019]]) / MEAN["rock"]
            for q, s in enumerate((4, 3, 2)): m = 10 * 4 ** s + 2; fc = soil * (.5 + noise(X[:m], 9, 3, 5))[:, None]; out[q].append(rocky(X[:m], ico(s)[1], N0[:m], moss, np.zeros(m), fc, .8, -.15, .75))
            for v, a, f in ch.get("stone", []):
                for q, s in ((0, 1), (1, 0)): m = 10 * 4 ** s + 2; out[q].append(rocky(v[:m], ico(s)[1], nrm(v[:m] - v.mean(0)), Moss({}), np.zeros(m), 1.26, 2.6))
            out = out[:3]
    elif k == "moss":
        V, A, f = ch["mossbed"][0]; g = np.unique(np.round(V[:, 0], 5)); step = np.min(np.diff(g)); i = np.round((V[:, :2] - V[:, :2].min(0)) / step).astype(int); m = i.max(0) + 1; Z = np.full(m + 4, np.nan); X = np.full(m + 4, .4); Z[i[:, 0] + 2, i[:, 1] + 2] = V[:, 2]; X[i[:, 0] + 2, i[:, 1] + 2] = A[:, 0]; X = np.where(np.isnan(Z), .4, X); low = np.isnan(Z); Z = np.where(low, -.02, Z); o = V[:, :2].min(0) - 2 * step
        for q, s in enumerate((2, 3, 5, 8, 14)):
            a, b = [np.linspace(0, n - 1, max(3, int(round((n - 1) / s)) + 1)) for n in Z.shape]; ia, ib = np.meshgrid(a, b, indexing="ij"); from_ = lambda G: _bil(G, ia, ib); zz = from_(Z) * (1 if q < 3 else 1.6); P = np.stack([o[0] + ia * step, o[1] + ib * step, zz], -1).reshape(-1, 3); na, nb = len(a), len(b); c = (np.arange(na - 1)[:, None] * nb + np.arange(nb - 1)[None]).ravel(); fc = np.concatenate([np.stack([c, c + nb, c + nb + 1], 1), np.stack([c, c + nb + 1, c + 1], 1)]); fc = fc[(P[fc][:, :, 2] > 0).any(1)]; u, inv = np.unique(fc, return_inverse=True); P = P[u]; fc = inv.reshape(-1, 3); hue = noise(P, 10, 2, p.seed + 5); x = .30 + .30 * hue + p.kw.get("hue", .42) - .42
            out[q] = [(pack(P, fc, vnormals(P, fc), np.clip(F.ramp("mossbed", x) / F.ramp("mossbed", .40), 0, GAIN), 0.0, .75, P[:, :2] / TILE["moss"][0] * [1, -1]), "rock", LAYER["moss"], None)]
    return out


def _bil(G, a, b): i, j = np.minimum(a.astype(int), G.shape[0] - 2), np.minimum(b.astype(int), G.shape[1] - 2); u, v = a - i, b - j; return (G[i, j] * (1 - u) + G[i + 1, j] * u) * (1 - v) + (G[i, j + 1] * (1 - u) + G[i + 1, j + 1] * u) * v
