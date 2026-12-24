"""Impostors: every tree, shrub and boulder as eight pictures from the side, made from the plant of the film's cockpit shot.

    python pipeline/veg/impostor.py make [name,name | kind ...]     renders, one file each in BUILD_DIR/veg/imp
    python pipeline/veg/impostor.py pack                            pages, public/assets/veg/ (or the folder VEG_OUT)/imp_base.avif, imp_nrm.avif, imp_ao.avif, and BUILD_DIR/veg/impostors.json (build.py pack puts it into the pack)
Same light grid and colours as the geometry (build.py), so that the change from triangles to picture does not change brightness. View k is seen from the direction azimuth0 + k * 45 degrees (0 = +X, counter-clockwise),
picture x = to the right of that viewer. Colour, normal, light of a pixel are means over all that is visible in it, weighted with its light; what the means lose is put back into the sky visibility."""
import json, os, sys, time
import numpy as np
from PIL import Image
sys.dont_write_bytecode = True; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "../lib")]
import film as F, raster as R, solids as M
from build import GLOSS, LUM, OUT, TMP, Reference, shade, shader
from veg_core import nrm
IMP = os.path.join(TMP, "imp"); PAGE = 2048; SS = 3; AZ0 = np.pi / 8
HEIGHT = dict(spruce_edge=512, spruce_deep=512, pine=512, birch=448)                                                  # pixels per view, others from the distance at which they take over
PIXEL = dict(young_spruce=.026, small_birch=.024, rowan=.026, shrub=.024, sapling=.018, boulder=.024)                  # metres per pixel
KINDS = (*HEIGHT, *PIXEL)
lin = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); srgb = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-9) ** (1 / 2.4) - .055)


class Bark:
    """Texture layers, small copies: colour at texture coordinates in tiles."""
    def __init__(s, size=128): im = np.asarray(Image.open(os.path.join(OUT, "bark_base.avif")).convert("RGB")); n = len(M.LAYERS); a = lin(im / 255.0).reshape(n, 1024, 1024, 3); k = 1024 // size; s.a, s.n = a.reshape(n, size, k, size, k, 3).mean((2, 4)), size
    def at(s, name, uv): i = np.floor((uv - np.floor(uv)) * s.n).astype(int) % s.n; return s.a[M.LAYER[name], i[:, 1], i[:, 0]]


def solid_colour(bark, p, mat, P, uv, N):
    """Colour of bark, stone and log ends at points with the film's texture coordinates (v upwards, the layers hold it downwards)."""
    uv = uv * [1, -1]; z = P[:, 2]; ty = F.MAT[mat]["type"]; big = M.noise(P, 2.3, 3, p.seed); wet = ((.78 + .40 * np.clip((big - .3) / .4, 0, 1)) / .98)[:, None]
    if ty == "rock":
        a = np.argmax(np.abs(N) * [1, 1, 1.15], 1); sc = F.MAT[mat]["scale"]; q = np.where((a == 0)[:, None], P[:, [1, 2]], np.where((a == 1)[:, None], P[:, [0, 2]], P[:, [0, 1]])) * sc * [1, -1]; g = F.MAT[mat]["gain"] * F.MAT[mat]["wet"] / (F.MAT["rock"]["gain"] * F.MAT["rock"]["wet"]); return bark.at("rock", q) * g, q
    if ty == "wood_end": return bark.at("wood", .5 + uv / M.TILE["wood"][0]), None
    if mat == "log_bark": return bark.at("spruce_bark", uv) * wet * np.array(F.MAT[mat]["tint"]) * F.MAT[mat]["wet"] / F.MAT["spruce_bark"]["wet"], None
    m, f, mix, t2 = (.9, .75), 1.0, None, None
    if mat == "birch_bark": t1, t2, m = "birch_bark", "birch_foot", (.35, .6); mix = np.clip((.55 - z) * 1.4 + (big - .5) * 3, 0, 1)
    elif mat == "birch_young": q = F.MAT[mat]; t1, m, f = "birch_bark", (.25, .5), np.array(q["tint"]) * q["wet"] / F.MAT["birch_bark"]["wet"]
    elif mat == "pine_trunk": t1, t2, m = "pine_top", "pine_bark", (.45, .5); mix = np.clip(((5.8 - z) * .30 + (big - .5) * 3) * 1.5 + .5, 0, 1)
    else: t1 = "spruce_bark"
    c = bark.at(t1, uv); c = c if t2 is None else c * (1 - mix[:, None]) + bark.at(t2, uv) * mix[:, None]; k = (np.clip((m[0] - z) * 1.1 / m[0] + (M.noise(P, 9, 3, p.seed + 1) - .52) * 3.2, 0, 1) * m[1])[:, None]; return c * f * wet * (1 - k) + M.GREEN * k, None


