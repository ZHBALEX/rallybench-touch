"""stage/scatter.pack: every plant, stone and tree of the film at its place, 16 bytes each, plus the small things that lie on the road.

    FILM_DIR=… BUILD_DIR=… python pipeline/stage/make_scatter.py

The same as env_scene.build_scatter of the film: variant = CLASSES[class][pick % n], place, turn, tilt and scale as they are. Circles that single outside shots kept free of plants are not cleared here.
If build/stage/litter.npz exists (make_litter.py), its instances are added as further classes; their shapes are in stage/litter.pack."""
import os
import numpy as np
from film import BUILD, R, publish, sim
import ends
import side_plan as PL

BIG = ("spruce_edge", "spruce_deep", "birch", "pine"); CELL = 10.0; TAU = 2 * np.pi
GRID = np.array([512, 512, 1024.0]), np.array([1024, 1024, 4096.0])                       # places are rounded to 2 mm, heights to 1 mm; what lies on the road to 1 mm and 0.25 mm
q = sim("env_scatter"); names, classes, words, places, tilts, err = [], [], [], [], [], {}


def unit_of(rot, group):
    """Step of the 4 bit tilt: 0.04 rad for most; finer for what leans little (trees, logs, leaves on the ground), coarser for stones that lie on any side."""
    m = np.percentile(np.abs(rot[:, :2]), 99.7) if len(rot) else 0; return .04 if group in ("grass_tall", "sedge", "litter") or .16 < m < .42 else round(float(max(m / 7.4, .008)), 4)


# Behind both ends of the stage everything stands once more as its image (ends.py), as far along the road as it can be seen there: metres behind the start, metres behind the finish. Trees and shrubs: ends.REACH.
FAR = {**dict.fromkeys(("fern", "bracken", "berry", "heather", "grass_tall", "sedge"), (110, 130)), "grass_short": (80, 105), "moss": (60, 90), **dict.fromkeys(("stick", "stone", "leaf"), (45, 75)), "litter_sprout": (60, 90)}; ROAD = (35, 60)
GAP = {**dict.fromkeys(BIG, .7), **dict.fromkeys(("young_spruce", "small_birch", "rowan", "shrub", "sapling", "boulder", "stump", "log"), .35)}                    # what stands closer to the mirror than this has no image: twins would stick in each other


def thicket(end):
    """A dense wood of young and low-branched spruces at the end of the mirrored world, on both sides of its road, so that no gap between the trunks lets the eye out."""
    from scipy.interpolate import LinearNDInterpolator
    r = np.random.default_rng(40 + end); near, far = [], []                                # the film's ground: a fine mesh out to 42 m, a coarse one that is only right outside of it
    for name, put, a, b in (("env_verge", near, 0, 13.5), ("env_mid", near, 12.5, 41.9), ("env_far", far, 40, 100)): z = sim(name); x = np.abs(z["d"]); c = ends.along(z["s"], end)[0]; k = (x >= a) & (x <= b) & (c > 215) & (c < 305); put.append(z["v"][k])
    near, far = (LinearNDInterpolator(q[:, :2], q[:, 2]) for q in (np.concatenate(near).astype(float), np.concatenate(far).astype(float))); out = {}
    for name, step, d1, scale in (("spruce_edge", 4.4, 95, (.8, 1.25)), ("young_spruce", 3.6, 80, (.9, 1.5))):
        c, d = np.meshgrid(np.arange(225, 297, step), np.arange(-d1, d1 + .1, step)); c, d = (a.ravel() + r.uniform(-.42, .42, a.size) * step for a in (c, d)); k = np.abs(d) > 5.5; c, d = c[k], d[k]; s = c if end == 1 else R.L - c; P = R.xy(s, d); z = np.where(np.abs(d) < 41.2, near(P), far(P)); ok = np.isfinite(z)
        out[name] = [a[ok] for a in (np.c_[P, z - .06], np.c_[r.normal(0, .012, (len(z), 2)), r.uniform(0, TAU, len(z))], r.uniform(*scale, len(z)), r.integers(0, 1 << 20, len(z)), s, d)]
    return out


THICK = {end: thicket(end) for end in (1, 2)}


def with_ends(name, p, rot, scale, pick, s, d):
    """Adds the images. Returns the same list and, last, the place along the road: < 0 behind the start, > R.L behind the finish (s itself stays that of the original, light and ground are looked up with it)."""
    A = [[np.asarray(a) for a in (p, rot, scale, pick, s, d)] + [np.asarray(s, float)]]
    for end in (1, 2):
        far = ends.REACH if name in BIG or (name in GAP and name not in ("stump", "log")) else FAR.get(name, ROAD if name.startswith("litter") else (110, 130))[end - 1]; c, there = ends.along(A[0][4], end); k = (c <= far) & (-ends.over(A[0][0], end) > GAP.get(name, .03)); q = [a[k] for a in A[0][:6]] + [there[k]]
        if name in THICK[end]: q = [np.concatenate([a, b]) for a, b in zip(q, [*THICK[end][name], ends.along(THICK[end][name][4], end)[1]])]
        q[0] = ends.image(q[0], end); q[1] = np.stack([-q[1][:, 0], q[1][:, 1], ends.turn(q[1][:, 2], end)], 1); A.append(q)
    return [np.concatenate(a) for a in zip(*A)]


