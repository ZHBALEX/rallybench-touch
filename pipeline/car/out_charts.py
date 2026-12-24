"""Step 2: which triangles of the film car are needed, and how they are cut into charts and flattened. Plain Python with numpy and scipy.

Reads source.npz and views.npz, writes charts.npz: the needed triangles (V rest depth T CN mi obj uv_*), src (number of the triangle in source.npz, -1 = new),
turned (for every triangle of source.npz: its winding was reversed), twins (objects of a front wheel and the same ones of the rear wheel),
role (0 = part of the game mesh, 1 = only painted into the atlas over the part below), chart (per triangle) and U = flat coordinates in metres (per triangle corner).
    FILM_DIR=... BUILD_DIR=... python pipeline/car/out_charts.py"""
import os, re, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
from out_flat import *
from multiprocessing import Pool
from scipy.sparse.csgraph import connected_components as cc
from scipy.spatial import cKDTree

TAU = 2 * math.pi; HUBS = {"FL": (-.78, 1.23, .325), "FR": (.78, 1.23, .325), "RL": (-.78, -1.23, .325), "RR": (.78, -1.23, .325)}


def pieces(n, T): return cc(sp.coo_matrix((np.ones(len(T) * 2, np.float32), (np.r_[T[:, 0], T[:, 1]], np.r_[T[:, 1], T[:, 2]])), (n, n)), False)[1][T[:, 0]]


def fillet(pts, radii, n=6):
    """Closed polygon with rounded corners."""
    P = np.asarray(pts, float); out = []
    for i, r in enumerate(radii):
        a, b, c = P[i - 1], P[i], P[(i + 1) % len(P)]; u, v = (a - b) / np.linalg.norm(a - b), (c - b) / np.linalg.norm(c - b); h = math.acos(np.clip(u @ v, -1, 1)) / 2; t = r / math.tan(h); m = b + (u + v) / np.linalg.norm(u + v) * r / math.sin(h); p0, p1 = b + u * t - m, b + v * t - m
        for k in np.linspace(0, 1, n): q = p0 * (1 - k) + p1 * k; out.append(m + q / np.linalg.norm(q) * r)
    return np.array(out)


def flap(P):
    """Clean mesh of a mud flap (the film's n-gons overlap when cut into triangles): outline and bend are taken from the vertices P. Returns V, F, side (0 rear, 1 front, 2 edge)."""
    from scipy.spatial import Delaunay
    sx = np.sign(P[:, 0].mean()); x, zt = np.abs(P[:, 0]), P[:, 2].max(); q1 = P[:, 2] - zt; H = -q1.min(); x0, x1 = x.min(), x.max(); c = (x0 + x1) / 2; f = lambda x, q: np.stack([np.ones_like(x), q, q * q, (x - c) ** 2 * q, (x - c) * q], -1); sg = np.zeros(len(P))
    for _ in range(4): w = np.linalg.lstsq(f(x, q1), P[:, 1] - sg * .0021, rcond=None)[0]; sg = np.sign(P[:, 1] - f(x, q1) @ w)
    ol = fillet([(x0, 0), (x1, 0), (x1 - .004, -H), (x0 + .010, -H)], (.004, .004, .018, .018)); O = np.concatenate([a + (b - a) * np.linspace(0, 1, max(1, int(np.linalg.norm(b - a) / .02)), endpoint=False)[:, None] for a, b in zip(ol, np.roll(ol, -1, 0))]); n = len(O)
    t = np.roll(O, -1, 0) - np.roll(O, 1, 0); t /= np.linalg.norm(t, axis=1, keepdims=True); nr = np.stack([t[:, 1], -t[:, 0]], 1); nr *= np.sign(((O - O.mean(0)) * nr).sum()); I = O - nr * .0009; g = np.stack(np.meshgrid(np.linspace(x0, x1, 11)[1:-1], np.linspace(-H, 0, 11)[1:-1]), -1).reshape(-1, 2); Q = np.vstack([I, g]); D = Delaunay(Q).simplices; e = Q[D]; ar = (e[:, 1, 0] - e[:, 0, 0]) * (e[:, 2, 1] - e[:, 0, 1]) - (e[:, 1, 1] - e[:, 0, 1]) * (e[:, 2, 0] - e[:, 0, 0]); D = np.where(ar[:, None] > 0, D, D[:, ::-1]); D = D[np.abs(ar) > 1e-9]
    at = lambda q, d: np.stack([sx * q[:, 0], f(q[:, 0], q[:, 1]) @ w + d, zt + q[:, 1]], 1); V = np.vstack([at(Q, .0021), at(Q, -.0021), at(O, .0012), at(O, -.0012)]); m = len(Q); i = np.arange(n); j = (i + 1) % n; strip = lambda a, b: np.concatenate([np.stack([a + i, b + i, b + j], 1), np.stack([a + i, b + j, a + j], 1)])
    F = [D + m, D, strip(0, 2 * m), strip(2 * m, 2 * m + n), strip(2 * m + n, m)]; fix = [(-1, 1)[0], 1, 0, 0, 0]; out = []
    for a, s in zip(F, fix): N = normals(V[a]); cc_ = V[a].mean(1) - [sx * c, V[:, 1].mean(), zt - H / 2]; k = N[:, 1] * s < 0 if s else (N[:, 0] * cc_[:, 0] + N[:, 2] * cc_[:, 2]) < 0; out.append(np.where(k[:, None], a[:, ::-1], a))
    return V, np.vstack(out), np.repeat([0, 1, 2, 2, 2], [len(a) for a in out])


