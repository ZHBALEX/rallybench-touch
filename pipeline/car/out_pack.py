"""Step 8: the files of the game (formats: docs/ASSETS.md). Plain Python with numpy, scipy and Pillow.

Reads mesh.npz, atlas.npz, bake_*.exr, lamp_*.exr, prt_*.exr, ground_ao.exr; writes into BUILD_DIR/car_out/out: exterior.raw.pack (squeeze it with pipeline/lib/squeeze.mjs), exterior_base / nrm / orm / emit / prt0...7.avif, ground_ao.avif.
    FILM_DIR=... BUILD_DIR=... python pipeline/car/out_pack.py -- what=geo,base,nrm,orm,prt,emit,ground q=85
Every step takes what is there: without prt_*.exr the light maps are left out."""
import json, os, re, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
from concurrent.futures import ThreadPoolExecutor
from scipy import ndimage as nd
from PIL import Image
from exr import read_exr
import pack as PK

o_ = args(what="geo,base,nrm,orm,prt,emit,ground", q=85, mix=":64", wmix=":64", size=4096, prt=2048, speed=4, filter=2); S = int(o_["size"]); OUT = path("out"); os.makedirs(OUT, exist_ok=True); WHAT = o_["what"].split(",")
m = dict(np.load(path("mesh.npz"))); names, onode = [str(n) for n in m["names"]], [str(n) for n in m["nodes"]]; bn = [base_name(n) for n in names]
TINT, DIRT = (.86, .93, .90), (.115, .088, .062)
LIGHTS = [("HEAD_LENS", "head"), ("AUX_LENS", "aux"), ("TAIL_RED_IN", "brake"), ("TAIL_RED", "rear"), ("TAIL_AMBER", "indicator"), ("CORNER_LENS", "indicator"), ("TAIL_REVERSE", "reverse"), ("REAR_FOG_LENS", "rear"), ("PLATE_LAMP_GLASS", "rear")]
WHEEL = dict(fl=(-.78, 1.23, .325), fr=(.78, 1.23, .325), rl=(-.78, -1.23, .325), rr=(.78, -1.23, .325)); ARM = dict(f=(.330, 1.225, .252), r=(.330, -1.225, .252))


def kind(n):
    """Kind of drawing, name and lamp group of an object."""
    if n.startswith("GLASS_"): return "glass", n.lower(), None
    if n.startswith("DECAL_"): return "glass", "stickers", None
    if n.startswith("MIRROR_GLASS"): return "mirror", n.lower(), None
    for k, l in LIGHTS:
        if n.startswith(k): return "lamp", l, l
    return "opaque", "", None


def node(i):
    """Game node of an object: the lower half of a strut moves with the hub, the upper half and the spring stay with the body."""
    n, q = bn[i], onode[i]
    if q.startswith("strut_"): return "hub_" + q[-2:] if n.startswith("STRUT_LO") else "body"
    if n.startswith("MUDFLAP_"): return "flap_" + n[8].lower() + ("l" if V[m["obj"] == i][:, 0].mean() < 0 else "r")
    return q


# ---------------------------------------------------------------- geometry
def tangents(P, N, uv, T, n):
    """Tangent per vertex (direction of growing u along the surface) and handedness: cross(N, T) * h points to growing v (down in the picture)."""
    e1, e2 = P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]; a, b = uv[T[:, 1]] - uv[T[:, 0]], uv[T[:, 2]] - uv[T[:, 0]]; det = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]; sg = np.sign(det)[:, None]; w = np.sqrt(np.linalg.norm(np.cross(e1, e2), axis=1))[:, None]
    tu = (e1 * b[:, 1:2] - e2 * a[:, 1:2]) * sg; tv = (e2 * a[:, 0:1] - e1 * b[:, 0:1]) * sg; tu = tu / np.maximum(np.linalg.norm(tu, axis=1, keepdims=True), 1e-20) * w; tv = tv / np.maximum(np.linalg.norm(tv, axis=1, keepdims=True), 1e-20) * w; A, B = np.zeros((n, 3)), np.zeros((n, 3))
    for k in range(3): np.add.at(A, T[:, k], tu); np.add.at(B, T[:, k], tv)
    A -= N * (A * N).sum(1, keepdims=True); l = np.linalg.norm(A, axis=1, keepdims=True); alt = np.cross(N, np.where(np.abs(N[:, 2:3]) < .9, (0, 0, 1), (1, 0, 0))); A = np.where(l > 1e-12, A / np.maximum(l, 1e-20), alt / np.maximum(np.linalg.norm(alt, axis=1, keepdims=True), 1e-20)); return A, np.where((np.cross(N, A) * B).sum(1) >= 0, 1, -1)


