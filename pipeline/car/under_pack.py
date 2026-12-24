"""Set `under`, step 4: pictures and pack. Plain Python with numpy, scipy and Pillow (AVIF).

    FILM_DIR=... BUILD_DIR=... python pipeline/car/under_pack.py -- what=paint,geo q=80

Reads under/mesh.npz, charts.json (under_build.py) and light, near, spray.npy (under_bake.py); writes under/under.raw.pack (squeeze it with pipeline/lib/squeeze.mjs) and under_base / nrm / orm.avif.
Paints with twice the size of the atlas: material, then details (marks of the charts), then wear and dirt. All noise lives in space, so it runs on over the seams of the charts.
nrm: rg = normal in the frame T = growing u, B = growing v (down); b = light that reaches the place, set so that the game's shader for sets without light maps, b * (.4 + .6 b), gives the baked share. orm: clear coat, roughness, metal."""
import json, os, sys, zlib; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
from concurrent.futures import ThreadPoolExecutor
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw, ImageFont
import pack as PK
from under_mats import *

o_ = args(what="paint,geo", q=80, qn=84, qo=74, size=2048, over=2); D = os.path.join(os.environ["BUILD_DIR"], "under"); S = int(o_["size"]); F = int(o_["over"]); R = S * F; pool = ThreadPoolExecutor(12)
m = dict(np.load(D + "/mesh.npz")); J = json.load(open(D + "/charts.json")); CH = J["charts"]; V, N, uv, I0, I1, C0, C1 = (m[k] for k in ("V", "N", "uv", "I0", "I1", "C0", "C1")); f4 = np.float32
def sst(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * (t[:, None] if np.ndim(t) and np.ndim(a) > 1 else t)
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)


