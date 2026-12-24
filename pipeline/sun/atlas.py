"""Baked visibility of the sun (bake.py) to the files of the game. Plain Python with numpy and Pillow.
   BUILD_DIR=... python3 pipeline/sun/atlas.py [tag=final] [quality=70] [ground=70] [out=folder]      -> public/assets/sun/{volume.avif, ground.avif, sun.pack}
   tag=final,quick takes the first one that exists.

All boxes of a kind lie in one texture, with copied borders between them so that filtering never mixes two boxes:
  volume.avif  tiles of a picture; red, green, blue of a tile = three layers. Values are square roots (dark places keep their precision), the game squares them while it builds the 3D texture.
  ground.avif  one channel, square roots as well
  sun.pack     heights of the smoothed ground (half floats) and in the meta data the boxes, the directions and the law of the layers"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "lib")]; sys.dont_write_bytecode = True
import numpy as np
from PIL import Image
from frame import *
from pack import write_pack
Image.MAX_IMAGE_PIXELS = None
BUILD = os.path.join(os.environ["BUILD_DIR"], "sun")
LOOK = 1.2                                                                                                # solid things look so many metres ahead, because their own shadow is in the volume too
BLUR, COARSE = 16.0, 8.0                                                                                  # width of the blur and texel of the volume that the haze compares with


def baked(tags, sun, part):
    """The bake of a part, None = there is none."""
    for t in tags.split(","):
        p = f"{BUILD}/{t}_{sun}_{part}.npz"
        if os.path.exists(p): d = np.load(p); print(os.path.basename(p)); return dict(v=d["v"].astype(np.float32) / 65535, box=d["box"], z=d["z"].astype(np.float32), n=int(d["n"]) if "n" in d.files else 48)


def option(k, d): return next((type(d)(a.split("=", 1)[1]) for a in sys.argv[1:] if a.startswith(k + "=")), d)


def shelves(items, width, gap):
    """Place pictures (layers, h, w) into rows. -> (layers, H, W) array, {name: [x, y, w, h]}; borders are copies of the outermost texels."""
    x = y = row = 0; at = {}
    for k, a in items:
        h, w = a.shape[1] + 2 * gap, a.shape[2] + 2 * gap
        if x + w > width: x, y, row = 0, y + row, 0
        at[k] = [x + gap, y + gap, a.shape[2], a.shape[1]]; x += w; row = max(row, h)
    out = np.zeros((items[0][1].shape[0], y + row, width), items[0][1].dtype)
    for k, a in items: X, Y, w, h = at[k]; out[:, Y - gap:Y + h + gap, X - gap:X + w + gap] = np.pad(a, ((0, 0), (gap, gap), (gap, gap)), mode="edge")
    return out, at


def resample(v, k, n):
    """Mean over about n texels along axis k: two boxes one after the other."""
    r = max(1, int(round(n / 2 * .7))); v = np.moveaxis(v, k, 0)
    for _ in range(2): c = np.cumsum(np.pad(v, [(r + 1, r)] + [(0, 0)] * (v.ndim - 1), mode="edge"), 0, dtype=np.float64); m = 2 * r + 1; v = ((c[m:] - c[:-m]) / m).astype(np.float32)
    return np.moveaxis(v, 0, k)


def box(v, k, r):
    """Mean over 2 r + 1 texels along axis k."""
    v = np.moveaxis(v, k, 0); c = np.cumsum(np.pad(v, [(r + 1, r)] + [(0, 0)] * (v.ndim - 1), mode="edge"), 0, dtype=np.float64); m = 2 * r + 1; return np.moveaxis(((c[m:] - c[:-m]) / m).astype(np.float32), 0, k)


def quiet(v, n, reach):
    """Take the noise of the bake away (Wiener filter): n rays per value give a noise of v (1 - v) / n. Where the neighbours differ by more than that there is an edge, it stays. reach = texels per axis."""
    def soft(x):
        for k, r in enumerate(reach):
            if r: x = box(box(x, k, r), k, r)
        return x
    m = soft(v); var = np.maximum(soft(v * v) - m * m, 0); noise = m * (1 - m) / n; keep = np.maximum(var - 1.5 * noise, 0) / np.maximum(var, 1e-9); return np.clip(m + soft(keep) * (v - m), 0, 1)


def coarse(v):
    """The wide volume without detail, for the haze."""
    fu, fa = int(COARSE / WIDE[0]), int(COARSE / WIDE[1]); v = resample(resample(v, 2, BLUR / WIDE[0]), 1, BLUR / WIDE[1]); L, a, u = v.shape
    return v[:, :a // fa * fa, :u // fu * fu].reshape(L, a // fa, fa, u // fu, fu).mean((2, 4))


def avif(path, a, q):
    """a = (h, w) or (h, w, 3) in 0..1; stored as square roots."""
    b = np.round(np.sqrt(np.clip(a, 0, 1)) * 255).astype(np.uint8); Image.fromarray(b).save(path + ".tmp", "AVIF", quality=q, subsampling="4:4:4", speed=3); os.replace(path + ".tmp", path); return os.path.getsize(path)


if __name__ == "__main__":
    tag, q, qg, OUT = option("tag", "final"), option("quality", 70), option("ground", 70), option("out", os.path.join(HERE, "..", "..", "public", "assets", "sun")); os.makedirs(OUT, exist_ok=True); vol, gnd, hgt, suns = [], [], [], []
    for s in SUNS:
        f, n = Frame(s), s["name"]
        data = {k: baked(tag, n, k) for k in ("volume", "ground", "wide")}
        if not all(data.values()): print("no data for the sun", n, "- left out"); continue
        e = dict(name=n, azimuth=s["azimuth"], elevation=s["elevation"], dir=f.dir.tolist(), right=f.right.tolist(), ahead=f.ahead.tolist()); suns.append(e)
        for part, kind in (("fine", "volume"), ("wide", "wide")):
            d = data[kind]; v = quiet(d["v"], d["n"], (0, 1, 1)); (u0, u1), (a0, a1) = d["box"]; e[part] = dict(box=[u0, a0, u1, a1]); vol.append((n + part, v)); hgt.append((n + part, d["z"][None])); print(n, part, v.shape, "mean", round(float(v.mean()), 4), "heights", d["z"].shape)
            if part == "wide": m = coarse(v); vol.append((n + "mean", m)); assert v.shape[1] % 2 == 0 and v.shape[2] % 4 == 0; e["mean"] = dict(box=[u0, a0, u1, a1])
        gnd.append((n, quiet(data["ground"]["v"], data["ground"]["n"], (0, 1, 2))))
    order = {"fine": 0, "wide": 1, "mean": 2}; vol.sort(key=lambda t: order[t[0][-4:]]); V, at = shelves(vol, 1002, 1); G, ag = shelves(gnd, int(round((SUNS[0]["u"][1] - SUNS[0]["u"][0]) / GROUND[0])) + 64, 32); H, ah = shelves(hgt, 402, 1)
    for e in suns:
        for p in ("fine", "wide", "mean"): e[p]["vol"] = at[e["name"] + p]; e[p]["height"] = ah[e["name"] + ("fine" if p == "fine" else "wide")]
        e["fine"]["ground"] = ag[e["name"]]
    L, h, w = V.shape; tiles = -(-L // 3); cols = max(1, round((tiles * h / w) ** .5)); rows = -(-tiles // cols); P = np.zeros((rows * h, cols * w, 3), np.float32)
    for k in range(tiles * 3): t = k // 3; P[t // cols * h:(t // cols + 1) * h, t % cols * w:(t % cols + 1) * w, k % 3] = V[min(k, L - 1)]
    a, b = avif(OUT + "/volume.avif", P, q), avif(OUT + "/ground.avif", G[0], qg)
    meta = dict(layers=L, step=STEP, look=LOOK, volume=dict(size=[w, h, L], file="volume.avif", columns=cols, tiles=tiles), ground=dict(size=[G.shape[2], G.shape[1]], file="ground.avif"), height=[H.shape[2], H.shape[1]], suns=suns)
    c = write_pack(OUT + "/sun.pack.tmp", meta, dict(height=H[0].astype(np.float16)), gz=True); os.replace(OUT + "/sun.pack.tmp", OUT + "/sun.pack")
    for name, src in (("volume", P), ("ground", G[0])):                                                   # what the compression costs, in units of visibility
        im = np.asarray(Image.open(f"{OUT}/{name}.avif").convert("RGB"), np.float32); im = (im if name == "volume" else im[..., 0]) / 255; r = im ** 2 - src; dark = src < .02; print(name, src.shape, "error rms", round(float(np.sqrt((r ** 2).mean())), 4), "in the dark", round(float(np.sqrt((r[dark] ** 2).mean())), 5), "99.9 %", round(float(np.quantile(np.abs(r[::3, ::3]), .999)), 3))
    print("volume", (w, h, L), f"{w * h * L / 1e6:.1f} MB, file {a / 1e6:.2f} MB; ground {G.shape[2] * G.shape[1] / 1e6:.1f} MB, file {b / 1e6:.2f} MB; heights {c / 1e6:.2f} MB")