def oct_decode(q): z = 1 - np.abs(q).sum(1); s = np.where(q >= 0, 1.0, -1.0); xy = np.where(z[:, None] < 0, (1 - np.abs(q[:, ::-1])) * s, q); v = np.concatenate([xy, z[:, None]], 1); return v / np.linalg.norm(v, axis=1, keepdims=True)


def morton(c):
    c = c - c.min(0); q = (c / max(c.max(), 1e-9) * 1023).astype(np.uint64); o = np.zeros(len(c), np.uint64)
    for b in range(10):
        for a in range(3): o |= ((q[:, a] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3 * b + a)
    return np.argsort(o, kind="stable")


V, N, uv, I0, I1, O0, O1, hero = (m[k] for k in ("V", "N", "uv", "I0", "I1", "O0", "O1", "hero")); V = V.astype(float); N = N.astype(float); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-20; K = [kind(n) for n in bn]; nodes_o = [node(i) for i in range(len(bn))]
TAN, HAND = tangents(V, N, uv.astype(float), np.vstack([I0, I1]), len(V)); FRONT = int((I0[:, 0] < I1.min()).sum()); QN, QT = np.round(PK.oct_encode(N) * 32767).astype(np.int16), np.round(PK.oct_encode(TAN) * 127).astype(np.int8)      # second sides (out_lod.py) come last and share the texels of the front


def frame_of(n):
    """Pivot and note of a node."""
    c = n[-2:]; s = -1 if c.endswith("l") else 1
    if n.startswith(("wheel_", "hub_")): return WHEEL[c]
    if n.startswith("arm_"): x, y, z = ARM[c[0]]; return (s * x, y, z)
    if n.startswith("flap_"): k = np.isin(m["obj"], [i for i in range(len(bn)) if nodes_o[i] == n]); q = V[k]; t = q[q[:, 2] > q[:, 2].max() - .004]; return (0.0, float(t[:, 1].mean()), float(q[:, 2].max()))
    return (0.0, 0.0, 0.0)


def geometry():
    order = ["body"] + [f"{a}_{c}" for a in ("wheel", "hub", "arm", "flap") for c in ("fl", "fr", "rl", "rr")]; T, nodes = [], []; rk = dict(opaque=0, mirror=1, lamp=2, glass=3); at = 0; no0, no1 = np.array([nodes_o[i] for i in O0]), np.array([nodes_o[i] for i in O1])
    for nd_ in order:
        draws = []
        for lod, (I, O, no) in enumerate(((I0, O0, no0), (I1, O1, no1))):
            k = no == nd_; idx = np.nonzero(k)[0]
            if not len(idx): continue
            key = [K[O[i]] for i in idx]; lab = np.array([f"{rk[a]}|{a}|{b}|{c or ''}" for a, b, c in key]); h = hero[idx] if lod == 0 else np.zeros(len(idx), bool)
            for q in sorted(set(lab.tolist()), key=lambda s: (s.split("|")[0], s.split("|")[2] == "stickers", s)):
                _, a, b, c = q.split("|"); j = lab == q
                for hh in ((True, False) if a == "opaque" and lod == 0 else (None,)):
                    j2 = j & (h == hh) if hh is not None else j
                    if not j2.any(): continue
                    t = I[idx[j2]]; t = t[morton(V[t].mean(1))]; e = dict(kind=a, first=at * 3, count=len(t) * 3, hero=int(hh if hh is not None else h[j2].any()), lod=lod, name=(b or nd_) + ("_far" if lod else "_rest" if hh is False else ""))
                    if a == "lamp": e.update(light=c, strength=float(STRENGTH.get(c, 1)))
                    if a == "glass": e["tint"] = [1, 1, 1] if b == "stickers" else list(TINT)
                    draws.append(e); T.append(t); at += len(t)
        if draws: nodes.append(dict(name=nd_, parent=None, draws=draws))
    # the rear wheels are the front ones, moved
    by = {n["name"]: n for n in nodes}
    for a, b in (("wheel_rl", "wheel_fl"), ("wheel_rr", "wheel_fr")): nodes.insert(nodes.index(by[b]) + 1, dict(name=a, parent=None, draws=[dict(d, name=d["name"].replace(b, a), hero=0) for d in by[b]["draws"]], same=b))
    T = np.concatenate(T); used, first = np.unique(T.ravel(), return_index=True); vn = np.array([order.index(nodes_o[i]) for i in m["obj"][used]]); o = np.lexsort((first, vn)); used = used[o]; vn = vn[o]; new = np.full(len(V), -1); new[used] = np.arange(len(used)); T = new[T].astype(np.uint32); P = V[used]; pos = np.zeros((len(P), 4), np.uint16); far = {}
    for n in nodes:
        src = n.pop("same", n["name"]); k = vn == order.index(src); lo, hi = P[k].min(0), P[k].max(0); size = np.maximum(hi - lo, 1e-4); pos[k, :3] = np.round((P[k] - lo) / size * 65535); d = np.array(frame_of(n["name"])) - np.array(frame_of(src)); r = lambda a: [round(float(x), 6) for x in a]
        n.update(lo=r(lo + d), size=r(size), pivot=r(frame_of(n["name"])), axes=[[1, 0, 0], [0, 1, 0], [0, 0, 1]])
    vb = np.zeros((len(P), 20), np.uint8); vb[:, :8] = pos.view(np.uint8).reshape(-1, 8); vb[:, 8:12] = QN[used].view(np.uint8).reshape(-1, 4); vb[:, 12:14] = QT[used].view(np.uint8).reshape(-1, 2); vb[:, 14] = (HAND[used] * 127).astype(np.int8).view(np.uint8); vb[:, 16:] = np.round(np.clip(uv[used], 0, 1) * 65535).astype(np.uint16).view(np.uint8).reshape(-1, 4)
    drawn = [sum(d["count"] // 3 for n in nodes for d in n["draws"] if d["lod"] == l) for l in (0, 1)]; sc = {k: v for k, v in json.load(open(path("scales.json"))).items()} if os.path.exists(path("scales.json")) else {}
    meta = dict(set="exterior", nodes=nodes, triangles=dict(lod0=drawn[0], lod1=drawn[1]), atlas=S, **sc,
        normals="The light maps (prt) are baked for the smooth surface without the bump of the material; the bump and the shape that was lost with the triangles are in exterior_nrm. Frame: N = normalize(n), T = normalize(t - N*dot(N,t)), B = cross(N,T)*handedness, n = normalize(T*x + B*y + N*z), x,y = 2*rg-1.",
        glass="Draws of kind glass (panes and the stickers on them) are single outer sheets, draw them from both sides after the opaque parts: orm.r = coverage c by dirt or print, base = colour of the dirt / print, out = base * light * c + reflection, what is behind is multiplied by tint * (1 - c).",
        lamps="Draws of kind lamp: base = look of the lens with the lamp off (what lies behind the glass included, seen from the usual side), coat 1. Lit: add emit (sRGB) * emitScale * switch of the light (0..1). Every light is scaled to 1 in emit, the rear light to .62; lampStrength = radiance of the brightest texel in the film.",
        coat="Opaque draws: orm.r = clear coat that is free of mud, its roughness = .04 + .65 * (1 - orm.r).",
        inside="Sheets that can be seen from behind (inner side of bumpers and arches, exhaust) have a second set of triangles .4 mm behind the first, turned round, with the texels of the front; painted panels use one dark texel. Everything can be drawn with back faces left out.",
        suspension="wheel_xx: turn about X (pivot = wheel centre) and move with the hub. hub_xx: steer about Z, move up by the heave. arm_xx: turn about Y through its pivot by asin(heave / 0.37) (left side: +, right side: -). flap_xx: mud flaps, may swing about X. Rear wheels use the triangles of the front wheels.",
        wheelRadius=.325)
    PK.write_pack(os.path.join(OUT, "exterior.raw.pack"), meta, dict(vb=vb, ib=T.reshape(-1)), dict(vb="vertex", ib="index")); log("geometry", len(P), "vertices, drawn triangles", drawn, "nodes", [(n["name"], len(n["draws"])) for n in nodes])


# ---------------------------------------------------------------- pictures
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)


def save(name, a): p = os.path.join(OUT, name + ".avif"); Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)).save(p, quality=int(o_["q"]), subsampling="4:4:4", speed=int(o_["speed"])); log(name, a.shape, round(os.path.getsize(p) / 1e6, 2), "MB")