# ---------------------------------------------------------------- noise: volumes that repeat
def waves(n, lo, hi, power, seed):
    f = np.fft.rfftn(np.random.default_rng(seed).standard_normal((n, n, n), f4)); a = np.fft.fftfreq(n, 1 / n); k = np.sqrt(a[:, None, None] ** 2 + a[None, :, None] ** 2 + np.arange(n // 2 + 1)[None, None] ** 2); v = np.fft.irfftn(f * np.where((k >= lo) & (k <= hi), np.maximum(k, 1) ** -power, 0), (n, n, n), (0, 1, 2)); return (v / v.std()).astype(f4)


def cells_(n, count, seed): g = np.random.default_rng(seed); p = g.random((count, 3)); x = (np.arange(n) + .0) / n; q = np.stack(np.meshgrid(x, x, x, indexing="ij"), -1).reshape(-1, 3); d, i = cKDTree(p, boxsize=1).query(q, workers=-1); return d.reshape(n, n, n).astype(f4), g.random(count)[i].reshape(n, n, n).astype(f4)


CLOUD, CELLS = waves(160, 2, 70, 1.9, 1), cells_(144, 500, 2)
def cloud(P, f, seed=0, stretch=(1, 1, 1)): """Cloudy noise, mean 0, spread 1; f = repeats per metre: spots of .5 / f m and all smaller ones.""" ; return nd.map_coordinates(CLOUD, ((P * np.array(stretch, f4) * f + np.array([.37, .71, .13]) * seed) * 160).T, order=1, mode="grid-wrap")
def cells(P, f, seed=0, stretch=(1, 1, 1)): """Distance to the nearest of scattered points (about .13 / f m apart) in metres, and a number 0..1 of that point.""" ; q = ((P * np.array(stretch, f4) * f + np.array([.17, .43, .91]) * seed) * 144).T; return nd.map_coordinates(CELLS[0], q, order=1, mode="grid-wrap") / f, nd.map_coordinates(CELLS[1], q, order=0, mode="grid-wrap")
def dice(i, seed=0): """A number 0..1 for every whole number.""" ; x = np.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return x - np.floor(x)


# ---------------------------------------------------------------- texels of the charts
def texels():
    """Every texel that belongs to a chart, sorted by charts: place in the picture, point, normal, place in the flat picture of the chart."""
    t = np.full((R, R), -1, np.int32); b = np.zeros((R, R, 2), f4); own = np.nonzero(np.array([c["twin"] < 0 for c in CH])[C0])[0]; P = uv[I0[own]] * R
    for g in (2.6, 0.0):
        for i, x, y, b1, b2 in raster(P, R, R, grow=g): t[y, x] = own[i]; b[y, x, 0] = b1; b[y, x, 1] = b2
    y, x = np.nonzero(t >= 0); ch = C0[t[y, x]]; o = np.argsort(ch, kind="stable"); y, x, ch = y[o], x[o], ch[o]; i, w = I0[t[y, x]], b[y, x]; w = np.stack([1 - w.sum(1), w[:, 0], w[:, 1]], 1); at = lambda q: np.einsum("nk,nkc->nc", w, q[i]).astype(f4); n = at(N); return y, x, ch, at(V), n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9), at(m["st"])


class Part:
    """Some texels of one chart (or of one material) with the layers that are painted."""
    names = ("P", "N", "st", "base", "rough", "metal", "coat", "h", "cav")
    def __init__(q, A, k, look): q.A, q.k, q.look = A, k, look; [setattr(q, n, A[n][k]) for n in q.names]
    def done(q): [q.A.__getitem__(n).__setitem__(q.k, getattr(q, n)) for n in q.names[3:]]
    def cover(q, a, color=None, rough=None, metal=None, coat=0.0, h=None, cav=None):
        """Lays something with the coverage a over what is there."""
        if color is not None: q.base = mix(q.base, np.asarray(color, f4), a)
        for n, v in (("rough", rough), ("metal", metal), ("coat", coat), ("cav", cav)):
            if v is not None: setattr(q, n, mix(getattr(q, n), v, a))
        if h is not None: q.h = q.h + h * a


# ---------------------------------------------------------------- materials
def core(q, pitch, bar, fin, tube, gap):
    """Cooler: flat tubes, folded fins between them, some of them bent by stones."""
    c = cloud(q.P, 6, 3); x, y = q.st[:, 0], q.st[:, 1] + .0004 * c; row = np.floor(y / pitch); f = y / pitch - row; on = sst(0, .07, f) * sst(bar, bar - .07, f); s = x / fin + dice(row) * 9; e = np.abs((s - np.floor(s)) * 2 - 1); d, r = cells(q.P, 5.5, 1); hit = sst(.011, .004, d) * (r > .72); e = mix(e, .75 + .25 * dice(np.floor(s)), hit)
    q.base = mix(np.asarray(gap, f4) * (.25 + 1.1 * e * (1 + .35 * hit))[:, None], np.asarray(tube, f4) * (1 + .10 * c + .10 * (dice(row, 1) - .5))[:, None], on); q.metal = q.metal * (.35 + .65 * on); q.cav = mix(.30 + .55 * e, 1.0, on); q.h = q.h - .0011 * (1 - on) * (1 - .55 * e); q.rough = q.rough + .06 * c + .12 * (1 - on)


def rusty(q, dark, light, much):
    a, b, g = cloud(q.P, 4, 5), cloud(q.P, 17, 6), cloud(q.P, 60, 7); t = sst(-.9, 1.3, a * .6 + b * .6 + g * .45 + much); q.base = mix(np.tile(np.asarray(dark, f4), (len(t), 1)), np.asarray(light, f4), t) * (1 + .16 * g)[:, None]; q.h = q.h + .00022 * g + .0003 * b; q.rough = q.rough + .08 * t - .04; q.metal = q.metal * (1 - .8 * t)


def grey(q, amount=.05, f=9): c = cloud(q.P, f, 1); q.base = q.base * (1 + amount * c)[:, None]; q.rough = q.rough + .05 * c; return c


def m_white(q):
    c = grey(q, .025); a = cloud(q.P, 2.3, 8); thin = sst(.3, 1.9, a) * .35 + .55 * q.look.get("raw", 0) * sst(-1.2, .8, a); q.cover(thin, (.40, .385, .345), .55); q.h = q.h + .00003 * cloud(q.P, 70, 2)


def m_sill(q):
    """What the wheels threw at it for years, as brown as the lower edge of the doors; the paint shows in a few spots only."""
    a, b, c = cloud(q.P, 3, 2), cloud(q.P, 9, 5), cloud(q.P, 30, 6); q.base = q.base * (1 + .15 * a + .14 * b + .10 * c)[:, None]; q.h = q.h + .0005 * b + .0002 * c; q.cover(sst(1.8, 2.4, b + .35 * c) * .75, (.34, .33, .30), .45)


def m_beam(q):
    d, r = cells(q.P, 8, 4); l = cloud(q.P, 5, 2, (.05, 1, 1.6)); c = cloud(q.P, 3, 3); q.base = q.base * (1 + .09 * (r - .5) + .045 * l + .05 * c)[:, None]; q.rough = q.rough + .13 * (r - .5) + .05 * c; q.h = q.h + .00005 * l
    f = cloud(q.P, 26, 9, (.09, 1, 1)); q.cover(sst(1.75, 2.3, f) * .7, (.70, .70, .69), .30, .9)          # fine scratches along the beam


def m_cast(q): c = grey(q, .05, 12); g = cloud(q.P, 55, 4); q.h = q.h + .00016 * g; q.base = q.base * (1 + .07 * g)[:, None]
def m_metal(q): c = grey(q, .06, 9); l = cloud(q.P, 34, 9, (.2, 1, 1)); q.cover(sst(1.6, 2.5, l) * .5, q.base * 1.25, .26)
def m_zinc(q): d, r = cells(q.P, 11, 2); c = cloud(q.P, 8, 3); q.base = q.base * (1 + .16 * (r - .5) + .10 * c)[:, None]; q.base = q.base * (1 + np.stack([.10 * c, 0 * c, -.25 * c], 1)); q.cover(sst(.9, 2.0, c) * .6, (.30, .29, .27), .6, .5)          # yellow chromate, washed out in places
def m_galv(q): d, r = cells(q.P, 9, 6); c = cloud(q.P, 7, 3); q.base = q.base * (1 + .13 * (r - .5) + .09 * c)[:, None]; q.rough = q.rough + .10 * (r - .5); q.cover(sst(.6, 1.9, cloud(q.P, 12, 2)) * .45, (.24, .235, .225), .7, .25)
def m_bolt(q): m_zinc(q); q.cover(sst(.2, 1.6, cloud(q.P, 16, 5)) * .5, (.13, .066, .034), .75, .2)
def m_exhaust(q): rusty(q, (.052, .034, .028), (.205, .098, .046), -.1)
def m_rusty(q): rusty(q, (.060, .030, .018), (.25, .108, .038), .2)
def m_iron(q): rusty(q, (.060, .056, .052), (.150, .075, .036), -.75)


def m_shield(q):
    c = cloud(q.P, 3.2, 4); w = np.clip(.45 + .33 * c + .8 * (q.P[:, 2] < .60) * sst(.62, .52, q.P[:, 2]), 0, 1); tint = np.array([(1, 1, 1), (1.02, .92, .66), (.86, .56, .30), (.46, .26, .30), (.30, .36, .52), (.62, .66, .70)], f4); x = w * 5 * .92; i = np.minimum(x.astype(int), 4); q.base = q.base * mix(tint[i], tint[i + 1], x - i); m_metal(q)
def m_foil(q):
    u = q.st / .0085; row = np.floor(u[:, 1]); a = np.stack([u[:, 0] + .5 * (row % 2), u[:, 1]], 1); e = np.linalg.norm(a - np.floor(a) - .5, axis=1); q.h = q.h - .0009 * sst(.45, .05, e) + .0011 * cloud(q.P, 5, 3); q.base = q.base * (.86 + .14 * sst(.1, .5, e))[:, None]; grey(q, .05)


def m_red(q): a = cloud(q.P, 42, 3); w = 1 - np.abs(a) * .9; q.h = q.h + .00042 * w; q.base = q.base * (.80 + .22 * np.clip(w, 0, 1))[:, None]; q.rough = q.rough - .10 * np.clip(w, 0, 1); q.cover(sst(1.0, 2.4, cloud(q.P, 5, 6)) * .5, (.17, .010, .008), .7)


def m_plastic(q): c = grey(q, .10, 7); old = sst(-.3, 1.8, cloud(q.P, 3.4, 6)) * .6; q.cover(old * .55, (.060, .059, .057), .62); q.h = q.h + .00006 * cloud(q.P, 60, 1); q.cover(sst(2.0, 2.8, cloud(q.P, 30, 2, (.25, 1, 1))) * .5, (.12, .118, .115), .7)
def m_hose(q): c = grey(q, .10, 8); a = q.st / .0045; w = np.sin((a[:, 0] + a[:, 1]) * 2 * np.pi) * np.sin((a[:, 0] - a[:, 1]) * 2 * np.pi); q.h = q.h + .00007 * w; q.cover(sst(.4, 1.9, cloud(q.P, 6, 4)) * .4, q.base * 1.9 + .006, .66)
def m_silicone(q): grey(q, .10, 6); s = q.st[:, 0] / .034 + q.st[:, 1] / .19; w = np.abs((s - np.floor(s)) * 2 - 1); q.h = q.h + .00028 * sst(.84, 1, w); q.base = q.base * (1 - .16 * sst(.88, 1, w))[:, None]
def m_corrugated(q): w = np.sin(q.st[:, 0] / .0062 * 2 * np.pi); q.h = q.h + .0011 * w; q.cav = q.cav * (.72 + .28 * w); grey(q, .1)
def m_braid(q): a = q.st / .0046; i, j = a[:, 0] + a[:, 1], a[:, 0] - a[:, 1]; w = np.abs(np.sin(i * np.pi)) * (np.floor(i + j) % 2 == 0) + np.abs(np.sin(j * np.pi)) * (np.floor(i + j) % 2 == 1); q.h = q.h + .0003 * w; q.base = q.base * (.42 + .62 * w)[:, None]; q.cav = q.cav * (.55 + .45 * w)
def m_tape(q): s = q.st[:, 0] / .019 + q.st[:, 1] / .05; e = s - np.floor(s); q.h = q.h + .0005 * e; q.base = q.base * (.8 + .5 * dice(np.floor(s)))[:, None]; q.cover(sst(.12, 0, e) * .6, (.045, .043, .040), .8); grey(q, .12)
def m_wrap(q): s = q.st[:, 0] / .042 + q.st[:, 1] / .13; e = s - np.floor(s); g = cloud(q.P, 45, 3, (1, 1, 1)); q.h = q.h + .0012 * e + .0002 * g; q.base = q.base * (.70 + .35 * dice(np.floor(s)) + .10 * g)[:, None]; q.cover(sst(.10, 0, e) * .7, (.07, .055, .04), .95); q.cover(sst(-.2, 1.8, cloud(q.P, 5, 2)) * .5, (.12, .085, .055), .95)
def m_belt(q): w = np.sin(q.st[:, 1] / .0036 * 2 * np.pi); q.h = q.h + .0003 * w; q.base = q.base * (1 + .35 * w)[:, None]; grey(q, .12)
def m_bottle(q):
    grey(q, .04, 5); l = q.look.get("liquid")
    if l: q.cover(sst(l + .001, l - .001, q.P[:, 2]) * .75, (.30, .33, .17), .40); q.cover(sst(.0022, .0006, np.abs(q.P[:, 2] - l)) * .6, (.16, .15, .09), .5)
    q.cover(sst(.2, 1.8, cloud(q.P, 3, 6)) * .35, (.44, .36, .21), .5)
def m_mesh(q): x, y = (np.abs(q.st / .0125 - np.floor(q.st / .0125) - .5)).T; e = .5 - np.maximum(x, y); on = sst(.13, .07, e); q.h = q.h + .0016 * sst(.14, 0, e); q.cover(1 - on, (.010, .009, .008), .9, 0, cav=.3)          # welded wire over a hole
def m_patch(q): m_white(q); q.cover(sst(-.2, .9, cloud(q.P, 11, 5)) * .7, (.235, .225, .21), .75); q.cover(sst(1.0, 2.0, cloud(q.P, 24, 6)) * .7, (.15, .075, .036), .85)


PAINT = dict(white=m_white, beam=m_beam, blue=grey, patch=m_patch, splash=m_plastic, under=m_plastic, floor=m_plastic, zinc=m_zinc, galv=m_galv, clamp=m_metal, steel=m_metal, alu=m_metal, chrome=m_metal, bolt=m_bolt, brass=m_metal, copper=m_metal, fit_blue=grey, fit_red=grey, cast=m_cast, iron=m_iron, exhaust=m_exhaust, rusty=m_rusty, shield=m_shield, foil=m_foil, red_wrinkle=m_red, black=m_plastic, plastic=m_plastic, tank=m_plastic, plastic_grey=grey, plastic_torn=grey, rubber=m_hose, hose=m_hose, hose_blue=m_silicone, hose_red=m_silicone, corrugated=m_corrugated, braid=m_braid, tape=m_tape, wrap=m_wrap, belt=m_belt, bottle=m_bottle, mesh=m_mesh,
    ic_core=lambda q: core(q, .0148, .36, .0056, (.62, .62, .615), (.30, .30, .30)), rad_core=lambda q: core(q, .0108, .33, .0044, (.21, .21, .212), (.105, .105, .106)), oil_core=lambda q: core(q, .0095, .36, .0042, (.25, .25, .25), (.095, .095, .096)))


# ---------------------------------------------------------------- details
def line(p, L):
    """Distance of the points p to the line L, way along it, side."""
    L = np.asarray(L, float); d = np.full(len(p), 1e9); s, side = np.zeros(len(p)), np.zeros(len(p)); at = 0.0
    for a, b in zip(L[:-1], L[1:]): e = b - a; l = max(np.hypot(*e), 1e-9); w = p - a; t = np.clip(w @ e / l ** 2, 0, 1); q = np.hypot(w[:, 0] - e[0] * t, w[:, 1] - e[1] * t); k = q < d; d[k] = q[k]; s[k] = at + t[k] * l; side[k] = np.sign(w[k, 0] * e[1] - w[k, 1] * e[0]); at += l
    return d, s, side


def letters(text, w, h, ppm=9000):
    """Lines of text that fill a plate of w x h metres, as a picture 0..1."""
    im = Image.new("L", (int(w * ppm), int(h * ppm)), 0); d = ImageDraw.Draw(im); L = text.split("|"); a = im.height / (len(L) + .35)
    for i, x in enumerate(L):
        f = ImageFont.load_default(a * .92); b = d.textbbox((0, 0), x, font=f); k = min(1, im.width * .90 / (b[2] - b[0])); f = ImageFont.load_default(a * .92 * k); b = d.textbbox((0, 0), x, font=f); d.text(((im.width - b[2] - b[0]) / 2, a * (i + .68) - (b[3] + b[1]) / 2), x, 255, font=f, stroke_width=round(a * .012))
    return nd.gaussian_filter(np.asarray(im, f4) / 255, .8)


def leaf_shape(p, r):
    """Birch leaf: 1 inside, and its veins."""
    x, y = p[:, 0] / r, p[:, 1] / r; w = .62 * np.sin(np.clip((y + 1) / 2, 0, 1) ** .72 * np.pi) ** .8 * (1 + .07 * np.sin(y * 34)); a = sst(.02, -.05, np.abs(x) - w) * (np.abs(y) < 1); v = np.minimum(np.abs(x), np.abs(((y - np.abs(x) * .8) * 3.2) % 1 - .5) * .3); return np.maximum(a, (np.abs(x) < .03) * (y > -1.45) * (y < 0)), sst(.045, .01, v)


def mark(q, k):
    """Paints one detail on the texels q of its chart."""
    L, kind = np.asarray(k["st"], float), k["kind"]; seed = zlib.crc32(json.dumps(k).encode()) % 997; g = np.random.default_rng(seed); c = cloud(q.P, 40, seed % 13); paint = q.mat in ("white", "blue", "patch", "black", "beam", "splash"); w = k.get("width", 0)
    if len(L) == 1: p = q.st - L[0]; d = np.hypot(p[:, 0], p[:, 1]); r = k.get("r", 0)
    else: d, s, side = line(q.st, L); r = w / 2
    if kind == "hole":
        e = k["rim"]; q.h = q.h + .0010 * sst(r + e, r + .3 * e, d) * sst(r - .0002, r + .0006, d); q.cover(sst(r + e * 1.6, r, d) * .45 * sst(-1.4, .6, c), MUD_DARK, .7); q.cover(sst(r + .0009, r + .0002, d) * .7 * paint, (.34, .33, .31), .45, .8); q.cover(sst(r + .0003, r - .0005, d), (.003, .003, .003), .95, 0, h=-.0012, cav=.05)
    elif kind == "bolt": a = np.arctan2(p[:, 1], p[:, 0]) + seed; x = d * np.cos((a % (np.pi / 3)) - np.pi / 6); q.cover(sst(r * 1.9, r, d) * .5, MUD_DARK, .8, cav=.55); q.cover(sst(r, r - .0007, x), (.40, .37, .30), .42, .9, h=.0022, cav=1)
    elif kind == "spot": q.h = q.h - .00045 * sst(r, r * .55, d); q.cover(sst(r * 1.5, r * .7, d) * sst(r * .3, r * .8, d) * .30, MUD_DARK, .7); q.cover(sst(r * 2.6, 0, d) * .55 * (g.random() < .22) * sst(-.8, .8, c), (.16, .068, .026), .8)
    elif kind in ("bead", "rib"):
        e = .0014; q.h = q.h + k["h"] * (np.cos(np.clip(d / r, 0, 1) * np.pi) * .5 + .5 if kind == "bead" else sst(r, r - e, d)); q.cover(sst(r * 1.7, r, d) * sst(r * .55, r, d) * .35, MUD_DARK, .75, cav=.8)
        if q.mat == "red_wrinkle": q.cover(sst(r - .0006, r - .0016, d) * sst(-1.9, -.6, c), (.55, .55, .55), .34, .95)
    elif kind == "seam": q.h = q.h - k["h"] * sst(r, 0, d); q.cover(sst(r, r * .4, d), MUD_DARK, .8, 0, cav=.3)
    elif kind == "sealer": x = d + .0011 * c + .0009 * cloud(q.P, 90, 3); on = sst(r, r - .0014, x); q.h = q.h + .0007 * on * (1 + .25 * cloud(q.P, 30, 5, (1, 1, 1))); q.cover(on * .85, q.base * .90 + .012, .52, 0); q.cover(sst(r + .0035, r, x) * (1 - on) * .4, MUD_DARK, .75)
    elif kind == "sealant": x = d + .0016 * c * w / .012; there = sst(-1.5, -.7, cloud(q.P, 9, seed % 7)); on = sst(r, r - .001, x) * there; q.cover(on, (.026, .025, .024), .62, 0, h=.0013 * (1 + .4 * c)); q.cover(sst(r * 1.6, r, d) * (1 - on) * .6, (.16, .15, .135), .75, 0)
    elif kind == "weld": x = np.abs(np.sin(s / .0027 * np.pi / 2 + .5 * side)); on = sst(r, r * .55, d); q.cover(sst(r * 3.2, r, d) * .4, (.07, .055, .05), .6); q.cover(on, (.33, .315, .30), .46, .85, h=.0013 * (.65 + .35 * x), cav=.8 + .2 * x)
    elif kind == "scratch":
        for i in range(5): o = (i - 2) * w / 5 + .0008 * cloud(q.P, 12, i, (1, 1, 1)); on = sst(.0008 + .0007 * dice(i, seed), .0002, np.abs(d * side - o)) * (d < w) * (dice(np.floor(s / .013) + 31 * i, seed) > .28); q.cover(on * .9, (.66, .655, .645) if paint else (.10, .098, .095), .34 if paint else .7, .9 if paint else 0, h=-.00018)
    elif kind == "plug": q.h = q.h - .0022 * sst(r, r - .002, d) + .0008 * sst(.0026, 0, np.abs(d - r)); q.cover(sst(r, r - .002, d) * .5, (.22, .21, .19), .5, .7); q.cover(sst(.004, .001, np.abs(d - r)) * .6, MUD_DARK, .8, cav=.6)
    elif kind in ("relief", "label"):
        W, H = k["size"] if kind == "label" else k["size"][::-1] if k.get("turn") else k["size"]; a = math.radians(k.get("turn", 0)); x, y = p[:, 0] * math.cos(a) + p[:, 1] * math.sin(a), -p[:, 0] * math.sin(a) + p[:, 1] * math.cos(a); T = letters(k["text"], W, H); ink = nd.map_coordinates(T, np.stack([(.5 - y / H) * T.shape[0] - .5, (.5 + x / W) * T.shape[1] - .5]), order=1, mode="constant")
        if kind == "relief": q.h = q.h + k["h"] * .7 * ink; q.cover(sst(.55, .95, ink) * sst(-1.8, -.4, c), (.56, .56, .56), .34, .95)
        else:
            e = np.maximum(np.abs(x) - W / 2, np.abs(y) - H / 2); worn = sst(-.3, 1.3, cloud(q.P, 16, seed % 5) - .7); on = sst(.0004, -.0004, e) * (1 - .8 * worn * sst(-.010, 0, e)); metal = k.get("metal", 0)
            if k["paper"]: q.cover(on, k["paper"], .30 if metal else .42, .9 if metal else 0, h=.0003); q.cover(sst(.0008, .0002, np.abs(e + .0022)) * on * .8, k["ink"], .5)
            q.cover(ink * on * (1 - .5 * worn), k["ink"], .5, 0)
    elif kind == "stain": q.cover(sst(r, r * .4, d + .012 * cloud(q.P, 7, 2)) * .75, (.012, .009, .006), .28, .1)
    elif kind == "grille": x = d / .0052; q.cover(sst(r, r - .002, d) * sst(.30, .46, np.abs(x - np.floor(x) - .5) * 2 * .5 + .12), (.004, .004, .004), .9, 0, h=-.0014, cav=.35)
    elif kind == "fan":
        a = np.arctan2(p[:, 1], p[:, 0]) / (2 * np.pi) * 7 + d * 9; b = a - np.floor(a); on = sst(r, r - .003, d); blade = sst(.02, .08, b) * sst(.80, .74, b) * sst(.030, .034, d); q.cover(on, (.006, .006, .006), .9, 0, h=-.004, cav=.14); q.cover(on * blade, (.030, .030, .031), .45, 0, h=.0035 * (1 - b), cav=.55); q.cover(sst(.034, .032, d), (.034, .034, .035), .45, 0, h=.004, cav=.8); [q.cover(sst(.0016, .0008, np.abs(d - x)) * on, (.035, .035, .036), .5, 0, h=.004, cav=.9) for x in np.arange(.045, r, .013)]
    elif kind == "leaf": a = math.radians(k["angle"]); x = np.stack([p[:, 0] * math.cos(a) + p[:, 1] * math.sin(a), -p[:, 0] * math.sin(a) + p[:, 1] * math.cos(a)], 1); on, vein = leaf_shape(x, r); q.cover(sst(1.25 * r, .5 * r, d) * .35, (.01, .01, .01), .8, cav=.6); q.cover(on, np.array([(.36, .20, .030), (.22, .085, .022), (.115, .062, .026)][k["tone"]]) * (1 + .22 * c)[:, None] * (1 - .35 * vein)[:, None], .58, 0, h=.0009 * (1 + .3 * vein), cav=1)
    elif kind == "band": q.cover(sst(r * 2.4, 0, d + .0035 * c) * .85, np.asarray(DUST) * .8, .85, 0, h=.0002); q.cover(sst(r * .8, 0, d + .002 * c) * .6, MUD_WET, .8, 0)
    elif kind == "glue": x = d + .003 * cloud(q.P, 18, seed % 11); q.cover(sst(r, r - .003, x), (.036, .034, .031), .6, 0, h=.0024); q.cover(sst(r + .006, r, x) * .3, (.10, .09, .075), .8)
    elif kind == "vent": W, H = k["size"]; x, y = np.abs(p[:, 0]) - W / 2, np.abs(p[:, 1]) - H / 2; f = p[:, 1] / .0135; b = f - np.floor(f); on = sst(.0005, -.0005, np.maximum(x, y)); q.cover(on * sst(.42, .5, b), (.003, .003, .003), .9, 0, h=-.003, cav=.08); q.cover(on * (1 - sst(.42, .5, b)), (.022, .022, .023), .5, 0, h=.001 * b, cav=.7)
    else: raise ValueError(kind)


# ---------------------------------------------------------------- wear and dirt
def edges():
    """Points on the sharp outer edges of the shapes, .8 mm apart."""
    ob = np.array([c["obj"] for c in CH])[C0]; key = np.column_stack([np.repeat(ob, 3), np.round(V[I0].reshape(-1, 3) / 2e-5)]).astype(np.int64); _, T = np.unique(key, axis=0, return_inverse=True); T = T.reshape(-1, 3); i, j, a, b = tri_pairs(T); where = np.zeros((T.max() + 1, 3)); where[T.ravel()] = V[I0].reshape(-1, 3); P = V[I0].astype(float); n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20); c = P.mean(1); k = ((n[i] * n[j]).sum(1) < .82) & ((n[i] * (c[j] - c[i])).sum(1) < 0); p, q = where[a[k]], where[b[k]]; l = np.ceil(np.linalg.norm(q - p, axis=1) / .0008).astype(int) + 1; r = np.repeat(np.arange(len(p)), l); t = (np.arange(len(r)) - np.repeat(np.cumsum(l) - l, l)) / np.maximum(l[r] - 1, 1); return cKDTree(p[r] + (q[r] - p[r]) * t[:, None])


