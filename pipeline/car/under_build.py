"""Set `under` (what comes to light when bumpers, bonnet, lamp pod ... are gone), step 2: shapes and atlas. Needs step 1 (under_skin.py, all steps are listed there).

    BUILD_DIR=... blender -b --python pipeline/car/under_build.py

Shapes: under_nose.py, under_bay.py, under_rest.py, made with under_kit.py. Writes under/mesh.npz and under/charts.json.
Every draw gets the part it moves with and the parts that hide it (DRAWS). Long edges are split so that the dents of the crash can bend the sheets."""
import json, os, sys, time
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from under_kit import Kit
import under_nose, under_bay, under_rest

OUT = os.path.join(os.environ["BUILD_DIR"], "under"); T0 = time.time(); log = lambda *a: print(f"[{time.time() - T0:5.1f}s]", *a, flush=True)
LR = (("l", "L"), ("r", "R"))
DRAWS = dict(nose=("body", ["bumperF", "pod", "bonnet"]), bay=("body", ["bonnet", "bumperF"]), tail=("body", ["bumperR"]), bonnet_in=("bonnet", ["bonnet"]), scoop_in=("body", ["scoop"]), spoiler_in=("body", ["spoiler"]), pod_in=("body", ["pod"]), **{f"{n}_in_{a}": ("body", [n + b]) for n in ("skirt", "mirror") for a, b in LR})
SIZE, GAP = 2048, 2.6          # atlas, distance between charts in texels
z = np.load(os.path.join(OUT, "skin.npz")); SV, ST, SO, SN = z["V"].astype(float), z["T"], z["O"], [str(n) for n in z["names"]]


def tree(*names): k = np.isin(SO, [i for i, n in enumerate(SN) if n.split(".")[0] in names]); u, t = np.unique(ST[k], return_inverse=True); return BVHTree.FromPolygons([Vector(p) for p in SV[u]], t.reshape(-1, 3).tolist())


def height(t, border):
    """Height of a skin over points (n, 2); beyond its edge the height of the nearest point."""
    def f(q):
        out = []
        for x, y in np.asarray(q, float):
            h = t.ray_cast(Vector((x, y, 3)), Vector((0, 0, -1)), 5)[0]
            if h is None: p = t.find_nearest(Vector((x, y, border)))[0]; h = p
            out.append(h.z)
        return np.array(out)
    return f


k = Kit(); under_nose.nose(k); under_nose.pod_in(k); under_bay.bay(k); under_rest.tail(k); under_rest.bonnet_in(k, height(tree("BONNET"), .76)); under_rest.patches(k, height(tree("ROOF", "MONO"), 1.45)); C = k.charts; area = {}
# the far level is seen from more than 14 m: nothing smaller than a hand, nothing with triangles smaller than a thumb
for c in C: t = c["P"][c["T1"]]; a = area.setdefault(abs(c["obj"]), [0, 0]); a[0] += np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1).sum() / 2; a[1] += len(t)
for c in C: a, n = area[abs(c["obj"])]; c["T1"] = c["T1"] if a > max(.012, .00034 * n) else c["T1"][:0]
log("charts", len(C), "triangles", sum(len(c["T0"]) for c in C), "far", sum(len(c["T1"]) for c in C))


