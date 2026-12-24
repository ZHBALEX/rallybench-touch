"""The bodywork for the damaged car: hurt.raw.pack (squeeze it with pipeline/lib/squeeze.mjs). Plain Python with numpy.

    python pipeline/car/hurt.py <folder with the unpacked packs: exterior/ cabin/ driver/ wheel/ glass/, in each ib.u32 pos.f32 meta.json, for exterior vb.u8 too> <ext_names.npz> <shells.npz> <out.raw.pack>

The whole car keeps exterior.pack as it is. The damaged one uses the same vertices and
- more of them: long edges are halved until the metal can bend (`mid`: pairs of vertices, the new one lies in the middle of both; the game makes them while loading). The rule looks only at the ends of an edge, so both sides of a seam are cut alike and no cracks open.
- triangles in a new order: inside of every draw sorted by the parts that can fall off (`draws[].parts` = part, first index, count; part + 64: the dark strips in the gaps round a part, only to be seen as long as it sits tight, and the wiper of the rear window, that falls with it).
- `extra`: new vertices for what the whole car never shows, behind those of exterior.pack and before the middles.
- `part`: number of the part per vertex, see PARTS in src/damage/types.ts; 32 = only on the whole car, on the damaged one something better stands in its place (set `under`).
- `room`: how far a vertex may be pushed (steps of 2 mm) before it would touch a tyre or the driver, seen from outside; `cabin`: the same for the vertices of cabin.pack. `room_in`, `cabin_in`: from the seat, where the windscreen stands still and the roof must not come down into the view of the road.
- `cabin_mid`, `cabin_ib`, `cabin_cut`: the walls of the cabin close behind the bodywork are cut finer in the same way, else they would come through the dents: pairs of vertices, new triangles (`cabin` in the meta: draw, first, count) and the numbers of those that they replace.
ext_names.npz tells for every triangle of the node `body` which object of the film's car it comes from."""
import json, os, re, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import pack as PK

geo, names, shells, out = sys.argv[1:5]; src = geo + "/exterior"
PARTS = "body bumperF bonnet pod mirrorL mirrorR bumperR spoiler scoop skirtL skirtR flapFL flapFR flapRL flapRR headL headR cornerL cornerR aux0 aux1 aux2 aux3 tailL tailR fog doorL doorR quarterL quarterR rear windscreen whole".split(); ID = {n: i for i, n in enumerate(PARTS)}
meta = json.load(open(src + "/meta.json")); meta = meta.get("meta", meta); body = meta["nodes"][0]; assert body["name"] == "body"
IB = np.fromfile(src + "/ib.u32", "<u4").reshape(-1, 3).astype(np.int64); VB = np.fromfile(src + "/vb.u8", "u1").reshape(-1, 20); Q = VB[:, :6].copy().view("<u2").astype(np.float64); lo, size = np.array(body["lo"]), np.array(body["size"]); P = lo + Q / 65535 * size
z = np.load(names); who = {int(t): str(n) for t, n in zip(z["tri"], z["name"])}