HARD = {"white": (.42, .41, .39), "blue": (.42, .41, .39), "black": (.36, .355, .345), "beam": (.72, .72, .71), "red_wrinkle": (.55, .55, .55), "zinc": (.50, .48, .43), "galv": (.55, .545, .53), "patch": (.4, .39, .37)}          # what shows where the paint is rubbed off


def dirt(q, near, spray, edge):
    """Wear first, then what the road leaves: film, clumps and drops of mud, dust from above, oil, grime in the corners."""
    L = q.look; mud, dust, oil, wear = L.get("mud", .15), L.get("dust", .15), L.get("oil", 0), L.get("wear", .25); P, up, z = q.P, q.N[:, 2], q.P[:, 2]; a, b, c = cloud(P, 1.4, 1), cloud(P, 6, 2), cloud(P, 24, 3); deep = sst(.25, .85, 1 - near); hollow = np.clip(-q.bump * 900, 0, 1)
    if q.mat in HARD: q.cover(sst(.0009 + .0028 * wear, .0004, edge + .0009 * c) * sst(-.9, .5, b + 1.9 * wear - .9), HARD[q.mat], .40, .92, h=-.0001)
    if L.get("rust"): q.cover(sst(.0065, .0010, edge + .0030 * c + .0012 * b) * L["rust"] * sst(-1.1, .5, b), np.array([(.150, .066, .026)], f4) * (1 + .28 * c)[:, None], .82, .1, h=.0001)
    low = sst(.62, .24, z); wet = np.clip(spray * 1.7, 0, 1)
    # grime in corners and round everything that sticks out
    q.cover(np.clip(deep * (.62 + .14 * b) + .45 * hollow, 0, .85) * min(1, .35 + mud + dust), mix(np.asarray(MUD_DARK), np.asarray(MUD_FILM), .35 + .25 * min(dust, 1)), .72, 0)
    # rain has washed the upright sheets: streaks
    q.cover(np.abs(1 - np.abs(up)) * sst(.7, 2.1, cloud(P, 7, 4, (1, 1, .07)) + .25 * a) * .34 * min(1, mud + dust), MUD_FILM, .62, 0)
    if dust: q.cover(sst(.15, .95, up) * np.clip(.42 + .24 * b + .12 * c, 0, 1) * dust, np.asarray(DUST) * (.72 + .10 * a)[:, None], .82, 0)
    if oil: q.cover(np.clip(oil * (.34 + .30 * b + .22 * a + .5 * deep), 0, .85), (.014, .011, .008), .40 + .1 * np.clip(c, -1, 1), .05)
    film = np.clip(mud * (.16 + .55 * wet + .42 * low + .15 * a + .13 * b) + mud * .20 * deep, 0, 1); q.cover(film * .82, np.asarray(MUD_FILM) * (1 + .18 * b + .10 * c)[:, None], .74, 0); clump = sst(.52, .74, film + .11 * b + .07 * c + .10 * sst(.2, .9, up)); q.cover(clump * .95, np.asarray(MUD_WET) * (1 + .22 * c)[:, None], .60, 0, h=.0008 * (1 + .35 * c))
    much = np.clip(mud * (.30 + .9 * wet + .6 * low), 0, 1)
    for f, s, size in ((6.5, 1, .0052), (15, 2, .0024)):
        d, r = cells(P, f, s, (1, .72, 1)); rad = size * (.22 + .78 * ((r * 7.3) % 1) ** 4); q.cover(sst(rad, rad * .62, d + .0003 * c) * (r < much) * .92, np.asarray(MUD_FILM if s == 1 else DUST) * (.75 + .5 * ((r * 3.7) % 1))[:, None], .72, 0, h=.0004)


