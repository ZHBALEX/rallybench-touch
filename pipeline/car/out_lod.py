"""Step 4: the game meshes, LOD 0 and LOD 1, from the full mesh of the film with its atlas coordinates.

Reads charts.npz and atlas.npz, writes mesh.npz: V N uv (vertices, split at chart borders and sharp edges), obj (object of every vertex), I0 I1 (triangles of both levels), O0 O1 (object of every triangle), hero (triangles of level 0 that the cockpit camera can see).
    FILM_DIR=... BUILD_DIR=... python pipeline/car/out_lod.py -- k0=1 k1=1      (k0, k1 scale the allowed errors)
The reduction itself runs in node (out_lod.mjs). Without node on this machine: step=prepare, then node pipeline/car/out_lod.mjs lod_in.pack lod_out.pack anywhere, then step=finish."""
import collections, os, re, subprocess, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
from pack import read_pack, write_pack
import scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import splu

o_ = args(k0=1.0, k1=1.0, verbose=0, step="all")
# allowed error in millimetres: level 0, level 1. The shading does not suffer: the normals are fitted afterwards and the rest is in the normal map
ERR = [(r"BACK_", 1.6, 8), (r"BONNET$|MIRROR_|AUX_SHELL|AUX_RIM|VENT_LOUVRE|SEAL_DOOR|SEAL_WS|PIN_|WASHER_JET|AUX_STAY", .22, 2.0), (r"HEAD_REFL|AUX_REFL|HEAD_BULB|AUX_BULB|HEAD_PARK", .5, 3), (r"TYRE", .8, 3), (r"RIM_", .35, 2.2), (r"NUTS|HUB_CAP|WEIGHT|VALVE", .5, 5), (r"DISC|CALIPER|UPRIGHT", .9, 7), (r"STRUT|SPRING", 1.5, 8), (r"ARM_|ROD_|TIE_|SHAFT", 1.4, 10),
       (r"LINER|FLOOR|CHASSIS|SILL_BOX|TANK|GEARBOX|CROSS|DIFF|BAY|SUMP|EXHAUST_[PF]|SILENCER|RADIATOR|INTERCOOLER|DUCT_|GRILLE_RIB|NOSE_CARRIER", 2.0, 10), (r"EXHAUST_TIP", .5, 3), (r"GAP_|GUTTER|DRIP|SEAL_|BONNET_SEAL|TAIL_GASKET|NOSE|BUMPER_._SHELF|FRIT", .5, 4),
       (r"fast_|BADGE|txt|LOCK|HATCH_HINGE|DOOR_HINGE|TOW|SWITCH|MASTER|EXTING|AERIAL_BASE", .5, 8), (r"GLASS|DECAL|HEAD_LENS|AUX_LENS", .25, 1.5), (r"TAIL_|CORNER_", .5, 2.5), (r"BUMPER_[FR]_FACE|MONO|WING|SKIRT|FRONT_LIP|DUCKTAIL|SPOILER|ROOF", .40, 1.8)]


def prepare():
    z = np.load(path("charts.npz")); k = z["role"] == 0; uvt = np.load(path("atlas.npz"))["uv"][k]; T, CN, obj, chart = z["T"][k], z["CN"][k].astype(float), z["obj"][k], z["chart"][k]; V, names, nodes = z["V"], [str(n) for n in z["names"]], [str(n) for n in z["nodes"]]
    val, first = np.unique(chart.repeat(3).astype(np.int64) * len(V) + T.ravel(), return_inverse=True); n = len(val); C = CN.reshape(-1, 3)
    mean = np.stack([np.bincount(first, C[:, i], n) for i in range(3)], 1); mean /= np.linalg.norm(mean, axis=1, keepdims=True) + 1e-20; far = (mean[first] * C).sum(1) < .62; q = np.round(C * 1.2).astype(np.int64) @ [1, 4, 16] + 100; val, first = np.unique(first * 256 + np.where(far, q, 0), return_inverse=True); n = len(val)
    N = np.stack([np.bincount(first, C[:, i], n) for i in range(3)], 1); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-20; P = np.zeros((n, 3), np.float32); P[first] = V[T.ravel()]; Q = np.zeros((n, 2), np.float32); Q[first] = uvt.reshape(-1, 2); I = first.reshape(-1, 3).astype(np.uint32); vo, vid = np.zeros(n, np.int32), np.zeros(n, np.int32); vo[first] = obj.repeat(3); vid[first] = T.ravel(); log(n, "vertices", len(I), "triangles before")
    order = np.argsort(obj, kind="stable"); I, ob = I[order], obj[order]; g = []; ids, st = np.unique(ob, return_index=True); en = np.append(st[1:], len(ob))
    for i, a, b in zip(ids, st, en):
        e0, e1 = next(((x, y) for rx, x, y in ERR if re.match(rx, base_name(names[i]))), (.45, 3)); g.append(dict(name=names[i], id=int(i), first=int(a) * 3, count=int(b - a) * 3, e0=e0 * 1e-3 * o_["k0"], wn0=.9, wu0=700, e1=e1 * 1e-3 * o_["k1"], wn1=.6, wu1=500))
    write_pack(path("lod_in.pack"), dict(groups=g, names=names, nodes=nodes), dict(pos=P, nrm=N.astype(np.float32), uv=Q, obj=vo, vid=vid, idx=I))


