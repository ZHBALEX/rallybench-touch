"""Cuts the visible surface of every set into charts, flattens them and packs one atlas per set. Works on the original meshes; the reduced ones keep points and uv of the original.
Writes BUILD_DIR/car_in/atlas_<set>.npz: uv [F,3,2] f4 (0..1, v = 0 at the top, -1 = never seen), chart [F] (-1), flip [F] (corner order to be reversed), dens [charts] texels per metre.
Usage: python in_atlas.py [sets=cabin,driver,wheel] [preview=1]"""
import in_lib as I, numpy as np, json, math
from in_lib import OUT, SETS, log

SIZE = dict(cabin=4096, driver=4096, wheel=2048)
FILM = dict(cabin=1.10, driver=1.25, wheel=2.4)                                            # texels per pixel (2560 px wide) for everything in the film frame; the other charts share what is left
CAPS = dict(cabin=(900, 500, 140), driver=(1400, 800, 180), wheel=(2500, 1200, 200))         # wanted texels per metre at most when only a turned head sees it; far turned; from outside
SPLIT, EDGE = .05, .03                                                                    # objects larger than this (m2) are cut along the border of the film frame (plus this many metres), so that the visible part can be finer
CLOTH = ("SUIT_", "GLOVE_", "SEAT_", "NECK_BAL", "BOOT_", "HARNESS", "LINER", "NECK_ROLL")


def wanted(s, need, fl): c = CAPS[s]; return np.maximum(80, np.where(fl & 1 > 0, need * FILM[s], np.where(fl & 2 > 0, np.minimum(need, c[0]), np.where(fl & 4 > 0, np.minimum(need, c[1]), np.minimum(need, c[2])))))


def enough(w, ar, ch, n, share=.85):
    """Per chart the density that is enough for 85 % of its area."""
    o = np.lexsort((w, ch)); cw = np.cumsum(ar[o]); b = np.r_[0, np.cumsum(np.bincount(ch, minlength=n))]; lo = np.r_[0, cw][b[:-1]]; ca = np.r_[0, cw][b[1:]] - lo; return np.where(ca > 0, w[o][np.minimum(b[1:] - 1, np.searchsorted(cw, lo + share * ca))], 0)


def region(P, T, F, ob, fl, ar):
    """Large objects that are only partly in the film frame: 1 = that part."""
    from scipy.spatial import cKDTree
    r = np.zeros(len(F), "i8"); c = P[T[F]].mean(1); n = int(ob.max()) + 1; a, b = np.bincount(ob, ar, n), np.bincount(ob, ar * (fl & 1 > 0), n)
    for i in np.flatnonzero((a > SPLIT) & (b > .01 * a) & (b < .97 * a)):
        k = np.flatnonzero(ob == i); v = fl[k] & 1 > 0; near = cKDTree(c[k[v]]).query(c[k], distance_upper_bound=EDGE)[0] < EDGE; r[k] = near | v
    return r


def options(s, name, area, tris):
    """smooth radius, cone, deviation, compactness, iterations, join, gap, strict, longest side"""
    r = .005 if name.startswith(CLOTH) else min(.003, .05 * math.sqrt(max(area, 1e-9))); return (r, math.radians(62), .09, .0035, 8, 1, 7, 0, SIZE[s] * .8)


def turn(uv, ch, n):
    """Smallest box around every chart -> rotation that makes its long side horizontal."""
    from scipy.spatial import ConvexHull
    o = np.argsort(ch, kind="stable"); st = np.searchsorted(ch[o], np.arange(n + 1)); R = np.zeros((n, 2)); R[:, 0] = 1
    for c in range(n):
        q = uv[o[st[c]:st[c + 1]]].reshape(-1, 2).astype("f8")
        try: h = q[ConvexHull(q).vertices] if len(q) > 3 else q
        except Exception: h = q
        e = np.roll(h, -1, 0) - h; l = np.linalg.norm(e, axis=1); e = e[l > 1e-9] / l[l > 1e-9][:, None]
        if not len(e): continue
        x = h @ e.T; y = h @ np.stack([-e[:, 1], e[:, 0]]); w, v = np.ptp(x, 0), np.ptp(y, 0); k = int(np.argmin(w * v)); d = e[k] if w[k] >= v[k] else np.array((-e[k][1], e[k][0])); R[c] = d
    return R, o, st