# ---------------------------------------------------------------- pictures
def fill(a, ok):
    """Colours of the charts run on into the gaps."""
    i = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True); return a[i[0], i[1]]


def save(name, a, q): p = f"{D}/{name}.avif"; Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)).save(p, quality=int(q), subsampling="4:4:4", speed=4); log(name, a.shape, round(os.path.getsize(p) / 1e6, 2), "MB")


def paint():
    y, x, ch, P, Nn, st = texels(); n = len(ch); log("texels", n, round(n / R / R, 3)); mat = [c["mat"] for c in CH]; start = np.searchsorted(ch, np.arange(len(CH) + 1)); A = dict(P=P, N=Nn, st=st, base=np.zeros((n, 3), f4), rough=np.zeros(n, f4), metal=np.zeros(n, f4), coat=np.zeros(n, f4), h=np.zeros(n, f4), cav=np.ones(n, f4)); jobs = [(c, slice(a, min(a + 400000, start[c + 1]))) for c in range(len(CH)) for a in range(start[c], start[c + 1], 400000)]

    def first(job):
        c, k = job; q = Part(A, k, CH[c]["look"]); q.mat = mat[c]; col, rough, metal, coat = MATS[q.mat]; q.base[:] = col; q.rough[:] = rough; q.metal[:] = metal; q.coat[:] = coat; PAINT.get(q.mat, lambda q: None)(q)
        for g in CH[c]["marks"]:
            s = np.asarray(g["st"]); e = max(g.get("r", 0) * 1.6, g.get("width", 0) * 2.2, max(g.get("size", [0])) * .75) + .012; w = np.nonzero(((q.st > s.min(0) - e) & (q.st < s.max(0) + e)).all(1))[0]
            if len(w): t = Part({n: getattr(q, n) for n in q.names}, w, q.look); t.mat = q.mat; mark(t, g); t.done()
        q.done()
    list(pool.map(first, jobs)); log("materials and details")
    on = np.zeros((R, R), bool); on[y, x] = True; near_i = nd.distance_transform_edt(~on, return_distances=False, return_indices=True)
    def plane(v): p = np.zeros((R, R), f4); p[y, x] = v; return p[near_i[0], near_i[1]]
    H = plane(A["h"]); bump = (H - nd.gaussian_filter(H, 5))[y, x]; edge = edges().query(P, workers=-1, distance_upper_bound=.012)[0]; edge = np.minimum(edge, .012).astype(f4)
    def baked(name, blur):
        a = np.load(f"{D}/{name}.npy").astype(f4); w = (a[..., 1] > 0).astype(f4); v = nd.gaussian_filter(a[..., 0] * w, blur) / np.maximum(nd.gaussian_filter(w, blur), 1e-3); v = fill(np.where(w > 0, v, 0), w > 0); c = ((y + .5) / F - .5, (x + .5) / F - .5); return nd.map_coordinates(v, c, order=1, mode="nearest")
    light, near, spray = baked("light", .8), baked("near", .8), baked("spray", 1.5); log("edges and baked light")

    def second(job): c, k = job; q = Part(A, k, CH[c]["look"]); q.mat = mat[c]; q.bump = bump[k]; dirt(q, near[k], spray[k], edge[k]); q.done()
    list(pool.map(second, jobs)); log("wear and dirt")
    H = plane(A["h"]); tpm = np.array([math.hypot(*c["scale"]) for c in CH])[ch] * R; gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1))[y, x] / 2 * tpm; gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0))[y, x] / 2 * tpm; l = np.hypot(gx, gy); f = np.where(l > 0, .9 * np.tanh(l / .9) / np.maximum(l, 1e-9), 1); nx, ny = -gx * f, -gy * f; l = np.sqrt(nx * nx + ny * ny + 1); nx, ny = nx / l, ny / l
    d = np.clip(light * A["cav"], 0, 1); metal = A["metal"]; soft = (-.4 + np.sqrt(.16 + 2.4 * d)) / 1.2; b = mix(soft, np.sqrt(d), metal * .8)
    ok = on.reshape(S, F, S, F).sum((1, 3)); g = np.maximum(ok, 1)[..., None]
    def small(cols): p = np.zeros((R, R, len(cols)), f4); p[y, x] = np.stack(cols, 1); return fill(p.reshape(S, F, S, F, -1).sum((1, 3)) / g, ok > 0)
    base = small(list(np.clip(A["base"], 0, 1).T)); log("mean colour", base.mean((0, 1)).round(3)); save("under_base", srgb(base), o_["q"]); save("under_nrm", small([nx * .5 + .5, ny * .5 + .5, b]), o_["qn"]); save("under_orm", small([np.clip(A["coat"], 0, 1), np.clip(A["rough"], .05, 1), np.clip(metal, 0, 1)]), o_["qo"])


