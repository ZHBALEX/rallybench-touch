"""Proof pictures without a browser: the film's plant in Cycles (left, truth.py) and the levels of the game with the formulas of its shader (right), same camera, every pixel as large as on the screen.

    python pipeline/veg/look.py OUT.png name [name ...] [d=8,16] [lod=0,1] [zoom=3] [cols=2] [ev=1.6]        default: every camera of the plant with the level that the game shows there, at a change of level both
The numbers: covered area and light of the level / those of the film."""
import json, os, sys
import numpy as np
from PIL import Image
sys.dont_write_bytecode = True; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "../lib")]
import raster as R, solids as M
from build import shader, PARTS, TMP
lin = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); BG = np.array([.10, .11, .12])


def load(name):
    z = np.load(os.path.join(PARTS, name + ".npz")); m = json.loads(str(z["meta"])); vb = z["vb"]; p = vb[:, :8].copy().view(np.uint16).reshape(-1, 4) / 65535.0; o = np.clip(vb[:, 8:10].copy().view(np.int8) / 127.0, -1, 1); n = np.concatenate([o, 1 - np.abs(o).sum(1, keepdims=True)], 1); t = np.maximum(-n[:, 2:], 0); n[:, :2] += np.where(n[:, :2] >= 0, -t, t); n /= np.linalg.norm(n, axis=1, keepdims=True)
    return m, dict(P=np.array(m["lo"]) + np.array(m["size"]) * p[:, :3], w=p[:, 3], N=n, ao=vb[:, 10] / 255.0, b=vb[:, 11].astype(int), C=lin(vb[:, 12:15] / 255.0), ro=vb[:, 15] / 255.0), z["ib"].reshape(-1, 3)


def level(m, V, ib, l):
    """Triangles of level l and a function (triangles, eye) -> colour, as the vertex shader does it."""
    tr, leaf, C = [], [], V["C"].copy()
    for q in m["lods"][l]["parts"]:
        f = ib[q["first"] // 3:(q["first"] + q["count"]) // 3]; tr.append(f); leaf.append(np.full(len(f), q["mat"] == "leaf"))
        if q["mat"] != "leaf": u = np.unique(f); a = M.MEAN[M.LAYERS[q["tex"]]["name"]]; b = M.MEAN[M.LAYERS[q["tex2"]]["name"]] if "tex2" in q else a; w = ((V["b"][u] >> 3) / 31)[:, None]; C[u] = V["C"][u] * M.GAIN * (a * (1 - w) + b * w)
    f, leaf = np.concatenate(tr), np.concatenate(leaf); T = V["P"][f]; mid = T.mean(1)

    def look(q, eye):
        v = eye - mid[q]; v /= np.linalg.norm(v, axis=1, keepdims=True); g = f[q]; D, G = shader(C[g], V["N"][g], V["b"][g] / 255.0 * leaf[q][:, None], V["ao"][g], V["ro"][g], v[:, None]); s = ~leaf[q]
        if s.any(): h = g[s]; D[s], G[s] = shader(C[h], V["N"][h], V["ao"][h] * 0, V["ao"][h], V["ro"][h], v[s][:, None], "solid")
        return (D + G).mean(1)
    return T, look


def shot(T, look, c, ss=3):
    """Premultiplied picture with coverage from a camera of truth.py."""
    w, h = c["w"], c["h"]; P, Z, k = R.persp(T, np.array(c["eye"]), c["target"], c["hfov"], w * ss, h * ss); i = R.ids(P, Z, w * ss, h * ss); im = np.zeros((h * ss, w * ss, 4)); y, x = np.nonzero(i >= 0)
    if len(y): u, inv = np.unique(i[y, x], return_inverse=True); im[y, x, :3] = look(k[u], np.array(c["eye"]))[inv]; im[y, x, 3] = 1
    return im.reshape(h, ss, w, ss, 4).mean((1, 3))


def picture(im, zoom=1, ev=1.6): a = np.clip((im[..., :3] + BG * (1 - im[..., 3:])) * ev, 0, 1); a = np.where(a < .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055); return np.repeat(np.repeat((a * 255).astype(np.uint8), zoom, 0), zoom, 1)


def pairs(name, dists=None, lods=None, zoom=None, ev=1.6):
    q = json.load(open(os.path.join(TMP, "truth", "views.json")))[name]; z = np.load(os.path.join(TMP, "truth", name + ".npz")); m, V, ib = load(name); out = []; until = [l["until"] for l in m["lods"]]; until = until[:2] if m["impostor"] is not None or m["kind"] in ("birch", "pine") else until
    for k, c in enumerate(q["cams"]):
        if c["kind"] != "p" or (dists and c["d"] not in dists): continue
        first = next((i for i, u in enumerate(until) if c["d"] <= u), len(m["lods"]) - 1); show = lods or sorted({first, min(first + (c["d"] in until), len(m["lods"]) - 1)}); T0 = z[f"c{k}"].astype(float); row = [T0] + [shot(*level(m, V, ib, l), c) for l in show]; s = zoom or int(np.clip(300 / c["h"], 1, 6))
        A, L = T0[..., 3].sum(), T0[..., :3].sum((0, 1)) / T0[..., 3].sum(); info = " ".join(f"L{l} {m['lods'][l]['tris']} area {r[..., 3].sum() / A:.2f} light {np.round(r[..., :3].sum((0, 1)) / max(r[..., 3].sum(), 1e-6) / L, 2)}" for l, r in zip(show, row[1:])); bar = np.full((c["h"] * s, 4, 3), 255, np.uint8); im = []
        for r in row: im += [picture(r, s, ev), bar]
        out.append((f"{name:15s} {c['d']:3d} m  {info}", np.concatenate(im[:-1], 1)))
    return out


def field(kind, d, lods, seed=1, ss=3):
    """A meadow of one kind of plant in the distance d, drawn once per level with the same places: list of (level, picture, mean triangles). Shows whether a change of level can be seen."""
    names = sorted(f[:-4] for f in os.listdir(PARTS) if f[:-4].rsplit("_", 1)[0] == kind); D = [load(n) for n in names]; r = np.random.default_rng(seed); R0 = np.mean([m["film"].get("r", m["size"][0] / 2) for m, *_ in D]); n = int(np.clip(1.0 * 80 / (np.pi * R0 ** 2), 40, 260)); at = np.stack([r.uniform(-4, 6, n), r.uniform(-4.5, 4.5, n)], 1); who, yaw, sc = r.integers(0, len(D), n), r.uniform(0, 6.283, n), r.uniform(.8, 1.2, n); eye = np.array([-float(d), 0, 1.24]); px = d * 2 * np.tan(np.radians(33)) / 1920; top = max(m["height"] for m, *_ in D) * 1.3; w, h = int(8 / px), int((top + .45 + 5 * 1.24 / d) / px); out = []
    for l in lods:
        L = [level(m, V, ib, min(l, len(m["lods"]) - 1)) for m, V, ib in D]; Ts, Cs = [], []
        for k in range(n):
            T, look = L[who[k]]; c, s = np.cos(yaw[k]), np.sin(yaw[k]); M_ = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]); foot = np.array([*at[k], 0]); Ts.append(T @ M_.T * sc[k] + foot); Cs.append(look(np.arange(len(T)), (eye - foot) @ M_ / sc[k]))
        T, C = np.concatenate(Ts), np.concatenate(Cs); P, Z, k = R.persp(T, eye, [0, 0, (top - .45) / 2 - 1.24 * 1.0 / d], 2 * np.arctan(w / 2 * px / d), w * ss, h * ss); i = R.ids(P, Z, w * ss, h * ss); im = np.zeros((h * ss, w * ss, 4)); y, x = np.nonzero(i >= 0); im[y, x, :3] = C[k[i[y, x]]]; im[y, x, 3] = 1; out.append((l, im.reshape(h, ss, w, ss, 4).mean((1, 3)), len(T) / n))
    return out


