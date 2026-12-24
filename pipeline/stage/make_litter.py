"""stage/litter.pack: leaves, stones, crumbs of tarmac, mud, twigs, spruce tips, sprouts of grass and moss that lie on the road, as a few small shapes in the vertex format of veg.pack.

    FILM_DIR=… BUILD_DIR=… python pipeline/stage/make_litter.py && python pipeline/stage/make_scatter.py

Places come from road_litter.build of the film (its version for the long cockpit shot), shapes from its generators; the materials are evaluated per vertex. The film turns every thing's colour by a random number:
here every variant has its own fixed colour out of the same range. Writes the instances to build/stage/litter.npz, from where make_scatter.py takes them into scatter.pack."""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import ConvexHull
from film import BUILD, FILM, R, oct_encode, publish, snorm, unorm
import env_scene, rk, road_litter as RL, road_mat

FOCAL = 960 / np.tan(np.radians(33)); TAU = 2 * np.pi; UP = np.array([0, 0, 1.0]); unit = RL._unit
# size of the shape in the pack (m): an instance with scale 1 is this long; keeps the 8 bit scale of the instances between 0.4 and 2.5
BASE = dict(leaf=.036, stone=.0165, crumb=.040, mud=.055, twig=.130, spray=.120, sprout=.080, moss=.055)


# ================================================================ colours, as the nodes of the film's materials compute them
def smooth(x, a, b): t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(f, a, b): f = np.asarray(f, float)[..., None] if np.ndim(f) else f; return np.asarray(a, float) * (1 - f) + np.asarray(b, float) * f
def frac(x): return x - np.floor(x)
def noise(p, scale, octaves=4, seed=0): return np.clip(.5 + .62 * rk.fbm(np.asarray(p, float) * scale, 1.0, octaves, seed), 0, 1)      # stands in for the noise node: mean .5, sigma about .12


def hsv(c, hue=.5, sat=1.0, val=1.0):
    """Blender's Hue/Saturation/Value node."""
    c = np.asarray(c, float); mx, mn = c.max(-1), c.min(-1); D = np.maximum(mx - mn, 1e-9); r, g, b = np.moveaxis(c, -1, 0); h = np.where(mx == r, (g - b) / D, np.where(mx == g, 2 + (b - r) / D, 4 + (r - g) / D)) / 6; s = np.where(mx > 1e-9, (mx - mn) / np.maximum(mx, 1e-9), 0)
    h, s, v = frac(h + hue - .5), np.clip(s * sat, 0, 1), mx * val; k = (np.array([5, 3, 1]) + h[..., None] * 6) % 6; return v[..., None] * (1 - s[..., None] * np.clip(np.minimum(k, 4 - k), 0, 1))