def fill(a, ok, near=6):
    """Colours of the charts run on into the gaps: the nearest texel first, further away a smooth mean."""
    d, i = nd.distance_transform_edt(~ok, return_indices=True); b = a[i[0], i[1]]; far = d > near
    if not far.any(): return b
    c, w = np.where(far[..., None], 0, b).astype(np.float32), (~far).astype(np.float32)[..., None]; lv = []
    while c.shape[0] > 1: lv.append((c, w)); h = c.shape[0] // 2; c = c.reshape(h, 2, h, 2, -1).sum((1, 3)); w = w.reshape(h, 2, h, 2, 1).sum((1, 3)); c, w = np.where(w > 0, c / np.maximum(w, 1e-9), 0), np.minimum(w, 1)
    for c0, w0 in reversed(lv): c = np.repeat(np.repeat(c, 2, 0), 2, 1); c = np.where(w0 > 0, c0, c)
    return np.where(far[..., None], c, b)


def cover(size, grow=0.0):
    """Which triangle of level 0 lies on every texel: (triangle or -1, b1, b2). Texels just outside get the nearest edge."""
    t, b = np.full((size, size), -1, np.int32), np.zeros((size, size, 2), np.float32); P = uv[I0[:FRONT]] * size
    for g in ((grow, 0.0) if grow else (0.0,)):
        for i, x, y, b1, b2 in raster(P, size, size, grow=g): t[y, x] = i; b[y, x, 0] = b1; b[y, x, 1] = b2
    return t, b


