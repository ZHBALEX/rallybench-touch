"""Textures of road and ground -> public/assets/stage/tex/*.avif and public/assets/stage/tex.json
   FILM_DIR=... BUILD_DIR=... python pipeline/road/textures.py [agg crack tile noise]

Row 0 of every picture is v = 0 (the film's PNG files are stored the other way round), u runs to the right of the road, v along it. Layers of an array lie below each other in one picture.
Slopes are stored as .5 + .5 * slope / range. The ground of the film mixes several scans and up to ten procedural noises per point; what always occurs together (moss = scan + three noises, turf = scan + two noises)
is mixed here once into tiles, so that the shader needs one sample for it. The noises are Blender's own Perlin noise, made periodic."""
import json, os, sys, time
import numpy as np
from PIL import Image
from film import TEX, STAGE, BUILD
Image.MAX_IMAGE_PIXELS = None; OUT = os.path.join(STAGE, "tex"); T0 = time.time(); os.makedirs(OUT, exist_ok=True); F = np.float32
sst = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
to_srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)
to_lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


# ---------------------------------------------------------------- reading, writing
def load(name):
    """Picture as float 0..1, (h, w, channels), row 0 = v 0."""
    p = next(os.path.join(TEX, name + e) for e in (".png", ".jpg") if os.path.exists(os.path.join(TEX, name + e))); a = np.asarray(Image.open(p)); a = a.astype(F) / (65535 if a.dtype == np.uint16 else 255); return np.flipud(a if a.ndim == 3 else a[..., None])


def shrink(a, w):
    """Box filter to w columns."""
    k = a.shape[1] // w; h, c = a.shape[0] // k, a.shape[1] // k; return a[:h * k, :c * k].reshape(h, k, c, k, -1).mean((1, 3)) if k > 1 else a


def resize(a, w, h):
    """Any size, periodic, area filter through a slightly larger picture."""
    out = []
    for i in range(a.shape[2]): p = np.pad(a[..., i], 16, mode="wrap"); k = a.shape[1] / w; out.append(np.asarray(Image.fromarray(p).resize((w, h), Image.Resampling.BOX if k > 1 else Image.Resampling.BICUBIC, box=(16, 16, 16 + a.shape[1], 16 + a.shape[0]))))
    return np.stack(out, -1)


def save(name, a, quality):
    u = np.clip(a * 255 + .5, 0, 255).astype(np.uint8); p = os.path.join(OUT, name + ".avif"); tmp = p + ".tmp"; Image.fromarray(u).save(tmp, "AVIF", quality=quality, subsampling="4:4:4", speed=3); d = np.asarray(Image.open(tmp), F); e = np.sqrt(((d - u) ** 2).reshape(-1, u.shape[-1]).mean(0)); os.replace(tmp, p)
    print(f"{time.time() - T0:6.1f}s {name} {u.shape} {os.path.getsize(p) / 1e6:.2f} MB, error rms {e.round(2)} / 255", flush=True)


# ---------------------------------------------------------------- Blender's noise, periodic
def perlin(n, cells, seed, z=0):
    """One octave of the 3D Perlin noise of Cycles in the plane z = 0 on an n x n tile with cells x cells lattice cells."""
    rng = np.random.default_rng(seed); H = rng.integers(0, 16, (cells, cells)); x = (np.arange(n) + .5) / n * cells; i = np.floor(x).astype(int); f = (x - i).astype(F); fade = lambda t: t * t * t * (t * (t * 6 - 15) + 10); u = fade(f); X, Y = f[None, :], f[:, None]; ix, iy = i[None, :], i[:, None]

    def grad(dx, dy):
        h = H[(iy + dy) % cells, (ix + dx) % cells]; a, b = X - dx, Y - dy; p = np.where(h < 8, a, b); q = np.where(h < 4, b, np.where((h == 12) | (h == 14), a, 0)); return np.where(h & 1, -p, p) + np.where(h & 2, -q, q)
    U, V = u[None, :], u[:, None]; return ((grad(0, 0) * (1 - U) + grad(1, 0) * U) * (1 - V) + (grad(0, 1) * (1 - U) + grad(1, 1) * U) * V).astype(F) * .9820


def noise(n, cells, detail, rough, seed):
    """The noise texture node: cells = scale * size of the tile. Octaves finer than two texels are left out, their share stays in the norm."""
    s, amp, top = np.zeros((n, n), F), 1.0, 0.0
    for o in range(detail + 1):
        if cells * 2 ** o < n / 2: s += amp * perlin(n, cells * 2 ** o, seed * 100 + o)
        top += amp; amp *= rough
    return .5 + .5 * s / top


