"""Finished atlas pictures of the inside of the car (plain Python with numpy, scipy, pillow; needs a few GB of memory). Reads the bakes (bk_*, lt_*) and texels_<set>.npz, writes BUILD_DIR/car_in/out/<set>_*.avif
and scales_<set>.json (numbers for the meta block of the pack: run in_pack.py what=pack afterwards).
Usage: python in_tex.py [sets=cabin,driver,wheel] [what=base,orm,nrm,emit,prt,ind,fill,check] [keep=1: do not change the numbers, the pack stays valid] [raw=1: no filter]"""
import os, sys, json, time
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from scipy import ndimage as nd
BUILD = os.environ["BUILD_DIR"]; OUT = os.path.join(BUILD, "car_in"); T0 = time.time(); os.makedirs(os.path.join(OUT, "out"), exist_ok=True)
Q = dict(base=88, nrm=92, orm=85, emit=90, prt=88, ind=88, fill=90); GAP = 6


def log(*a): print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)
def args(): return dict(a.split("=", 1) if "=" in a else (a, "1") for a in sys.argv[1:])
def oct_dec(q, m): e = q.astype("f4") / m; x, y = e[..., 0], e[..., 1]; z = 1 - np.abs(x) - np.abs(y); t = np.maximum(-z, 0); n = np.stack([x - np.where(x >= 0, t, -t), y - np.where(y >= 0, t, -t), z], -1); return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


def fill(a, ok, near=GAP):
    """Colours grow over the borders of the charts: nearest texel for the first few texels, beyond that a soft mean, so that smaller mip levels stay clean."""
    a = a.astype("f4"); a = a[..., None] if a.ndim == 2 else a; d, i = nd.distance_transform_edt(~ok, return_indices=True); out = a.copy(); k = (~ok) & (d <= near + .5); out[k] = a[i[0][k], i[1][k]]; have = ok | k; L = [(np.where(have[..., None], out, 0), have.astype("f4"))]
    while L[-1][0].shape[0] > 4: c, w = L[-1]; h = c.shape[0] // 2; cw = (c * w[..., None]).reshape(h, 2, h, 2, -1).sum((1, 3)); ww = w.reshape(h, 2, h, 2).sum((1, 3)); L.append((cw / np.maximum(ww, 1e-9)[..., None], (ww > 0).astype("f4")))
    c, w = L[-1]; c = np.where(w[..., None] > 0, c, (c * w[..., None]).sum((0, 1)) / max(w.sum(), 1))
    for c1, w1 in L[-2::-1]: u = c.repeat(2, 0).repeat(2, 1); u = nd.uniform_filter(u, (3, 3, 1), mode="nearest"); c = np.where(w1[..., None] > 0, c1, u)
    return c


def save(name, a, q):
    im = Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype("u1")); p = os.path.join(OUT, "out", name + ".avif"); im.save(p + ".tmp", format="AVIF", quality=q, subsampling="4:4:4", speed=4, max_threads=8); os.replace(p + ".tmp", p); log(name, "%.2f MB" % (os.path.getsize(p) / 1e6))


def halve(a, ok):
    """Mean over the covered texels of every 2 x 2 block."""
    h = a.shape[0] // 2; w = ok.astype("f4").reshape(h, 2, h, 2).sum((1, 3)); v = np.where(ok, a, 0).reshape(h, 2, h, 2).sum((1, 3)); return v / np.maximum(w, 1), w > 0


def cavity(s, mask):
    """Occlusion within 2 cm (with the bump) in full size over the same thing in the size of the light maps: the fine part that the light maps are too coarse for."""
    f = os.path.join(OUT, f"bk_{s}_ao.npy")
    if not os.path.exists(f): return None
    b = np.load(f).astype("f4") / 255; w, ok = halve(b, mask); w = fill(w, ok)[..., 0]; up = nd.zoom(w, 2, order=1, mode="nearest", grid_mode=True); return np.clip((b + .02) / (up + .02), 0, 1)