def part(name, draw, c):
    """Part of a triangle: name of its object, name of its draw, its middle."""
    n = re.sub(r"\.\d+$", "", name); s = "L" if c[0] < 0 else "R"; draw = draw.replace("_far", "")
    if draw.startswith("glass_"): return "rear" if "rear" in draw else ("door" if "door" in draw else "quarter") + draw[-1].upper()
    if draw == "stickers": return ("door" if n.startswith("DECAL_RADIO") else "quarter") + s
    if n.startswith("FRIT_REAR") or n.startswith("RWIPER"): return "rear"
    if n.startswith("FRIT_"): return ("door" if c[1] > -.43 else "quarter") + s
    if n.startswith("HEAD_LENS"): return "head" + s
    if n.startswith("CORNER_LENS"): return "corner" + s
    if n.startswith("AUX_LENS"): return "aux%d" % int(np.clip((c[0] + .39) / .195, 0, 3))
    if n.startswith("TAIL_") and "GASKET" not in n: return "tail" + s
    if n.startswith("REAR_FOG_LENS"): return "fog"
    if n.startswith("AUX_") or (n == "fast_hex" and c[1] > 1.5 and c[2] > .5): return "pod"
    if n in ("BONNET", "PIN_PLATE", "PIN_POST", "PIN_CLIP", "PIN_WIRE", "VENT_LOUVRE", "VENT_TRAY", "WASHER_JET", "BADGE_CLAW", "BADGE_RING", "GAP_BONNET", "fast_rivet"): return "bonnet"
    if n in ("BUMPER_F_FACE", "BUMPER_F_SHELF", "FRONT_LIP", "DUCT_FUNNEL", "DUCT_VOID", "SHEET_INTAKE_MESH", "SHEET_DUCT_MESH"): return "bumperF"
    if n in ("BUMPER_R_FACE", "BUMPER_R_SHELF", "REAR_FOG", "GAP_BUMPER_R"): return "bumperR"
    if n.startswith("MIRROR_SHELL") or n.startswith("MIRROR_GLASS"): return "mirror" + s
    if n.startswith("SPOILER_") or n == "fast_cap" or (n == "fast_button" and c[1] < -1.2 and c[2] > 1.4 and abs(c[0]) < .37): return "spoiler"
    if n in ("ROOF_SCOOP", "SCOOP_MESH") or (n == "fast_button" and -.6 < c[1] < .1 and c[2] > 1.4): return "scoop"
    if n.startswith("SKIRT_"): return "skirt" + s
    if n in ("BAY_BLOCK", "RADIATOR", "INTERCOOLER", "INTERCOOLER_TANK", "DUCT_HOSE"): return "whole"
    return "body"


def longest(mid, far):
    """How long an edge may stay, by the place of its middle: fine where the car hits things, coarse on the roof and below."""
    x, y, zz = np.abs(mid[:, 0]), mid[:, 1], mid[:, 2]; L = np.full(len(mid), .06); L[(zz > 1.38) & (x < .55)] = .11; L[(zz < .235)] = .2; L[(x < .42) & (np.abs(y) < 1.5) & (zz < .55)] = .25; return np.where(far, np.maximum(L * 2.3, .14), L)


# ---------------------------------------------------------------- triangles and their parts
draws, T, W, F, N = [], [], [], [], []
for x in body["draws"]:
    a, n = x["first"] // 3, x["count"] // 3; t = IB[a:a + n]; c = P[t].mean(1); w = np.array([ID[part(who[a + k], x["name"], c[k])] for k in range(n)]); T.append(t); W.append(w); F.append(np.full(n, x["lod"] == 1)); N += [who[a + k] for k in range(n)]; draws.append(np.full(n, len(draws)))