# ---------------------------------------------------------------- normals: smooth over all charts of an object, large faces weigh more
def normals(lod):
    P = np.concatenate([c["P"][c[lod]].reshape(-1, 3) for c in C]); n = [len(c[lod]) for c in C]; ob = np.repeat([c["obj"] for c in C], n); cr = np.repeat([np.cos(np.radians(c["crease"])) for c in C], n); F = P.reshape(-1, 3, 3); w = np.cross(F[:, 1] - F[:, 0], F[:, 2] - F[:, 0]); l = np.linalg.norm(w, axis=1, keepdims=True); u = w / np.maximum(l, 1e-20)
    e = [F[:, (i + 1) % 3] - F[:, i] for i in range(3)]; e = [x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-20) for x in e]; ang = np.stack([np.arccos(np.clip(-(e[i] * e[i - 1]).sum(1), -1, 1)) for i in range(3)], 1).reshape(-1); w = np.repeat(u * l, 3, 0) * ang[:, None]; u = np.repeat(u, 3, 0); cr = np.repeat(cr, 3); key = np.column_stack([np.repeat(ob, 3), np.round(P / 2e-5)]).astype(np.int64); _, g = np.unique(key, axis=0, return_inverse=True); g = g.ravel(); o = np.argsort(g, kind="stable"); g = g[o]; N = w.copy(); s = 1
    while True:
        a, b = o[:-s], o[s:]; m = g[:-s] == g[s:]
        if not m.any(): break
        a, b = a[m], b[m]; d = (u[a] * u[b]).sum(1); ka, kb = d > cr[a], d > cr[b]; np.add.at(N, a[ka], w[b[ka]]); np.add.at(N, b[kb], w[a[kb]]); s += 1
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-20); return N.reshape(-1, 3, 3)


def corners(lod):
    """Vertices of one level: chart, point, normal -> triangle list."""
    N = normals(lod); T = np.concatenate([c[lod] for c in C]); ch = np.repeat(np.arange(len(C)), [len(c[lod]) for c in C]); key = np.column_stack([np.repeat(ch, 3), T.ravel(), np.round(N.reshape(-1, 3) * 400)]).astype(np.int64); u, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); at = np.repeat(ch, 3)[first]; v = T.ravel()[first]; off = np.cumsum([0] + [len(c["P"]) for c in C])[:-1]; P, S = np.concatenate([c["P"] for c in C]), np.concatenate([c["st"] for c in C]); return P[off[at] + v], N.reshape(-1, 3)[first], S[off[at] + v], at, inv.reshape(-1, 3), ch


def longest(mid, near):
    """How long an edge may stay: short where the car hits things, longer in the depth, below and on small things that only turn."""
    y, zz = mid[:, 1], mid[:, 2]; L = np.full(len(mid), .064); L[(y > .7) & (y < 1.55)] = .085; L[(np.abs(y) < .8) | (zz < .27)] = .11; return L if near else np.full(len(L), .26)


def halve(V, N, S, at, T, ch, near):
    """Halves long edges. The rule looks only at the ends of an edge, so both sides of a seam are cut alike."""
    for _ in range(8):
        e = np.stack([T, np.roll(T, -1, 1)], 2); A, B = V[e[..., 0]], V[e[..., 1]]; l = np.linalg.norm(A - B, axis=2); cut = l > longest(((A + B) / 2).reshape(-1, 3), near).reshape(-1, 3)
        if not cut.any(): break
        q = np.sort(e, 2)[cut]; u, inv = np.unique(q[:, 0] * (1 << 32) + q[:, 1], return_inverse=True); new = np.full(cut.shape, -1); new[cut] = len(V) + inv.ravel(); a, b = u >> 32, u & 0xffffffff; V, S, at = np.concatenate([V, (V[a] + V[b]) / 2]), np.concatenate([S, (S[a] + S[b]) / 2]), np.concatenate([at, at[a]]); m = N[a] + N[b]; N = np.concatenate([N, m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)]); n = cut.sum(1); TT, src = [T[n == 0]], [np.nonzero(n == 0)[0]]
        for m in (1, 2, 3):
            i = np.nonzero(n == m)[0]
            if not len(i): continue
            t, w, c = T[i], new[i], cut[i]
            if m == 3: tri = [(t[:, 0], w[:, 0], w[:, 2]), (w[:, 0], t[:, 1], w[:, 1]), (w[:, 2], w[:, 1], t[:, 2]), (w[:, 0], w[:, 1], w[:, 2])]
            else:
                s = np.argmax(c, 1) if m == 1 else (np.argmin(c, 1) + 1) % 3; g = lambda M, j: M[np.arange(len(i)), (s + j) % 3]; t0, t1, t2, w0, w1 = g(t, 0), g(t, 1), g(t, 2), g(w, 0), g(w, 1)
                if m == 1: tri = [(t0, w0, t2), (w0, t1, t2)]
                else: short = np.linalg.norm(V[t0] - V[w1], axis=1) < np.linalg.norm(V[w0] - V[t2], axis=1); tri = [(w0, t1, w1), (t0, w0, np.where(short, w1, t2)), (np.where(short, t0, w0), w1, t2)]
            for q in tri: TT.append(np.stack(q, 1)); src.append(i)
        T, s = np.concatenate(TT), np.concatenate(src); ch = ch[s]
    return V, N, S, at, T, ch


