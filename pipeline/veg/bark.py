"""Texture layers for trunks, logs, stones and moss: colour with the film's tint and brightness, normal and height.

    python pipeline/veg/bark.py            writes public/assets/veg/bark_base.avif, bark_nrm.avif and BUILD_DIR/veg/bark.json
Every layer is a square tile of 1024 px, the tiles are stacked from top to bottom. bark_base: sRGB base colour. bark_nrm: RGB = (-dH/du, -dH/dv, 1) normalised, * .5 + .5, in the direction of the stored uv; A = height 0..1."""
import json, os, sys
import numpy as np
from PIL import Image
import film as F
Image.MAX_IMAGE_PIXELS = None
TEX = os.path.join(F.ASSETS, "tex"); OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets/veg"); TMP = os.path.join(os.environ["BUILD_DIR"], "veg"); S = 1024
lin = lambda a: np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); srgb = lambda a: np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-9) ** (1 / 2.4) - .055)


def image(name, gray=False):
    a = np.asarray(Image.open(os.path.join(TEX, name))).astype(float); a = a / (65535 if a.max() > 255 else 255); a = a[..., None] if a.ndim == 2 else a; a = a[..., :1] if gray else lin(a[..., :3]); k = a.shape[0] // S; return a.reshape(S, k, S, k, -1).mean((1, 3)) if k > 1 else a


def scan(name, m, tile, dist):
    """A scanned bark: tint and mean wetness of the film's material m, tile = metres (across, up), dist = height of the relief in metres."""
    k = m["wet"] * .98; return dict(c=image(name + ".jpg") * np.array(m.get("tint", (1, 1, 1))) * k, h=image(name + "_h.png", True)[..., 0], tile=tile, dist=dist)


def periodic_noise(n, cells, seed, octaves=1, gain=.5):
    """Tileable value noise n x n, 0..1."""
    out, amp, tot = np.zeros((n, n)), 1.0, 0
    for o in range(octaves):
        c = cells * 2 ** o; g = np.random.default_rng(seed + o).random((c, c)); x = np.arange(n) / n * c; i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f); j = (i + 1) % c; a = g[i][:, i] * (1 - f)[None] + g[i][:, j] * f[None]; b = g[j][:, i] * (1 - f)[None] + g[j][:, j] * f[None]; out += amp * (a * (1 - f)[:, None] + b * f[:, None]); tot += amp; amp *= gain
    return out / tot


def moss(tile=.5):
    """The film's moss bed: shoot-sized cells with dark gaps. Colour at the hue .40 of the ramp, other hues are a factor in the vertices."""
    from scipy.spatial import cKDTree
    r = np.random.default_rng(3); c = int(tile * 105); g = (np.stack(np.meshgrid(np.arange(c), np.arange(c)), -1) + r.random((c, c, 2))).reshape(-1, 2) / c; P = np.concatenate([g + [a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)]); x = (np.arange(S) + .5) / S; q = np.stack(np.meshgrid(x, x), -1).reshape(-1, 2); d = cKDTree(P).query(q)[0].reshape(S, S) * c
    d = np.clip(1 - d / .62, 0, 1); fine = periodic_noise(S, 130, 5, 2); big = periodic_noise(S, 7, 9, 4, .65); f = .16 + d * np.clip(.45 + (fine - .3) / .4 * .8, .45, 1.25); return dict(c=F.ramp("mossbed", .40 + (big - .5) * .55) * f[..., None], h=np.clip((d + fine * .5) / 1.5, 0, 1), tile=(tile, tile), dist=.009)