def materials(s, what):
    mask = np.load(f"{OUT}/bk_{s}_mask.npy"); S = mask.shape[0]; J = []
    if "base" in what: J.append(lambda: save(f"{s}_base", fill(np.load(f"{OUT}/bk_{s}_base.npy") / 255.0, mask), Q["base"]))
    if "orm" in what: J.append(lambda: save(f"{s}_orm", fill(np.load(f"{OUT}/bk_{s}_orm.npy") / 255.0, mask), Q["orm"]))
    if "emit" in what:
        e = np.load(f"{OUT}/bk_{s}_emit.npy").astype("f4"); m = float(e.max())
        if m > .02 and s == "cabin": sc = json_scale(s, emitScale=round(m, 4)); c = np.clip(e / m, 0, 1); J.append(lambda: save(f"{s}_emit", fill(np.where(c < .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055), mask), Q["emit"]))
    if "nrm" in what: J.append(lambda: normal(s, mask))
    with ThreadPoolExecutor(3) as ex: [f.result() for f in [ex.submit(j) for j in J]]


def normal(s, mask):
    z = np.load(f"{OUT}/texels_{s}.npz"); i = z["id"]; ok = (i > 0) & mask; t = z["tri"][i[ok].astype("i8") - 1].astype("i8"); y, x = np.nonzero(ok); q = np.stack([x + .5, y + .5], 1) / mask.shape[0]; a, e, f = (z["uv"][t[:, k]].astype("f8") for k in range(3)); e -= a; f -= a; q -= a; dt = e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]; dt[np.abs(dt) < 1e-16] = 1e-16; w1 = np.clip((q[:, 0] * f[:, 1] - q[:, 1] * f[:, 0]) / dt, -1, 2); w2 = np.clip((e[:, 0] * q[:, 1] - e[:, 1] * q[:, 0]) / dt, -1, 2); w = np.stack([1 - w1 - w2, w1, w2], 1).astype("f4"); V = oct_dec(z["nrm"], 32767); G = oct_dec(z["tan"], 127); N = np.einsum("ij,ijk->ik", w, V[t]); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    T = np.einsum("ij,ijk->ik", w, G[t]); T -= N * (T * N).sum(1, keepdims=True); T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-9); B = np.cross(N, T) * z["hand"][t[:, 0]].astype("f4")[:, None]; n = oct_dec(np.load(f"{OUT}/bk_{s}_nrm.npy")[ok].astype("f4") - 32767.5, 32767.5); x, y, c = (n * T).sum(1), (n * B).sum(1), (n * N).sum(1)
    log(s, "normals: turned more than 60 degrees against the reduced mesh %.3f %%" % (100 * (c < .5).mean()), "mean angle %.1f" % np.degrees(np.arccos(np.clip(c, -1, 1))).mean()); c = np.maximum(c, .08); l = np.sqrt(x * x + y * y + c * c); a = np.zeros(mask.shape + (3,), "f4"); a[..., 2] = 1; a[..., :2] = .5; a[ok, 0] = x / l * .5 + .5; a[ok, 1] = y / l * .5 + .5
    k = cavity(s, mask); a[..., 2] = 1 if k is None else np.where(np.isfinite(k), k, 1); save(f"{s}_nrm", fill(a, ok), Q["nrm"])


def json_scale(s, **k):
    p = f"{OUT}/scales_{s}.json"; d = json.load(open(p)) if os.path.exists(p) else {}; d.update(k); json.dump(d, open(p, "w")); return d


HEAD = .85          # share of the light without the seat for everything that turns with the head: the seat's shadow would turn with it and lie bare as a dark patch


def guides(s, n):
    """What the noise filter must respect, at the size of the light pictures: chart, unit normal (without the bump), log of the occlusion."""
    c = np.load(f"{OUT}/charts_{s}.npz"); N = np.load(f"{OUT}/bk_{s}_smooth.npy"); f = N.shape[0] // n; N = oct_dec(N[f // 2::f, f // 2::f].astype("f4") * 2 - 65535, 65535); a = np.load(f"{OUT}/bk_{s}_ao.npy").astype("f4") / 255; f = a.shape[0] // n; a = a.reshape(n, f, n, f).mean((1, 3)); return c["chart"].astype("i4"), c["head"], N, np.log(a + .04)


