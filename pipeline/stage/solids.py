"""Everything beside the road that a car can hit, as upright cylinders: x, y, radius, top (world z), type.

Plants and stones come from env_scatter.npz. Their real width at bumper height was measured on the meshes (measure.py -> solids_shapes.json in the build folder); without that file estimates are used.
Posts, fences, tape, boards, signs, poles, culverts and timber are placed by props.py with fixed random numbers; the same draws are repeated here, in the same order."""
import json, math, os
import numpy as np
from film import R, BUILD, sim, sd
import ends, props, race, side_plan as PL

# what a car does to it: "fixed" stops the car, "breaks" = thin wood, plastic or sheet metal that gives way (mass in kg), "bends" = bushes and young trees, only drag
TYPES = [("tree", "fixed", 0), ("boulder", "fixed", 0), ("stack", "fixed", 0), ("post", "breaks", 3), ("board", "breaks", 9), ("fence", "breaks", 6), ("tape", "breaks", 1),
         ("stump", "fixed", 0), ("log", "fixed", 0), ("sign", "breaks", 14), ("pole", "breaks", 1), ("culvert", "fixed", 0), ("bush", "bends", 0)]
T = {n: i for i, (n, _, _) in enumerate(TYPES)}
REACH = 30.0


def shapes():
    """variant -> list of (x, y, radius, top) in the space of the plant, scale 1, up to about 1 m above the ground."""
    p = os.path.join(BUILD, "solids_shapes.json")
    if os.path.exists(p): return json.load(open(p))
    man = json.load(open(os.path.join(os.path.dirname(props.__file__), "veg_manifest.json"))); out = {}; rb = dict(spruce_edge=.0084, spruce_deep=.0065, pine=.0095, birch=.0064)
    for n, m in man.items():
        k, h, r = m["kind"], m["height"], m["radius"]
        if k in rb: out[n] = [(0, 0, rb[k] * h + .004, h)]
        elif k == "boulder": out[n] = [(0, 0, .72 * r, .92 * h)]
        elif k == "stump": out[n] = [(0, 0, .55 * r, h)]
        elif k in ("log", "root_plate"): out[n] = [(x, 0, .30 * h if k == "log" else .30, h if k == "log" else .6) for x in np.linspace(-r * .92, r * .92, 7)]
        elif k in ("young_spruce", "small_birch", "rowan", "shrub"): out[n] = [(0, 0, .30 * r, h)]
    return out


def nature():
    """Trees, stumps, logs, stones and bushes of the scatter."""
    q = sim("env_scatter"); sh = shapes(); out = []; kinds = dict(spruce_edge="tree", spruce_deep="tree", birch="tree", pine="tree", stump="stump", log="log", root_plate="log", boulder="boulder", young_spruce="bush", small_birch="bush", rowan="bush", shrub="bush")
    for c, kind in kinds.items():
        names = PL.CLASSES[c]; p, rot, k, d, pick = (q[f"{c}|{a}"] for a in ("p", "rot", "scale", "d", "pick")); near = np.abs(d) <= (16 if kind == "log" else 14 if kind == "bush" else REACH)
        for i in np.nonzero(near)[0]:
            rx, ry, rz = rot[i].astype(float); cz, sz = math.cos(rz), math.sin(rz)
            for x, y, r, top in sh[names[pick[i] % len(names)]]:
                w = float(k[i])                                                             # small tilts: only what they do to a point of the axis at bumper height matters
                if kind == "boulder" and r * w < .18: continue
                out.append((p[i, 0] + (x * cz - y * sz) * w, p[i, 1] + (x * sz + y * cz) * w, r * w, p[i, 2] + top * w - (x * math.sin(ry)) * w, T[kind]))
    return out