def add(name, variants, p, rot, scale, pick, s, d, first_unit=None):
    base = []
    for v in variants:
        if v not in names: names.append(v); tilts.append(None)
        base.append(names.index(v))
    u = first_unit or unit_of(rot, name)
    for b in base: assert tilts[b] in (None, u), (name, "shares a variant with a class that has another tilt step"); tilts[b] = u
    p, rot, scale, pick, s, d, there = with_ends(name, p, rot, scale, pick, s, d); i = np.argsort(there, kind="stable"); p, rot, scale, pick, s, d, there = (a[i] for a in (p, rot, scale, pick, s, d, there)); v = np.array(base, np.uint32)[pick % len(variants)]
    turn = np.round(rot[:, 2] / TAU * 256).astype(np.int64) & 255; sc = np.clip(np.round(scale * 100), 1, 255).astype(np.uint32); tx, ty = (np.clip(np.round(rot[:, a] / u) + 8, 0, 15).astype(np.uint32) for a in (0, 1))
    p = np.round(p * GRID[name.startswith("litter")]) / GRID[name.startswith("litter")]                                             # the last bits of the floats are noise that no codec can pack
    w = np.empty((len(s), 4), np.uint32); w[:, :3] = p.astype(np.float32).view(np.uint32); w[:, 3] = turn.astype(np.uint32) | sc << 8 | tx << 16 | ty << 20 | v << 24
    n0 = sum(len(a) for a in words); edges = np.arange(-ends.REACH, R.L + ends.REACH + CELL, CELL); cell = n0 + np.searchsorted(there, edges); cell[0] = n0; cell[-1] = n0 + len(s)
    classes.append(dict(name=name, first=n0, count=len(s), tilt=u, variants=base, cell=cell.tolist())); words.append(w); places.append(np.stack([np.clip(np.round(s * 20), -32767, 32767), np.clip(np.round(d * 200), -32767, 32767)], 1).astype(np.int16))
    back = np.stack([(tx.astype(float) - 8) * u, (ty.astype(float) - 8) * u], 1); err[name] = (len(s), u, np.abs(back - rot[:, :2]).mean(), np.abs(back - rot[:, :2]).max(), np.abs(sc / 100 - scale).max())


for c in sorted({k.split("|")[0] for k in q}, key=lambda c: (c not in BIG, list(PL.CLASSES).index(c))): a = lambda k: q[f"{c}|{k}"]; add(c, PL.CLASSES[c], a("p"), a("rot"), a("scale"), a("pick"), a("s"), a("d"))
litter = []; f = os.path.join(BUILD, "litter.npz")
if os.path.exists(f):
    z = np.load(f, allow_pickle=False)
    for c in [str(x) for x in z["classes"]]: litter.append(c); add(c, [str(x) for x in z[c + "|variants"]], *(z[f"{c}|{k}"] for k in ("p", "rot", "scale", "pick", "s", "d")), first_unit=float(z[c + "|tilt"]))

W = np.concatenate(words); assert len(names) < 256; print(f"{'class':14s}{'count':>8s}{'step':>8s}  tilt error mean / max rad, scale error max")
for k, e in err.items(): print(f"{k:14s}{e[0]:8d}{e[1]:8.3f}  {e[2]:.4f} / {e[3]:.3f}   {e[4]:.4f}")
note = ("inst: x y z f32 (world, foot of the thing), then one u32: bits 0-7 turn about Z (256 = full circle, counter-clockwise seen from above), 8-15 scale * 100, 16-19 tilt about X, 20-23 tilt about Y, 24-31 variant (index into variants). "
        "Tilt angle = (value - 8) * tilt[variant] rad; tilt[] is 0.04 for most, other steps for trees, logs, leaves and stones. World = p + Rz(turn) * Ry(tiltY) * Rx(tiltX) * (scale * v), Euler XYZ as in Blender. "
        "sd: round(s * 20), round(d * 200), same order. classes: first, count = range in inst; inside a class sorted by the place along the road; cell[i] = index in inst (absolute) of the first thing with s >= 10 (firstCell + i), the last entry is the end of the class. "
        "Behind the start (s < 0) and behind the finish (s > 1604) stand the mirror images of the things beside the stage (pipeline/stage/ends.py); in `sd` they carry the s of their original, so that light and ground are looked up there. big: trees, |d| up to 125 m. litter: classes whose shapes are in litter.pack.")
publish("scatter.pack", dict(variants=names, tilt=tilts, classes=classes, cellSize=CELL, firstCell=int(round(-ends.REACH / CELL)), big=list(BIG), litter=litter, sUnit=1 / 20, dUnit=1 / 200, note=note), dict(inst=W.view(np.uint8).reshape(-1, 16), sd=np.concatenate(places)), dict(inst="vertex", sd="vertex")); print(len(W), "instances,", len(names), "variants")