def wood(tile=.6):
    """End of a log, centred in the tile: rings, radial cracks, rot."""
    x = (np.arange(S) + .5) / S - .5; X, Y = np.meshgrid(x * tile, x * tile); ln = np.hypot(X, Y); big, mid, fine = periodic_noise(S, 7, 21, 4, .6), periodic_noise(S, 28, 22, 3, .6), periodic_noise(S, 200, 23, 2, .6); rr = ln * (.86 + .28 * np.clip((big - .2) / .6, 0, 1)) + (mid - .5) * .007
    g = np.random.default_rng(4).random(4096); ring = sum(a * np.interp(rr * 310 * f, np.arange(4096), g) for f, a in ((1, .55), (2.1, .28), (4.3, .17))); an = np.arctan2(Y, X); u = np.random.default_rng(6).uniform(0, 6.28, 40); k = np.random.default_rng(7).uniform(.3, 1, 40); cr = np.min([np.abs(np.angle(np.exp(1j * (an - a - .8 * (big - .5))))) * np.maximum(ln, .004) + (1 - w) * .003 for a, w in zip(u, k)], 0); crack = np.clip(1 - (cr - .0004) / .0016, 0, 1) * np.clip((big - .36) / .12, .15, 1)
    t = ring * .40 + big * .45 + mid * .20; st = [(.34, (.018, .014, .010)), (.47, (.052, .040, .029)), (.58, (.098, .080, .061)), (.74, (.180, .153, .121))]; c = np.stack([np.interp(t, [a for a, _ in st], [q[i] for _, q in st]) for i in range(3)], -1); rot = np.clip((periodic_noise(S, 10, 31, 4, .65) - .5) / .14, 0, 1)[..., None] * .7; c = c * (1 - rot) + np.array([.036, .047, .015]) * rot
    c = c * (1 - crack[..., None]) + np.array([.006, .005, .004]) * crack[..., None]; h = ring * .3 + mid * .4 + fine * .2 - crack; return dict(c=c, h=np.clip((h + .5) / 1.4, 0, 1), tile=(tile, tile), dist=.008)


def layers():
    M = F.MAT; sp, bi, pi = M["spruce_bark"], M["birch_bark"], M["pine_trunk"]; rk = image("veg_rock.jpg") * (.825 * M["rock"]["wet"] * M["rock"]["gain"]); t = 1 / M["rock"]["scale"]
    return [("spruce_bark", scan("veg_spruce_bark", sp, (.55, .62), sp["bump"])), ("birch_bark", scan("veg_birch_bark", bi, (.42, .50), bi["bump"])), ("birch_foot", scan("veg_birch_foot", bi, (.42, .50), bi["bump"])), ("pine_top", scan("veg_pine_top", pi, (.75, .85), pi["bump"])), ("pine_bark", scan("veg_pine_bark", pi, (.75, .85), pi["bump"])),
            ("rock", dict(c=rk, h=image("veg_rock_h.png", True)[..., 0], tile=(t, t), dist=.020)), ("moss", moss()), ("wood", wood())]


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); os.makedirs(TMP, exist_ok=True); B, N, info = [], [], []
    for n, d in layers():
        h = d["h"]; dx, dy = (d["tile"][0] / S, d["tile"][1] / S); g = .9 * d["dist"]; gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * dx) * g; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * dy) * g; nn = np.stack([-gx, -gy, np.ones_like(gx)], -1); nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
        lo, hi = np.percentile(h, [1, 99]); hh = np.clip((h - lo) / (hi - lo), 0, 1); B.append(np.clip(srgb(d["c"]), 0, 1)); N.append(np.concatenate([nn * .5 + .5, hh[..., None]], -1)); mean = d["c"].mean((0, 1)); info.append(dict(name=n, uvTile=[round(float(v), 4) for v in d["tile"]], mean=[round(float(v), 5) for v in mean])); print(n, np.round(mean, 3), "slope", np.round(np.abs(gx).mean(), 3), flush=True)
    im = lambda a: Image.fromarray(np.round(a * 255).astype(np.uint8)); b, n = im(np.concatenate(B)), im(np.concatenate(N))
    for a, name, q in ((b, "bark_base", 82), (n, "bark_nrm", 82)): t = os.path.join(OUT, "." + name + ".tmp.avif"); a.save(t, quality=q, subsampling="4:4:4", speed=4); os.replace(t, os.path.join(OUT, name + ".avif")); print(name, a.size, round(os.path.getsize(os.path.join(OUT, name + ".avif")) / 1e6, 2), "MB")
    json.dump(info, open(os.path.join(TMP, "bark.json"), "w"), indent=1); b.resize((256, 2048)).save(os.path.join(TMP, "bark_look.png"))