def furniture():
    """Things made by props.py, with the same random draws."""
    out = []; at = lambda s, d: R.xy(np.array([float(s)]), np.array([float(d)]))[0]; gz = lambda P: props.ground_z(P)
    def add(P, r, h, kind):
        P = np.atleast_2d(P); z = gz(P)
        for p, a, b in zip(P, z, np.broadcast_to(h, len(P))): out.append((p[0], p[1], r, a + b, T[kind]))
    for i, s in enumerate(PL.POSTS):
        for side in ((-1, 1) if i % 2 else (1,)):
            if props.free(s, side): r = props.rng(1, i, side + 1); add(at(s, side * (R.HALF_W + r.uniform(.95, 1.2))), .055, 1.0, "post")
    for a, b, d in PL.FENCES:
        r = props.rng(2, a, d); ss = np.arange(a, b, 3.1); P = R.xy(ss, d + .35 * R.vnoise(ss / 9, ss * 0, 3)); h = []
        for _ in ss: h.append(r.uniform(1.12, 1.3)); r.normal(0, .045), r.normal(0, .045), r.uniform(0, 6)
        add(P, .051, h, "fence")
    for a, b, d in PL.TAPES: r = props.rng(3, a, d); ss = np.arange(a, b, 5.2); add(R.xy(ss + r.uniform(-.8, .8, len(ss)), d + r.uniform(-.5, .5, len(ss))), .014, 1.15, "tape")
    for s, d, _ in PL.BOARDS: add(at(s, d), .30, 1.18, "board")
    for kind, s, d in PL.SIGNS: add(at(s, d), .035, 2.34 if kind == "moose" else 2.17, "sign")
    for s, d in PL.STACKS: add(np.array([at(s + a, d + b) for a in np.linspace(-1.55, 1.55, 5) for b in np.linspace(-1.25, 1.25, 4)]), .55, 1.22, "stack")
    for s, side in PL.CULVERTS:
        w = props.rng(7, s).uniform(1.35, 1.6); q = np.array([side * 3.15]); t = np.array([float(s)]); z = float((R._i(t, R.Z) + R.surface(t, q)["z"] + R.verge(t, q))[0]) + .078
        for a in np.linspace(-w / 2 + .12, w / 2 - .12, 7): p = at(s + a, side * PL.HEAD); out.append((p[0], p[1], .13, z, T["culvert"]))
    other = [(a, np.sign(b)) for a, b, _ in PL.BOARDS] + [(a, np.sign(b)) for _, a, b in PL.SIGNS] + [(a, np.sign(b)) for a, b in PL.STACKS] + PL.CULVERTS
    for side in (-1, 1):                                                                     # snow poles
        for i, s in enumerate(np.arange(9 if side > 0 else 22, R.L, PL.POLES["step"])):
            r = props.rng(6, i, side + 1); s = s + r.normal(0, 1.4); h = r.uniform(1.75, 2.15); r.normal(0, .045, 2) if r.random() > .14 else r.normal(0, .16, 2); gone = r.random() < PL.POLES["skip"]; d = side * (PL.POLES["d"] + r.uniform(-.10, .16))
            if not (gone or not -5 < s < R.L or any(side == q and abs(a - s) < 5 for a, q in other) or not props.free(s, side)): add(at(s, d), .0135, h, "pole")
    return out


def stage():
    """Boards and tape of start, finish and stop (race.py). They come last, so that the numbers of everything else never change."""
    out = []
    for q, r, h, kind in ((np.array([(s, d) for _, s, d in race.SIGNS]), .035, race.TOP, "sign"), *((race.stakes(t), .014, 1.15, "tape") for t in race.TAPES)):
        P = R.xy(q[:, 0], q[:, 1]); out += [(p[0], p[1], r, z + h, T[kind]) for p, z in zip(P, props.ground_z(P))]
    return np.array(out, float)


def images(a, s, d):
    """What stands behind the start and behind the finish (ends.py): trees, stones, bushes for 130 m, posts, poles and culverts as far as make_props.py builds them. s is < 0 or > R.L there."""
    out = []; long = np.isin(a[:, 4], [T["post"], T["pole"], T["culvert"]]); never = np.isin(a[:, 4], [T["board"], T["sign"], T["tape"], T["fence"], T["stack"]])
    for end in (1, 2): c, there = ends.along(s, end); k = (c <= np.where(long, ends.FURNITURE, 130)) & ~never & (-ends.over(a, end) > np.where(a[:, 4] == T["tree"], .7, .35)); b = a[k].copy(); b[:, :2] = ends.image(b[:, :2], end); i = np.argsort(c[k], kind="stable"); out.append((b[i], there[k][i], d[k][i]))
    return [np.concatenate(q) for q in zip(*out)]


def collect():
    """(n, 5) float32, sorted along the stage, then those of `stage` and of `images`; and (n, 2) = s, d."""
    a = np.array(nature() + furniture(), float); s, d = sd(a[:, :2]); k = np.abs(d) <= REACH + 1; a, s, d = a[k], s[k], d[k]; i = np.argsort(s, kind="stable"); b = stage(); s1, d1 = sd(b[:, :2]); e, s2, d2 = images(a[i], s[i], d[i]); return np.concatenate([a[i], b, e]).astype(np.float32), np.stack([np.concatenate([s[i], s1, s2]), np.concatenate([d[i], d1, d2])], 1)