def smooth_normals(S):
    """Normals of the full mesh without the bump of the materials, as a picture in the atlas."""
    z = np.load(path("charts.npz")); k = z["role"] == 0; p = np.load(path("atlas.npz"))["uv"][k] * S; C = z["CN"][k]; G = np.zeros((S, S, 3), np.float32)
    for t, x, y, b1, b2 in raster(p, S, S, grow=.5): q = C[t]; G[y, x] = q[:, 0] * (1 - b1 - b2)[:, None] + q[:, 1] * b1[:, None] + q[:, 2] * b2[:, None]
    l = np.linalg.norm(G, axis=2, keepdims=True); return G / np.maximum(l, 1e-9), l[..., 0] > .1


def picture(N, uv, I, S):
    """Interpolated vertex normals of a mesh as a picture in the atlas."""
    G = np.zeros((S, S, 3), np.float32)
    for t, x, y, b1, b2 in raster(uv[I] * S, S, S, grow=.5): i = I[t]; G[y, x] = N[i[:, 0]] * (1 - b1 - b2)[:, None] + N[i[:, 1]] * b1[:, None] + N[i[:, 2]] * b2[:, None]
    l = np.linalg.norm(G, axis=2, keepdims=True); return G / np.maximum(l, 1e-9), l[..., 0] > .1