def at(q, t, b): """Vertex data (n, k) on the texels.""" ; i = I0[t]; return q[i[:, 0]] * (1 - b[:, :1] - b[:, 1:]) + q[i[:, 1]] * b[:, :1] + q[i[:, 2]] * b[:, 1:]


STRENGTH = {}; scales = json.load(open(path("scales.json"))) if os.path.exists(path("scales.json")) else {}
OLD = json.loads(json.dumps(scales)); need = {"base", "nrm", "orm", "emit"} & set(WHAT)
if need: tri, bar = cover(S, 2.0); on = tri >= 0; KIND = np.array([dict(opaque=0, mirror=1, lamp=2, glass=3)[k[0]] for k in K]); KO = KIND[O0]; kt = np.zeros((S, S), np.int8); kt[on] = KO[tri[on]]; log("texels of the game mesh", round(float(on.mean()), 3))
if "base" in need:
    a = read_exr(path("bake_base.exr")); ok = a[..., 3] > .2; c = a[..., :3].copy()
    if os.path.exists(path("lamp_off.exr")): l = read_exr(path("lamp_off.exr")); k = (kt == 2) & (l[..., 3] > 0); c[k] = np.clip(l[k][:, :3], 0, .9)
    save("exterior_base", srgb(fill(c, ok)))
if "nrm" in need:
    a = read_exr(path("bake_nrm.exr")); ok = read_exr(path("bake_base.exr"))[..., 3] > .2; n = a[..., :3] * 2 - 1; k = on & ok; t, b = tri[k], bar[k]; g = at(oct_decode(QN / 32767.0), t, b); g /= np.linalg.norm(g, axis=1, keepdims=True); q = at(oct_decode(QT / 127.0), t, b); q -= g * (q * g).sum(1, keepdims=True); q /= np.linalg.norm(q, axis=1, keepdims=True) + 1e-20; w = np.cross(g, q) * HAND[I0[t, 0]][:, None]; v = n[k]; l = np.linalg.norm(v, axis=1, keepdims=True); v = np.where(l > .2, v / np.maximum(l, 1e-9), g)
    x, y, z = (v * q).sum(1), (v * w).sum(1), (v * g).sum(1); bad = z < .12; r = np.hypot(x, y); f = np.where(bad, .992 / np.maximum(r, 1e-6), 1); r3 = np.zeros((S, S, 3), np.float32); r3[k] = np.stack([x * f * .5 + .5, y * f * .5 + .5, np.ones(len(x))], 1); log("normals against the mesh: mean angle", round(float(np.degrees(np.arccos(np.clip(z, -1, 1))).mean()), 2), "deg, turned away", round(float(bad.mean()), 5))
    # the flaps of the game are new sheets: the old ones do not shade them
    if os.path.exists(path("bake_ao.exr")): ao = np.clip(read_exr(path("bake_ao.exr"))[..., 0], 0, 1); flap = np.zeros((S, S), bool); flap[on] = np.array([n.startswith("MUDFLAP") for n in bn])[O0[tri[on]]]; ao = np.where(flap, 1, np.where(ok, fill(ao[..., None], ao > 0, 99)[..., 0], 0)); p = int(o_["prt"]); f = S // p; s = lambda x: x.reshape(p, f, p, f).sum((1, 3)); lo = s(ao) / np.maximum(s(ok.astype(np.float32)), 1); lo = np.repeat(np.repeat(lo, f, 0), f, 1); r3[..., 2] = np.clip(ao / np.maximum(lo, .05), 0, 1)
    save("exterior_nrm", fill(r3, k))