L0, L1 = halve(*corners("T0"), True), halve(*corners("T1"), False); log("near", len(L0[4]), "triangles", len(L0[0]), "vertices | far", len(L1[4]), len(L1[0])); per = {}
for i, L in enumerate((L0, L1)):
    for c, n in zip(*np.unique(L[5], return_counts=True)): d = per.setdefault(C[c]["draw"], [0, 0]); d[i] += int(n)
log({a: tuple(b) for a, b in per.items()})


# ---------------------------------------------------------------- atlas: every chart is an island, twins share the one of their front
CELL = 2                       # the packer works on cells of so many texels
signed = lambda q: (q[:, 1, 0] - q[:, 0, 0]) * (q[:, 2, 1] - q[:, 0, 1]) - (q[:, 1, 1] - q[:, 0, 1]) * (q[:, 2, 0] - q[:, 0, 0])


def stamp(q, T):
    """Cells that a chart (points q in texels, with its margin) covers, as rectangles (y, x, height, width)."""
    q = q - q.min(0) + GAP / 2; w, h = (np.ceil((q.max(0) + GAP / 2) / CELL)).astype(int); area = np.abs(signed(q[T])).sum() / 2
    if area > .80 * (q.max(0) - q.min(0)).prod() or min(w, h) < 6: return h, w, [(0, 0, h, w)]
    y, x = np.mgrid[0:h, 0:w]; c = np.stack([x, y], -1).reshape(-1, 2) * CELL + CELL / 2; full = np.zeros(h * w, bool); r = GAP / 2 + CELL * .72
    for t in q[T]:
        k = np.nonzero((c >= t.min(0) - r).all(1) & (c <= t.max(0) + r).all(1))[0]
        if not len(k): continue
        g = np.full(len(k), -1e9); s = np.sign((t[1, 0] - t[0, 0]) * (t[2, 1] - t[0, 1]) - (t[1, 1] - t[0, 1]) * (t[2, 0] - t[0, 0])) or 1
        for i in range(3): e = t[(i + 1) % 3] - t[i]; g = np.maximum(g, ((c[k, 0] - t[i, 0]) * e[1] - (c[k, 1] - t[i, 1]) * e[0]) * s / max(np.hypot(*e), 1e-9))
        full[k[g < r]] = True
    m = full.reshape(h, w); R = []; left = m.copy()
    while left.any():          # greedy: the largest rectangle that starts at the first free cell
        y0, x0 = np.argwhere(left)[0]; run = m[y0, x0:]; n = len(run) if run.all() else int(np.argmin(run)); best = (0, 0, 0)
        for hh in range(1, h - y0 + 1):
            row = m[y0 + hh - 1, x0:x0 + n]; n = n if row.all() else int(np.argmin(row))
            if not n: break
            if hh * n > best[0]: best = (hh * n, hh, n)
        R.append((y0, x0, best[1], best[2])); left[y0:y0 + best[1], x0:x0 + best[2]] = False
    return h, w, R