def fit(N0, uv, I, vid, G, ok, robust):
    """Normals for a reduced mesh whose interpolation comes closest to the picture G (least squares). First every triangle alone, which gives an own normal to each of its corners; corners at the same place whose normals agree
    across a common edge then share one, the others form a sharp edge (a small rounding that went away with the reduction). Returns vertex numbers and normals of the new vertices and the triangles."""
    S = G.shape[0]; m = len(I); A, R, M = np.zeros((m, 3, 3)), np.zeros((m, 3, 3)), np.zeros((m, 3)); parts = []
    for t, x, y, b1, b2 in raster(uv[I] * S, S, S): q = ok[y, x]; t, c = t[q], G[y[q], x[q]]; parts.append((t, np.stack([1 - b1[q] - b2[q], b1[q], b2[q]], 1), c)); M += np.stack([np.bincount(t, c[:, j], m) for j in range(3)], 1)
    M /= np.linalg.norm(M, axis=1, keepdims=True) + 1e-12
    for t, w, c in parts:
        g = np.exp(-(np.arccos(np.clip((M[t] * c).sum(1), -1, 1)) / (.6 if robust else 3)) ** 2)               # robust: the strip of a rolled edge in a large flat triangle must not bend its shading
        for i in range(3):
            for j in range(3): A[:, i, j] += np.bincount(t, w[:, i] * w[:, j] * g, m); R[:, i, j] += np.bincount(t, w[:, i] * c[:, j] * g, m)
    del parts
    tr = np.trace(A, axis1=1, axis2=2); mu = .02 * tr + .05; own = np.linalg.solve(A + mu[:, None, None] * np.eye(3), R + mu[:, None, None] * N0[I]); own /= np.linalg.norm(own, axis=2, keepdims=True) + 1e-12
    P = vid[I]; e0, e1 = np.concatenate([P[:, 0], P[:, 1], P[:, 2]]).astype(np.int64), np.concatenate([P[:, 1], P[:, 2], P[:, 0]]).astype(np.int64); c0 = np.arange(m)[:, None] * 3 + np.arange(3); c0, c1 = c0.T.ravel(), np.roll(c0, -1, 1).T.ravel(); flip = e0 > e1; lo, hi = np.where(flip, e1, e0), np.where(flip, e0, e1); cl, ch = np.where(flip, c1, c0), np.where(flip, c0, c1); o = np.lexsort((hi, lo)); W = own.reshape(-1, 3); a, b = [], []
    for k in (1, 2): i, j = o[:-k], o[k:]; e = (lo[i] == lo[j]) & (hi[i] == hi[j]); i, j = i[e], j[e]; [(a.append(c[i][q]), b.append(c[j][q])) for c in (cl, ch) for q in [(W[c[i]] * W[c[j]]).sum(1) > .86]]
    a, b = np.concatenate(a), np.concatenate(b); g = connected_components(sp.coo_matrix((np.ones(len(a)), (a, b)), (3 * m, 3 * m)), False)[1]; K = g.max() + 1; J = g.reshape(-1, 3)
    B = sp.coo_matrix((A.ravel(), (J.repeat(3, 1).ravel(), np.tile(J, (1, 3)).ravel())), (K, K)).tocsc(); r = np.stack([np.bincount(g, R[..., j].ravel(), K) for j in range(3)], 1); w = (tr + .05).repeat(3); mean = np.stack([np.bincount(g, W[:, j] * w, K) for j in range(3)], 1); mean /= np.linalg.norm(mean, axis=1, keepdims=True) + 1e-12; lam = .03 * B.diagonal() + .05
    x = splu((B + sp.diags(lam)).tocsc()).solve(r + mean * lam[:, None]); l = np.linalg.norm(x, axis=1, keepdims=True); x = np.where((l > .3) & ((x * mean).sum(1, keepdims=True) > .5 * l), x / np.maximum(l, 1e-9), mean)
    key, new = np.unique(I.ravel().astype(np.int64) * K + g, return_inverse=True); q = np.zeros((m, 3)); d = np.zeros(m); H, hk = picture(x[key % K], uv[key // K], new.reshape(-1, 3), S); hk &= ok; e = np.degrees(np.arccos(np.clip((H[hk] * G[hk]).sum(-1), -1, 1))); log("normals fitted:", K, "normals,", len(key), "vertices from", len(np.unique(I)), "- angle to the full mesh: mean", round(float(e.mean()), 2), "95 %", round(float(np.percentile(e, 95)), 1), "99 %", round(float(np.percentile(e, 99)), 1), "deg")
    return key // K, x[key % K], new.reshape(-1, 3)


def whole(q, V, T, obj, low=3e-4):
    """Second sides in whole pieces: a triangle with two chosen neighbours joins them, loose bits below 3 cm2 are left out (they would hang in the air as dark crumbs)."""
    _, v = np.unique(np.round(V * 5000).astype(np.int64), axis=0, return_inverse=True); e = np.sort(v.ravel()[T][:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); t = np.repeat(np.arange(len(T)), 3); _, k = np.unique(np.column_stack([e, obj[t]]), axis=0, return_inverse=True); o = np.argsort(k.ravel(), kind="stable"); k, t = k.ravel()[o], t[o]; w = k[1:] == k[:-1]; a, b = t[1:][w], t[:-1][w]; q = q.copy()
    for _ in range(3): q |= np.bincount(a, q[b], len(T)) + np.bincount(b, q[a], len(T)) >= 2
    w = q[a] & q[b]; _, c = connected_components(sp.coo_matrix((np.ones(int(w.sum())), (a[w], b[w])), shape=(len(T), len(T))), directed=False); area = np.bincount(c, tri_area(V[T]) * q); return q & (area[c] > low)


def finish():
    h, s = read_pack(path("lod_in.pack")); m, a = read_pack(path("lod_out.pack")); names, nodes = h["names"], h["nodes"]; ids = np.array([g["id"] for g in h["groups"]]); n = len(s["pos"])
    L = [a["lod%d" % l].reshape(-1, 3) for l in (0, 1)]; O = [np.repeat(ids, a["count%d" % l] // 3) for l in (0, 1)]; G, ok = smooth_normals(4096); src, NN, I = [], [], []
    for l in L:                                                                       # each level has vertices of its own; level 1 follows the normals of level 0, for which the normal map is made
        v, nn, t = fit(s["nrm"].astype(float), s["uv"], l, s["vid"], G, ok, len(src) == 1); I.append((t + sum(len(q) for q in src)).astype(np.int32)); src.append(v); NN.append(nn)
        if len(src) == 1: G, ok = picture(nn, s["uv"][v], t, 4096)
    used = np.concatenate(src); uv = s["uv"][used]
    # which triangles of level 0 the cockpit camera can see: the flags of the full mesh, carried over through the atlas
    z = np.load(path("charts.npz")); k = z["hero"] > 0; S = 4096; H = np.zeros((S, S), bool); p = np.load(path("atlas.npz"))["uv"][k] * S
    for _, x, y, _, _ in raster(p, S, S, grow=.75): H[y, x] = True
    c = np.clip(p.mean(1), 0, S - 1).astype(int); H[c[:, 1], c[:, 0]] = True; hero = np.zeros(len(I[0]), bool)
    for t, x, y, _, _ in raster(uv[I[0]] * S, S, S): hero[t[H[y, x]]] = True
    c = np.clip(uv[I[0]].mean(1) * S, 0, S - 1).astype(int); hero |= H[c[:, 1], c[:, 0]]
    # sheets that are seen from behind (inner side of the bumpers, foot of the mirrors, grille, exhaust): the same triangles again, turned round. They use the texels of the front; painted panels show dark primer, that is one dark texel
    vw = np.load(path("views.npz")); f, b, t = vw["front"].copy(), vw["back"].copy(), z["turned"]; f[t], b[t] = b[t], f[t].copy(); src_, r = z["src"], (z["role"] == 0) & (z["src"] >= 0); k = np.zeros(len(r), bool); k[r] = (b[src_[r]] > 2) & (b[src_[r]] > .3 * f[src_[r]]); k &= ~np.array([base_name(q).startswith(("GLASS_", "DECAL_", "TYRE", "INTAKE", "DUCT_MESH", "MUDFLAP", "FRIT_L", "FRIT_R.") + LENS + CLEAR_LENS) for q in names])[z["obj"]]; H = np.zeros((S, S), bool); full = np.load(path("atlas.npz"))["uv"]; p = full[k] * S
    for _, x, y, _, _ in raster(p, S, S, grow=.75): H[y, x] = True
    HB = np.zeros((S, S), bool); k &= z["hero"] > 0; p = full[k] * S
    for _, x, y, _, _ in raster(p, S, S, grow=.75): HB[y, x] = True
    VV, NV, UU, OV = s["pos"][used], np.concatenate(NN).astype(np.float32), uv, s["obj"][used]; mats = [str(q) for q in z["mats"]]; pm = np.zeros(len(names), bool); pm[np.unique(z["obj"][np.isin(z["mi"], [i for i, q in enumerate(mats) if q in ("CAR_PAINT", "CAR_PLATE")])])] = True; dark = np.nonzero((z["role"] == 0) & (z["mi"] == mats.index("CAR_VOID")))[0]; dark = full[dark[np.argmax(tri_area(np.concatenate([full[dark], np.zeros((len(dark), 3, 1))], 2)))]].mean(0)
    for l in (0, 1):
        n_, c_ = np.zeros(len(I[l])), np.zeros(len(I[l]))
        for t, x, y, _, _ in raster(UU[I[l]] * S, S, S): n_ += np.bincount(t, minlength=len(n_)); c_ += np.bincount(t, H[y, x], len(n_))
        c = np.clip(UU[I[l]].mean(1) * S, 0, S - 1).astype(int); q = np.where(n_ > 0, c_ > .25 * n_, H[c[:, 1], c[:, 0]]); q = whole(q, VV, I[l], O[l]); u, iv = np.unique(I[l][q], return_inverse=True); i2 = iv.reshape(-1, 3)[:, ::-1] + len(VV); I[l] = np.vstack([I[l], i2]).astype(np.int32); O[l] = np.append(O[l], O[l][q]); log("second sides, level", l, int(q.sum()))
        if l == 0: hero = np.append(hero, hero[q] | HB[c[q, 1], c[q, 0]])
        VV = np.vstack([VV, VV[u] - NV[u] * .0004]); NV = np.vstack([NV, -NV[u]]); UU = np.vstack([UU, np.where(pm[OV[u]][:, None], dark, UU[u])]).astype(np.float32); OV = np.append(OV, OV[u])
    np.savez(path("mesh.npz"), V=VV, N=NV, uv=UU, obj=OV, I0=I[0], I1=I[1], O0=O[0], O1=O[1], hero=hero, names=np.array(names), nodes=np.array(nodes))
    for l in (0, 1):
        c = collections.Counter(); [c.update({nodes[i][:5]: int((O[l] == i).sum()) * (2 if nodes[i].startswith("wheel") else 1)}) for i in ids]; log("LOD", l, "drawn triangles", sum(c.values()), dict(c), "vertices", len(np.unique(I[l])))
        if o_["verbose"]: d = collections.Counter(); [d.update({re.sub(r"_(FL|FR|RL|RR|L|R)$", "", base_name(names[i])): int((O[l] == i).sum())}) for i in ids]; print(d.most_common(int(o_["verbose"])))
    log("hero triangles", int(hero.sum()))


if o_["step"] in ("all", "prepare"): prepare()
if o_["step"] == "all": subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "out_lod.mjs"), path("lod_in.pack"), path("lod_out.pack")], check=True)
if o_["step"] in ("all", "finish"): finish()