if "orm" in need:
    a, c = read_exr(path("bake_orm.exr"))[..., :3].copy(), read_exr(path("bake_cov.exr")); ok = read_exr(path("bake_base.exr"))[..., 3] > .2; g = kt == 3; a[..., 0] = np.where(g, c[..., 0], a[..., 0]); a[kt == 2] = (1, .05, 0); log("clear coat roughness (mean, 5 %, 95 %) on the paint", c[..., 1][ok & ~g & (a[..., 0] > .1)].mean().round(3), np.percentile(c[..., 1][ok & ~g & (a[..., 0] > .1)], [5, 95]).round(3)); save("exterior_orm", fill(a, ok))
if "emit" in need and os.path.exists(path("lamp_on.exr")):
    a = read_exr(path("lamp_on.exr")); e = np.zeros((S, S, 3), np.float32); ok = np.zeros((S, S), bool); lab = np.array([K[i][2] or "" for i in range(len(K))])
    for l in sorted(set(lab.tolist()) - {""}):
        k = np.zeros((S, S), bool); k[on] = (lab == l)[O0[tri[on]]]; k &= a[..., 3] > 0
        if not k.any(): continue
        v = a[k][:, :3]; s = max(float(np.percentile(v.max(1), 99.7)), 1e-3); scales.setdefault("lampStrength", {})[l] = round(s, 4); e[k] = v / s; ok |= k; log("lamp", l, "strength", round(s, 2), "mean colour", (v.mean(0) / s).round(3))
    # red lamps: the film lights their chambers evenly. Here the bulb is the brightest spot and every rib of the glass shows a small picture of it (thin prism: the look inside is bent by half the tilt of the surface)
    bent = read_exr(path("bake_nrm.exr"))[..., :3] * 2 - 1
    for i, q in enumerate(bn):
        if not q.startswith("TAIL_RED"): continue
        radius, low, level = (.034, .14, 1.0) if K[i][2] == "brake" else (.030, .12, .62); k = np.zeros((S, S), bool); k[on] = O0[tri[on]] == i; p = at(V, tri[k], bar[k]); c, n = p.mean(0), bent[k]; n = .0375 * n / np.maximum(np.abs(n[:, 1:2]), .35); e[k] = np.array([1, .012, .006]) * (level * (low + (1 - low) * np.exp(-((p[:, 0] - c[0] - n[:, 0]) ** 2 + (p[:, 2] - c[2] - n[:, 2]) ** 2) / radius ** 2)))[:, None]; ok |= k
    e = fill(e, ok, 4); d = nd.distance_transform_edt(~ok); e[d > 6] = 0; p = S // 2; e = e.reshape(p, 2, p, 2, 3).mean((1, 3)); scales["emitScale"] = 1.0; save("exterior_emit", srgb(e))