# ---------------------------------------------------------------- geometry
def tangents(P, N, uv, T, n):
    """Tangent per vertex (growing u along the surface) and handedness: cross(N, T) * h points to growing v (down in the picture)."""
    e1, e2 = P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]; a, b = uv[T[:, 1]] - uv[T[:, 0]], uv[T[:, 2]] - uv[T[:, 0]]; s = np.sign(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0])[:, None]; w = np.sqrt(np.linalg.norm(np.cross(e1, e2), axis=1))[:, None]; tu, tv = (e1 * b[:, 1:2] - e2 * a[:, 1:2]) * s, (e2 * a[:, 0:1] - e1 * b[:, 0:1]) * s; tu, tv = (t / np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-20) * w for t in (tu, tv)); A, B = np.zeros((n, 3)), np.zeros((n, 3))
    for k in range(3): np.add.at(A, T[:, k], tu); np.add.at(B, T[:, k], tv)
    A -= N * (A * N).sum(1, keepdims=True); l = np.linalg.norm(A, axis=1, keepdims=True); alt = np.cross(N, np.where(np.abs(N[:, 2:3]) < .9, (0, 0, 1), (1, 0, 0))); A = np.where(l > 1e-12, A / np.maximum(l, 1e-20), alt / np.maximum(np.linalg.norm(alt, axis=1, keepdims=True), 1e-20)); return A, np.where((np.cross(N, A) * B).sum(1) >= 0, 1, -1)