def quiet(X, C, N, G, ok, steps=(1, 2, 4), edge=(.6, .35, .2)):
    """Edge-keeping mean (a-trous, 5 x 5 taps per round, wider each time) of X [h, w, channels]: only texels of the same chart with nearly the same normal, occlusion and brightness count. Texels without light get that of their neighbours."""
    h, w, c = X.shape; K = np.array([1, 4, 6, 4, 1], "f4") / 16; X = np.where(ok[..., None], np.maximum(np.nan_to_num(X), 0), 0).astype("f4"); V = np.where(ok, C, -1)
    for st, e in zip(steps, edge):
        p = 2 * st; Xp = np.pad(X, ((p, p), (p, p), (0, 0))); Vp = np.pad(V, p, constant_values=-1); Np = np.pad(N, ((p, p), (p, p), (0, 0))); Gp = np.pad(G, p); S = X.mean(-1); m = np.where(V > 0, 1, 0).astype("f4"); S = np.where(V > 0, S, 0); S = nd.uniform_filter(S, 3) / np.maximum(nd.uniform_filter(m, 3), 1e-6); L = np.log(S + 1e-3 * float(S.mean()) + 1e-12); Lp = np.pad(L, p); out = np.zeros_like(X); have = np.zeros((h, w), bool)

        def rows(y0):
            y1 = min(y0 + 64, h); acc = np.zeros((y1 - y0, w, c), "f4"); ws = np.zeros((y1 - y0, w), "f4"); C0, N0, G0, L0, ok0 = C[y0:y1], N[y0:y1], G[y0:y1], L[y0:y1], V[y0:y1] > 0
            def tap(a, b): q = (slice(y0 + p + a * st, y1 + p + a * st), slice(p + b * st, p + b * st + w)); return Xp[q], (K[a + 2] * K[b + 2]) * (Vp[q] == C0) * np.exp(-40 * np.maximum(1 - (Np[q] * N0).sum(-1), 0) - np.abs(Gp[q] - G0) / .5 - np.where(ok0, np.abs(Lp[q] - L0) / e, 0))
            x0, w0 = tap(0, 0); acc += w0[..., None] * x0; ws += w0
            for a, b in [(0, 1), (0, 2)] + [(a, b) for a in (1, 2) for b in range(-2, 3)]:                       # always both sides or none: else a slope of light would be lifted or lowered at the border of a chart
                x1, w1 = tap(a, b); x2, w2 = tap(-a, -b); m_ = np.minimum(w1, w2); w1, w2 = np.where(ok0, m_, w1), np.where(ok0, m_, w2); acc += w1[..., None] * x1 + w2[..., None] * x2; ws += w1 + w2
            out[y0:y1] = acc / np.maximum(ws, 1e-12)[..., None]; have[y0:y1] = ws > 1e-9
        with ThreadPoolExecutor(12) as ex: list(ex.map(rows, range(0, h, 64)))
        X, V = out, np.where(have & (C > 0), C, -1)
    return X, V > 0


def spots(S, C, ok, small=45, wide=9):
    """Small dark spots: the cloth under a stitch, or the inside of a fold that the reduced mesh shows a little. -> (texels that are to take the light of their neighbours, mean light around every texel)"""
    m = quiet(S[..., None], C, np.zeros((*S.shape, 3), "f4") + (0, 0, 1), np.zeros_like(S), ok, (1, 2, 4), (99, 99, 99))[0][..., 0]; d = ok & (S < .35 * m); l, n = nd.label(d, np.ones((3, 3))); size = np.bincount(l.ravel(), minlength=n + 1); bx = nd.find_objects(l); fits = np.array([False] + [size[i + 1] <= small and max(b[0].stop - b[0].start, b[1].stop - b[1].start) <= wide for i, b in enumerate(bx)]); k = fits[l]; return nd.binary_dilation(k, np.ones((3, 3))) & ok, m


