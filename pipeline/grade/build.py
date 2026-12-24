"""Lens and film of the game: turns the grade of the film (assets/post.py of the film project) into one data file for src/render/post.

    export FILM_DIR=<film project> BUILD_DIR=<folder for intermediate files>
    python pipeline/grade/build.py                                  -> $BUILD_DIR/grade/film.pack   (numpy, scipy)
    node pipeline/lib/squeeze.mjs $BUILD_DIR/grade/film.pack public/assets/grade/film.pack

Nothing of the look is written down a second time here. The colour table is what the film's class `Film` answers, the kernels of the lens are taken back out of the Fourier transforms of its class `Lens`,
the grain comes from its `grain_plate`, the presets from its dictionaries and from the final cut list.

    lut        f16 [64, 64, 64, 4]   blue, green, red layer (red changes fastest) -> picture, sRGB encoded. The nodes lie on log2 exposure, closer together in the middle, see meta.lut
    spark      f16 [5, 256, 256, 2]  star and round glow of a light point, one texel = one pixel of a 640 wide picture, middle at [128, 128]; five versions, blurred more and more (meta.flare.blur = variance)
    grain_<w>  i8  [512, 512]        one layer of film grain that repeats without a seam, for a picture w pixels wide (16:9)
    window     u8  [180, 320]        where the windows are for the camera of the cockpit shot, blurred: the grader opened the shadows less there"""
import json, math, os, sys
sys.dont_write_bytecode = True
FILM, BUILD, HERE = os.environ["FILM_DIR"], os.environ["BUILD_DIR"], os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [FILM + "/assets", HERE, HERE + "/../lib"]
import numpy as np
import post, pyramid
from pack import write_pack

META, ARR = {}, {}
CUT = {c["shot"]: c for c in json.load(open(FILM + "/assets/cut_final.json"))}
camel = lambda k: "".join(w.title() if i else w for i, w in enumerate(k.split("_")))


# ---------------------------------------------------------------- colour
def table(N=64, lo=-14.0, hi=9.0, a=4.0, b=3.5, fine=5):
    """The film as a table over z = c (e + k (e - l)): e = log2 exposure of a layer (0 = middle grey), l = mean of the layers, k = coupling, c = contrast.
    Coupling and contrast are only a stretch in front of the density curve, so they stay outside of the table (exact), and one table serves every contrast and saturation.
    Position of a node: u = n0 + n0 g(z / a) / |g(lo / a)| below middle grey, n0 + (1 - n0) g(z / b) / g(hi / b) above, g(t) = t / sqrt(1 + t t)."""
    g = lambda t: t / np.sqrt(1 + t * t); L, H = -g(lo / a), g(hi / b); n0 = round((N - 1) * L * a / (L * a + H * b)) / (N - 1); film = post.Film(1.0, 1.0); film.k = np.float32(0); see = lambda R, G, B: np.stack([film.encode(p) for p in film.hues(film.develop([x.astype(np.float32) for x in (R, G, B)]))], -1)
    def level(u): s = np.where(u < n0, (u - n0) / n0 * L, (u - n0) / (1 - n0) * H); return np.clip(s / np.sqrt(np.maximum(1 - s * s, 1e-12)) * np.where(u < n0, a, b), lo, hi)
    # Values of the film at the nodes would lie systematically beside it in between, because the curve is bent. The nodes are fitted to five points per step instead; the interpolation is separable, so its pseudo-inverse is applied along each axis.
    n = (N - 1) * fine + 1; u = np.arange(n) / (n - 1); z = level(u); x = u * (N - 1); i = np.minimum(x.astype(int), N - 2); f = x - i; A = np.zeros((n, N)); A[np.arange(n), i] += 1 - f; A[np.arange(n), i + 1] += f; P = np.linalg.pinv(A); T = np.zeros((N, N, N, 3)); G, R = np.meshgrid(z, z, indexing="ij")
    for k in range(n): T += P[:, k][:, None, None, None] * np.einsum("ig,grc,jr->ijc", P, see(R, G, np.full_like(R, z[k])), P, optimize=True)[None]
    ARR["lut"] = np.concatenate([T, np.ones((N, N, N, 1))], -1).astype(np.float16); k0 = float(post.Film(1, 1).k); META["lut"] = dict(size=N, lo=lo, hi=hi, a=a, b=b, zero=n0, below=n0 / L, above=(1 - n0) / H, layers=post.Film.IN.tolist(), weights=list(post.Film.W), couple=[k0, float(post.Film(1, 2).k) - k0], fade=[5.0, 3.5], contrast=.35, grey=.18)
    check()