# ---------------------------------------------------------------- light
def smooth(a, ok, P, G, rounds):
    """Noise of the light maps: mean over neighbours on the same surface (position and normal weigh). a (h, w, 3)."""
    for r in range(rounds):
        s = 1 << r; acc, ws = a * 1.0, np.ones(a.shape[:2] + (1,), np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if not dx and not dy: continue
                sh = lambda x: np.roll(x, (dy * s, dx * s), (0, 1)); q = sh(P) - P; w = np.exp(-(q * q).sum(-1) / (2 * (.0022 * s) ** 2)) * np.clip((sh(G) * G).sum(-1), 0, 1) ** 24 * (ok & sh(ok)); w = w[..., None].astype(np.float32); acc += sh(a) * w; ws += w
        a = acc / ws
    return a


if "prt" in WHAT and os.path.exists(path("prt_body_0.exr")):
    p = int(o_["prt"]); t, b = cover(p, 1.5); k = t >= 0; Pm, Gm = np.zeros((p, p, 3), np.float32), np.zeros((p, p, 3), np.float32); Pm[k] = at(V, t[k], b[k]); Gm[k] = at(N, t[k], b[k]); Gm /= np.linalg.norm(Gm, axis=-1, keepdims=True) + 1e-9; Pm[~k] = 99
    def one(i):
        mixed = lambda n, mix: sum(read_exr(path(f"prt_{n}{t_}_{i}.exr")) * float(c) for t_, c in mix) / sum(float(c) for _, c in mix); runs = lambda k: [q.split(":") for q in o_[k].split(",")] if i < 8 else [("", 1)]; a = mixed("body", runs("mix")); w = path(f"prt_wheel_{i}.exr")      # mix, wmix = tag:samples,... of several runs (body, wheels)
        if os.path.exists(w): w = mixed("wheel", runs("wmix")); q = w[..., 3] > 0; a = np.where(q[..., None], w, a)
        else: wt = np.zeros((p, p), bool); wt[k] = np.char.startswith(np.array(nodes_o), "wheel_")[O0[t[k]]]; low = k & ~wt & (Pm[..., 2] < .5) & (np.abs(Gm[..., 0]) > .7) & (a[..., 0] > 0); a = np.where(wt[..., None], a[low].mean(0), a)      # no light for the wheels yet: the mean of the skirts
        ok = (a[..., :3].sum(-1) > 0) & k; return smooth(a[..., :3].astype(np.float32), ok, Pm, Gm, int(o_["filter"])), ok
    with ThreadPoolExecutor(4) as ex: R = list(ex.map(one, range(8)))
    if os.path.exists(path("prt_body_8.exr")): w, ok = one(8); s = sum(r[0].sum(-1) for r in R); e = (s - w[..., 0])[ok]; log("sum of the lobes against the white world: mean", round(float(s[ok].mean() / w[..., 0][ok].mean()), 4), "rms of the difference", round(float(np.sqrt((e ** 2).mean())), 4))
    sc = [max(float(r[0][r[1]][:, c].max()), 1e-4) for r in R for c in range(3)]; sc = [float(np.percentile(R[i // 3][0][R[i // 3][1]][:, i % 3], 99.99)) * 1.02 for i in range(24)]; scales["prtScale"] = [round(x, 5) for x in sc]
    def two(i): a, ok = R[i]; save(f"exterior_prt{i}", np.sqrt(np.clip(fill(a, ok, 4) / np.array(sc[i * 3:i * 3 + 3]), 0, 1)))
    with ThreadPoolExecutor(4) as ex: list(ex.map(two, range(8)))
if "ground" in WHAT and os.path.exists(path("ground_ao.exr")):
    g = read_exr(path("ground_ao.exr"))[..., 0]; g = nd.gaussian_filter(g, 1.0); h = g.shape[0]; y, x = np.mgrid[0:h, 0:h] / (h - 1); d = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)); edge = np.median(np.concatenate([g[0], g[-1], g[:, 0], g[:, -1]])); g = np.clip(g / edge, 0, 1); f = np.clip(d / .12, 0, 1); f = f * f * (3 - 2 * f); g = 1 - (1 - g) * f; log("ground: level at the border before the fade", round(float(edge), 4), "darkest", round(float(g.min()), 4)); save("ground_ao", np.repeat(g[..., None], 3, -1)); scales["groundAO"] = dict(x0=-2.25, x1=2.25, y0=-3.35, y1=3.35, note="row 0 = y1 (ahead of the car), column 0 = x0 (left)")
now = json.load(open(path("scales.json"))) if os.path.exists(path("scales.json")) else {}; now.update({k: v for k, v in scales.items() if v != OLD.get(k)}); scales = now                 # several runs may work side by side
if now: json.dump(now, open(path("scales.json"), "w"))
STRENGTH.update(scales.get("lampStrength", {}))
if "geo" in WHAT: geometry()