def morton(c):
    c = c - c.min(0); q = (c / max(c.max(), 1e-9) * 1023).astype(np.uint64); o = np.zeros(len(c), np.uint64)
    for b in range(10):
        for a in range(3): o |= ((q[:, a] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3 * b + a)
    return np.argsort(o, kind="stable")


def tyres(p):
    """Distance of the points to the tyres on their way up and round, as in hurt.py."""
    d = np.full(len(p), 9.0)
    for x in (-.78, .78):
        for y, way in ((1.23, (-.5, -.25, 0, .25, .5)), (-1.23, (0,))):
            for a in way:
                for up in (0, .05, .1): q = p - (x, y, .325 + up); c, s = np.cos(a), np.sin(a); d = np.minimum(d, np.hypot(np.maximum(np.abs(q[:, 0] * c + q[:, 1] * s) - .102, 0), np.maximum(np.hypot(q[:, 1] * c - q[:, 0] * s, q[:, 2]) - .327, 0)))
    return d


def bends(p, chart):
    """How a crash bends the points, one byte for `cabin` in dent.wgsl: 6 bits = room until they touch a tyre in steps of 8 mm (`room` of hurt.py as a formula; the frame of the bonnet: or the windscreen, the sills: or what stands in the cabin), above them 1 = like the skin beside it, 2 = the same without creases (bar between the struts and its mounts), 3 = like the bonnet."""
    way = np.array([3 if c["draw"] == "bonnet_in" else c["look"].get("skin", 0) for c in CH])[chart]; way[(way == 1) & (np.hypot(np.abs(p[:, 0]) - .566, p[:, 1] - 1.212) < .12) & (p[:, 2] > .7)] = 2; lid = way == 3
    far = tyres(p + (0, 0, .02) * lid[:, None]) - np.where((way == 1) | (way == 2), .020, .012); side = np.array([c["draw"].startswith("skirt") for c in CH])[chart]; far[side] = np.minimum(far[side], np.interp(p[side, 1], (-.83, -.75, -.4, 0, .2, .5, .7, .8), (.09, .22, .18, .16, .22, .24, .20, .07))); glass = np.maximum(.93 * (p[:, 1] - .802 + .19 * p[:, 0] ** 2), .056)
    return np.clip(np.minimum(far, np.where(lid, glass, np.where(way > 0, .50, .34))) / .008, 1, 63).astype(int) + 64 * way


def geometry():
    P, n = V.astype(float), N.astype(float); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20); tan, hand = tangents(P, n, uv.astype(float), np.vstack([I0, I1]), len(P)); draws, T, at = [], [], 0; of = np.array([c["draw"] for c in CH])
    for lod, (I, C) in enumerate(((I0, C0), (I1, C1))):
        for name, w in J["draws"].items():
            t = I[of[C] == name]
            if len(t): t = t[morton(P[t].mean(1))]; draws.append(dict(kind="opaque", first=at * 3, count=len(t) * 3, hero=1, lod=lod, name=name + ("_far" if lod else ""), **w)); T.append(t); at += len(t)
    T = np.concatenate(T); used, first = np.unique(T.ravel(), return_index=True); used = used[np.argsort(first)]; new = np.full(len(P), -1); new[used] = np.arange(len(used)); T = new[T].astype(np.uint32); p = P[used]; lo, size = p.min(0), p.max(0) - p.min(0); r = lambda a: [round(float(x), 6) for x in a]; pos = np.column_stack([PK.unorm((p - lo) / size, 16), np.zeros(len(p), np.uint16)])
    vb = PK.interleave(pos, PK.snorm(PK.oct_encode(n[used]), 16), PK.snorm(PK.oct_encode(tan[used]), 8), np.column_stack([hand[used] * 127, bends(p, m["at"][used])]).astype(np.int16).astype(np.int8), PK.unorm(uv[used], 16)); count = [sum(d["count"] // 3 for d in draws if d["lod"] == l) for l in (0, 1)]
    meta = dict(set="under", plain=True, atlas=S, nodes=[dict(name="body", parent=None, draws=draws, lo=r(lo), size=r(size), pivot=[0, 0, 0], axes=[[1, 0, 0], [0, 1, 0], [0, 0, 1]])], triangles=dict(lod0=count[0], lod1=count[1]), note="What comes to light when parts of the car are gone. Every draw: part = part it moves with, behind = parts that hide it, name + _far = coarse level. nrm.b = light that reaches the place.")
    PK.write_pack(D + "/under.raw.pack", meta, dict(vb=vb, ib=T.reshape(-1)), dict(vb="vertex", ib="index")); log("geometry", len(p), "vertices, triangles near / far", count, vb.shape, {d["name"]: d["count"] // 3 for d in draws})


for w in o_["what"].split(","): dict(paint=paint, geo=geometry)[w]()