def model(e, contrast, sat):
    """What the shader does with layer exposures (n, 3): stretch, position, trilinear sample."""
    m = META["lut"]; l = e @ np.array(m["weights"]); k = (m["couple"][0] + m["couple"][1] * (sat - 1)) * np.clip((m["fade"][0] - l) / m["fade"][1], 0, 1); z = (1 + (contrast - 1) * m["contrast"]) * (e + k[:, None] * (e - l[:, None])); g = lambda t: t / np.sqrt(1 + t * t)
    u = m["zero"] + np.where(z < 0, m["below"] * g(z / m["a"]), m["above"] * g(z / m["b"])); from scipy.ndimage import map_coordinates; return np.stack([map_coordinates(ARR["lut"][..., c].astype(np.float32), u[:, ::-1].T * (m["size"] - 1), order=1, mode="nearest") for c in range(3)], -1).clip(0, 1)


def check():
    """Error of the table against the film's class, in 1/255 of the finished picture."""
    rng = np.random.default_rng(0); l = rng.uniform(-9, 5, (400000, 1)); rep = {}
    for name, spread in (("quiet colours", .35), ("strong colours", 1.5)):
        e = (l + rng.normal(0, spread, (len(l), 3))).astype(np.float32); worst = []
        for c, s in ((1.9, 1.18), (1.45, 1.12), (1.0, 1.0)): f = post.Film(c, s); t = np.stack([f.encode(x) for x in f.hues(f.develop(list(e.T)))], -1); d = np.abs(model(e, c, s) - t) * 255; worst.append((d.mean(), np.percentile(d, 99), d.max()))
        rep[name] = [round(float(x), 3) for x in np.max(worst, 0)]
    META["lut"]["error"] = rep; print("table: mean, 99 %, largest error in 1/255:", rep)