def light(s, w):
    n = 1 if w == "fill" else 8; load = lambda tag="": [np.load(f"{OUT}/lt_{s}{tag}_{w}{k}.npy").astype("f4") for k in range(n)]; A = load(); ok = np.isfinite(A[0][..., 0]); S = sum(np.nan_to_num(a).sum(-1) for a in A); ok &= ~((S <= 0) & (nd.distance_transform_cdt(ok, "chessboard") <= 2)); sc = []             # texels at the border of a chart that the bake did not reach are black: they get the light of their neighbours
    if w != "ind" and "raw" not in args():
        C, hd, Nm, G = guides(s, ok.shape[0]); full = np.nan_to_num(np.concatenate(A, -1)).sum(-1)
        if s == "driver": sp, around = spots(full, C, ok); ok = ok & ~sp; log(s, w, "dark spots on cloth: %d texels" % sp.sum())
        X, ok2 = quiet(np.concatenate(A, -1), C, Nm, G, ok); a0, a1 = sum(np.nan_to_num(a)[ok].sum() for a in A), X[ok].sum(); log(s, w, "noise filter: light in all %.4f of before," % (a1 / a0), "mean change per texel %.2f %%" % (100 * np.abs(X - np.concatenate(A, -1))[ok].sum() / a0))
        if hd.any() and os.path.exists(f"{OUT}/lt_{s}.bare_{w}{n - 1}.npy"):
            B = np.concatenate(load(".bare"), -1); okb = np.isfinite(B[..., 0]) & ~((np.nan_to_num(B).sum(-1) <= 0) & (nd.distance_transform_cdt(ok, "chessboard") <= 2)); B, okb = quiet(B, C, Nm, np.zeros_like(G), okb); m = (HEAD * (hd & okb)).astype("f4")[..., None]; log(s, w, "head without the seat: light %.3f of before" % (B[hd].sum() / X[hd].sum())); X = X * (1 - m) + B * m
        if s == "driver": S = X.sum(-1); f = np.clip(.22 * around / np.maximum(S, 1e-9), 1, 30); X *= np.where(ok2 & ~hd, f, 1)[..., None]; log(s, w, "folds lifted: %.2f %% of the texels" % (100 * (f > 1.02)[ok2].mean()))          # no fold is darker than .22 of the cloth around it
        A = [X[..., 3 * k:3 * k + 3] for k in range(n)]; ok = ok2
    A = [np.where(ok[..., None], a, np.nan) for a in A]
    for a in A: v = np.maximum(a[ok], 0); sc += [float(max(np.quantile(v, .9999), 1e-6))] if w == "fill" else [float(max(np.quantile(v[:, c], .9999), 1e-6)) for c in range(3)]
    if "keep" in args(): sc = json.load(open(f"{OUT}/scales_{s}.json"))[w + "Scale"]; sc = sc if isinstance(sc, list) else [sc]                                  # new light for a pack that stays as it is
    else: json_scale(s, **{w + "Scale": [round(x, 7) for x in sc] if w != "fill" else round(sc[0], 7)})
    def one(k): q = np.sqrt(np.clip(np.nan_to_num(A[k]) / (np.array(sc[3 * k:3 * k + 3]) if w != "fill" else sc[0]), 0, 1)); save(f"{s}_{w}{k if w != 'fill' else ''}", fill(q, ok, 3), Q[w])
    with ThreadPoolExecutor(4) as ex: list(ex.map(one, range(n)))


def check(s):
    """Sum of the 24 lobes against the bake under an even white sky."""
    A = sum(np.load(f"{OUT}/lt_{s}_prt{k}.npy").astype("f4").sum(-1) for k in range(8)); w = np.load(f"{OUT}/lt_{s}_white0.npy").astype("f4")[..., 0]; ok = np.isfinite(A) & np.isfinite(w); a, b = A[ok], w[ok]; log(s, "sum of lobes / white: %.4f" % (a.sum() / b.sum()), "mean difference per texel %.2f %% of the mean light" % (100 * np.abs(a - b).mean() / b.mean()), "blurred 9x9: %.2f %%" % (100 * np.abs(nd.uniform_filter(np.where(ok, A - w, 0), 9)[ok]).mean() / b.mean()))


if __name__ == "__main__":
    a = args(); what = a.get("what", "base,orm,nrm,emit,prt,ind,fill,check").split(",")
    for s in a.get("sets", "cabin,driver,wheel").split(","):
        materials(s, what); [light(s, w) for w in ("prt", "ind", "fill") if w in what]
        if "check" in what: check(s)