def pack():
    """Largest charts first, each at the lowest free place. The scale is found by trying."""
    own = [c for c in C if "twin" not in c]; area = sum(np.abs(signed(c["st"][c["T0"]])).sum() / 2 * c["den"] ** 2 for c in own); g = SIZE * (.80 / area) ** .5; n = SIZE // CELL; low = None
    for turn in range(7):
        items = []
        for c in own:
            q = c["st"] * c["den"] * g; e = [stamp(q, c["T0"])]; e.append(stamp(np.column_stack([-q[:, 1], q[:, 0]]), c["T0"])); f = 0 if e[0][0] <= e[0][1] else 1; items.append((c, e[f], f))
        items.sort(key=lambda i: (-i[1][0], -i[1][1])); full = np.zeros((n, n), bool); I = np.zeros((n + 1, n + 1), np.int32); R = {}
        for c, (h, w, rects), f in items:
            if h > n or w > n: break
            free = np.ones((n - h + 1, n - w + 1), bool)
            for y, x, a, b in rects: Y, X = n - h + 1, n - w + 1; free &= I[y + a:y + a + Y, x + b:x + b + X] - I[y:y + Y, x + b:x + b + X] - I[y + a:y + a + Y, x:x + X] + I[y:y + Y, x:x + X] == 0
            i = int(np.argmax(free))
            if not free.flat[i]: break
            y0, x0 = divmod(i, free.shape[1]); R[c["id"]] = (x0, y0, f)
            for y, x, a, b in rects: full[y0 + y:y0 + y + a, x0 + x:x0 + x + b] = True
            I[y0 + 1:, 1:] = np.cumsum(np.cumsum(full[y0:], 0, dtype=np.int32), 1) + I[y0:y0 + 1, 1:]
        ok = len(R) == len(own); log("scale", round(g), "texels per metre", "fits" if ok else f"{len(R)} of {len(own)}", "filled", round(float(full.mean()), 3))
        if ok: low = (g, R); g *= 1.02
        elif low: break
        else: g *= .955
    g, R = low
    for c in own: x0, y0, f = R[c["id"]]; q = c["st"] * c["den"] * g; r = 1j if f else 1; w = (q[:, 0] + 1j * q[:, 1]) * r; c["uv"] = (complex(c["den"] * g * r) / SIZE, complex(x0 * CELL + GAP / 2 - w.real.min(), y0 * CELL + GAP / 2 - w.imag.min()) / SIZE)
    for c in C: c["uv"] = c.get("uv") or C[c["twin"]]["uv"]
    log("used by surface", round(float(area * g * g / SIZE ** 2), 3), "texels per metre", {d: int(np.median([abs(c["uv"][0]) * SIZE for c in C if c["draw"] == d])) for d in DRAWS})


pack(); s, o = np.array([c["uv"][0] for c in C]), np.array([c["uv"][1] for c in C])


def place(L): q = (L[2][:, 0] + 1j * L[2][:, 1]) * s[L[3]] + o[L[3]]; return np.column_stack([q.real, 1 - q.imag])


V, N, S, at = (np.concatenate([a, b]) for a, b in zip(L0[:4], L1[:4])); uv = np.concatenate([place(L0), place(L1)]); log("uv", uv.min(0).round(4), uv.max(0).round(4))
np.savez(os.path.join(OUT, "mesh.npz"), V=V.astype("f4"), N=N.astype("f4"), st=S.astype("f4"), uv=np.clip(uv, 0, 1).astype("f4"), at=at, I0=L0[4], I1=L1[4] + len(L0[0]), C0=L0[5], C1=L1[5])
json.dump(dict(size=SIZE, draws={d: dict(part=p, behind=b) for d, (p, b) in DRAWS.items()}, charts=[dict(draw=c["draw"], mat=c["mat"], obj=c["obj"], look=c["look"], marks=c["marks"], scale=[c["uv"][0].real, c["uv"][0].imag], offset=[c["uv"][1].real, c["uv"][1].imag], twin=c.get("twin", -1)) for c in C]), open(os.path.join(OUT, "charts.json"), "w")); log("done")