T, W, F, G, N = np.concatenate(T), np.concatenate(W), np.concatenate(F), np.concatenate(draws), np.array(N); strip = np.char.startswith(N, "GAP_"); S = (W > 0) & strip | np.char.startswith(N, "RWIPER"); base = len(P); mids = []
def fill(mask, title, corner, bend):
    """What can never be seen on the whole car is not in its set, so the edge of a part looks like a saw once it has come off. Closes the gaps between the teeth: gives the new triangles and for each one of its neighbours. Keeps to the same patch of the pictures. corner: degrees up to which the gap at a vertex is closed, bend: least cosine between a new triangle and its neighbours."""
    K = np.nonzero(mask & ~F)[0]; weld = np.unique(np.round(P[T[K]].reshape(-1, 3) / 2e-4), axis=0, return_inverse=True)[1].reshape(-1, 3); there = {}; new, by = [], []
    for k, w in zip(K, weld):
        for j in range(3): there[(w[j], w[(j + 1) % 3])] = (T[k, j], T[k, (j + 1) % 3], k)
    edge = {e: v for e, v in there.items() if (e[1], e[0]) not in there}; out_, in_ = {}, {}
    for a, b in edge: out_.setdefault(a, []).append(b); in_.setdefault(b, []).append(a)
    unit = lambda v: v / max(np.linalg.norm(v), 1e-12); flat = lambda t: np.cross(P[t[1]] - P[t[0]], P[t[2]] - P[t[0]]); skew = lambda t: (lambda a, b: a[0] * b[1] - a[1] * b[0])(UV[t[1]] - UV[t[0]], UV[t[2]] - UV[t[0]]); again = True
    while again:
        again = False
        for v in list(out_):
            if len(out_.get(v, ())) != 1 or len(in_.get(v, ())) != 1: continue
            u, x = in_[v][0], out_[v][0]
            if u == x or (u, x) in there: continue
            a, b = edge[(u, v)], edge[(v, x)]
            if a[1] != b[0] and np.abs(UV[a[1]] - UV[b[0]]).max() > 1e-4: continue
            t = (b[0], a[0], b[1]); n = flat(t); e0, e1 = P[t[1]] - P[t[0]], P[t[2]] - P[t[0]]; m0, m1 = flat(T[a[2]] if a[2] >= 0 else new[-a[2] - 1]), flat(T[b[2]] if b[2] >= 0 else new[-b[2] - 1])
            if np.dot(unit(e0), unit(e1)) < np.cos(np.radians(corner)) or np.linalg.norm(n) / 2 > .006 or np.linalg.norm(e0 - e1) > .13 or min(np.dot(unit(n), unit(m0)), np.dot(unit(n), unit(m1))) < bend: continue
            own = T[a[2]] if a[2] >= 0 else new[-a[2] - 1]; r = skew(t) / max(np.linalg.norm(n), 1e-9) / (skew(own) / max(np.linalg.norm(m0), 1e-9) or 1e-9)
            c = [paint(UV[list(t)].T @ q) for q in ((1 / 3,) * 3, (.6, .2, .2), (.2, .6, .2), (.2, .2, .6), (.9, .05, .05), (.05, .9, .05), (.05, .05, .9))]
            if not .5 < r < 2 or np.abs(np.mean(c[:4], 0) - np.mean(c[4:], 0)).max() > 45: continue
            new.append(t); by.append(a[2] if a[2] >= 0 else by[-a[2] - 1]); there[(u, x)] = (a[0], b[1], -len(new)); there[(v, u)] = there[(x, v)] = (0, 0, 0); del edge[(u, v)], edge[(v, x)], out_[v], in_[v]; out_[u] = [q for q in out_[u] if q != v]; in_[x] = [q for q in in_[x] if q != v]
            edge[(u, x)] = there[(u, x)]; out_[u].append(x); in_[x].append(u); again = True
    if new: print("teeth closed:", title, len(new), "triangles, square cm", round(sum(np.linalg.norm(flat(t)) for t in new) * 5000, 1))
    return new, by