# ---------------------------------------------------------------- lens
def kernels():
    o = {**post.LOOK, "window": "", "lens": 0.0}; L = lambda **k: post.Lens(360, 640, {**o, **k}, "x"); a, b = L(bloom=1.0, veil=0.0), L(bloom=0.0, veil=1.0); back = lambda f: np.fft.irfft2(f, (a.fh, a.fw))
    core, veil, hal = back(a.S), back(b.S), back(a.H); F = np.stack([back(x) for x in a.L]); tint = np.array([[.38, .36, .33], [.16, .20, .26], [.50, .44, .38]]); star, streak, glow = np.linalg.solve(tint.T, F.reshape(3, -1)).reshape(F.shape)      # the three parts have different colours, so they can be told apart
    META["pyramid"] = {}
    for name, cell, n in (("full", 1, 5), ("half", 2, 4)):
        c, v = (pyramid.fit(k, n, cell) for k in (core, veil)); h = pyramid.fit(hal, n, cell, 40, far=False); META["pyramid"][name] = dict(rows=360 // cell, levels=n, sigmas=list(pyramid.SIGMAS), core=c[:n].round(6).tolist(), coreFar=c[n:].round(6).tolist(), veil=v[:n].round(6).tolist(), veilFar=v[n:].round(6).tolist(), halo=h.round(6).tolist())
        for what, k, w, far in (("bloom", core, c, True), ("veil", veil, v, True), ("halation", hal, h, False)):
            P = pyramid.profile(k, w, n, cell, far); print(f"{name} {what}: radius: share of the light pyramid/film  " + "  ".join(f"{r0:g}: {100 * a:.2f}/{100 * b:.2f}%" for r0, r1, a, b in P if b > 2e-4))
    # star and glow as sprites. A sprite stands for several hot pixels at once, so there are versions that are blurred as much as these lie apart
    y, x = np.mgrid[-128:128, -128:128]; edge = np.clip((128 - np.hypot(x, y)) / 10, 0, 1); fy, fx = np.fft.fftfreq(a.fh)[:, None], np.fft.rfftfreq(a.fw)[None]; blur = [0, .35, 1.4, 5.6, 22.4]; out = []
    for v in blur: out.append(np.stack([np.roll(np.fft.irfft2(np.fft.rfft2(k) * np.exp(-2 * math.pi ** 2 * v * (fx * fx + fy * fy)), k.shape), (128, 128), (0, 1))[:256, :256].clip(0) * edge for k in (star, glow)], -1)); print(f"spark {v}: share inside of the sprite", out[-1].sum((0, 1)).round(4))
    ARR["spark"] = np.stack(out).astype(np.float16); META["flare"] = dict(tint=tint.tolist(), blur=blur, gain=.60, streak=[.10 * 640, .02 * 640, .62], streakPeak=float(streak[0, 0]), knee=12.0, ghosts=[dict(turn=m, radius=r, color=c) for m, r, c in ((-.42, .020, (.30, .55, .42)), (-.85, .036, (.42, .30, .55)), (.38, .012, (.50, .42, .30)))], ghostGain=.012, haloFrom=.55, haloLayers=[1.0, .28, 0.0])
    META["lens"] = dict(maxIn=120, width=2560, sharpenSigma=.95, sharpenMin=.45, vignette=[1.25, .25], edge=[.30, 1.0], openGain=1.3, windowShare=.72, guide=dict(rows=180, radius=12, eps=.55))


def window():
    m = post.dodge_mask("hero", 180, 320); ARR["window"] = np.round(np.clip((1 - m) / .72, 0, 1) * 255).astype(np.uint8)
    import hardpoints as hp
    t = np.linspace(-1, 1, 9); e = .94; P = [np.concatenate([hp.ws(t * e, .03), hp.ws(np.full(5, e), np.linspace(.03, .96, 5)), hp.ws(-t * e, .96), hp.ws(np.full(5, -e), np.linspace(.96, .03, 5))])] + [np.array([(s * hp.side_x(z), y, z) for y, z in hp.DLO_DOOR]) for s in (-1, 1)]; META["windows"] = [np.asarray(p, float).round(4).tolist() for p in P]; META["windowFov"] = float(hp.CAM_HERO["hfov"])          # the same outlines in car space, for any other camera; field of view of the camera that the mask belongs to


# ---------------------------------------------------------------- film grain
def grain(widths=(1280, 1600, 1920, 2240, 2560, 2880), tile=512, seed=1):
    """grain_plate makes a sheet that repeats without a seam, only its size is tied to the picture: here it is set to one tile. The sheet has three layers a n_c + 1.4 mean(n), n = three independent patterns.
    One pattern is enough for the game: it takes three different places of it for the three layers and mixes them in the same way."""
    fast = post.Lens.fast; post.Lens.fast = staticmethod(lambda n: tile); mix = .40 * np.array([.80, .72, 1.05]); META["grain"] = dict(tile=tile, own=mix.tolist(), common=1.40, widths=list(widths), scale=[])
    for w in widths:
        g = post.grain_plate(w * 9 // 16, w, 1.0, seed).astype(np.float64); m = (g / mix[:, None, None]).sum(0) / (3 + 1.4 * (1 / mix).sum()); n = (g[0] - 1.4 * m) / mix[0]; s = float(np.abs(n).max()); ARR[f"grain_{w}"] = np.round(n / s * 127).astype(np.int8); META["grain"]["scale"].append(round(s, 5)); print(f"grain {w}: standard deviation of a layer {g.std((1, 2)).round(4)}, of the pattern {n.std():.4f}, largest value {s:.2f}")
    post.Lens.fast = fast


# ---------------------------------------------------------------- looks
def looks():
    """Every shot of the film as numbers: LOOK, its preset, what the final cut list changed."""
    META["looks"] = {}
    for name, p in post.PRESET.items():
        o = {**post.LOOK, **p}; c = CUT.get(name, {}); o.update({k: c[k] for k in post.LOOK if k in c}); META["looks"][name] = {camel(k): (1.0 if o[k] == "hero" else 0.0) if k == "window" else float(o[k]) for k in o if k not in ("view", "look", "fps", "seed")}
    fn = BUILD + "/grade/exposure.json"
    if os.path.exists(fn): META["exposure"] = json.load(open(fn))


table(); kernels(); window(); grain(); looks()
out = BUILD + "/grade/film.pack"; n = write_pack(out, META, ARR, gz=True); print(out, f"{n / 1e6:.2f} MB")