def main():
    a = I.args()
    for s in a.get("sets", ",".join(SETS)).split(","):
        d = np.load(f"{OUT}/src_{s}.npz"); q = json.load(open(f"{OUT}/src_{s}.json")); v = np.load(f"{OUT}/see_{s}.npz"); P, T, ob = d["P"], d["T"].copy(), d["OBJ"]; F = np.flatnonzero(v["keep"]); T[v["flip"]] = T[v["flip"]][:, ::-1]; W = I.weld(P)[T]
        p = P[T[F]]; ar = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2; g = ar > 1e-13; F, ar = F[g], ar[g]; key = ob[F].astype("i8") * 2 + region(P, T, F, ob[F], v["flag"][F], ar); g = np.argsort(key, kind="stable"); F, ar, key = F[g], ar[g], key[g]; w = wanted(s, v["need"][F], v["flag"][F]); ks, ki = np.unique(key, return_inverse=True); oa, on = np.bincount(ki, ar), np.bincount(ki)
        opts = [options(s, q["objects"][i // 2]["name"], oa[j], on[j]) for j, i in enumerate(ks)]; ch, uv, st = I.charts(P, T, W, ki, F, w, opts); n = len(st); log(s, len(F), "triangles in", len(ks), "parts ->", n, "charts; rms %.3f" % np.sqrt((np.bincount(ch, ar) * st[:, 0] ** 2).sum() / ar.sum()), "bad", {k: int((st[:, i] > t).sum()) for i, (k, t) in enumerate((("rms>.2", .2), ("flipped>1%", .01), ("stretched>5%", .05), ("double>1%", .01)))})
        ca = np.bincount(ch, ar, n); fv = v["flag"][F] & 1 > 0; dens = np.maximum(enough(w, ar, ch, n), enough(w, ar * fv, ch, n) * (np.bincount(ch, ar * fv, n) > .02 * ca))
        R, o, stt = turn(uv, ch, n); r = R[ch]; x = uv[:, :, 0] * r[:, None, 0] + uv[:, :, 1] * r[:, None, 1]; y = -uv[:, :, 0] * r[:, None, 1] + uv[:, :, 1] * r[:, None, 0]; tri = np.stack([x, y], 2)[o]; co = ch[o]; S = SIZE[s]; film = np.bincount(ch, ar * (v["flag"][F] & 1 > 0), n) > .02 * ca; af, ao = (ca * dens ** 2)[film].sum(), (ca * dens ** 2)[~film].sum(); kf = min(1, math.sqrt(.45 * S * S / af)); k = min(2.2, math.sqrt(max(.05 * S * S, .66 * S * S - af * kf ** 2) / max(ao, 1)))
        # charts of the film frame keep their size, the others grow or shrink until everything fits
        for it in range(10):
            dk = dens * np.where(film, kf, k); h, pos = I.pack(tri * dk[co][:, None, None], stt, S, maxh=S * 1.6); log("  film %.3f others %.3f -> height %d of %d" % (kf, k, h, S)); done = h <= S; uf, uo = af * kf ** 2, ao * k ** 2
            if done and (h > S * .975 or it > 7): break
            want = (uf + uo) * (min(S / h, 1.25) if h < 1e8 else .7) * (.997 if not done else 1); k = math.sqrt(max(want - uf, .1 * uo) / max(ao, 1))
        dens = dk; k = 1.0
        t = tri * (dens[co] * k)[:, None, None]; a4 = pos[co, 2][:, None].astype(int); X, Y = t[:, :, 0], t[:, :, 1]; t = np.stack([np.choose(a4, (X, -Y, -X, Y)), np.choose(a4, (Y, X, -Y, -X))], 2) + pos[co][:, None, :2]
        out = np.full((len(T), 3, 2), -1, "f4"); out[F[o]] = t / S; cf = np.full(len(T), -1, "i4"); cf[F[o]] = co; np.savez(f"{OUT}/atlas_{s}.npz", uv=out, chart=cf, flip=v["flip"], dens=(dens * k).astype("f4"), stat=st)
        used = (ca * (dens * k) ** 2).sum() / S / S; f1 = (v["flag"][F[o]] & 1 > 0) & (v["need"][F[o]] > 0); tp = (dens * k)[co][f1] / v["need"][F[o]][f1]; aa = ar[o][f1] * v["need"][F[o]][f1] ** 2; log(s, "atlas filled %.1f %%" % (used * 100), "texels per pixel in the film frame: mean %.2f, below 1: %.1f %% of the pixels" % ((tp * aa).sum() / aa.sum(), 100 * aa[tp < 1].sum() / aa.sum()))
        if "preview" in a:
            from PIL import Image
            i, _ = I.raster(out[F[o]] * 1024, 1024); rng = np.random.default_rng(1); c = rng.integers(60, 255, (n + 1, 3)).astype("u1"); im = np.where(i[..., None] > 0, c[co[np.maximum(i, 1).astype("i8") - 1]], 0).astype("u1"); Image.fromarray(im).save(f"{OUT}/atlas_{s}.png")


def reorient():
    """After a new run of in_see.py: same atlas, but the sides of the triangles as decided there (a chart always turns as a whole)."""
    for s in I.args().get("sets", ",".join(SETS)).split(","):
        z = dict(np.load(f"{OUT}/atlas_{s}.npz")); new = np.load(f"{OUT}/see_{s}.npz")["flip"]; ch = new != z["flip"]; z["uv"][ch] = z["uv"][ch][:, ::-1]; z["flip"] = new; np.savez(f"{OUT}/atlas_{s}.npz", **z); log(s, "turned", int(ch.sum()))


if __name__ == "__main__": reorient() if I.args().get("what") == "turn" else main()