UV = VB[:, 16:20].copy().view("<u2") / 65535; from PIL import Image; IMG = np.asarray(Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets/car/exterior_base.avif")).convert("RGB")).astype(float); paint = lambda u: IMG[int(u[1] * (len(IMG) - 1)), int(u[0] * (len(IMG) - 1))]
for n in ("bumperF", "bumperR", "mirrorL", "mirrorR", *sorted({x for x in N if x.startswith("LINER")})):
    liner = n not in ID; new, by = fill(N == n if liner else W == ID[n], n, *((150, .7) if liner else (125, .9)))
    if new: T, W, F, G, S, N = np.concatenate([T, new]), np.concatenate([W, W[by]]), np.concatenate([F, F[by]]), np.concatenate([G, G[by]]), np.concatenate([S, np.zeros(len(new), bool)]), np.concatenate([N, N[by]])
# the round shells of the lamp pod have holes on the side that nobody sees: the missing pieces come from the film's car (hurt_shells.py), as new vertices behind those of exterior.pack, all with the paint of one spot of the shell
raw = len(P); s = np.load(shells); q, nq = s["P"], s["N"]; gap = np.zeros(len(q), bool)
from scipy.spatial import cKDTree
for i in range(4):
    own = np.nonzero(s["which"] == i)[0]; k = np.nonzero((N == f"AUX_SHELL_{i}") & ~F)[0]; t = T[k]; r = np.random.default_rng(1).random((len(t), 400, 2)); r = np.where(r.sum(2, keepdims=True) > 1, 1 - r, r); at = P[t[:, 0]][:, None] + (P[t[:, 1]] - P[t[:, 0]])[:, None] * r[..., :1] + (P[t[:, 2]] - P[t[:, 0]])[:, None] * r[..., 1:]
    off = cKDTree(at.reshape(-1, 3)).query(q[own].mean(1))[0] > .0025; key = np.unique(np.round(q[own].reshape(-1, 3) / 1e-4), axis=0, return_inverse=True)[1].reshape(-1, 3); use = own[np.isin(key, key[off]).any(1)]
    v = T[k].ravel(); v = v[np.argmin(np.linalg.norm(P[v] - q[own[off]].mean((0, 1)), axis=1) + np.array([paint(u).max() for u in UV[v]]) / 100)]; n = len(use) * 3; b = np.repeat(VB[v][None], n, 0)
    b[:, :6] = np.round(np.clip((q[use].reshape(-1, 3) - lo) / size, 0, 1) * 65535).astype("<u2").view("u1").reshape(-1, 6); b[:, 8:12] = np.round(PK.oct_encode(nq[use].reshape(-1, 3)) * 32767).astype("<i2").view("u1").reshape(-1, 4); b, back = np.unique(b, axis=0, return_inverse=True); new = back.reshape(-1, 3) + len(P)
    VB, P = np.concatenate([VB, b]), np.concatenate([P, lo + b[:, :6].copy().view("<u2") / 65535 * size]); m = len(new); T, W, F, G, S = np.concatenate([T, new]), np.concatenate([W, np.full(m, ID["pod"])]), np.concatenate([F, np.zeros(m, bool)]), np.concatenate([G, np.full(m, G[k[0]])]), np.concatenate([S, np.zeros(m, bool)]); N = np.concatenate([N, np.full(m, f"AUX_SHELL_{i}")]); print("shell", i, "pieces", m, "vertices", len(b), "colour", paint(UV[v]))
# the dark strips in the gaps lie only 1 cm under the bodywork: the creases would push them through it. They go 1 cm deeper and are cut finer
strip, liner = np.char.startswith(N, "GAP_"), np.char.startswith(N, "LINER"); v, back = np.unique(T[strip], return_inverse=True); b = VB[v].copy(); e = b[:, 8:12].copy().view("<i2") / 32767; n = np.concatenate([e, 1 - np.abs(e).sum(1, keepdims=True)], 1); d = np.maximum(-n[:, 2:], 0); n[:, :2] -= np.where(n[:, :2] >= 0, d, -d); n /= np.linalg.norm(n, axis=1, keepdims=True); q = P[v]; n *= np.where((n * (q - np.stack([0 * q[:, 0], np.clip(q[:, 1], -1, 1.2), 0 * q[:, 0] + .6], 1))).sum(1) < 0, -1, 1)[:, None]   # some of them look inwards
b[:, :6] = np.round(np.clip((P[v] - .010 * n - lo) / size, 0, 1) * 65535).astype("<u2").view("u1").reshape(-1, 6); T[strip] = back.reshape(-1, 3) + len(P); VB, P = np.concatenate([VB, b]), np.concatenate([P, lo + b[:, :6].copy().view("<u2") / 65535 * size]); base = len(P)
# the liners of the wheel arches end only 6 mm behind the bodywork: their rims go 1 cm further in
v, back = np.unique(T[liner], return_inverse=True); b = VB[v].copy(); q = P[v].copy(); q[:, 0] -= np.sign(q[:, 0]) * .010 * np.clip((np.abs(q[:, 0]) - .80) / .08, 0, 1); b[:, :6] = np.round(np.clip((q - lo) / size, 0, 1) * 65535).astype("<u2").view("u1").reshape(-1, 6); T[liner] = back.reshape(-1, 3) + len(P); VB, P = np.concatenate([VB, b]), np.concatenate([P, lo + b[:, :6].copy().view("<u2") / 65535 * size]); base = len(P)
# a vertex of two parts gets a twin
of = np.full(base, -1); twin = {}
for k in np.argsort(W, kind="stable"):
    for j in range(3):
        v = T[k, j]
        if of[v] < 0: of[v] = W[k]
        elif of[v] != W[k]:
            q = (v, W[k])
            if q not in twin: twin[q] = base + len(mids); mids.append((v, v))
            T[k, j] = twin[q]
P = np.concatenate([P, P[[a for a, _ in mids]]]) if mids else P; of = np.concatenate([of, [w for _, w in twin]]).astype(int); print("vertices of two parts:", len(mids))
# ---------------------------------------------------------------- halve the long edges
def halve(P, T, own, rule, mids):
    """Cut every edge that is longer than rule(middle, own) in the middle until none is left. own: tuple of arrays, one value per triangle, that the pieces inherit; mids gets a pair of vertices for every new one."""
    for r in range(9):
        e = np.stack([T, np.roll(T, -1, 1)], 2); A, B = P[e[..., 0]], P[e[..., 1]]; l = np.linalg.norm(A - B, axis=2); cut = l > rule(((A + B) / 2).reshape(-1, 3), own).reshape(-1, 3)
        if not cut.any(): break
        key = np.sort(e, 2); k = key[cut]; u, inv = np.unique(k[:, 0] * (1 << 32) + k[:, 1], return_inverse=True); new = np.full(cut.shape, -1); new[cut] = len(P) + inv; a, b = u >> 32, u & 0xffffffff; mids += list(zip(a.tolist(), b.tolist())); P = np.concatenate([P, (P[a] + P[b]) / 2])
        n = cut.sum(1); TT, src_ = [T[n == 0]], [np.nonzero(n == 0)[0]]
        for m in (1, 2, 3):
            i = np.nonzero(n == m)[0]
            if not len(i): continue
            t, w, c = T[i], new[i], cut[i]
            if m == 3: tri = [(t[:, 0], w[:, 0], w[:, 2]), (w[:, 0], t[:, 1], w[:, 1]), (w[:, 2], w[:, 1], t[:, 2]), (w[:, 0], w[:, 1], w[:, 2])]
            else:
                # turn the triangle: with one cut it is edge 0, with two the whole edge is edge 2
                s = np.argmax(c, 1) if m == 1 else (np.argmin(c, 1) + 1) % 3; g = lambda M, j: M[np.arange(len(i)), (s + j) % 3]; t0, t1, t2, w0, w1 = g(t, 0), g(t, 1), g(t, 2), g(w, 0), g(w, 1)
                if m == 1: tri = [(t0, w0, t2), (w0, t1, t2)]
                else:
                    short = np.linalg.norm(P[t0] - P[w1], axis=1) < np.linalg.norm(P[w0] - P[t2], axis=1); tri = [(w0, t1, w1), (t0, w0, np.where(short, w1, t2)), (np.where(short, t0, w0), w1, t2)]
            for q in tri: TT.append(np.stack(q, 1)); src_.append(i)
        T, s = np.concatenate(TT), np.concatenate(src_); own = tuple(x[s] for x in own); print("round", r, "edges cut", len(u), "triangles", len(T))
    return P, T, own


P, T, (W, F, G, S, _, liner) = halve(P, T, (W, F, G, S, strip, liner), lambda mid, own: np.where(np.repeat(own[4], 3), np.where(np.repeat(own[1], 3), .08, .03), longest(mid, np.repeat(own[1], 3))), mids)
of = of.tolist()
for a, _ in mids[len(of) - base:]: of.append(of[a])
of = np.array(of)
ar = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1) / 2; assert (of[T] == W[:, None]).all()