def pictures(p):
    V, A, L = F.film_mesh(p, F.shown(p)); ref = Reference(p); T = ref.T; uv = np.concatenate([A[f] for f, _ in L]).astype(float); mats = [m for _, m in L]; own = np.concatenate([np.full(len(f), i) for i, (f, _) in enumerate(L)]); solid = np.array([F.MAT[m]["type"] in ("bark", "rock", "wood_end") for m in mats]); ro = np.array([F.rough(m) for m in mats]); bark = Bark(); moss = M.Moss(M.chunks(p)) if p.kind == "boulder" else None
    half = ref.box[0] / 1.02; z0, z1 = max(ref.lo[2], -.15 * ref.H if p.kind == "boulder" else -.10), ref.H; px = (z1 - z0) / (HEIGHT[p.kind] - 8) if p.kind in HEIGHT else PIXEL[p.kind]; h = int(np.ceil(((z1 - z0) / px + 8) / 8)) * 8; w = int(np.ceil((2 * half / px + 8) / 8)) * 8; hw = w * px / 2; zb = z0 - 2 * px if p.kind != "boulder" else z0; q = px / SS; out = []
    for k in range(8):
        a = AZ0 + k * np.pi / 4; c, s = np.cos(a), np.sin(a); f, r = np.array([c, s, 0]), np.array([-s, c, 0]); X = np.stack([T @ r, T[..., 2], T @ f], -1); P = np.stack([(X[..., 0] + hw) / q, h * SS - (X[..., 1] - zb) / q], -1); i = R.ids(P, X[..., 2], w * SS, h * SS); y, x = np.nonzero(i >= 0); t = i[y, x]
        # place on the triangle: depth and texture coordinates
        A_, B_, C_ = P[t, 0], P[t, 1], P[t, 2]; X_, Y_ = x + .5, y + .5; d = (B_[:, 0] - A_[:, 0]) * (C_[:, 1] - A_[:, 1]) - (B_[:, 1] - A_[:, 1]) * (C_[:, 0] - A_[:, 0]); d = np.where(np.abs(d) < 1e-9, 1e-9, d); v = ((X_ - A_[:, 0]) * (C_[:, 1] - A_[:, 1]) - (Y_ - A_[:, 1]) * (C_[:, 0] - A_[:, 0])) / d; u = ((B_[:, 0] - A_[:, 0]) * (Y_ - A_[:, 1]) - (B_[:, 1] - A_[:, 1]) * (X_ - A_[:, 0])) / d; bc = np.stack([1 - u - v, v, u], 1)
        z = (X[t, :, 2] * bc).sum(1); W = (T[t] * bc[..., None]).sum(1); col = ref.C[t].copy(); g = solid[own[t]]; un, inv = np.unique(t, return_inverse=True); N = ref.N[un]; N = N * np.where((N @ f)[:, None] < 0, -1, 1); lit = ref.seen(un, f)[inv]; ao = ref.light(ref.mid[un], N, ref.cls[un])[0][inv]; N, tr = N[inv], ref.t[t]
        for m_ in np.unique(own[t[g]]):
            j = np.nonzero(own[t] == m_)[0]; col[j], q2 = solid_colour(bark, p, mats[m_], W[j], (uv[t[j]] * bc[j][..., None]).sum(1), N[j])
            if q2 is not None: st = np.clip((uv[t[j]][:, :, 0] * bc[j]).sum(1) * 1.5 + (M.noise(W[j], 7, 4, p.seed) - .58) * 3.2, 0, 1)[:, None]; col[j] = col[j] * (1 - st) + bark.at("moss", q2) * st
        l = lit; lu = col @ LUM; wt = lu * l + 1e-6; cell = (y // SS) * w + x // SS; add = lambda b: np.bincount(cell, b, w * h); n = add(np.ones(len(t))); sw = add(wt) + 1e-12; mean = lambda b: add(b * wt) / sw
        C = np.stack([add(col[:, j] * l) for j in range(3)], -1) / (add(l)[:, None] + 1e-9); nv = nrm(np.stack([mean(N @ r), mean(N[:, 2]), mean(N @ f)], -1)); tt = mean(tr); rr = mean(ro[own[t]]); dz = mean(z); nw = nv[:, :1] * r + nv[:, 2:] * f + nv[:, 1:2] * np.array([0, 0, 1.0]); full = shade(nw, tt, np.ones(w * h)); want = add(lu * l) / np.maximum(n, 1); a_ = want / np.maximum((C @ LUM) * full, 1e-6); over = np.maximum(a_ / .98, 1); C = np.clip(C * over[:, None], 0, 1)
        out.append(np.concatenate([C, nv, (np.clip(a_ / over, 0, 1))[:, None], tt[:, None], rr[:, None], (dz / (2 * hw) + .5)[:, None], (n / SS ** 2)[:, None]], 1).reshape(h, w, 11))
    out = np.stack(out)
    if ref.shots:                                                                       # colour, light and gloss per height band follow the Cycles pictures
        n = len(ref.bands) - 1; zz = zb + (h - np.arange(h) - .5) * px; b = np.clip(np.searchsorted(ref.bands, zz) - 1, 0, n - 1); L = np.zeros((3, n, 7 + 3 * len(GLOSS)))
        for k in range(8):
            a = AZ0 + k * np.pi / 4; f, r = np.array([np.cos(a), np.sin(a), 0]), np.array([-np.sin(a), np.cos(a), 0]); I = out[k]; nw = I[..., 3:4] * r + I[..., 5:6] * f + I[..., 4:5] * np.array([0, 0, 1.0]); G = [shader(I[..., :3], nw, I[..., 7], I[..., 6], np.clip(1 - (1 - I[..., 8]) * x, 0, 1), f, "impostor") for x in GLOSS]; t = I[..., 7:8]; X = np.concatenate([np.ones_like(t), G[0][0], I[..., :3] * (1 + t * (F.TINT - 1))] + [g for _, g in G], -1) * I[..., 10:]
            for v in range(X.shape[-1]): L[0, :, v] += np.bincount(b, X[..., v].sum(1), n) * px * px / 8
        kc, kl, kg = (x[0] for x in ref.fit(L, ref.low)); a = out[..., 6] * ref.curve(kl, zz)[None, :, None]; over = np.maximum(a / .985, 1); out[..., 6] = a / over; out[..., :3] = np.clip(out[..., :3] * ref.curve(kc, zz)[None, :, None] * over[..., None], 0, 1); out[..., 8] = np.clip(1 - (1 - out[..., 8]) * ref.curve(kg, zz)[None, :, None], .05, 1); 
        lum = np.zeros(4)                                                               # mean light of the whole picture, as in build.level()
        for k in range(8): a = AZ0 + k * np.pi / 4; f, r = np.array([np.cos(a), np.sin(a), 0]), np.array([-np.sin(a), np.cos(a), 0]); I = out[k]; X = sum(shader(I[..., :3], I[..., 3:4] * r + I[..., 5:6] * f + I[..., 4:5] * np.array([0, 0, 1.0]), I[..., 7], I[..., 6], I[..., 8], f, "impostor")); lum += np.append((X * I[..., 10:]).sum((0, 1)), I[..., 10].sum())
        t = ref.film(ref.low).sum((0, 1)); m = np.clip(t[1:4] / t[0] / (lum[:3] / lum[3]), .5, 2); y = m @ LUM; a = out[..., 6] * y; over = np.maximum(a / .985, 1); out[..., 6] = a / over; out[..., :3] = np.clip(out[..., :3] * (m / y) * over[..., None], 0, 1)
        print(p.name, "mean", m.round(2).tolist(), "colour", kc.mean(1).round(2).tolist(), "light", kl.round(2).tolist(), "gloss", kg.round(2).tolist(), "cover", np.round(L[0, :, 0] / np.maximum(ref.film(ref.low)[..., 0].sum(0), 1e-6), 2).tolist())
    return out.astype(np.float32), dict(lo=[round(-hw, 4), round(-hw, 4), round(zb, 4)], size=[round(2 * hw, 4), round(2 * hw, 4), round(h * px, 4)], center=[0, 0, round(zb + h * px / 2, 4)], radius=round(float(np.hypot(hw, h * px / 2)), 4), views=8, azimuth0=round(AZ0, 5), pixel=round(px, 5))


def fill(I, a):
    """Colours spread into the empty pixels (push and pull), so that smaller mip levels and filtering see no black."""
    if min(a.shape) <= 1 or (a > 0).all(): return np.where(a[..., None] > 0, I, I[a > 0].mean(0) if (a > 0).any() else 0)
    h, w = a.shape; H, W_ = (h + 1) // 2, (w + 1) // 2; pa = np.pad(a, ((0, H * 2 - h), (0, W_ * 2 - w))); pI = np.pad(I, ((0, H * 2 - h), (0, W_ * 2 - w), (0, 0))); wa = pa.reshape(H, 2, W_, 2); s = wa.sum((1, 3)); d = (pI.reshape(H, 2, W_, 2, -1) * wa[..., None]).sum((1, 3)) / np.maximum(s, 1e-9)[..., None]; d = fill(d, np.minimum(s, 1)); up = np.repeat(np.repeat(d, 2, 0), 2, 1)[:h, :w]; k = np.clip(a * 4, 0, 1)[..., None]; return I * k + up * (1 - k)


def make(name):
    t0 = time.time(); p = F.plant(name); I, m = pictures(p); os.makedirs(IMP, exist_ok=True); np.savez(os.path.join(IMP, name + ".tmp.npz"), I=I.astype(np.float16), meta=json.dumps(m)); os.replace(os.path.join(IMP, name + ".tmp.npz"), os.path.join(IMP, name + ".npz")); print(f"{name:15s} {time.time() - t0:5.1f}s view {I.shape[2]}x{I.shape[1]} cover {I[..., 10].mean():.3f} ao {(I[..., 6] * I[..., 10]).sum() / I[..., 10].sum():.3f}", flush=True); return name


def cuts(alpha, levels=7):
    """Threshold of a plain alpha test for every mip level that keeps the covered area."""
    out, a = [], alpha
    for _ in range(levels):
        want = alpha.mean(); v = np.sort(a.ravel())[::-1]; k = int(np.clip(round(want * v.size), 1, v.size - 1)); out.append(round(float(np.clip((v[k - 1] + v[k]) / 2, .02, .9)), 3)); h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2; a = a[:h, :w].reshape(h // 2, 2, w // 2, 2).mean((1, 3))
        if min(a.shape) < 2: out += [out[-1]] * (levels - len(out)); break
    return out


def pack():
    items = []
    for n in F.NAMES:
        f = os.path.join(IMP, n + ".npz")
        if F.kind(n) in KINDS and os.path.exists(f): z = np.load(f); items.append((n, z["I"].astype(np.float32), json.loads(str(z["meta"]))))
    items.sort(key=lambda i: -i[1].shape[1]); pages, shelves, meta = 1, [], []; x = y = sh = 0
    for n, I, m in items:
        h, w = I.shape[1] * 2, I.shape[2] * 4
        if x + w > PAGE: x, y, sh = 0, y + sh, 0
        if y + h > PAGE: pages, x, y, sh = pages + 1, 0, 0, 0
        m.update(name=n, page=pages - 1, x=x, y=y, w=w, h=h, cut=cuts(np.concatenate(list(I[..., 10]), 1))); meta.append(m); x += w; sh = max(sh, h)
    base, nr, li = np.zeros((PAGE * pages, PAGE, 4), np.uint8), np.zeros((PAGE * pages, PAGE, 4), np.uint8), np.zeros((PAGE * pages, PAGE, 3), np.uint8); base[..., :3] = 60; nr[:] = (128, 128, 255, 128); li[:] = (128, 40, 128); u8 = lambda a: np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)
    for (n, I, _), m in zip(items, meta):
        h, w = I.shape[1:3]
        for k in range(8):
            a = I[k, ..., 10]; J = fill(I[k, ..., :10].copy(), a); y0, x0 = m["page"] * PAGE + m["y"] + (k >> 2) * h, m["x"] + (k & 3) * w; s = np.s_[y0:y0 + h, x0:x0 + w]; nv = nrm(J[..., 3:6]); base[s] = u8(np.concatenate([srgb(np.clip(J[..., :3], 0, 1)), a[..., None]], -1)); nr[s] = u8(np.concatenate([nv * .5 + .5, J[..., 9:10]], -1)); li[s] = u8(J[..., 6:9])
    to = os.environ.get("VEG_OUT", OUT); os.makedirs(to, exist_ok=True)
    for a, name, q in ((base, "imp_base", 85), (nr, "imp_nrm", 82), (li, "imp_ao", 82)): t = os.path.join(to, "." + name + ".tmp.avif"); Image.fromarray(a).save(t, quality=q, subsampling="4:4:4", speed=6); os.replace(t, os.path.join(to, name + ".avif")); print(name, a.shape, round(os.path.getsize(os.path.join(to, name + ".avif")) / 1e6, 2), "MB")
    json.dump(dict(impostors=meta, impostorPages=pages, impostorPage=PAGE), open(os.path.join(TMP, "impostors.json"), "w")); print(len(meta), "impostors", pages, "pages")


if __name__ == "__main__":
    if sys.argv[1] == "make":
        opt = dict(a.split("=") for a in sys.argv[2:] if "=" in a); want = [n for a in sys.argv[2:] if "=" not in a for n in a.split(",")]; names = [n for n in F.NAMES if F.kind(n) in KINDS and (not want or n in want or F.kind(n) in want)]; jobs = int(opt.get("jobs", 3))
        if len(names) == 1 or jobs == 1: [make(n) for n in names]
        else:
            from multiprocessing import get_context
            with get_context("spawn").Pool(jobs, maxtasksperchild=3) as pool: [None for _ in pool.imap_unordered(make, names, 1)]
    if sys.argv[1] == "pack": pack()