# ---------------------------------------------------------------- colour nodes
def grade(c, sat=1.0, val=1.0):
    """Hue/Saturation/Value node: saturation and value in HSV, linear colours."""
    v = c.max(-1, keepdims=True); mn = c.min(-1, keepdims=True); s = np.where(v > 0, (v - mn) / np.maximum(v, 1e-9), 0); s2 = np.clip(s * sat, 0, 1); return np.maximum(v * val * np.where(s > 1e-6, 1 - s2 * (v - c) / np.maximum(v - mn, 1e-9), 1.0), 0)


mix = lambda f, a, b: a + (np.asarray(b, F) - a) * f
def slopes(h, metres):
    """h in metres on a periodic tile -> slope along u, along v."""
    px = metres / h.shape[1]; return np.stack([(np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * px), (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * px)], -1)


enc = lambda s, r: .5 + .5 * np.clip(s / r, -1, 1)
J = os.path.join(STAGE, "tex.json")
def note(**k):
    """Add entries to tex.json."""
    d = json.load(open(J)) if os.path.exists(J) else {}; d.update(k); open(J + ".tmp", "w").write(json.dumps(d, indent=1)); os.replace(J + ".tmp", J)


# ================================================================ the pictures
def agg(n=2048):
    """Stones of the tarmac: colour; slopes, random number per stone, height."""
    c = to_srgb(shrink(to_lin(load("road_agg_c")), n)); a = shrink(load("road_agg_n"), n); save("road_agg_c", c, 82); save("road_agg_n", a[..., [0, 1, 3, 2]], 88)
    note(road_agg_c=dict(file="tex/road_agg_c.avif", size=[n, n], layers=1, srgb=True, tile=[1.5, 1.5], channels="colour of stones and bitumen"), road_agg_n=dict(file="tex/road_agg_n.avif", size=[n, n], layers=1, srgb=False, tile=[1.5, 1.5], channels="slope u, slope v (+-1.6), random number per stone, height -3..+1 mm"))


def crack(w=1200, h=4800):
    save("road_crack", resize(load("road_crack"), w, h), 88); note(road_crack=dict(file="tex/road_crack.avif", size=[w, h], layers=1, srgb=False, tile=[5.6, 22.4], channels="distance to the nearest crack / 80 mm, its half width / 14 mm, random number per block, signed distance to a sealing band .5 +- 60 mm"))