def points(P, T, step):
    """Points on the triangles, about `step` apart."""
    a, e1, e2 = P[T[:, 0]], P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]; n = np.ceil(np.linalg.norm(np.cross(e1, e2), axis=1) / 2 / step ** 2).astype(int) + 1; k = np.repeat(np.arange(len(T)), n); r = np.random.default_rng(1).random((len(k), 2)); r = np.where(r.sum(1, keepdims=True) > 1, 1 - r, r); return a[k] + e1[k] * r[:, :1] + e2[k] * r[:, 1:]


def inside(s):
    """Vertices of a set, points on its opaque triangles, vertices of its fixed node `body`."""
    m = json.load(open(f"{geo}/{s}/meta.json")); m = m.get("meta", m); p = np.fromfile(f"{geo}/{s}/pos.f32", "<f4").reshape(-1, 3); t = np.fromfile(f"{geo}/{s}/ib.u32", "<u4").reshape(-1, 3); tri = lambda n: np.concatenate([np.arange(x["first"] // 3, (x["first"] + x["count"]) // 3) for x in n["draws"] if x["kind"] in ("opaque", "glass")] or [np.zeros(0, int)]); k = np.concatenate([tri(n) for n in m["nodes"]]); fixed = np.zeros(len(p), bool)
    for n in m["nodes"]:
        if n["name"] == "body": fixed[t[np.concatenate([np.arange(x["first"] // 3, (x["first"] + x["count"]) // 3) for x in n["draws"]])]] = True
    return p, points(p, t[k], .012), fixed


def tyres():
    """The tyres on their way up and round."""
    L = []; f, w = np.meshgrid(np.linspace(0, 2 * np.pi, 96, endpoint=False), np.linspace(-.102, .102, 9)); r = np.stack([w.ravel(), .327 * np.cos(f.ravel()), .327 * np.sin(f.ravel())], 1); f, q = np.meshgrid(np.linspace(0, 2 * np.pi, 72, endpoint=False), np.linspace(.17, .327, 8)); side = lambda x: np.stack([np.full(f.size, x), (q * np.cos(f)).ravel(), (q * np.sin(f)).ravel()], 1); r = np.concatenate([r, side(-.102), side(.102)])
    for x in (-.78, .78):
        for y in (1.23, -1.23):
            for a in ((-.5, -.25, 0, .25, .5) if y > 0 else (0,)):
                for up in (0, .05, .1): c, s = np.cos(a), np.sin(a); L.append(r @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) + (x, y, .325 + up))
    return np.concatenate(L)


# the cabin gives way as well, but not to the driver, the windscreen and the tyres; the skin can go as far as the cabin behind it, plus the gap between them
from scipy.spatial import cKDTree
far = lambda K, q, less: np.maximum(K.query(q, workers=-1)[0] - less, 0); small = lambda a: np.minimum(np.round(a / .002), 255).astype(np.uint8); cab, cabp, fixed = inside("cabin"); crew = np.concatenate([inside("driver")[1], inside("wheel")[1]]); pane = inside("glass")[1]; T_, CREW, CREW_IN, PANE = cKDTree(tyres()), cKDTree(crew), cKDTree(np.concatenate([crew, pane])), cKDTree(pane)
skin = cKDTree(points(P, T[F], .02))
def walls(mid, own):
    """The same for the cabin: only where it stands close behind the bodywork, else it would come through the dents. The doors finest: several sheets a few mm apart."""
    near = skin.query(mid, distance_upper_bound=.17, workers=-1)[0]; L = np.where(near < .07, .12, np.where(near < .17, .18, 9.0)); L[(near < .17) & np.repeat(own[2], 3)] = .055; L[(np.abs(mid[:, 0]) < .45) & (np.abs(mid[:, 1]) < 1.4) & (mid[:, 2] < 1.25)] *= 2; return L


cmeta = json.load(open(f"{geo}/cabin/meta.json")); cmeta = cmeta.get("meta", cmeta); CT = np.fromfile(f"{geo}/cabin/ib.u32", "<u4").reshape(-1, 3).astype(np.int64); cdraws = [x for x in next(n for n in cmeta["nodes"] if n["name"] == "body")["draws"] if x["kind"] == "opaque"]; cmid = []; which = np.concatenate([np.arange(x["first"] // 3, (x["first"] + x["count"]) // 3) for x in cdraws]); cbase = len(cab)
q = cab[CT[which]]; n = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); c = q.mean(1); door = (np.abs(n[:, 0]) > .8 * np.linalg.norm(n, axis=1)) & (np.abs(c[:, 0]) > .55) & (np.abs(c[:, 1]) < .8) & (c[:, 2] > .3) & (c[:, 2] < 1.05) & np.repeat(["far" not in x["name"] for x in cdraws], [x["count"] // 3 for x in cdraws])
cab, ct, (cof, cwho, _) = halve(cab, CT[which], (np.repeat(np.arange(len(cdraws)), [x["count"] // 3 for x in cdraws]), which, door), walls, cmid); fixed = np.concatenate([fixed, np.ones(len(cmid), bool)]); whole = np.zeros(len(ct), bool); whole[:] = (ct == CT[cwho]).all(1); ct, cof, cwho = ct[~whole], cof[~whole], cwho[~whole]; cut = np.unique(cwho)
soft = lambda q, H: np.minimum(far(H, q, .015), far(T_, q, .012)); gap, near_ = cKDTree(cabp).query(P, workers=-1); wheels_ = far(T_, P, .012); rooms = [np.minimum(np.maximum(gap - .012, 0) + soft(cabp[near_], H), wheels_ if H is CREW else np.minimum(wheels_, far(PANE, P, .015))) for H in (CREW, CREW_IN)]; crooms = [np.where(fixed, soft(cab, H), 0) for H in (CREW, CREW_IN)]
def cage(q, open_, seat):
    """How far the cell round the driver gives way at most. Roof and pillars fold by a foot, the doors nearly as far, nose and tail as far as they can; the frame of the windscreen stands firm at the bottom and goes with the roof at the top. seat: seen from the seat, there the cage holds the roof and the frame stays with its glass, the rail above it too, else the sky would shine in between. open_: the bonnet, that only hinges there."""
    s = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); x, y, zz = np.abs(q[:, 0]), q[:, 1], q[:, 2]; side = .19 + (0 if seat else .08 * s(.45, .70, zz)); low = side + (.51 - side) * np.maximum(s(.80, 1.30, y), s(-1.20, -1.55, y)); up = .045 + .030 * (1 - s(.25, .52, x)) + .06 * s(-1.25, -1.60, y) if seat else .30; L = low + (up - low) * s(.80, .98, zz)
    d = SCREEN.query(q, workers=-1)[0]; return np.where(open_, L, np.minimum(L, (.012 + .14 * d) * (1 - seat * s(1.16, 1.26, zz) * (1 - s(.22, .32, d))) + 2 * np.maximum(d - .30, 0) + (0 if seat else .30 * s(.95, 1.25, zz))))


glassy = json.load(open(f"{geo}/glass/meta.json")); glassy = glassy.get("meta", glassy); gp = np.fromfile(f"{geo}/glass/pos.f32", "<f4").reshape(-1, 3); gt = np.fromfile(f"{geo}/glass/ib.u32", "<u4").reshape(-1, 3); SCREEN = cKDTree(points(gp, gt[[t for n in glassy["nodes"] for x in n["draws"] for t in range(x["first"] // 3, (x["first"] + x["count"]) // 3)]], .012)); print("glass:", [(n["name"], [x["name"] for x in n["draws"]]) for n in glassy["nodes"]], gp.min(0).round(2), gp.max(0).round(2))
rooms = [small(np.minimum(r, cage(P, of == ID["bonnet"], seat))) for seat, r in enumerate(rooms)]; crooms = [small(np.minimum(r, cage(cab, np.zeros(len(cab), bool), seat))) for seat, r in enumerate(crooms)]
# sheets of the cabin that lie close to each other go equally far, else they would come through one another
k = np.nonzero(crooms[0] > 0)[0]; d, near_ = cKDTree(cab[k]).query(cab[k], k=24, distance_upper_bound=.02, workers=-1)
for r in crooms: r[k] = np.where(np.isfinite(d), np.append(r[k], 0)[near_], 255).min(1).astype(np.uint8)
# the liners stand nearer to the tyres than the bodywork outside of them and could not go as far: it would leave them behind and they would come through it. So close to it they go along
v = np.unique(T[liner]); o = np.setdiff1d(np.unique(T[~liner]), v); d, k = cKDTree(P[o]).query(P[v], distance_upper_bound=.07); k = np.where(np.isfinite(d), k, 0)
for r in rooms: more = np.where(np.isfinite(d), r[o[k]].astype(float) * np.clip(1.6 - d / .044, 0, 1), 0); print("liners: vertices", len(v), "that go along with the bodywork", int((more > r[v]).sum())); r[v] = np.maximum(r[v], more.astype(np.uint8))
# a part that can come off has one shape only, wherever one looks from: it lies on the road with it
rooms[1] = np.where((of > 0) & (of < ID["headL"]), rooms[0], rooms[1]); room, croom = rooms[0], crooms[0]


def morton(c):
    c = c - c.min(0); q = (c / max(c.max(), 1e-9) * 1023).astype(np.uint64); o = np.zeros(len(c), np.uint64)
    for b in range(10):
        for a in range(3): o |= ((q[:, a] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3 * b + a)
    return o


K = W + 64 * S; o = np.lexsort((morton(P[T].mean(1)), K, G)); T, W, G, K = T[o], W[o], G[o], K[o]; D = []
for i, x in enumerate(body["draws"]):
    k = np.nonzero(G == i)[0]; d = dict(name=x["name"], first=int(k[0]) * 3, count=len(k) * 3, parts=[]); w = K[k]
    for p in np.unique(w): j = np.nonzero(w == p)[0]; d["parts"].append([int(p), int(k[j[0]]) * 3, len(j) * 3])
    D.append(d)
o = np.lexsort((morton(cab[ct].mean(1)), cof)); ct, cof = ct[o], cof[o]; C = [[x["name"], int(np.searchsorted(cof, i)) * 3, int((cof == i).sum()) * 3] for i, x in enumerate(cdraws)]; print("cabin: vertices", cbase, "+", len(cmid), "| triangles", len(which), "-", len(cut), "+", len(ct), C)
mid = np.array(mids, np.uint32); PK.write_pack(out, dict(set="hurt", base=base, added=len(mid), draws=D, parts=PARTS, cabin=C), dict(ib=T.reshape(-1).astype(np.uint32), extra=VB[raw:].reshape(-1), mid=mid, part=np.maximum(of, 0).astype(np.uint8), room=room, room_in=rooms[1], cabin=croom, cabin_in=crooms[1], cabin_ib=ct.reshape(-1).astype(np.uint32), cabin_mid=np.array(cmid, np.uint32), cabin_cut=cut.astype(np.uint32)), dict(ib="index", cabin_ib="index"), gz=False)
print("vertices", base, "+", len(mid), "triangles", len(T), "near", int((~F).sum()), "| square metres", round(float(ar.sum()), 2)); near = {PARTS[p]: int(((W == p) & ~np.isin(G, [i for i, x in enumerate(body["draws"]) if x["lod"] == 1])).sum()) for p in range(33)}; print(near)
for n, k in (("door skin", (np.abs(P[:, 0]) > .77) & (np.abs(P[:, 1]) < .4) & (P[:, 2] > .35) & (P[:, 2] < .85)), ("front", P[:, 1] > 1.7), ("tail", P[:, 1] < -1.65), ("roof", P[:, 2] > 1.38), ("roof over the driver", (P[:, 2] > 1.38) & (np.abs(P[:, 0] + .37) < .15) & (np.abs(P[:, 1] + .35) < .2)), ("top of the windscreen", (P[:, 2] > 1.36) & (P[:, 1] > .15))): k = k & (of < 33); print("room in cm,", n, np.round(np.percentile(room[k] * .2, (5, 25, 50, 75, 95)), 1), "from the seat", np.round(np.percentile(rooms[1][k] * .2, (5, 50, 95)), 1))
k = (np.abs(cab[:, 0]) > .7) & (np.abs(cab[:, 1]) < .4) & (cab[:, 2] > .35) & (cab[:, 2] < .85); print("cabin behind the door, left / right:", *[np.round(np.percentile(croom[k & (cab[:, 0] * s > 0)] * .2, (5, 25, 50, 75, 95)), 1) for s in (-1, 1)])