def ramp(x, stops): p = [a for a, _ in stops]; return np.stack([np.interp(x, p, [c[k] for _, c in stops]) for k in range(3)], -1)
def srgb(c): c = np.clip(c, 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def linear(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


# ================================================================ shapes
class Shape:
    def __init__(s, V, F, uv=None): s.V, s.F, s.uv, s.polygons = np.asarray(V, float), np.asarray(F, int), uv, F; s.data = s
RL.tris = lambda name, V, F, m, hid, uv=None, smooth=None: Shape(V, F, uv)


def hull(i, n, flat, sub=0, chip=0.0):
    """road_litter.stone without Blender: hull of random points; sub = how often the faces are divided, chip = roughness of the broken surface."""
    r = np.random.default_rng(400 + i); P = unit(r.normal(size=(n, 3))) * r.uniform(.80, 1.0, n)[:, None] * np.array([r.uniform(.62, .95), 1, flat * r.uniform(.8, 1.15)]) * .5; h = ConvexHull(P); F = h.simplices.copy(); a, b, c = P[F].transpose(1, 0, 2); w = (np.cross(b - a, c - a) * h.equations[:, :3]).sum(1) < 0; F[w] = F[w][:, ::-1]; V = P
    for _ in range(sub): E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, inv = np.unique(E, axis=0, return_inverse=True); a, b, c = inv.reshape(3, -1) + len(V); V = np.concatenate([V, (V[u[:, 0]] + V[u[:, 1]]) / 2]); F = np.concatenate([np.stack([F[:, 0], a, c], 1), np.stack([F[:, 1], b, a], 1), np.stack([F[:, 2], c, b], 1), np.stack([a, b, c], 1)])
    if chip: V = V * (1 + chip * r.normal(0, 1, len(V)))[:, None]
    k = np.unique(F); m = np.zeros(len(V), int); m[k] = np.arange(len(k)); V, F = V[k], m[F]; V[:, 2] -= V[:, 2].min() + .08 * np.ptp(V[:, 2]); return Shape(V, F)


def face_normals(V, F): a, b, c = V[F].transpose(1, 0, 2); return np.cross(b - a, c - a)
def split(s): return Shape(s.V[s.F].reshape(-1, 3), np.arange(s.F.size).reshape(-1, 3), None if s.uv is None else s.uv[s.F].reshape(-1, 2))
def smooth_normals(V, F): n = face_normals(V, F); N = np.zeros_like(V); [np.add.at(N, F[:, k], n) for k in range(3)]; return unit(N)


def visible(V, N, F, base, rays=128, two_sided=False):
    """Share of the light from all around (cosine weighted about the normal) that is not blocked by the thing itself; the ground close by counts as darker the nearer it is."""
    g = np.random.default_rng(5); u, a = (np.arange(rays) + .5) / rays, (np.arange(rays) * .618034 % 1) * TAU; L = np.stack([np.sqrt(u) * np.cos(a), np.sqrt(u) * np.sin(a), np.sqrt(1 - u)], 1); A, B, C = V[F].transpose(1, 0, 2); e1, e2 = B - A, C - A; out = np.empty(len(V))
    for i in range(len(V)):
        n = N[i]; t = unit(np.cross(n, [1, 0, 0] if abs(n[0]) < .8 else [0, 1, 0])); b = np.cross(n, t); w = g.uniform(0, TAU); c, s = np.cos(w), np.sin(w); D = (L[:, :1] * c - L[:, 1:2] * s) * t + (L[:, :1] * s + L[:, 1:2] * c) * b + L[:, 2:] * n; o = V[i] + n * .01 * base; o[2] = max(o[2], .004 * base)
        P = np.cross(D[:, None], e2[None]); det = (P * e1[None]).sum(-1); ok = np.abs(det) > 1e-14; inv = np.where(ok, 1 / np.where(ok, det, 1), 0); T = o - A; U = (P * T[None]).sum(-1) * inv; Q = np.cross(T, e1); W = (D @ Q.T) * inv; H = (e2 * Q).sum(-1)[None] * inv; hit = (ok & (U >= 0) & (W >= 0) & (U + W <= 1) & (H > .012 * base)).any(1)
        z = D[:, 2]; dist = np.where(z < 0, o[2] / np.maximum(-z, 1e-6), 1e9) / base; near = 1 / (1 + (dist / .35) ** 2) * .9; out[i] = np.where(hit, 0, 1 - near).mean()
    return out


items = {}; order = []


def variant(name, kind, lods, height_flex=False):
    """lods: list of (Shape in units of BASE, normals, linear colour, roughness, flexibility)."""
    b = BASE[kind]; items[name] = dict(kind=kind, lods=[]); order.append(name)
    for s, N, col, ro, fl in lods:
        V = s.V * b; w = (face_normals(V, s.F) * N[s.F].sum(1)).sum(1) < 0; s.F = np.where(w[:, None], s.F[:, ::-1], s.F)              # the front of a triangle is the side its normals point to
        ao = visible(V, N, s.F, b); items[name]["lods"].append((V, s.F, N, np.broadcast_to(col, V.shape), np.broadcast_to(ro, len(V)), np.broadcast_to(fl, len(V)), ao))


# ---------------------------------------------------------------- leaves
TEX = np.asarray(Image.open(os.path.join(FILM, "assets", "tex", "road_leaf.png")).convert("RGB"), np.float32)[::-1] / 255; TEX = linear(TEX); KIND = ("birch", "birch", "aspen", "birch", "willow", "aspen", "birch", "birch"); CURL = (.02, .06, .04, .30, .08, .02, .12, .75, .03, .08, .03, .16, .05, .03, .50, .04)


def leaf_colour(uv, cell, blur):
    n = 512; x, y = cell % 4 * n, cell // 4 * n; im = gaussian_filter(TEX[y:y + n, x:x + n], (blur, blur, 0), mode="nearest"); i = np.clip((uv * [2048, 1024] - [x, y]).astype(int), 0, n - 1); return im[i[:, 1], i[:, 0]]


def leaf(i, flipped, r):
    """r = the random number that the film gives every leaf of its own."""
    lods = []; cell = (i * 3 + 1) % 8 if i < 8 else i % 8
    for lod in range(2):
        s = RL.leaf(i, KIND[i % 8], cell, CURL[i], not lod, None, None)
        if lod: s = Shape(s.V[:15], RL.quads(5, 3), s.uv[:15])                                                                      # far away: no stalk
        col = leaf_colour(s.uv, cell, 34 if lod else 20)
        if not lod: col[35:] *= .8
        col = hsv(col, .488 + frac(r * 3.1) * .020, .92 + frac(r * 7.3) * .30, .60 + frac(r * 13.7) * .55)
        if flipped: col = mix(.40, col, (.300, .215, .075)); s = Shape(s.V * [-1, 1, -1], s.F, s.uv)
        N = smooth_normals(s.V, s.F); N = np.where(N[:, 2:] < 0, -N, N); lods.append((s, N, col, .22, 0))
    return lods


def scattered(n, f, k=4000):
    """n random numbers for which f(r) is spread evenly over 0…1 and the other hashes of r stay independent."""
    g = np.random.default_rng(8); c = g.random((k, n)); v = np.stack([np.sort(f(c), 1), np.sort(frac(c * 7.3), 1), np.sort(frac(c * 3.1), 1)], 0); t = (np.arange(n) + .5) / n; return c[np.abs(v - t).mean(-1).sum(0).argmin()]


LEAF = list(range(16)); BACK = [0, 5, 7, 9, 12, 14]                                                                                  # these six also lie upside down
for i, r in zip(LEAF, scattered(16, lambda r: frac(r * 13.7))): variant(f"leaf_{i:02d}", "leaf", leaf(i, False, r))
for i, r in zip(BACK, scattered(6, lambda r: frac(r * 13.7))): variant(f"leaf_back_{i:02d}", "leaf", leaf(i, True, r))
# ---------------------------------------------------------------- stones, crumbs
RAMP = [(0, (.050, .052, .055)), (.22, (.120, .120, .118)), (.48, (.165, .160, .150)), (.66, (.175, .125, .098)), (.82, (.095, .088, .074)), (.95, (.33, .31, .28)), (1, (.38, .36, .33))]


def stone(i, h):
    lods = []
    for n in (17, 9): s = split(hull(i, n, .62)); N = unit(face_normals(s.V, s.F)).repeat(3, 0); mid = s.V.reshape(-1, 3, 3).mean(1).repeat(3, 0); c = hsv(mix(1 - .38 * (1 - smooth(noise(mid + i, 1.7, 4, i), .35, .70)), np.zeros(3), ramp(h, RAMP)), .5, 1.05, 1.35); lods.append((s, N, c, .34, 0))
    return lods


for i in range(10): variant(f"stone_{i}", "stone", stone(i, ((i * 7) % 10 + .5) / 10))
AGG = Image.open(os.path.join(FILM, "assets", "tex", "road_agg_c.png")).convert("RGB"); AGG = linear(np.asarray(AGG.resize((512, 512), Image.BOX), np.float32) / 255)
for j, i in enumerate((20, 22, 25)):
    lods = []
    for sub, chip in ((1, .045), (0, .02)): s = split(hull(i, 14 if sub else 11, .50, sub, chip)); N = unit(face_normals(s.V, s.F)).repeat(3, 0); g = np.random.default_rng(i); t = AGG[g.integers(0, 512, len(N) // 3), g.integers(0, 512, len(N) // 3)].repeat(3, 0); lods.append((s, N, hsv(mix(smooth(N[:, 2], .35, .75), (.018, .0165, .015), t), .5, .9, .55), .28, 0))
    variant(f"crumb_{j}", "crumb", lods)
# ---------------------------------------------------------------- mud, twigs, spruce tips
for j, i in enumerate((0, 2, 3)):
    lods = []
    for fine in (1, 0): s = RL.mud(i, fine, None, None); N = smooth_normals(s.V, s.F); lods.append((s, N, mix(noise(s.V, 2.2, 5, i), (.020, .0135, .008), (.072, .050, .030)), .30, 0))
    variant(f"mud_{j}", "mud", lods)
for j, (i, r) in enumerate(((0, .15), (1, .85), (3, .5), (5, .7))):
    lods = []
    for fine in (1, 0): s = RL.twig(i, None, None, fine); N = smooth_normals(s.V, s.F); lods.append((s, N, mix(smooth(noise(s.V, 9, 4, i), .42, .66), mix(r, (.030, .021, .015), (.070, .052, .038)), (.120, .118, .100)), .32, 0))
    variant(f"twig_{j}", "twig", lods)
for j, (i, r) in enumerate(((0, .2), (1, .62), (2, .9))):
    lods = []
    for fine in (1, 0): s = split(RL.spray(i, None, None, fine)); N = unit(face_normals(s.V, s.F)).repeat(3, 0); N = unit(np.where(N[:, 2:] < 0, -N, N) + .5 * UP); q = np.random.default_rng(i).random(len(N) // 12 + 1).repeat(12)[:len(N)]; lods.append((s, N, mix(smooth(r + (q - .5) * .3, .40, .60), (.022, .040, .013), (.095, .050, .021)), .30, 0))
    variant(f"spray_{j}", "spray", lods)


# ---------------------------------------------------------------- sprouts of grass, moss
def sprout(i, r):
    lods = []
    for lod, (n, wide) in enumerate(((15, 1.0), (9, 1.35), (6, 1.9))):
        s = RL.tuft(i, 15, None, None); q = np.random.default_rng(50 + i).random(15); keep = np.argsort(np.random.default_rng(70 + i).random(15))[:n]; V, uv = s.V.reshape(15, 8, 3)[keep], s.uv.reshape(15, 8, 2)[keep]; c = V.reshape(n, 4, 2, 3).mean(2, keepdims=True); V = (c + (V.reshape(n, 4, 2, 3) - c) * wide); t = uv[:, :, 1].reshape(n, 4, 2)
        if lod == 2: V, t = V[:, [0, 2, 3]], t[:, [0, 2, 3]]
        k = V.shape[1]; f = np.array([(2 * j, 2 * j + 1, 2 * j + 3) for j in range(k - 1)] + [(2 * j, 2 * j + 3, 2 * j + 2) for j in range(k - 1)]); F = (f[None] + 2 * k * np.arange(n)[:, None, None]).reshape(-1, 3); V = V.reshape(-1, 3); t = t.reshape(-1); N = smooth_normals(V, F); N = unit(np.where(N[:, 2:] < 0, -N, N) + .6 * UP); Q = q[keep].repeat(2 * k)
        c = mix(smooth(r * .55 + Q * .45, .30, .78), (.030, .056, .0095), (.215, .155, .055)); lods.append((Shape(V, F), N, mix(smooth(t, .0, .55), hsv(c, .5, .9, .45), c), .30, t ** 1.5))
    return lods


for i in range(6): variant(f"sprout_{i}", "sprout", sprout(i, ((i * 5) % 6 + .5) / 6))
for j, (i, r) in enumerate(((0, .15), (1, .85), (3, .5))):
    s = RL.cushion(i, None, None); k = np.concatenate([np.arange(13) + 13 * a for a in (1, 3, 5)]); lods = []
    for V, F in ((s.V, s.F), (s.V[k], RL.quads(3, 13, True))): z = Shape(V, F); N = smooth_normals(V, F); N = np.where(N[:, 2:] < 0, -N, N); lods.append((z, N, mix(smooth(noise(V, 3.0, 5, i), .32, .70), (.009, .015, .004), mix(r, (.060, .082, .016), (.034, .062, .013))), .85, 0))
    variant(f"moss_{j}", "moss", lods)

# ================================================================ pack
UNTIL = dict(leaf=(14, 1.8), stone=(9, .9), crumb=(20, 1.5), mud=(30, 2), twig=(40, 3), spray=(45, 2.5), sprout=(16, 5, 1.1), moss=(25, 2))     # pixels (1920 wide, 66 degrees) at which the next step takes over; at the last the thing may vanish (flat things are a tenth as high there)
dt = np.dtype([("p", "<u2", 4), ("n", "i1", 2), ("ao", "u1"), ("tr", "u1"), ("c", "u1", 4), ("uv", "<f2", 2)]); vb, ib, meta, nv, ni = [], [], {}, 0, 0
for name in order:
    q = items[name]; kind = q["kind"]; A = np.concatenate([l[0] for l in q["lods"]]); lo = A.min(0); size = np.maximum(A.max(0) - lo, 1e-5); lods = []; long = max(size)
    for (V, F, N, col, ro, fl, ao), px in zip(q["lods"], UNTIL[kind]):
        a = np.zeros(len(V), dt); a["p"][:, :3] = unorm((V - lo) / size, 16); a["p"][:, 3] = unorm(np.clip(fl, 0, 1), 16); a["n"] = snorm(oct_encode(N), 8); a["ao"] = unorm(np.clip(ao, 0, 1), 8); a["c"][:, :3] = unorm(srgb(col), 8); a["c"][:, 3] = unorm(ro, 8); vb.append(a); ib.append(F.reshape(-1).astype(np.uint32) + nv)
        lods.append(dict(tris=len(F), until=round(float(long * FOCAL / px), 1), parts=[dict(mat="leaf", zlo=round(float(V[:, 2].min()), 4), zhi=round(float(V[:, 2].max()), 4), first=ni, count=int(F.size))])); nv += len(V); ni += F.size
    meta[name] = dict(kind=kind, height=round(float(size[2]), 4), radius=round(float(np.hypot(A[:, 0], A[:, 1]).max()), 4), lo=[round(float(x), 6) for x in lo], size=[round(float(x), 6) for x in size], lods=lods, impostor=None)
note = "Vertex format and meta.variants as in veg.pack. All parts are mat leaf: two-sided, only vertex colours, no texture (uv = 0), translucency 0. Colours are those of wet things. until: distance in m for scale 1 (times the scale of the instance); beyond the last until the thing covers less than half a pixel and may be left out. Flexibility only for sprouts."
publish("litter.pack", dict(variants=meta, note=note), dict(vb=np.concatenate(vb).view(np.uint8).reshape(-1, 20), ib=np.concatenate(ib)), dict(vb="vertex", ib="index"))
for k in BASE: n = [m for m in meta if meta[m]["kind"] == k]; print(f"{k:7s}{len(n):3d} shapes, triangles", [round(np.mean([meta[m]['lods'][l]['tris'] for m in n])) for l in range(len(meta[n[0]]['lods']))], "until", [round(np.mean([meta[m]['lods'][l]['until'] for m in n]), 1) for l in range(len(meta[n[0]]['lods']))], "sky visibility", np.round(np.mean([items[m]['lods'][0][6].mean() for m in n]), 2))

# ================================================================ places
rec = {}; env_scene.instancer = lambda name, objs, p, rot, scale, choice, col=None: rec.setdefault(name[5:], []).append((np.asarray(p), np.array(rot), np.asarray(scale), np.asarray(choice), len(objs)))
ter = road_mat.Terrain(0, R.L); shape = lambda s, d: road_mat.shape(s, d, ter); RL.stone = lambda name, i, *a, **k: hull(i, 9, .6); RL.materials = lambda: dict.fromkeys(("leaf", "needle", "spray", "twig", "stone", "mud", "crumb", "grass", "moss")); RL.build(0, R.L, (0, R.L), None, shape); keep = dict(rec); rec.clear()
for a in np.arange(0, R.L, 128): RL.build(a, min(a + 128, R.L), (a, min(a + 128, R.L)), None, shape)                                 # the cushions of moss exist only in the film's short shots
keep["moss"] = [tuple(np.concatenate([q[k] for q in rec["moss"]]) for k in range(4)) + (5,)]
out = {}; classes = []
for kind in BASE:
    p, rot, size, pick, n = keep[kind][0]; names = [m for m in meta if meta[m]["kind"] == kind]; rot = rot.copy()
    if kind == "leaf": back = rot[:, 1] > np.pi / 2; rot[back] = rot[back] * [-1, 1, 1] - [0, np.pi, 0]; h = np.random.default_rng(3).integers(0, len(BACK), len(p)); v = np.where(back, 16 + h, pick)                # upside down: the shape itself is turned over
    else: v = np.random.default_rng(3).integers(0, len(names), len(p)) if len(names) != n else pick
    from film import sd
    s, d = sd(p[:, :2]); t = np.percentile(np.abs(rot[:, :2]), 98 if kind == 'leaf' else 99.5); c = "litter_" + kind; classes.append(c); out.update({c + "|p": p, c + "|rot": rot, c + "|scale": size / BASE[kind], c + "|pick": v, c + "|s": s, c + "|d": d, c + "|variants": np.array(names), c + "|tilt": round(float(max(t / 7, .012)), 4)}); print(f"{c:15s}{len(p):6d}  scale {np.min(size / BASE[kind]):.2f} … {np.max(size / BASE[kind]):.2f}  tilt step {out[c + '|tilt']}")
np.savez_compressed(os.path.join(BUILD, "litter.npz"), classes=np.array(classes), **out); print(sum(len(out[c + "|p"]) for c in classes), "things on the road,", nv, "vertices", ni // 3, "triangles in all shapes")