TILES = [("litter", 1.26), ("moss", 2.6), ("turf", 2.0), ("mud", 1.3), ("gravel", 1.0), ("needles", .8), ("rocky", 1.81)]
BUMP = .026 * .95                                                                                             # metres per unit of height, times the strength of the bump node
def tile(n=1024, big=2048):
    """Layers for the ground: colour + height (loose gravel and needles: + rank) and slopes + height."""
    scan = lambda name: (to_lin(shrink(load(name + "_diff"), big)), shrink(load(name + "_disp")[..., :1], big)[..., 0]); C, N = [], []; two = lambda a: np.tile(shrink(a, big // 2), (2, 2, 1) if a.ndim == 3 else (2, 2))[:big, :big]

    def add(name, col, h, metres, bump=BUMP, rng=1.0):
        s = slopes(h * bump, metres); hh = h / rng; C.append(np.concatenate([to_srgb(shrink(np.clip(col, 0, 1), n)), shrink(hh[..., None], n)], -1)); N.append(np.concatenate([shrink(enc(s, 1.6), n), shrink(hh[..., None], n), np.ones((n, n, 1), F)], -1)); print(f"{time.time() - T0:6.1f}s {name}: slope rms {np.sqrt((s ** 2).mean()):.3f}, height mean {h.mean():.3f} sd {h.std():.3f} max {h.max():.2f}, colour {col.mean((0, 1)).round(4)}", flush=True)
    lit, hl = scan("leaves_forest_ground"); add("litter", lit, hl, 1.26)
    mos, hm = scan("forest_leaves_02"); T = 2.6; tiny = noise(big, 88, 4, .72, 1); lump = noise(big, 22, 4, .68, 2); n5 = noise(big, 14, 5, .70, 3); l2, h2 = two(lit), two(hl[..., None])[..., 0]
    g = mix(sst(.30, .70, n5 * .55 + .45 * .5)[..., None], np.array([.030, .050, .010], F), (.108, .140, .026)); g = mix((sst(.56, .34, lump) * .70)[..., None], g, (.014, .021, .006)); g = mix((sst(.52, .30, tiny) * .60)[..., None], g, (.012, .018, .005)); g = mix((sst(.55, .75, h2) * .45)[..., None], g, grade(l2, 1.0, .85)); add("moss", mix(.16, g, grade(mos, .80, .42)), hm * .35 + tiny * .7 + lump * 1.6, T, rng=2.0); del mos, l2, h2, g, lit, hl
    grs, hg = scan("forrest_ground_01"); tiny = noise(big, 68, 4, .72, 4); n11 = noise(big, 22, 5, .72, 5); gt = mix(sst(.30, .70, n11)[..., None], np.array([.036, .054, .012], F), (.120, .135, .034)); add("turf", mix(.42, gt, grade(grs, .95, .50)), hg * .6 + tiny * .5, 2.0); del grs, gt
    mud, hu = scan("brown_mud_rocks_01"); add("mud", mud, hu, 1.3); del mud
    for name, f in (("gravel", "road_grav"), ("needles", "road_litter")):
        c, a = to_lin(shrink(load(f + "_c"), n)), load(f + "_n"); there = shrink((a[..., 3:] < .99).astype(F), n); bg = {"gravel": .1, "needles": .05}[name]
        # colour of the things only: take the background out of the mean, then let the colour run over the border
        col = np.where(there > .02, (c - bg * (1 - there)) / np.maximum(there, .02), 0); w = there.copy(); m = c * 0 + (col * there).sum((0, 1)) / there.sum()
        for _ in range(6): k = np.stack([np.roll(np.roll(np.concatenate([col * w, w], -1), i, 0), j, 1) for i in (-1, 0, 1) for j in (-1, 0, 1)]).sum(0); col = np.where(w > .5, col, np.where(k[..., 3:] > 0, k[..., :3] / np.maximum(k[..., 3:], 1e-6), m)); w = np.maximum(w, (k[..., 3:] > 0) * .6)
        rank = np.asarray(a[..., 3])[a.shape[0] // n // 2::a.shape[0] // n, a.shape[1] // n // 2::a.shape[1] // n]; b = shrink(a[..., :3], n); C.append(np.concatenate([to_srgb(np.clip(col, 0, 1)), rank[..., None]], -1)); N.append(np.concatenate([b, np.ones((n, n, 1), F)], -1)); print(f"{time.time() - T0:6.1f}s {name}: share of the area {there.mean():.3f}, mean colour {m[0, 0].round(4)}, mean height {(b[..., 2:] * there).sum() / there.sum():.3f}")
    _, hr = scan("rocky_gravel"); s = slopes(hr * BUMP, 1.81); N.append(np.concatenate([shrink(enc(s, 1.6), n), shrink(hr[..., None], n), np.ones((n, n, 1), F)], -1)); C, N = np.concatenate(C), np.concatenate(N); np.savez(f"{BUILD}/tiles.npz", C=(np.clip(C, 0, 1) * 255 + .5).astype(np.uint8), N=(np.clip(N, 0, 1) * 255 + .5).astype(np.uint8)); save("tile_c", C, 80); save("tile_n", N[..., :3], 82)
    note(tile_c=dict(file="tex/tile_c.avif", size=[n, n], layers=6, srgb=True, tiles=TILES[:6], channels="colour; height, for gravel and needles the rank (a thing is there where rank < wanted density)"), tile_n=dict(file="tex/tile_n.avif", size=[n, n], layers=7, srgb=False, tiles=TILES, channels="slope u, slope v (+-1.6), height (moss: / 2)"))


def noises(n=1024):
    """0 four noises of the road (tiles 7.3 and 1.13 m)   1 road: slopes of long waves (+-.08), film, pores (tile 11.3 m)   2 ground: cut mask .8/m, .9/m, 1.1/m, 3.4/m (tile 10 m)   3 ground: .27/m, .12/m (tile 75 m)   4 wind on water: two pairs, 7/m (tile 2 m)"""
    L = [load("road_noise"), resize(load("road_wave"), n, n), np.stack([noise(n, 8, 5, .6, 11), noise(n, 9, 5, .6, 12), noise(n, 11, 5, .6, 13), noise(n, 34, 5, .65, 14)], -1), np.stack([noise(n, 20, 3, .55, 15), noise(n, 9, 3, .55, 16), noise(n, 20, 3, .55, 17), noise(n, 9, 3, .55, 18)], -1), np.stack([noise(n, 14, 3, .6, 19 + i) for i in range(4)], -1)]
    save("noise", np.concatenate(L), 90); note(noise=dict(file="tex/noise.avif", size=[n, n], layers=5, srgb=False, tiles=[["road noise", 7.3], ["road wave", 11.3], ["ground fine", 10.0], ["ground coarse", 75.0], ["water", 2.0]], channels=noises.__doc__))


if __name__ == "__main__":
    for k in sys.argv[1:] or ("agg", "crack", "tile", "noise"): dict(agg=agg, crack=crack, tile=tile, noise=noises)[k]()
    print(f"total {sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) / 1e6:.2f} MB")