def sheet(ims, cols):
    W = max(i.shape[1] for i in ims); rows = [ims[i:i + cols] for i in range(0, len(ims), cols)]; out = []
    for r in rows: h = max(i.shape[0] for i in r); out.append(np.concatenate([np.pad(i, ((0, h - i.shape[0]), (0, W + 8 - i.shape[1]), (0, 0)), constant_values=40) for i in r] + [np.full((h, (W + 8) * (cols - len(r)), 3), 40, np.uint8)] * (len(r) < cols), 1)); out.append(np.full((6, out[-1].shape[1], 3), 255, np.uint8))
    return np.concatenate(out)


if __name__ == "__main__":
    kw = dict(a.split("=") for a in sys.argv[2:] if "=" in a); names = [a for a in sys.argv[2:] if "=" not in a]; ims = []; nums = lambda k, f: [f(x) for x in kw[k].split(",")] if k in kw else None
    if names[0] == "field":                                                             # look.py OUT.png field kind ... d=55 lod=3,4
        for q in names[1:]:
            f = field(q, float(kw.get("d", 55)), nums("lod", int) or [3, 4]); g = [r[..., :3] + np.array([.030, .028, .016]) * (1 - r[..., 3:]) for _, r, _ in f]; row = lambda x: x.mean(1) @ [.2126, .7152, .0722]; print(f"{q:14s} L{f[0][0]} -> L{f[1][0]}: triangles {f[0][2]:.0f} -> {f[1][2]:.0f}, covered {f[0][1][..., 3].mean():.3f} -> {f[1][1][..., 3].mean():.3f}, mean picture {np.round((g[1].mean((0, 1)) / g[0].mean((0, 1)) - 1) * 100, 1)} %, mean difference of the rows {np.abs(row(g[1]) - row(g[0])).mean() / row(g[0]).mean() * 100:.1f} %"); z = int(kw.get("zoom", 3)); ims.append(np.concatenate([picture(np.concatenate([a, np.ones_like(a[..., :1])], -1), z) for a in g]))
        names = []
    for n in names:
        for t, im in pairs(n, nums("d", float), nums("lod", int), int(kw["zoom"]) if "zoom" in kw else None, float(kw.get("ev", 1.6))): ims.append(im); print(t, flush=True)
    Image.fromarray(sheet(ims, int(kw.get("cols", 1)))).save(sys.argv[1])