def normals(P): N = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-20)


def main():
    z = np.load(path("source.npz")); V, T, CN, mi, obj, seen, rest, depth = (z[k] for k in ("V", "T", "CN", "mi", "obj", "seen", "rest", "depth")); views = np.load(path("views.npz")); hero, vf, vb = (views[k].copy() for k in ("hero", "front", "back")); names = [str(n) for n in z["names"]]; mats = [str(n) for n in z["mats"]]; UV = {k: z["uv_" + k] for k in ("ATLAS", "METRIC", "UVMap")}
    V = V.astype(np.float64); bn = np.array([base_name(n) for n in names]); node = np.array([str(n) for n in z["nodes"]]); is_ = lambda rx: np.array([bool(re.match(rx, n)) for n in bn]); src = np.arange(len(T))
    DROP = is_("|".join(LAMP_INSIDE) + "|EXHAUST_SOOT|GUTTER_END|BADGE_RIM"); LAMP = is_("|".join(BOWL)); CLEAR = is_("|".join(CLEAR_LENS)); OVER = is_("txt_VARG|txt_V$|CALTEXT|INTAKE_MESH|DUCT_MESH|DEMISTER"); GLS = is_("GLASS_"); DEC = is_("DECAL_")

    # ---- 1. orientation: the film renders both sides, the game only the front
    P = V[T]; A = tri_area(P); ci = np.unique(pieces(len(V), T), return_inverse=True)[1]; C = ci.max() + 1; af, ab = np.bincount(ci, A * np.minimum(seen[:, 0], .3), C), np.bincount(ci, A * np.minimum(seen[:, 1], .3), C); turn = ((ab > af * 1.6) & ~(GLS | DEC)[obj[np.unique(ci, return_index=True)[1]]])[ci]; ny = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])[:, 1]; k = is_("HEAD_REFLECTOR|AUX_REFLECTOR")[obj]; turn[k] = (np.bincount(ci, ny, C) < 0)[ci][k]        # the bowls of the lamps show their hollow side
    for a in (T, CN, *UV.values()): a[turn] = a[turn][:, ::-1]
    turn0 = turn.copy(); CN[turn] *= -1; seen[turn] = seen[turn][:, ::-1]; vf[turn], vb[turn] = vb[turn], vf[turn].copy(); log("turned around:", int(turn.sum()), "triangles")
    P = V[T]; N = normals(P)

    # ---- 2. what is needed. Rear wheels = front wheels, so their visibility is merged
    k = (LAMP | CLEAR)[obj]; seen[k, 0], seen[k, 1] = np.where(vf[k] > 0, .3, 0), 0; need = (seen[:, 0] > .006) | (hero > 0); ta, tb, _, _ = tri_pairs(T)
    twins = []; first = np.searchsorted(obj, np.arange(len(names) + 1)); cen = np.array([P[a:b].reshape(-1, 3).mean(0) for a, b in zip(first[:-1], first[1:])])
    for s in "lr":
        f, r = np.nonzero(node == "wheel_f" + s)[0], np.nonzero(node == "wheel_r" + s)[0]
        for j in r:
            q = cen[j] - HUBS["R" + s.upper()] + HUBS["F" + s.upper()]; i = min(f, key=lambda i: np.linalg.norm(cen[i] - q) + (1 if bn[i][:4] != bn[j][:4] else 0) + abs(first[i + 1] - first[i] - first[j + 1] + first[j])); need[first[i]:first[i + 1]] |= need[first[j]:first[j + 1]]; need[first[j]:first[j + 1]] = False; twins.append((i, j))
    for _ in range(3): k = np.bincount(ta, need[tb], len(T)) + np.bincount(tb, need[ta], len(T)); need |= k >= 2            # close small holes
    side = np.sign(P[:, :, 0].mean(1)); need = np.where(is_("GLASS_DOOR|GLASS_QUARTER")[obj], N[:, 0] * side > .3, np.where(is_("GLASS_REAR")[obj], N[:, 2] - N[:, 1] > .5, np.where(CLEAR[obj], N[:, 1] > .2, need))); need[OVER[obj] | DEC[obj]] = True; need[DROP[obj] | is_("SCOOP_VOID")[obj]] = False; need[np.char.startswith(node, "wheel_r")[obj]] = False
    e = need[ta] & need[tb]; g = cc(sp.coo_matrix((np.ones(e.sum()), (ta[e], tb[e])), (len(T), len(T))), False)[1]; ga = np.bincount(g, A * need, len(T)); gs = np.bincount(g, A * need * seen[:, 0], len(T)) / (ga + 1e-20); gh = np.bincount(g, hero * need, len(T)); whole = np.bincount(ci, A, C)[ci]                    # slivers that only show through some gap
    drop = need & (ga[g] < 1.0e-4) & (ga[g] < .2 * whole) & (gh[g] == 0) & ((gs[g] < .10) | (ga[g] < 6e-6)) & ~(OVER | DEC)[obj]; need[drop] = False; log("leftovers dropped:", int(drop.sum()), "triangles,", round(float(A[drop].sum() * 1e4), 1), "cm2")
    role = OVER[obj].astype(np.int8)                                              # letters and wires are painted onto the part below

    # ---- 3. sheets that are seen from behind get a second side: dark primer behind painted panels, the same metal elsewhere
    back = (vb > 2) & (seen[:, 1] > .003) & ~(OVER | DEC | GLS | CLEAR | LAMP | is_("TAIL_|CORNER_|TYRE|REAR_FOG|PLATE_LAMP|INTAKE_MESH|DUCT_MESH|MUDFLAP|FRIT"))[obj] & ~np.char.startswith(node, "wheel_r")[obj]
    for _ in range(4): k = np.bincount(ta, back[tb], len(T)) + np.bincount(tb, back[ta], len(T)); back |= k >= 2
    e = back[ta] & back[tb]; g = cc(sp.coo_matrix((np.ones(e.sum()), (ta[e], tb[e])), (len(T), len(T))), False)[1]; back &= (np.bincount(g, A * back, len(T)) > 1.5e-4)[g]; names, node, obj0 = list(names), list(node), obj; q = np.nonzero(back)[0]; no = {i: len(names) + j for j, i in enumerate(np.unique(obj[q]))}; paint = np.isin(mi[q], [i for i, m in enumerate(mats) if m in ("CAR_PAINT", "CAR_PLATE")])
    for i in no: names.append("BACK_" + names[i]); node.append(node[i])
    u, iv = np.unique(T[q], return_inverse=True); iv = iv.reshape(-1, 3); vn = np.zeros((len(u), 3)); [np.add.at(vn, iv[:, c], N[q] * A[q, None]) for c in range(3)]; vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-20; T = np.vstack([T, iv[:, ::-1] + len(V)]); V = np.vstack([V, V[u] - vn * .0003]); rest = np.vstack([rest, rest[u]]); depth = np.append(depth, depth[u]); CN = np.concatenate([CN, -CN[q][:, ::-1]])           # .3 mm behind the first one
    mi = np.append(mi, np.where(paint, mats.index("CAR_VOID"), mi[q])); obj = np.append(obj, [no[i] for i in obj[q]]).astype(obj.dtype); need = np.append(need, np.ones(len(q), bool)); role = np.append(role, np.zeros(len(q), np.int8)); hero = np.append(hero, np.zeros(len(q), hero.dtype)); src = np.append(src, np.full(len(q), -1)); seen = np.vstack([seen, np.stack([seen[q, 1], np.zeros(len(q))], 1)]); UV = {k: np.concatenate([u, u[q][:, ::-1]]) for k, u in UV.items()}; obj0 = obj; P = V[T]
    log("second sides:", len(q), "triangles", round(float(A[q].sum() * 1e4)), "cm2", sorted(((names[i][5:], int((obj[-len(q):] == i).sum())) for i in no.values()), key=lambda a: -a[1])[:30])

    # ---- sheets that stand for the wire meshes
    for i in np.nonzero(is_("INTAKE_MESH|DUCT_MESH"))[0]:
        q = P[obj0 == i].reshape(-1, 3); lo, hi = q.min(0), q.max(0); f = lambda x, h: np.stack([np.ones_like(x), x, h, x * x, h * h, x * h, x ** 4], -1); w = np.linalg.lstsq(f(q[:, 0], q[:, 2]), q[:, 1], rcond=None)[0]
        nx, nz = max(4, int((hi[0] - lo[0]) / .04)), 5; X, Z = np.meshgrid(np.linspace(lo[0], hi[0], nx + 1), np.linspace(lo[2], hi[2], nz + 1), indexing="ij"); S = np.stack([X, f(X, Z) @ w - .0009, Z], -1).reshape(-1, 3); a = (np.arange(nx)[:, None] * (nz + 1) + np.arange(nz)[None]).ravel()
        F = np.concatenate([np.stack([a, a + 1, a + nz + 2], 1), np.stack([a, a + nz + 2, a + nz + 1], 1)]); F = F if normals(S[F])[0, 1] > 0 else F[:, ::-1]; n = len(F); T = np.vstack([T, F + len(V)]); V = np.vstack([V, S]); rest = np.vstack([rest, S]); depth = np.append(depth, np.zeros(len(S))); CN = np.concatenate([CN, np.repeat(normals(S[F])[:, None], 3, 1)])
        mi = np.append(mi, np.full(n, mats.index("CAR_VOID"))); obj = np.append(obj, np.full(n, len(names))); names.append("SHEET_" + names[i]); node.append("body"); need = np.append(need, np.ones(n, bool)); role = np.append(role, np.zeros(n, np.int8)); hero = np.append(hero, np.zeros(n, hero.dtype)); src = np.append(src, np.full(n, -1)); seen = np.vstack([seen, np.full((n, 2), .05)]); UV = {k: np.concatenate([u, np.zeros((n, 3, 2), u.dtype)]) for k, u in UV.items()}
    side_f = np.full(len(T), -1, np.int8); flaps = []
    for i in np.nonzero(is_("MUDFLAP_"))[0]:
        S, F, sd = flap(P[obj0 == i].reshape(-1, 3)); n = len(F); need[obj == i] = False; T = np.vstack([T, F + len(V)]); V = np.vstack([V, S]); rest = np.vstack([rest, S]); depth = np.append(depth, np.zeros(len(S))); nn = np.zeros((len(S), 3)); a = np.cross(S[F[:, 1]] - S[F[:, 0]], S[F[:, 2]] - S[F[:, 0]]); [np.add.at(nn, F[:, c], a) for c in range(3)]; nn /= np.linalg.norm(nn, axis=1, keepdims=True); CN = np.concatenate([CN, nn[F]]); mi = np.append(mi, np.full(n, mats.index("CAR_FLAP"))); obj = np.append(obj, np.full(n, i))
        need = np.append(need, np.ones(n, bool)); role = np.append(role, np.zeros(n, np.int8)); hero = np.append(hero, np.zeros(n, hero.dtype)); src = np.append(src, np.full(n, -1)); seen = np.vstack([seen, np.full((n, 2), .3)]); UV = {k: np.concatenate([u, np.zeros((n, 3, 2), u.dtype)]) for k, u in UV.items()}; side_f = np.append(side_f, sd)
    bn = np.array([base_name(n) for n in names]); k = need; side_f = side_f[k]; T, CN, mi, obj, role, hero, seen, src = (a[k] for a in (T, CN, mi, obj, role, hero, seen, src)); UV = {q: u[k] for q, u in UV.items()}; u, iv = np.unique(T, return_inverse=True); T = iv.reshape(-1, 3); V, rest, depth = V[u], rest[u], depth[u]; P = V[T]; A = tri_area(P); N = normals(P); M = len(T)
    log("needed:", M, "triangles, area", round(float(A.sum()), 2))

    # ---- 4. tyres: a strip for the tread, a ring for each wall; ribs and letters are painted
    U = np.zeros((M, 3, 2)); chart = np.full(M, -1, np.int64); nc = 0; pc = pieces(len(V), T)
    prof = np.array([(0.1935, 0.0800), (0.1960, 0.0838), (0.2000, 0.0868), (0.2035, 0.0905), (0.2060, 0.0952), (0.2085, 0.0966), (0.2150, 0.0962), (0.2250, 0.0992), (0.2400, 0.1018), (0.2560, 0.1024), (0.2700, 0.1016), (0.2850, 0.0990), (0.2960, 0.0948)]); arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))]
    for c in ("FL", "FR"):
        k = obj == names.index("TYRE_" + c); q = P[k] - np.array(HUBS[c]); r = np.hypot(q[..., 1], q[..., 2]); a = np.arctan2(q[..., 1], q[..., 2]); a += np.round((a[:, :1] - a) / TAU) * TAU; rm = r.mean(1); xm = q[..., 0].mean(1); s = np.where(xm > 0, 1, -1); wall = ((rm < .2955) | (np.abs(N[k][:, 0]) > .72)) & (np.abs(xm) > .06)
        rho = np.where(r < .296, .1935 + np.interp(r, prof[:, 0], arc), .1935 + arc[-1] + r - .296); uw = np.stack([rho * np.sin(a) * s[:, None], rho * np.cos(a)], -1); ut = np.stack([a * .325, -q[..., 0]], -1); U[k] = np.where(wall[:, None, None], uw, ut); chart[k] = nc + np.where(wall, np.where(s > 0, 0, 1), 2); nc += 3
        cu, cv = np.unique(pc[k], return_inverse=True); size = np.bincount(cv, A[k]); rx = np.zeros(len(cu)); np.maximum.at(rx, cv, r.max(1)); role[k] = (size[cv] < .02) & (rx[cv] < .2965)

    # mud flaps: two flat sides, the edge belongs to the rear one
    for i in np.unique(obj[side_f >= 0]): k = (obj == i) & (side_f >= 0); s = side_f[k]; q = P[k]; e = np.where(s == 2, 1, 0)[:, None]; w = q[..., [0, 2]] + CN[k][..., [0, 2]] * e[..., None] * np.abs(q[..., 1] - q[..., 1].max(1, keepdims=True) - .0)[..., None]; U[k] = w * np.where(s == 1, -1, 1)[:, None, None] * [1, 1]; U[k, :, 1] = q[..., 2]; chart[k] = nc + (s == 1); nc += 2

    # ---- 5. all other parts: flatten, judge, cut in two where the surface turns, again
    ta, tb, _, _ = tri_pairs(T); free = (chart < 0) & (role == 0); q = P - np.roll(P, 1, 1); fat = 2 * A / ((q ** 2).sum(2).max(1) + 1e-20) > .04                                            # slivers of bent n-gons may point anywhere
    e = free[ta] & free[tb] & (obj[ta] == obj[tb]) & (((N[ta] * N[tb]).sum(1) > -.5) | ~fat[ta] | ~fat[tb]); g = cc(sp.coo_matrix((np.ones(e.sum()), (ta[e], tb[e])), (M, M)), False)[1]; ids = np.nonzero(free)[0]; ids = ids[np.argsort(g[ids], kind="stable")]; todo = np.split(ids, np.nonzero(np.diff(g[ids]))[0] + 1)

    def job(q): u, iv = np.unique(T[q], return_inverse=True); return V[u], iv.reshape(-1, 3)
    with Pool(min(12, os.cpu_count() // 2)) as pool:
        for rnd in range(14):
            todo.sort(key=lambda q: -len(q)); jobs = [job(q) for q in todo]; res = pool.map(flatten, jobs, chunksize=1 if len(jobs) < 400 else 4); bad = []; rep = []
            for q, (Pq, Tq), (u, (st, me, fl, db, px)) in zip(todo, jobs, res):
                a = A[q].sum(); big = np.clip(a / 4e-4, .02, 1); ok = (st < .06 + .22 * (1 - big)) & (me < 1.15 + .25 * (1 - big)) & (fl < .004 + .03 * (1 - big)) & ((db < .004 + .03 * (1 - big)) | (px < 40)) or a < 1e-7 or len(q) < 3 or rnd == 13
                if ok:
                    a2 = np.abs(tri_area(np.concatenate([u[Tq], np.zeros(Tq.shape + (1,))], -1))).sum(); U[q] = u[Tq] * math.sqrt(a / max(a2, 1e-20)); chart[q] = nc; nc += 1
                else: bad.append(q); rep.append((a, names[obj[q[0]]], round(st, 2), round(me, 2), round(fl, 3), round(db, 3)))
            log(f"round {rnd}: {len(todo)} pieces, {len(bad)} cut again", [r[1:] for r in sorted(rep, reverse=True)[:6]])
            if not bad: break
            bad.sort(key=lambda q: -len(q)); todo = []
            for q, l in zip(bad, pool.map(split, [job(q) for q in bad], chunksize=1)): o = np.argsort(l, kind="stable"); todo += np.split(q[o], np.nonzero(np.diff(l[o]))[0] + 1)

    # ---- 6. painted parts take the flat coordinates of the part below
    for i in np.unique(obj[(role == 1) & (chart < 0)]):
        n = bn[i]; k = np.nonzero((obj == i) & (role == 1))[0]; ok = lambda m: m == "SHEET_" + names[i] or (n.startswith("txt_VARG") and m.startswith("MUDFLAP")) or (n == "txt_V" and m.startswith("HUB_CAP")) or (n.startswith("CALTEXT") and m == n.replace("CALTEXT", "CALIPER")) or (n.startswith("DEMISTER") and m == "GLASS_REAR")
        b = np.nonzero(np.isin(obj, [j for j, m in enumerate(names) if ok(m)]) & (role == 0) & (chart >= 0))[0]
        if not len(b): log("no base for", names[i]); continue
        S = np.concatenate([P[b].mean(1)] + [P[b, c] * .9 + P[b].mean(1) * .1 for c in range(3)]); bt = b[cKDTree(S).query(P[k].mean(1))[1] % len(b)]                # nearest triangle of the base
        a, e1, e2 = P[bt, 0], P[bt, 1] - P[bt, 0], P[bt, 2] - P[bt, 0]; g11, g12, g22 = (e1 * e1).sum(1), (e1 * e2).sum(1), (e2 * e2).sum(1); dt = g11 * g22 - g12 ** 2 + 1e-30
        for c in range(3): q = P[k, c] - a; p1, p2 = (q * e1).sum(1), (q * e2).sum(1); b1, b2 = (g22 * p1 - g12 * p2) / dt, (g11 * p2 - g12 * p1) / dt; U[k, c] = U[bt, 0] + b1[:, None] * (U[bt, 1] - U[bt, 0]) + b2[:, None] * (U[bt, 2] - U[bt, 0])
        d = np.linalg.norm(P[k].mean(1) - P[bt].mean(1), axis=1); chart[k] = np.where(((N[k] * N[bt]).sum(1) > .12) & (d < .03), chart[bt], -1)
    keep = chart >= 0; log("charts", len(np.unique(chart[keep])), "triangles without chart", int((~keep).sum()), "painted", int((role[keep] == 1).sum()))
    np.savez(path("charts.npz"), V=V.astype(np.float32), rest=rest.astype(np.float32), depth=depth.astype(np.float32), T=T[keep].astype(np.int32), CN=CN[keep].astype(np.float32), mi=mi[keep], obj=obj[keep], role=role[keep], hero=hero[keep], seen=seen[keep], src=src[keep], chart=np.unique(chart[keep], return_inverse=True)[1], U=U[keep].astype(np.float32), names=np.array(names), nodes=np.array(node), mats=np.array(mats), turned=turn0, twins=np.array(twins), **{"uv_" + q: u[keep] for q, u in UV.items()}); log("saved")


if __name__ == "__main__": main()
